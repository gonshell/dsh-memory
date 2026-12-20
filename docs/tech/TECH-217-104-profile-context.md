---
doc: TECH-217-104-profile-context
zentao: bug #217；task #102/#103/#104（story #64/#65）；DSH-18 §2.13.2/§2.14.6/§2.15/§2.16/§2.17
version: v0.16.14（候选）
status: implemented（TDD 红→绿，待审查）
updated: 2026-12-20
owner: AI-开发者
---

# 技术方案：v0.16.14 批次（#217 + T102 + T103 + T104）

一批 = 一次审查 = 一次测试。合并用户待办中剩余的 P1（#217）与两个新功能（T102/T103/T104）；#216/#215/#205/#204/#210/#212/#213 已在 v0.16.11~v0.16.13 完成，本批只做回归。

## 一、#217 用户画像描述段 15 天不更新

### 根因
- 校验上限 120/150 与 LLM 实际输出（132/209 字）冲突 → 每次 `invalid profile paragraph: length ...` → 永远用旧缓存；
- `llmTimeoutMs` 默认 5000 → 慢模型 `llm finish aborted`。

### 改动
- 预算：`userProfileBudgetChars`/`projectProfileBudgetChars` 默认与 clamp 上限 **256**（20~256）；`llmTimeoutMs` 默认 **30000**（`profile-llm.generateProfileDesc` 默认同）。
- 校验：`descLengthBounds` user/project 均 `[20, 256]`；132/209 字直接通过。
- **截断降级**：`truncateProfileParagraph(raw, max)` 在 `。！？；` 处截到上限内（不切半句）；`generateProfileDesc` 仅当失败原因为 `length` 时截断并重校验，成功则缓存截断文本；无可截断句尾仍失败 → 模板兜底。缓存命中/展示仍走严格校验（缓存文本已是截断后 ≤256）。
- 校验失败 diag 已有（`profile-llm/error`），缓存为空回退模板已有。

### AC 映射
| 验收 | 测试 |
|---|---|
| 132/209 字不报 length | batch-217-104：validate 通过 |
| >256 截断到 256 内、完整句尾、不拒绝 | truncateProfileParagraph + generateProfileDesc |
| 无句尾可截 → 回退模板 | rejects invalid |
| 30s 默认 | resolveConfig.llmTimeoutMs=30000 |
| 画像项变化重算 | 既有 profile-overrides desc digest 用例 |

## 二、T102 画像要素分类（4 类 / 5 类）

- 用户 4 类：`tone` 沟通风格 / `deliverable` 交付要求 / `workflow` 协作规则 / `tooling` 工具偏好。
- 项目 5 类：`build` 搭建与测试 / `standard` 编码标准 / `arch` 架构决策 / `convention` 约定与集成 / `pitfall` 已知陷阱。
- 旧槽位兼容映射（与原型 groupOf 一致）：`lang/style/avoid→tone`，`pkg_mgr/test_fw/formatter→tooling`，`other→deliverable`；项目 `tech_stack→arch`、`known_pit→pitfall`、`other→arch`；未知→user deliverable / project arch。`defaultTopicFor(rawGroup)`：旧槽位空 topic 回填旧默认名（pkg_mgr→包管理器），新 group 回填新默认名。
- 归一化点：`validateProfileItems(kind)`、`sanitizeProfileItems(kind)`（旧缓存读时归一 + 写回）、`fallbackItemsFromSlots`、`projectFallbackItems`、`mergeManualOverrides(kind)`（旧槽位 override 先应用、新 group 后应用，旧空 topic 用旧默认名匹配；旧 group 同 topic 兜底匹配）、`filterIgnoredItems`（ignored group 归一后比较）、`buildSyncProfileItems`。
- 去重（§2.15.5）：`dedupeProfileItems` 同组内 topic 相同或 value 互相包含 → 合并（证据并集、手改优先、confidence 取强）；跨组不去重。`rankAndCapProfileItems`：每类 ≤4（手改不截断）、总 ≤8、手改不截断。
- Prompt：用户 prompt 改 4 类；新增 `PROFILE_ITEMS_PROJECT_SYSTEM`（5 类分类检查 + 不记个人偏好 + 逐类检查）；`PROFILE_ITEMS_PROMPT_VERSION 4→5`（旧 items 缓存失效重算）。
- 注入（§2.15.4）：`## 用户画像` / `## 项目画像 · name` 下按类 `### <中文名>` 分组，空组不输出；用户在前、项目在后；组内按排序结果；预算计入 `###` 标题与 `- ` 行（整行/整条截断）。
- 前端：用户 4 类、项目 5 类分组，默认折叠，空组不显示。

## 三、T103 会话级上下文

- 表：`session_context(session_id TEXT PRIMARY KEY, focus TEXT, progress TEXT, updated_at INTEGER)`（SCHEMA 建表，老库 openStore 自动建；decaySweep TTL 7 天清理）。
- 生成：`index.ts` runExtract 在抽取后调用 `extractSessionContext(turn, caller)`：`shouldExtract` 要求 user ≥10 字且有 assistant 文本；输入 user/assistant 各截断 800；`purpose='memory-context'`、`maxTokens:150`、`timeoutMs:3000`（独立 caller）；输出 `{focus, progress}` 校验并各截断 ≤120；成功且非空 → `store.setSessionContext`（覆盖写）；失败/空 → 保留上次值，diag `context/error|empty|skip`。
- 注入：`buildProfileInjection({sessionId})` 第三块 `## 当前上下文`（`- 关注：…` / `- 进展：…`，各 ≤120 行，预算 120）；`wrapUntrustedProfile` 放在同一 `<profile>` 内，顺序 用户 → 项目 → 当前上下文；空/无行不输出小节。
- 隔离：按 session_id 读写；新会话无旧行 → 不注入；当前上下文不进画像 digest、不进 memories、不进 profile_items；`buildProfileInjection` 的注入 digest 含 context（context 变化可触发下轮更新注入，与画像 digest 无关）。
- 预算：user 256 + project 256 + context 120 = 632；索引 1200 不变（总 1832）。
- RPC：`getSessionContext`（noArgs；默认取最新 live 会话；返回 sessionId/focus/progress/updatedAt）；`setSessionContext({sessionId?, focus?, progress?})`（手改，立即写库；各截断 120；无会话返回 error）；endpoints 44→46；strict 契约。
- 旧会话/新会话：`sessions.list()` 取最后一个 live 会话作为 UI「当前会话」；新会话无行 → 卡片隐藏（T70/T76）。

