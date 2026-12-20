---
doc: REPORT-v0.16.14-testtask31-2026-12-20
zentao: testtask#31 / build#55 / bug #217（P1）；task #102/#103/#104；bug #218（P1）/#219（P2）复验 / story #38/#64/#65
version: v0.16.14（TAG v0.16.14 = commit 4f561e7；artifact sha256 1818af1b33f24b6c…）
status: executed（#217 + T102/T103/T104 + #218/#219 复验 + 回归/契约 pass；0 fail；真实浏览器/慢模型列用户）
updated: 2026-12-20
owner: AI-测试员
---

# testtask#31 执行报告 — v0.16.14（build#55，#217 + T102/T103/T104 + #218/#219 复验）[AI-测试员]

> 批次：#217 描述段 256/截断/30s + T102 用户 4 类/项目 5 类分组 + T103 会话上下文 + T104 分组折叠/项目项/上下文卡片 + 首轮 #218/#219 修复复验。审查 `REVIEW-2026-12-20-v0.16.14` 二轮 approved。**仅测试机只读，proxy 未操作**；用户要求减少频次，本轮只做这一次聚焦测试。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `4f561e7`（docs: v0.16.14 复审通过 + 冻结 build#55），`git tag --points-at HEAD` = `v0.16.14`，工作树干净 |
| 复审 | `REVIEW-2026-12-20-v0.16.14` 二轮 **approved**（首轮 #218/#219 已修复复验；无 P0/P1/P2） |
| 产物 | `artifacts/dsh-memory-0.16.14.tgz`，sha256 `1818af1b33f24b6ca2743a1ee744778e7dbccce9d383fec27591ada88b7c891c`；`version=0.16.14`；artifact 内 `dist/index.mjs` `3ff3a2a5…`、`dist/client.js` `ad30e85f…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc **exit=0**；`npm run test:all`（隔离）**exit=0**（含 **batch-217-104 PASS**、batch 新增、T76/llm-route/workspace-list/extract-216/profile-*/#194~#215 既有套件、smoke 全 PASS）；preflight **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.14**；安装 dist `3ff3a2a5…`（=artifact）/client `ad30e85f…`；`apply/enter 0.16.14` 14:36:26；`web 3079=401`；`llmTimeoutMs=60000`（测试机配置，代码默认 30000）；patch 未改动（sha `f1f5fd88…`，634 行） |
| 测试机 DB（只读） | 611 行 / active **27** / tombstone 482 / archived 102；备份仍 **2 个**、migrate 计数 1/1/1；**新表 `session_context` 存在、0 行**（部署后尚无会话触发）；`memories` 与 v0.16.13 完全一致（无自动改动）；快照 `/tmp/t31/main1614.db`（sha `36aaa04c…`） |

## 二、隔离探针 `probe-217.mjs` 53/53 PASS

### #217 描述段 256 / 截断 / 30000
- `resolveConfig({})`：user **256**、project **256**、context **120**、`llmTimeoutMs` **30000**；clamp 20~256（context 20~120）；`descLengthBounds` user/project 上界 256。
- 126 字用户描述（>120、≤256）与 229 字项目描述（>150、≤256）通过 `validateProfileParagraph`；`generateProfileDesc` 132 字输出原样通过。
- >256（30 句拼接）→ `truncateProfileParagraph` ≤256、以 。！？； 结尾、原描述前缀（不切半句、不编造）；`generateProfileDesc` 超长输出截断降级成功（≤256、句尾完整、不抛 length 错误）。
- 无句末标点输出 → `generateProfileParagraph` **回退模板**（source=template，不写失败缓存）；合法 → source=llm。
- 画像项变化：手改 tone 值 → `buildUserProfileText` digest 变化；非 force `generateProfileParagraph` **触发重算**（LLM 调用 2→3）并采用新值描述（含「团队沟通改用中文」）。

### T102 4/5 类分组
- 旧槽位映射：lang/style/avoid→tone；pkg_mgr/test_fw/formatter→tooling；other→deliverable；tech_stack→arch；known_pit→pitfall；other(项目)→arch；新分组保持。
- 标签：user 4 类（沟通风格/交付要求/协作规则/工具偏好）、project 5 类（搭建与测试/编码标准/架构决策/约定与集成/已知陷阱）；`PROFILE_ITEMS_PROMPT_VERSION=5`，用户/项目 prompt 分别含 4/5 类。
- 去重/上限：同组同 topic 合并；每类 ≤4（tone 5→4）；总 ≤8；**手改 10 条全部保留不截断**。
- fallback 分组全部落在用户 4 类；项目 3 条记忆 fallback 注入 `### 架构决策`/`### 约定与集成`/`### 已知陷阱`。
- 注入：用户 `## 用户画像` + `### 沟通风格`/`### 工具偏好`/`### 交付要求`（空组 `### 协作规则` 不输出）；项目 `## 项目画像 · proj` + `### 架构决策`/`### 约定与集成`/`### 已知陷阱`（空组不输出）；`wrapUntrustedProfile` **用户前项目后**；无上下文不输出第三小节。
- 旧 override/ignore 兼容：旧 `style|` 空键命中 tone 手改；旧 `style` 忽略 → 归一 tone 整组隐藏；restore 恢复。
- 项目 LLM 5 类：force 返回 build/standard/arch/convention/pitfall 5 组、cache 读回 5 组保留；5 类注入齐全。

### T103 会话上下文
- `extractSessionContext`：purpose=**memory-context**、maxTokens=**150**、输入截断（800/800，总长 1614）、输出校验（focus/progress）；超长截断 120；非法输出 null；<10 字/无助手文本跳过；LLM 失败返回 null（调用方保留上次值）。
- 写入 + 注入：`session_context` row → `buildProfileInjection(sessionId)` 第三小节 `## 当前上下文\n- 关注：…\n- 进展：…`，位于 `## 项目画像` 之后、`<profile>` 内；**空 context/无会话不输出小节**。
- 不进 digest/memories/画像缓存：写入前后 `itemsDigest`、`stats().total`（=9）、`getProfileItemsCache` 一致；新会话（s-old）无旧 context（会话隔离）。
- 预算：user 200/project 200 优先、context ≤120（剩余预算），整条不拆分（实测 context body 65 ≤120、content 311 ≤632）。
- **turn/end 钩子（apply + fake LLM + 构造真实事件）**：`session_context` 写入 `{focus:'排查 FTS5 报错', progress:'已定位；下一步修复'}`；记忆总数保持 6（上下文不写 memories）；listeners 含 `session/event`。
- RPC：`getSessionContext` 默认最新 live 会话（新会话空/updatedAt null）；`setSessionContext` 手改立即生效、超长截 120、旧会话隔离；契约 strict 解析通过。

### T104 / #218 / #219
- UI 静态：`openGroups`/`projGroupsOpen` 初始空 Set（默认折叠）、点击分组标题展开；空组 `!list.length return null`；分组标题含项数；`USER_GROUPS`/`PROJECT_GROUPS`；无旧 `tagrow`。
- 项目项：`saveItem(..., 'project', w.path)`、`ignoreItem(..., 'project', w.path)`、`restoreItem(..., 'project', w.path)`、`projectIgnored[w.path]`、`[手改]` 标记。
- 上下文卡片：`当前上下文（仅当前会话）`、`getSessionContext`/`setSessionContext`、保存提示「已保存当前上下文（新会话自动重置）」、空则整个卡片不显示、新会话重置说明。
- 头部计数与 LLM items 同源：`userItemsAll`（strong/weak/manual/totalEvidence 全取 userItemsAll，无 items 才回退 slots）。
- 项目手改/忽略/恢复：#219 项目 override 按 `scopeKey` 存储、合并且 source=manual、进入注入、不进用户 overrides；**LLM force 重算保留项目手改**；weak 项忽略→隐藏→ignored 可读→restore 恢复；整组忽略→注入排除该组。
- 项目 5 类分组（#218）：force/cache 5 组保留；注入 5 类；UI `PROJECT_GROUPS.map` 5 类。