## 四、T104 UI

- 用户画像卡：标题（基于 N 条 · 高可信/待确认/手改计数与 items 同源）+ 描述段 + 4 类分组（默认折叠，点标题展开，空组不显示；每项 topic/value/[手改]/[高可信]/[待确认]/证据/修改；weak 非手改有忽略）+ 已忽略恢复。
- 项目画像卡：5 类分组（默认折叠，空组不显示；每工作区独立折叠状态）；空工作区「暂无记忆」保留。
- 当前上下文卡：认知 Tab 最底部；标题「当前上下文（仅当前会话）」+ 更新时间；关注/进展两行；[编辑] → 两输入框 → 保存/取消；保存调用 setSessionContext 立即生效并 toast；空则整个卡片不显示；新会话自动重置。
- 无图标/纯文字按钮；移除旧标签行（按 §2.17 以分组列表展示，每项只出现一次）。

## 五、失败态/兼容

- #217 超长截断失败 → 模板兜底；`PROFILE_DESC_PROMPT_VERSION` 仍 4（prompt 未改）。
- T102 旧 items 缓存：读时归一化并写回；旧 override/ignore 归一匹配；旧槽位 fallback 兼容。
- T103 LLM 失败/超时/非法 → 保留上次 context，不报错；无 LLM 不生成 context；手改不受 LLM 影响（下次成功 LLM 覆盖）。
- 新表 `session_context` 为新增表（老库自动建，无破坏性迁移）；DB schema 新增该表。
- 真实会话当前 id 依赖 `sessions.list()` 顺序（既有行为，P3）。

## 六、测试矩阵
- 新增 `test/batch-217-104.mjs`：#217 预算/截断/30s；T102 映射/去重/每类≤4/总≤8/prompt/注入 ### 分组/空组；T103 表读写/生成校验/截断/失败保留/注入小节/隔离/不进 digest+memories/预算；T104 RPC 契约/UI 静态。
- 既有测试按新规格更新：smoke（长度 256、端点 46、分组归一、override/ignore 归一）、profile-injection（预算 256/632、prompt v5、4 类）、profile-inject-markdown（预算 256/632、### 标题）、profile-overrides（新 group 断言）、profile-recalc（prompt v5）、profile-injection AC8（other→deliverable）。
- 全量 `npm run test:all`、双 tsc、build、preflight。

## 七、批次
v0.16.14 单批：一次聚焦审查 + 一次测试；仅部署 dsh-harness-test，proxy 等用户明确指示。

## 复审修复：#218（P1）+ #219（P2）

### #218 项目 5 类分组塌缩
- 根因：`rankAndCapProfileItems` 内部 `dedupeProfileItems(items)` 未传 kind（默认 user），项目组 build/standard/arch/convention/pitfall 被按 user 归一为 deliverable；随后项目 fallback 又把 deliverable 归一为 arch。
- 修复：`rankAndCapProfileItems(items, limit, budgetChars, kind='user')` 透传 kind 给 `dedupeProfileItems`；所有项目调用点传 `'project'`：`profile-injection.buildProjectProfileText`、`rpc.getProfileItems`（cache 读/LLM/fallback/合并后）。项目 fallback 保留 arch/convention/pitfall。
- 测试：`batch-217-104` 增项目 5 类 rank/dedupe、项目注入 3 个 ### 分组（架构决策/约定与集成/已知陷阱）、fallback 3 组、LLM 5 类、缓存读回 5 类、项目 ignore pitfall 隐藏/恢复。

### #219 项目项缺少修改/忽略/恢复
- 存储：`meta` 新增项目 override 键 `profile_override:project|<scopeKey>|<group>|<topic>`；`store.projectOverrides(scopeKey)` 读取；`profileOverrides()` 排除项目键（用户 overrides 不混入）。
- RPC：`profileEdit`/`profileConfirmSlot` 接受可选 `kind`（user|project）+ `scopeKey`；project 必须带 scopeKey；写入项目键。`mergeOverridesFor('project', items, scopeKey)` 用项目 overrides 合并（手改不被 LLM 重算覆盖）。项目 ignored/restore 复用既有 `ignoreProfileItem`/`restoreProfileItem`/`getIgnoredProfileItems`（已支持 kind/scopeKey）。
- 契约：profileEdit/profileConfirmSlot input codec/strictCodec 增加可选 kind/scopeKey。
- UI：项目分组行加 [手改]/[高可信]/[待确认] + 证据 + [修改]（行内输入保存/取消）+ weak 非手改 [忽略]；项目卡底部「已忽略 N 项 [恢复]」按工作区展开/恢复；`loadProjectItems` 同时拉取项目 ignored；修改/忽略/恢复后刷新项目 items/ignored。
- 测试：batch 增项目手改持久化/合并/注入/不被重算覆盖/用户 overrides 不混入、项目 ignored 读/恢复、UI 静态（saveItem/ignoreItem/restoreItem 带 kind=project+scopeKey、projectIgnored）。