## 三、契约 / 回归 / 迁移

| 项 | 实测 |
|---|---|
| 契约 | endpoints/descriptors/GATEWAY=**46**；严格输入 `profileEdit`/`profileConfirmSlot` 接受 `kind`+`scopeKey`；`getSessionContext`/`setSessionContext` strict 解析；`PROFILE_ITEMS_PROMPT_VERSION=5`、`PROFILE_DESC_PROMPT_VERSION=4` |
| DB schema | v0.16.13→v0.16.14：**旧表/索引全部不变 + 纯新增 `table:session_context`**；真机快照表存在且 **0 行**；memories 611/active27 与 v0.16.13 完全一致（未自动改） |
| 套件 | `npm test`/`test:all`（隔离）exit 0：**batch-217-104 PASS**、smoke、profile-*、llm-route、workspace-list、extract-216、T76、#194~#215 既有套件全过 |
| 旧探针（预期差异） | #215 探针 **32/34**、#216 探针 **52/54**、v0.16.11 三写入 **15/17**（均 2 项=旧断言 endpoints 44 / PROMPT_VERSION=4，本批为 46 / 5）；#212 探针 **24/36**（12 项=预期：T102 分组注入格式、256 预算、endpoints/prompt 旧断言）；v0.16.10 探针 **19/21**（2 项=diag via 改名 + prompt 版本）；AC1~AC11 **49/62**、AC39 **58/61**、#203 **23/41**（均预期旧断言） |
| 迁移幂等 | 真机 611 行/active27/备份 2 个/migrate 计数 1/1/1 无变化；本批仅只读快照，未改 patch/DB |

## 四、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #217 / #218 / #219 验证/复验通过（build#55 / v0.16.14）**：均已在 bug steps 追加 `[AI-测试员]` 结论，保持 `resolved/fixed(55)`，**未 close**。
- **已知 P3（按任务不作 fail）**：T104 跨会话常驻上下文卡仅 mount/刷新加载（后端隔离通过，真机确认）；T103 默认最新 live 会话、手改下轮被 LLM 覆盖、focus 120 加前缀可能整行丢弃、TTL 随 decaySweep；#217 截断丢尾引号/desc bounds 固定 256/项目 desc digest 不含 items；`PROFILE_BUDGET_CHARS=600`；项目 fallback 仅 3 标签；旧 override 同 topic 兜底；`deleteProfileOverride` 无项目恢复；既有 P3 不变。

## 五、需用户真机 / 目视

1. **测试机真实浏览器**：用户画像 4 类/项目 5 类分组默认收起、空组隐藏；项目项 [修改]/[忽略]/[手改]/已忽略恢复；认知 Tab 底部「当前上下文」卡片编辑保存/空隐藏/新会话重置（跨会话常驻需刷新/重挂载，P3）；头部计数与分组同源。
2. **#217 真实慢模型/描述段**：测试机 `llmTimeoutMs=60000`（代码默认 30000）；真实慢模型下 132/209 字长描述与超长截断、画像项变化后描述段重算需真机/真实 LLM 确认（隔离 fake LLM 已覆盖）。
3. **T103 真实会话**：部署后尚无新会话 → 真机 `session_context` 暂 0 行；真实对话后应写入并注入 `## 当前上下文`，不进 memories/画像 digest。
4. **proxy**：未操作，待用户指示部署后验证。
5. 已知 P3 不作 fail。

## 六、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 仅操作测试机 dsh-harness-test 的只读快照/查询，未改 patch/DB/`/app` AGENTS.md；proxy 未触碰。
- 测试数据隔离：全部探针/独立库在 `/tmp/t31/`（`[TEST]`）；正式测试报告/终态由用户执行。
- testtask#31 状态保持 `doing`，desc 追加本轮执行记录。
