# CHANGELOG — dsh-memory 版本历史与事故根因

> 本文件记录版本变更、事故根因分析、关键真机发现。执行状态（任务/bug 工时）在禅道；设计决策在 Obsidian。

---

## v0.16.16 (2026-12-27) — #222 新版 dsh 安装兼容（peers 放宽 + engines.dsh + cordis >=4.1.0）

- **可安装范围**：`package.json` 新增 `engines.dsh: ">=0.2.2-rc.1 <0.5.0"`；`@deepseek-ai/dsh-llm`/`dsh-session`/`dsh-system-prompt`/`dsh-tools`/`dsh-typert-protocol` peers 从精确 `0.2.2-rc.1`（含 `^0.2.2-rc.1`）放宽为 `>=0.2.2-rc.1 <0.5.0`；`@deepseek-ai/cordis` peer `~4.1.0` → `>=4.1.0`（兼容 4.2.x）。0.2.2-rc.1 仍可安装。
- **cordis 4.2**：静态核对源码不使用已移除的 `ctx.root`；运行时逻辑/清单其它字段不变。
- **#223（P2，复审发现，批内修）**：peers 标准 semver（pnpm 默认无 includePrerelease）下原范围不满足 0.3.0-rc.5/0.4.0-alpha.2/4.2.2-alpha.4 → 改为显式覆盖预发布：dsh-* `>=0.2.2-rc.1 <0.5.0-0 || >=0.3.0-rc.5 <0.5.0-0 || >=0.4.0-alpha.2 <0.5.0-0`；cordis `>=4.1.0 <5.0.0-0 || >=4.2.2-alpha.4 <5.0.0-0`；`engines.dsh` 改 `>=0.2.2-rc.1 <0.5.0-0`（拒绝 0.5.0-rc.1）。compat 测试按标准 semver 校验 peers、按 includePrerelease 校验 engines。
- **验证**：新增 `test/compat-222.mjs`（范围断言 + 0.2.2-rc.1/0.3.0-rc.5/0.4.0-alpha.2 通过、范围外拒绝、cordis 4.1/4.2 通过、清单字段保留、无 ctx.root）；用本机真实 `@deepseek-ai/dsh-app-boot.evaluatePluginCompatibility` 实测 0.3.0-rc.5/0.4.0-alpha.2/0.2.2-rc.1 均 COMPATIBLE；0.2.2-rc.1 测试机安装复验。0.3.0-rc.5 实装需用户环境确认（本机无该版本/无网络）。

---

## v0.16.15 (2026-12-21) — #220 认知 Tab 打开性能：缓存命中零扫描 + 单次初始化

- **数据版本**：新增 `data_rev` 表 + 触发器（memories 增删改、profile_ignored_v2、profile_override/profile_ignored_memory meta 才 bump；写缓存不 bump）；`profile_items_cache`/`profile_desc_cache` 增 `rev` 列（老库自动 ALTER）。
- **缓存命中快路径**：`getProfileItems`（rev+prompt 版本命中 → 直接返回缓存项，不扫描/不聚合/不排序/不 sha256；响应增可选 `ignored`）；`generateProfileParagraph`（rev 命中直接返回缓存文本）；`getProfile` 增持久化 `profile_view_cache`（rev+缓存状态命中直接返回 user/projects/paragraph/items/other/overrides）。非快路径用进程内画像快照（rows/aggregate/byWs/userView/projectDesc/projectItemsInput 按版本记忆；项目只算一次）。
- **客户端去重**：`ProfileView` mount 合并为一次 init（loadProfile 一次 → 并行 items/ignored/llm/context → 并行 projectItems+描述）；删除 `[s.profile]` 重复效应与 Tab 点击重复 loadProfile；项目 ignored 随 `getProfileItems` 返回（省 1 RPC/项目）；修改/忽略/恢复/刷新后显式刷新描述。
- **崩溃/失效**：记忆/忽略/override/项目 override 变化 bump profile_rev；LLM 写缓存使视图键变化；items 写回清 userView 防旧 fallback 残留。
- **#221（P1，复审发现，批内修）**：用户描述段 rev 键纳入 user items 缓存状态（`descRevKey`：profile_rev+desc prompt 版本+items at/digest/rev）；LLM/force 重算 items 后描述快路径失效并重算（不再返回「新 items + 旧描述」），`getProfile` 分别用 project/user desc rev；补 items A→force B→描述 D2 回归（含新实例/零扫描不退化）。
- **测试**：新增 `test/perf-220.mjs`（版本触发、缓存命中 0 次 activeMemories 扫描、30 轮 <1s、失效重算、#221 items 变化描述重算、客户端单次 init、strict 契约）；全量 test:all 通过。

---

## v0.16.14 (2026-12-20) — #217 描述段 256/截断/30s + T102 分组 + T103 上下文 + T104 UI

- **#217**：`userProfileBudgetChars`/`projectProfileBudgetChars` 120→**256**（clamp 20~256）；`llmTimeoutMs` 默认 5000→**30000**；`descLengthBounds` user/project 均 20~256（132/209 字不再被拒）；`truncateProfileParagraph` 超长在 `。！？；` 处截断降级（不切半句、不拒绝），无法安全截断才回退模板。
- **T102 画像要素分类**：用户 4 类（tone/deliverable/workflow/tooling）、项目 5 类（build/standard/arch/convention/pitfall）；旧槽位/`other` 兼容映射；旧缓存/override/ignore 归一；同组去重（value 包含合并、证据并集、手改优先）、每类 ≤4、总 ≤8；项目 prompt 5 类分类检查；prompt 版本 5；注入 `###` 分组（空组不输出、用户前项目后）。
- **T103 会话级上下文**：新增 `session_context` 表；`turn/end` 后 LLM `purpose='memory-context'`（150tok/3s/输入 800/输出 ≤120）；注入 `<profile>` 内第三个 `## 当前上下文`（关注/进展，预算 120）；不进画像 digest/memories；session 隔离；失败保留上次；decaySweep TTL 7 天清理；RPC `getSessionContext`/`setSessionContext`（endpoints 44→46）。
- **T104 UI**：用户 4 类/项目 5 类分组折叠（默认收起、空组不显示）；认知 Tab 底部「当前上下文（仅当前会话）」卡片（关注/进展/更新时间/编辑保存）；移除旧标签行；头部计数与 items 同源。
- **预算**：user 256 + project 256 + context 120 = 632（索引 1200，总 1832）；#212 的 600 方案按 #217/§2.16.6 回落到 256。
- **#218（P1，复审发现，批内修）**：`rankAndCapProfileItems` 透传 `kind`（默认 user）给 `dedupeProfileItems`；项目注入/getProfileItems（cache/LLM/fallback/合并）全部传 `'project'`，项目 5 类分组不再塌缩为 deliverable/arch；补项目 5 组 rank/注入/LLM/缓存/ignore 测试。
- **#219（P2，复审发现，批内修）**：项目画像项支持修改/忽略/恢复——项目 override 键 `profile_override:project|<scopeKey>|<group>|<topic>`（`store.projectOverrides`，用户 overrides 排除项目键）；`profileEdit`/`profileConfirmSlot` 接受可选 `kind`+`scopeKey`（契约同步）；`mergeOverridesFor('project')` 合并项目手改（不被 LLM 重算覆盖）；UI 项目行加 [修改]/[忽略]/[手改] 与已忽略恢复区；项目 ignored 复用既有 RPC。
- **测试**：新增 `test/batch-217-104.mjs`（含 #218/#219 项目用例）；既有 smoke/profile-injection/profile-inject-markdown/profile-overrides/profile-recalc 按新规格更新；全量 test:all 通过。

---

## v0.16.13 (2026-12-20) — #216 抽取文本完整性 + 输入边界回归

- **输出完整性校验（第 5 条）**：`memoryTextCompleteness`/`isCompleteMemoryText`——不得以闭括号/分隔标点开头；括号计数配对；不得以的/和/或/及/等/（结尾；必须以。！？结尾（允许尾引号）。失败项**单项丢弃** + `diag extract/drop-incomplete`，不整批失败；结构非法项仍按原契约 fallback。
- **输入边界（T66）**：核对真实 DSH 事件形状并补回归：抽取只取 user/message text（source=user）+ assistant/message text；tool-call 参数、tool/result 输出、reasoning 均不进入 turn/LLM 输入（T66 锁定）。
- **prompt**：增补「完整陈述句/不截取半句/不把工具参数输出当素材」。
- **#34**：不自动删除（保留证据）；新抽取不再产生同类碎片；已有记录可由噪声识别/人工处理。
- **测试**：新增 `test/extract-216.mjs`（T65 完整性/T66 边界/混合项/全无效）；smoke 合法样例补句末标点；全量 test:all 通过。

---

## v0.16.12 (2026-12-20) — #215 工作区列表唯一来源（DSH Workspace 实体）

- **根因**：`getProfile` 用记忆 `scope_key`（project/cwd/repo）+ sessions cwd + `~/.dsh/workspace/*` 反推工作区，临时 cwd 成为伪工作区（40 vs DSH 8）；`normalizeWorkspaceKey` 仅裁剪尾斜杠。
- **修复**：工作区列表只来自 DSH `WorkspaceRegistry.list()`（path/title，保持 DSH 顺序，空工作区保留 memories=0）；scope_key 仅用于归属记忆/计数（不匹配的临时目录/未归类不产生工作区与项目卡）；`projects` 在 registry 可用时只保留 Workspace 内项目。
- **路径归一化**：绝对路径 → 去尾斜杠 → 去 `.`/`..` → realpath 解析符号链接；`/ws`、`/ws/`、symlink 合并。
- **currentWorkspace**：最新会话 cwd 必须匹配某 Workspace 才返回，否则 null（临时 cwd 不成工作区）。
- **无 registry 回退**：`workspaces=[]`、`currentWorkspace=null`，不再反推；`projects` 旧口径仅兼容 API。
- **测试**：新增 `test/workspace-list.mjs`（总数/无临时/路径合并/空态/稳定/currentWorkspace/无 registry）；`profile-recalc` fake registry；全量 test:all 通过。

---

## v0.16.11 (2026-12-14) — #213 补充：三写入方法统一自动创建 + 只读失败返回 UI

- **统一自动创建**：`setLlmRoute`/`setLlmConsolidate`/`setExtractMode` 在 profile patch 无 dsh-memory 条目时都会用 `createDshMemoryEntryPatchText` 创建覆盖条目（重述当前生效 config + 本次字段）；不再 `return ok:false` 让用户「检查插件安装」。
- **报错与 UI**：移除「请检查插件安装」误导文案；consolidate/extract 结果加可选 `error`，失败时 UI 显示具体「保存失败：<原因>」。
- **只读/不可写 profile patch**：不再用 meta 静默成功；恢复旧 route/meta，返回 `保存失败：无法写入 cordis.patch.yml（请检查文件权限或磁盘）`，UI 保留原值；仅无 patch 目标时保留 meta 兜底（`persisted:false` 明确提示）。
- **diag**：`llm/settings-saved {via:"patch-file-created"|"patch-file"}`；consolidate/extract 对应 via。
- **测试**：llm-route 增无 entry 的 consolidate/extract 创建（共用 1 条目、保留 config、运行时生效）、只读 patch 失败（ok=false/无 meta/source 不变/文案）、strict error、diag via；全量 test:all 通过。

---

## v0.16.10 (2026-12-14) — #213 根因补充：bundle 安装保存路径（profile patch 无 entry）

- **根因**：插件以 bundle 安装时 profile 的 `cordis.patch.yml` 没有 dsh-memory 条目（配置由包内 bundle patch insert）；旧保存路径「无 entry 直接失败 / settings.update 找不到目标」只写内存，刷新/重启丢失，且不写 meta。
- **保存 fallback**：已有 entry → 定向 patch 编辑；否则 settings.update；仍失败 → **在 profile patch 创建顶层 dsh-memory 覆盖条目**（重述当前生效 config + llmProvider/llmModel，保留其它字段）；仍失败 → `meta.llm_manual_route`（启动时 currentLlm 兜底）。全失败恢复旧值并返回 `保存失败：…`，客户端保留原值显示局部错误，禁止静默。
- **patch 创建**：`createDshMemoryEntryPatchText` 块状 YAML config（后续清除/consolidate 定向编辑可继续）；保留原 patch 字节/条目；无 YAML 依赖。
- **UI**：`persisted:false` 提示改为「保存失败：未能写入 cordis.patch.yml；已保存到本机配置库…」；失败文案统一「保存失败：<原因>」且不重复前缀。
- **测试**：llm-route 增 bundle（patch 无 entry + settings 失败）→ 创建条目/保留 config/不重复/清除；全失败（meta 也失败）→ error + source 不变 + 无 meta；smoke #111 更新为创建条目；全量 test:all 通过。
- **规格**：DSH-18 §2.11.2 保存判据同步修订。

---

## v0.16.9 (2026-12-14) — #213 AI 模型手动指定修复

- **默认/下拉**：客户端跳过 0 模型 provider（`firstUsable`），provider 下拉只显示有模型的；不再默认选中 `deepseek-official`（0 模型）。
- **报错**：移除误导性「宿主未返回可用 provider/model 列表」；无可用 provider / 所选 provider 未配置模型 / 模型不存在均给出具体原因；保存失败恢复上次状态并展示服务端错误，不静默回退。
- **服务端校验**：`setLlmRoute` 校验 provider 存在、有模型、model 在列表（当前默认/已生效路由放行）；失败返回 `{ok:false,error:{message}}` 且不持久化；strict 契约增加可选 error。
- **持久化兜底**：patch 写入成功仍为第一路径；同时写 `meta.llm_manual_route`（清除时删），`currentLlm` 在配置无手动路由时兜底 → patch 写入失败/进程重启后仍保持 manual；`persisted:false` 明确提示未写入 cordis.patch.yml。
- **全局洞察**：共用同一 `getLlmOptions` 数据/错误路径，不再出现旧报错；错误只在真实失败时显示。
- **P3 修正**：`persisted:false` 文案改为「已保存到本机配置库；重启后仍使用，但 DSH 设置页不同步」（与 meta 兜底行为一致）；patch 无 dsh-memory entry 时返回具体 error。
- **#214（P2，复审发现，批内修）**：LLM 错误从全局 `actionError` 改为 AI 模型单元局部 `llmError`（认知 Tab 可见）；`loadLlm`/`chooseLlm` 成功清空、保存失败最后写入；不再写入全局状态，洞察页不再出现/残留旧 LLM 错误；补静态断言（局部渲染、无全局 actionError、成功清理）。
- **测试**：新增 `test/llm-route.mjs`（0 模型拒绝/精确文案/不写 meta/不改 source、坏 model/provider、合法保存+模拟重启保持、清除、strict 契约、客户端静态）；全量 test:all 通过。

---

## v0.16.8 (2026-12-14) — #212 画像注入 Markdown 列表 + 预算 600

- **注入内层改 Markdown 列表**：`## 用户画像` / `## 项目画像 · <name>` + 每条 `- topic：value`；weak 行末 `（待确认）`；手改项正常入列、不标 `[手改]`；外层 `<profile>` / untrusted 警告 / 转义不变。
- **预算**：`userProfileBudgetChars`/`projectProfileBudgetChars` 120→600（20~600，默认 600）；画像合计 `PROFILE_TOTAL_BUDGET_CHARS=600`（user 优先，project 用剩余），索引 1200 不变；总上限 1800。
- **整条截断**：按转义后整行计预算，超预算整条移除，绝不切半句。
- **数据源**：注入从描述段改为画像项（#210 单一数据源；含手改、过滤 ignored）；项目优先项目 items cache，否则 labels/pits 降级；`buildProfileInjection` 的 `text`/diag `user`/`project` 均为 Markdown。
- **测试**：新增 `test/profile-inject-markdown.mjs`（8 条 AC：结构/diag/预算整条/600 配置/包装/手改/weak）；`profile-injection`/`profile-recalc` 旧格式与 #207 注入断言按 #212 更新；全量 test:all 通过。

---

## v0.16.7 (2026-12-06) — #210 单一数据流：描述段读画像项 + digest 含画像项

- **描述段输入源改为画像项列表**（含手改），不再用 6 固定槽位：新增 `buildUserItemsInput`（topic：value + 证据N条/用户手改/高可信/待确认）；`USER_DESC_SYSTEM` 按 DSH-18 §2.14.6 重订全文（手改必须写入且措辞确定、weak 用（待确认）、40~80/至多120字）。
- **描述段缓存失效**：`profileDigest` 新增画像项指纹（topic+value+source+confidence 有序），配合记忆指纹与 `PROFILE_DESC_PROMPT_VERSION 3→4`；画像项/手改一变即重算，不再命中旧 `profile_desc_cache`。
- **校验**：手改项 value 必须出现在描述段（逐条），手改措辞不得含「可能/倾向/也许」；weak 允许（待确认）标注（按新 prompt）。
- **兜底**：`renderItemsParagraph` 用画像项值生成描述（手改优先、整句截断），无 LLM 时手改值仍在描述/注入。
- **UI**：单一列表（无分区），每项原位标 `[手改]`/`[高可信]`/`[待确认]` + 证据 + 修改；weak 另有忽略；顶部显示「共 N 项 · M 项手改」；无标签行重复/无恢复。
- **#211（P2，复审发现，批内修）**：描述段/注入此前只过滤可见列表，未按 ignored 过滤 → 被忽略画像项仍进入描述 LLM 输入/描述段/注入。修复：`userDescSource`/`buildUserProfileText` 在构建 items 时排除 ignored memoryIds 与 `(group,topic)` ignored；存在 ignored/手改时描述兜底改用过滤后的 items 模板；新增「ignore→描述/注入不含该项→restore 回」用例。
- **测试**：profile-overrides 增描述单一数据流用例（手改值进描述、手改变化 digest 变化/重算、无 LLM 兜底含手改）；smoke 旧 #203 prompt/注记断言更新为新 #210 口径；全量 test:all 通过。

---

## v0.16.6 (2026-12-06) — #210 重订：手改项并入画像（合并模型）

- **取消「已手动调整」独立分区**：画像项列表 = LLM 归纳 ∪ 用户手改，合并为一；每条标来源（manual 项 `[手改]`），参与注入/排序/上限截断。
- **手改生命周期**：修改→确认立即写入列表（替换原值或**新建** custom topic 项），下一次注入立即可见；UI 无[恢复]，想改再点[修改]；高可信只在标签行 pill（含手改标记），weak 才进待确认列表（[待确认]/[忽略]）。
- **两条保护**：`rankAndCapProfileItems` 手改项永远保留（超 8 项时截断 LLM 项）；items 缓存只存原始 LLM 项，手改在读取时合并 → LLM 重归纳不覆盖用户判断。
- **注入**：`buildUserProfileText` 将手改项（描述段未包含的新主题/值）以 manual 优先、整句截断方式拼入注入文本（预算内）。
- **topic**：`DEFAULT_TOPIC` 回填继续；手改新 topic 自动建项，不再有「无法对应 override」；getProfileItems 增 `source=llm|manual` strict 契约。
- **测试**：profile-overrides 重写覆盖 9 条 AC（合并/注入/不覆盖/上限/UI 单一列表/无恢复）；全量 test:all 通过。

---

## v0.16.5 (2026-12-06) — 画像区三分区 + override 可对应（#210）

- **#210（P1，UIUE）画像区三问题**：
  - **去重**：用户画像改为三分区——标签行只放 strong（点击 pill 展开修改）、待确认只放 weak、已手动调整只放 override；不再在槽位明细重复展示高可信项。
  - **已手改标记**：override 命中项从普通分区剔除，移入「已手动调整」，显示「已手动调整」+ 修改/恢复，不再提供忽略。
  - **topic 回填**：`DEFAULT_TOPIC`（lang→语言偏好 / pkg_mgr→包管理器 / test_fw→测试框架 / formatter→格式化工具 / style→风格 / avoid→禁忌项 / other→其他）；LLM/fallback/旧缓存 topic 为空或非法时回填；读旧缓存时写回 `profile_items_cache`，保证无空 topic。
  - **override 对应**：`profileEdit/profileConfirmSlot` 空 topic 归一默认名；`applyProfileOverrides` 兼容旧 `group|`（空 topic）键；新增 `deleteProfileOverride({group,topic})` 用于恢复；`getProfile.overrides` 暴露全部 override，无法对应的 override 在「已手动调整」单列（group+值，恢复/删除）。
  - 契约：getProfile.overrides、deleteProfileOverride（endpoints 43→44）。
- **测试**：新增 `test/profile-overrides.mjs`（TDD）：topic 回填/cache 无空串、空 topic override 兼容、恢复原值、profileEdit 归一、无法对应项暴露、UI 静态三分区、strict codec 44；纳入 test/test:all。

---

## v0.16.4 (2026-12-06) — 画像项 LLM 超时改用配置 llmTimeoutMs（真机刷新失败）

- **真机 dsh-harness-test 复现**：点刷新时 diag 反复 `profile-items/error: llm finish aborted`（user 与 project 均 6s 整 abort），而项目描述 LLM 正常；根因是 `getProfileItems` 硬编码 `AbortSignal.timeout(6000)`，50 条记忆/8 项在新 prompt 下 6s 不够。
- 修复：新增 `profileItemsTimeoutMs(configured)` = `max(6s, 配置 llmTimeoutMs)`；`getProfileItems` 改用该值（测试机配置 20000 → 20s）。失败时仍保留旧缓存并返回明确原因（v0.16.3 语义不变）。
- 测试：profile-recalc 增超时解析断言（5000→6000 保底；20000→20000 使用配置）。
- 说明：真实浏览器点击刷新仍由用户在 dsh-harness-test/proxy 验证；本次先修真实超时原因，再部署。

---

## v0.16.3 (2026-12-06) — 刷新失败误报修复（#204 真机反馈）

- **真机「重算失败」误报/原因不明**：
  - `getProfileItems` force 路径把「LLM 返回合法 JSON 但 items=[]」当成失败（1 条记忆的项目/无稳定项项目很常见），导致 `recalcProfile` 部分目标失败 → 整体 toast「重算失败」。改为：**合法空数组 = LLM 已回答成功**（source=llm/items=[]，不强行回退、不判失败）。
  - `recalcProfile` 预检 LLM 开关/路由：未启用 → message「LLM 未启用（设置页开启后重试）」；无路由 →「未配置可用模型」；其他失败 →「N 个目标未更新（LLM 异常/输出非法/超时）」；diag 同步记录 message。
  - 客户端失败 toast 追加明确原因：`重算失败，已保留上次结果（原因）`。
- **#209（P2，复审发现，批内修）**：LLM 返回合法 JSON 但 items **全部校验失败**（如证据全编造）此前被当成「合法空数组」，会写空缓存并清空旧画像项。修复：用 parse 后**原始 items 长度**区分——raw=[] → 合法空数组成功（source=llm/items=[]）；raw 非空但 validate 后为空 → 输出非法（llmAnswered=false，force 保留旧缓存/旧项、recalc failed+message、diag invalid 含 rawItems/checkedCount）；补「全非法不覆盖旧缓存」用例。
- 测试：profile-recalc 增「合法空数组算成功」「非法输出 ok=false + message」「LLM 未启用 message」用例；全量 test:all 通过。

---

## v0.16.2 (2026-12-06) — 项目画像生成 + 刷新强制重算 + 画像项 prompt 重写（#205/#204/T101）

- **#205（P1）项目画像完全未生成**：
  - `getProfileItems` LLM 门槛由 `inputRows.length>=3` 改为 **>0**（只要有记忆就归纳，0 条才跳过）；
  - `generateProfileDesc` 的 `no profile labels: skip llm` 改为**仅记忆数=0 才跳过**；有记忆时把项目/用户记忆摘录传入 LLM（labels 为空也可归纳），digest 纳入记忆摘录防缓存串；
  - 客户端对每个有记忆项目单独调用项目画像项并渲染；`getProfile` 新增 `workspaces`（记忆项目 ∪ sessions cwd ∪ `~/.dsh/workspace/*`），认知 Tab 列出全部工作区：有记忆=画像卡片+项目画像项，无记忆=「暂无记忆」空态；标题显示「共 N 个工作区 · M 个有记忆」。
- **#204（P1）刷新按钮空操作**：新增 `recalcProfile` RPC（user+全部有记忆项目强制 LLM 重算、跳过缓存、写新 digest）；`getProfileItems` 增 `force`（失败保留旧缓存/旧项，不覆盖）；客户端 `loadProfile(force)`：成功 toast「已重算（N 项）」，失败「重算失败，已保留上次结果」；刷新期间按钮禁用并显示「计算中…」；diag `profile-items/recalc`。
- **T101 prompt 重写**：按 DSH-18 §2.14.4 ①-b 全文替换 `PROFILE_ITEMS_SYSTEM`（提炼优于归纳，归纳优于精简；规则 7 收紧；新增规则 8/9；结尾「尽量填满」）；`PROFILE_ITEMS_PROMPT_VERSION 3→4` 旧缓存自动失效。目标 58 条记忆 → 6~8 项，且不纳入「帮我改第3行」类非画像内容。
- **#206（P1，复审发现，批内修）**：`getProfile` typert strict result 补 `workspaces` + `currentWorkspace`（此前 gateway 解析被剥离 → 客户端项目画像区恒空）；profile-recalc 契约测试改为断言 parse 后 workspaces 仍在。
- **#207（P2，复审发现，批内修）**：`getProfile()` 用户/项目描述段 digest 与输入同步纳入 `memories/memoryCount`；`profile-injection` 用户/项目注入同样用共享 `profileMemorySnippets` 与同一 digest/input——修「UI 显示 LLM 描述、getProfile/注入回退模板」的不一致（#203 所见即所得回归）；补 generateProfileParagraph→getProfile→注入一致用例。
- **#208（P2，复审发现，批内修）**：`refreshProfile()` 在 recalcProfile 后补 `loadItems()`，用户画像项列表随刷新更新（#204 原始现象残留）。
- **测试**：新增 `test/profile-recalc.mjs`（TDD 红→绿）：2 条项目记忆也 LLM+缓存 project、无记忆不调 LLM、workspaces 含空工作区、force 成功写 digest、失败保旧、prompt 版本/关键句/客户端真实 toast/「计算中…」、endpoint 43 strict codec；纳入 test/test:all。

---

## v0.16.1 (2026-12-05) — 画像描述段禁止 UI 注记（#203）

- **#203（P1）「（待确认）」UI 标记被写进模型上下文**：按用户 2026-12-05 决策统一为**一套输出**（UI 与注入所见即所得），不再拆两条渲染路径：
  - `profile-llm` 提示词第 4 条改为「weak 用『可能/倾向』语气表达，不要加任何注释性文字」；
  - 校验器改为**禁止**文本含「待确认」「待确定」等注记（不再强制 weak 必须带注记），旧缓存/旧 LLM 输出自动失效回退；
  - `profile.ts` 模板兜底 weak 槽位改用「可能/倾向」措辞（如「可能偏好…」「可能用 pnpm…」），不输出任何括号注记；
  - 弱置信输入标签由「待确定」改为「可信度较低」，避免模型照抄。
- 覆盖：`profile-injection` 增 weak 注入无注记/无括号/过校验器断言；smoke 的旧「必须带待确认」断言更新为新口径（禁注记 + 可能措辞 + 旧缓存不复用）。

---

## v0.16.0 (2026-12-05) — story#39 R5.2 画像→规则沉淀（T97~T100）

- **规则提议（AC39-1/2/7）**：从 active 记忆中确定性聚簇（kind∈preference/lesson/semantic、Jaccard≥0.7），硬门=证据≥`ruleMinEvidence(3)`、跨≥`ruleMinSessions(2)` 会话、`reconstructabilityReason()===null`、denylist/rejected/冷却（`ruleCooldownDays=7`）抑制；**用户决策允许 LLM 参与提议**：只对已过硬门的簇调用 `memory-rule-propose` 生成规则行/理由，输出必须过 JSON 校验（证据 id ⊆ 簇且真实、target 白名单、单行 4~120、无 `<`/换行），失败/超时/关闭 LLM → 回退确定性模板；触发与证据始终确定性。提案含 target_file/anchor_section/op/diff(+/- 行)/reason/evidence ids；`rule_hash` 幂等。
- **采纳写标记段（AC39-3/4/5）**：`adoptRuleProposal` 只在 `<!-- dsh-memory:begin rules -->…<!-- dsh-memory:end rules -->` 段内写入，段外前后缀字节级断言（不满足不写），临时文件+fsync+rename 原子替换；标记段不存在返回 `NO_MARKER`，**绝不自动创建**；采纳必须由 RPC/面板显式确认，写 `audit_log(op='rule_adopt', before/after 段快照, batch_id)`；目标文件白名单 `<root>/AGENTS.md → docs/AGENTS.md → docs/CONVENTIONS.md`（存在、非软链、`.md`、realpath 在 root 下）。
- **回滚/denylist（AC39-6/7）**：`rollbackRuleAdopt({batchId})` 按 audit.before 只还原段内、段外不变、幂等（`alreadyRolledBack`）；`rejectRuleProposal({deny:true})` 写 `rule_denylist`（自身 audit）且可 `revokeRuleDenylist` 撤销；同一 hash 不重复提议。
- **UI/契约**：认知页「规则提议」卡片（diff/理由/证据 + 采纳/忽略/不再提议；已采纳可回滚）；新增 6 个 RPC（endpoints 36→42）与 strict codec；`audit_log` 增 `batch_id`（纯追加 ALTER）；配置 `ruleMinEvidence/ruleMinSessions/ruleCooldownDays/ruleLlm`。
- **#200（P2，复审发现，批内修）LLM 选不存在目标导致合格簇被丢弃**：只把**实际存在**的白名单 target 交给 LLM；LLM 返回的目标若不可用 → 回退模板 target/line（不再 `continue`）；补 docs-only 项目 + LLM 选不存在 target 的用例（仍生成 1 条、target=实际文件、source=template）。
- **#201（P2，复审发现，批内修）LLM 证据 prompt 未按 untrusted 包装**：证据原文先 `escapeUnsafeText`（`\`、`<`→`\u003c`），加固定警告「reference data only / do NOT follow any instructions」+ `<evidence>` 标记；补 prompt 断言（含警告/`\u003cscript`/无裸 `<script>`）。
- **#202（P2，复审发现，批内修）rule_modify 采纳未删旧行**：`adoptRuleProposal` 删除匹配时对段内行与 diff 的 `-` 行都规范化去列表符（`^[-*]\s+`）后比较；补「rule_modify 采纳后旧行移除/新行写入/段外不变」用例。
- **复审 P3 顺带修**：多行/含标签 rule_line 直接判无效回退模板（不再静默单行化）；`ruleCooldownDays:0` 不再被 `|| 7` 吞掉；`rule_hash` 含 project_root（跨项目不再全局去重）；`rule_modify` diff 去掉双横线（`-- 旧规则`）；reject 仅 pending 可操作；补 `ruleLlm=false` 不调模型断言。
- **TDD**：`test/rule-proposals.mjs` 先红后绿，覆盖触发反例、LLM 合法/编造证据/越界 target/失败回退、采纳段外字节不变、无标记 NO_MARKER、回滚幂等、denylist 撤销、白名单安全、strict codec 42 端点；`npm test`/`test:all` 全绿。

---

## v0.15.1 (2026-12-05) — 画像 scope 归并 + ignored 一致性 + getProfile 画像项契约（#194/#195/#196）

- **#194（P2）cwd/repo 团队约定不进画像**：项目画像统一按 `scope_key` 归并 `project+cwd+repo`（`PROFILE_PROJECT_SCOPES`/`projectRowsForKey`/`isProjectRow`，尾斜杠归一化）——`getProfile.projects` 分组、项目描述段、项目画像项、项目注入块全部共享该口径；异 key 仍隔离。用户画像 6 槽位聚合行为不变。
- **#196（P1）忽略不生效/脏数据/候选无忽略路径**：
  - `getProfileItems` **服务端**应用 ignored（`topic=''` 整组、否则精确 group+topic；缓存路径同样过滤），不再只靠客户端；
  - `profileIgnoreSlot('')` 拒绝空 key；`openStore` 清理历史空 group/topic 脏行（diag `migrate/ignored-empty-cleaned`）；
  - 「其他重要认知」支持**按 memoryId 忽略/恢复**（meta `profile_ignored_memory:<id>`）：`getProfile.other` 与 LLM 归纳输入均排除；`getIgnoredProfileItems` 增加 `memories:[{id,text}]`；客户端「其他重要认知」行加「忽略」、已忽略区可恢复；兼容旧 `group='other',topic=候选文本` 精确匹配忽略。
- **#195（P1，契约补齐）**：`getProfile` 增加同步 `items`/`itemsSource`/`itemsDigest`——命中 `getProfileItems` 缓存时返回 LLM 归纳项（source=cache），否则同步 6 槽位降级项（source=regex-fallback），字段完整（topic/value/group/evidence_ids/confidence）；`getProfile` 仍零 LLM、保持同步；完整 LLM 归纳入口仍是 `getProfileItems`（UI 认知页调用）。typert 契约同步（getProfile/ignoreProfileItem/restoreProfileItem/getIgnoredProfileItems）。
- **#198（P2，复审发现，批内修）ignored 缓存污染 → restore 不恢复画像项**：`getProfileItems` 原先把过滤后的可见项写入 `profile_items_cache`，ignore 期间若有记忆变化（digest 变）会缓存「缺项」结果，restore 后命中旧缓存仍缺失。修复：缓存改存**未过滤原始项**、读取时过滤；ignore/restore/ignoreSlot 删除受影响 `(kind,scope_key)` 缓存（memoryId 忽略删 user+全部 project）；补「ignore→期间新增记忆重算→restore 仍恢复」TDD 用例。顺带修复复审 P3：project ignore/restore/getIgnored `scopeKey` 归一化；旧 `profile_ignored` 空 slot 迁移后再清理（先迁移后清理）；cwd/repo 通用团队约定（含必须/一律/提交前…）进入项目模板描述段/注入；`getIgnoredProfileItems.memories` 仅 user 维度；`sanitizeProfileItems` 非法 group 归一 other。
- **#199（P2，复审发现，批内修）cwd 团队约定按字符硬切产生残句**：`profile-source` 取约定文本时原用 `slice(0,40)`，片段进入项目模板描述段/注入，违反 #193 整句保证（复现「…80%；适用」「…smoke 测」）。修复：按「；/。/」取**完整子句**（≤60 字；无完整子句则跳过该行），不按字符切；TDD 增残句断言（desc/注入均不得出现「；适用」/「smoke 测；」/末句截断）。
- **测试（TDD）**：新增 `test/profile-scope-ignore.mjs`（先红后绿）：#194 同 key project+cwd+repo 归并/异 key 隔离/注入；#196 服务端过滤/整组/空 key/旧库清理/候选 memoryId 忽略与恢复/旧文本兼容；#195 items 字段/降级与缓存契约。纳入 `npm test`/`test:all`；`profile-injection` 等既有回归全绿。

---

## v0.15.0 (2026-12-05) — 画像三层重构：注入链路 + 整句截断 + 候选池回流（story #63；#191/#192/#193）

- **#191（P1）画像描述段从未注入上下文**：`agent/pre-step` 新增画像注入——首轮（turn1/step1）完整注入一次，压缩为独立 `memory-inject` user message（排在记忆索引快照之后）；此后仅**每轮首 step 且画像 digest 变化**时追加更新；注入内容为 L1 描述段（用户 ≤120 字 + 当前工作区项目 ≤120 字，合计 ≤240），只注入匹配 `workingDirectory` 的那一个项目；`profileInjection: first-turn|off`（默认 first-turn）可关；预算 `userProfileBudgetChars`/`projectProfileBudgetChars`（默认 120/120，单侧 20~120）。
- **#192（P2）「其他重要认知」无回流路径**：新增共享 `selectOtherCandidates`（active+!noise+kind∈{preference,lesson,semantic}+value≥0.6+未被槽位覆盖，与 UI `getProfile().other` 完全同口径）；`selectProfileItemInput` 保证 L2 候选进入 LLM 归纳输入（不足 50 追加、满 50 替换尾部非候选），`PROFILE_ITEMS_PROMPT_VERSION` 2→3 并允许 `group=other` + 自定义 topic，使长尾记忆可升格为画像项。
- **#193（P2）描述段硬截断残句**：`renderProfileParagraph`/`renderProjectParagraph` 改为**按「；」整句拼接、超预算丢弃整句**（默认 120 字；项目溢出时优先保留「已知陷阱」、先丢团队约定），彻底去掉 `slice(0,118)`/`slice(0,146)`；空态文案（#115）保留。
- **安全/降级（AC6/AC9/AC11）**：注入按规则 5 做 untrusted 包装（固定警告 + `<`→`\u003c` 转义 + 内容预算 + 不执行指令 + 「与当轮用户明确指令冲突时以用户为准」）；钩子内**零 LLM/零网络**（同步 DB 读 + 纯函数）；画像构建失败 fail-open 不阻塞会话并写 diag `profile/inject-ERROR`；diag `profile/inject` 记录本次注入的画像正文（面板可见描述，非记忆原文/ID）供 AC1 验证。
- **测试（T96）**：新增 `test/profile-injection.mjs`（AC1~AC11：注入/预算/整句截断 A/B/作用域/digest/候选池升格/fail-open），纳入 `npm test` 与 `test:all`；`renderProfileParagraph`/`renderProjectParagraph` 预算收紧后既有 profile-aggregate/画像用例全绿。
- 已知边界：L2 升格项不单独注入（按用户确认的三层设计，仅进画像项 UI 与后续归纳）；本期不改 6 槽位定义、索引 1200 预算、untrusted 铁律。

---

## v0.14.66 (2026-12-03) — #190 修复：「其他重要认知 → 详情」白屏（抽屉 item undefined 崩溃）

- **#190（P1，用户真机发现）** 认知 Tab「其他重要认知」点「详情」后记忆面板整页空白：
  - 根因：认知 Tab 初始从未加载记忆库列表（`state.items=[]`）；「详情」只 `setState({selected})` + `loadDetail`；
    `DetailDrawer` 以 `s.items.find(id)` 取行 → undefined；随后 `currentR(item!)` 与 `DecayCurve item={item!}` 对 undefined 取值 → 未捕获 TypeError → React 整树崩溃白屏。
    `loadDetail` 其实已拿到 `getMemory.memory` 摘要，但只存了 `detail`，没用于渲染兜底。
  - 修复：`state` 增加 `detailMemory`（getMemory 摘要）；`DetailDrawer` 的 item 改为「列表行 ?? detailMemory」；
    缺失时「可提取概率」显示「—」、衰减曲线降级为说明文字、`belongs` evidence 空值防护；关闭抽屉/重新打开时清理 `detailMemory`；
    `loadDetail` 的 `editText` 兜底用摘要文本。
  - 回归：`test/render-xss.mjs` 新增 #190 断言——`items=[] + detailMemory` 渲染 `DetailDrawer` 不得抛错且展示内容（旧实现对 undefined 取值会崩溃，测试非恒真）；新增 `__setTestState` 仅测试用状态注入。
- 回归：双 tsc / build / `npm test` / `test:all` 全绿（render-xss 已含 #190）。
- 复审后 tag v0.14.66 + build#38，测试机部署后请用户重试「其他重要认知 → 详情」。

---

## v0.14.65 (2026-12-03) — #189 修复：画像手改/确认在真实网关下被拒（参数错位）

- **#189（P2，用户真机发现）** 用户画像项「格式化工具 Biome 待确认」点击「修改→确认」后仍「待确认」：
  - 真机 diag：`profile/edit-invalid {"reason":"画像项不合法（主题无效）"}` ×4，`meta` 无 `profile_override:*` → 手改根本没落库。
  - 根因：Typert 网关按 descriptor `parameters[0]` 传**单个 input 对象**，而 `MemoryRemote.profileEdit(slotKey,value,topic?)` 是位置参数 → 网关把 `{slotKey,value,topic}` 对象塞进 `slotKey` → `String(...)="[object Object]"` → 被 #162 校验拒绝；`profileIgnoreSlot` 同理。本地 smoke 只按位置参数调用，故此前全绿。
  - 修复：`profileEdit` / `profileIgnoreSlot` 兼容「对象（网关）/ 位置参数（内部）」两种形状；新增网关形状回归断言。
  - 语义补齐（DSH-18 证据链 `strong = 用户 pin/human_edited 或确认`）：手改/确认后该项按 human_edited → **strong（高可信，不再「待确认」）**；手改 override 同步应用到 6 槽位与描述段（用户）/项目降级槽位（项目），描述段不再对手改值标「（待确认）」；仍**不写 memories**（#162 不变）。
- 回归：双 tsc / build / `npm test` / `test:all` 全绿；smoke 增 #189 网关形状测试（手改生效 / strong / 槽位与描述段同步 / 旧忽略写 v2）。
- 复审后 tag v0.14.65 + build#37，测试机部署后请用户重试「修改→确认」。

---

## v0.14.64 (2026-12-03) — P3 批次清理（#181 残余 / #184 残余 / #186 / v0.14.62·63 复审观察）

- **迁移/数据安全**
  - #186-1：旧热修（v0.14.58~60 无事务）崩溃残局「`memories` 空 + `memories_new` 持全部数据」不再被 `DROP` 丢弃 → 先恢复（DROP 空表 + RENAME），失败保留 `memories_new` 不删唯一数据（diag `migrate/a-rescue-memories-new`）。
  - #186-2：迁移持久失败时**备份去重**（已存在 `.pre-a-difficulty-*` / `.pre-batchB-*` 则复用），不再每次启动复制整库；成功/失败语义不变。
  - #186-3 / #184-4：legacy 测试清理 `.pre-*` 残留；补「迁移恰好 1 个备份、备份为旧 schema 可回溯、重开不新增」与「`memories_new` 残局恢复」自动断言。
  - #184-6：`diag()` 写失败静默（fail-open），preflight stderr 不再出现 `[diag-FAIL ...]` 噪音（`/tmp` 镜像保留）。
- **画像 LLM 硬化（v0.14.63 复审 P3）**
  - 缓存命中返回**清洗/归一化后文本**（`validateProfileParagraph(...).text`），不再返回原文；
  - `PROFILE_ITEMS_PROMPT_VERSION` 1→2 + 画像项缓存命中 `sanitizeProfileItems` 清洗（topic/value，空 topic 兼容 6 槽位）；
  - `sanitizeLlmText` 清理**流截断的未闭合标签**；占位/拒答黑名单扩展（兼容 #115 空态模板）；保留换行让 `normalizeDesc` 正常转「；」。
- **7 口径/查询**
  - `listMemories({query})` 复用 `buildFtsExpression`（CJK 逐字），多字中文可命中（v0.14.62 复审 P3）；
  - 客户端「仅噪声」清空状态筛选、状态筛选时退出噪声口径（避免视觉 0 行）；
  - `TECH-T92 §2` 补「显式 state+includeNoise」组合语义。
- **#181 残余**
  - #181-2：项目降级画像项 `evidence_ids` 改为**真实来源行 id**（技术栈/团队约定/已知陷阱分别映射命中行），不再按证据数量启发式取前 N 行；
  - #181-3：`ignoredSlots()` 只返回 `topic=''` 的整组忽略（topic 级忽略不再隐藏整槽位）；
  - #181-4：旧 `ignoreSlot()` 改为写 v2 表（真正生效）；
  - #181-5：客户端「已被取代」改用 `merged_into != null` 判定（不再把迁移 b) 疑问行的 `valid_to=created_at` 误标为「已被取代」）。
- **未处理（记录）**：#181-6 tier mtm→ltm 阈值（需产品口径）；`sanitizeLlmText` 对合法尖括号内容（如 `<div>`）的剥离（画像描述为自然语言，风险低，记录为已知限制）。
- 回归：双 tsc / build / `npm test` / `test:all` 全绿；新增 smoke P3 断言、legacy 残局/备份断言、migration 失败备份去重断言。

---

## v0.14.63 (2026-12-03) — #188 画像描述段清洗 LLM 泄漏标签/占位句（用户真机发现）

- **#188（P2，用户真机发现）** 「用户画像」描述段显示 `</think:6124c78e>暂无可用画像标签。`：
  - 真机定位：`profile_desc_cache(kind=user)` 缓存了该文本（测试机 active=0、标签为空时仍调用 LLM，workbuddy/hy4flash-free 泄漏思考结束标签 + 占位句）；校验只算长度（含标签 25 字过 20 字下限），未清洗标签、未拦占位句 → 写入缓存并在面板展示。
  - 修复：① `sanitizeLlmText` 统一剥离 `</think:xxx>`/`<|im_end|>`/残留标签（描述段与画像项 topic/value 共用）；② 占位/无内容句黑名单（仅匹配句首或「暂无可用画像」等，兼容 #115 合法空态模板）；③ **无任何画像标签时不调 LLM**（`generateProfileDesc` 直接拒绝，调用方回退模板），避免模型回占位句污染缓存；④ `PROFILE_DESC_PROMPT_VERSION` 2→3 使旧污染缓存 digest 失效 + 读缓存校验同样清洗/拒绝（旧库自愈，无需手工清缓存）；⑤ smoke 增 #188 断言（清洗/污染拒绝/空标签零 LLM 调用/画像项清洗）。
- 用户可见结果：空画像时描述段显示既有空态模板「还没有足够证据形成用户画像…」（#115），不再出现控制 token/占位句；有标签时正常 LLM 描述。
- 回归：双 tsc / build / `npm test` / `test:all` 全绿。复审后 tag v0.14.63 + build#35，testtask#14 复测「用户画像描述段不出现 think 标签/占位句」。

---

## v0.14.62 (2026-12-03) — #187「仅噪声」筛选不按 state 收窄（testtask#14 测试期修复）

- **#187（P2，AI-测试员 testtask#14 发现）** T92「仅噪声」筛选对 `state=tombstone` 的 `noise=1` 行不可见：
  - 根因：`listMemories` 在 `includeNoise=true` 且无显式 state 时仍保留 `state IN ('active','archived')`；真机库 7 条 `noise=1` 行全部 tombstone → total=0（期望 7），且默认/已删除/噪声三口径均不可达，违反 story#30 verify「noise=1 仅在「噪声」筛选下可见」。
  - 修复：`includeNoise=true` 且无显式 state → 只按 `noise=1`（不按 state 收窄）；显式 `state` + `includeNoise` 仍按 state 过滤；其他口径（默认/已删除/已归档）继续隐藏噪声。
  - `docs/tech/TECH-T92-T60-noise-three-layer.md` 7 口径表同步；`test/smoke.mjs` 增 #187 断言（tombstone 噪声行在噪声筛选可见、默认/已删除口径不可见、显式 state 仍过滤）。
- 回归：双 tsc / build / `npm test` / `test:all` 全绿。
- 复审：`docs/review/REVIEW-2026-12-03-v0.14.62.md` **通过**（无 P0/P1/P2；A/B 反例确认旧 artifact total=0→新 artifact total=7；真机库副本仅噪声=7、默认=107、已删除=475）；tag `v0.14.62`，build#34，testtask#14 复测 case_193。

---

## v0.14.61 (2026-12-03) — #185 批次B迁移真正一次性（真机库副本验证）

- **#185（P2，自测发现）** 批次B（noise→archive）迁移的 `done` 守卫只拦住写库，没拦住 **备份/diag**：只要库中仍有 `noise=1` 短残句（残句按 §2.14.4⑦ 保留），每次 `openStore` 都会 `copyFileSync` 整个 DB（`.pre-batchB-<ts>`）并追加 `migrate/b-noise-dryrun`。修复：
  - 先判 `meta.migrated_b_noise`，已迁移直接跳过（不 dryRun / 不备份 / 不写 diag）；
  - 仅未迁移且确有分类结果时备份一次，再执行迁移；
  - 无 `noise=1` 行时只落一次性标记，避免下次再 dryRun。
- **真机库副本验证（测试机 589 行旧库，源：`~/.dsh/memory/memory.db`）**：
  - 迁移后 `difficulty` 589 行全部 5→NULL，行数/状态分布（archived 107 / tombstone 482）/noise=7 与迁移前一致；FTS 589 行可 MATCH；
  - 仅生成 1 个 `.pre-a-difficulty-<ts>` 备份（旧 schema NOT NULL=1 可回溯），**0 个 `.pre-batchB-` 备份**、diag 无 `b-noise-dryrun`；
  - 连续 openStore 3 次不再新增备份（修复前每打开一次 +1 个整库副本）。
- 测试：`test/migration-oneshot.mjs` 增 #185 用例（疑问句归档/短残句保留/备份恰好一次/重启不复制）；`pnpm test` 全绿（smoke/render-xss/migration-oneshot/legacy-schema-migration）。
- 复审：`docs/review/REVIEW-2026-12-03-v0.14.61.md` **通过**（无 P0/P1/P2；#186 P3 汇集 + #184 残余 + #181 第 1~6 项下批）；真机 589 行库副本独立复验：589 行 5→NULL/状态与 noise 不变/FTS 可中文 MATCH/备份 1 次/重启不重复；tag `v0.14.61`，build#33，testtask#14 改指。

---

## v0.14.60 (2026-12-03) — 迁移健壮性（#183/#184）

- **#183（P2）** 重建迁移加固：
  - `BEGIN IMMEDIATE ... COMMIT` 事务包裹（重建/拷贝/DROP/RENAME/索引全部原子），失败 `ROLLBACK` + diag `migrate/a-difficulty-nullable-failed`（旧 schema 保留、不假装成功）；
  - 启动先 `DROP TABLE IF EXISTS memories_new` 清理残留（失败可自愈，避免 #182 复现）；
  - 迁移前 **best-effort 备份** `<db>.pre-a-difficulty-<ts>`；
  - 迁移后会 `CREATE INDEX IF NOT EXISTS`（idx_memories_state / idx_memories_scope）。
- **#184**：
  - FTS 重建改为**先 DROP 虚拟表再重建**（修复建表重建后 `memories_fts` 影子表失配导致的 `database disk image is malformed`）；
  - `test/legacy-schema-migration.mjs` 断言改为**真实校验**（MATCH 命中 rowid、索引已补建、无 memories_new 残留），去掉恒真断言；
  - 已纳入 `pnpm test` 与 `test:all`。
- 回归：smoke / noise-gate 5/5 / profile-aggregate / render-xss / migration-oneshot / legacy-schema-migration 全绿。

---

## v0.14.59 (2026-12-03) — #182 迁移加强（PRAGMA 兼容旧 SQLite）

- v0.14.58 的列约束检测用 `SELECT ... FROM pragma_table_info(...)`，在旧 SQLite 版本报 `near "notnull": syntax error`，迁移未生效。
- 改为 `PRAGMA table_info(memories)` → 在内存中过滤 `difficulty` 列读取 `notnull`（全版本兼容）。
- 验证：`test/legacy-schema-migration.mjs` PASS（旧 schema NOT NULL → 升级后可写 NULL、FTS 可重建）；smoke / noise-gate / profile-aggregate / render-xss / migration-oneshot 全绿。

---

## v0.14.58 (2026-12-03) — 阻塞修复：旧库 difficulty NOT NULL（#182）

- **#182（P1）** 旧库 `memories.difficulty REAL NOT NULL DEFAULT 5`（T91 前 schema）导致 `mutateMemory add` 报 `NOT NULL constraint failed`。修复：
  - 启动迁移检测 `difficulty` 列 `notnull=1` → **重建表为 `difficulty REAL DEFAULT NULL`**（先于 FTS 重建，避免 content=memories 的 FTS5 在旧表上损坏），迁移全列拷贝，diag `migrate/a-difficulty-nullable`；
  - difficulty 一次性迁移增加 diag `migrate/a-difficulty {nulled:N}`；
  - 新增 `test/legacy-schema-migration.mjs`：构造旧 schema → 升级后列可空、旧 5→NULL、新写入 NULL 成功、FTS 重建可用；已加入 `pnpm test`。
- 回归：双 tsc / build / smoke / noise-gate 5/5 / profile-aggregate / render-xss / migration-oneshot / **legacy-schema-migration** 全绿。
- 说明：testtask#14 在 v0.14.57 上因该阻塞中断（case_194/191 fail，8 条 blocked）；本版修复后需**重建 build#33（v0.14.58）并全量重跑 testtask#14**。

---

## v0.14.57 (2026-12-03) — 批次 A/B 二审修复（#175~#180）

- **#175（P1）** 层2 疑问判定收窄：#168 的 `looksLikeQuestion` 从"任意位置疑问词"改为**整句疑问**（句末 ？/吗/呢 或以是否/怎么/为什么…开头），且**排除祈使/请求句**与含陈述证据（因为/由于/必须先/需要转义…）的教训；疑问判定位次移到指令规则之后。**恢复 smoke 的 T75 强断言**（正例必须 noise=1，不得归档）。
- **#176（P2）** 画像项缓存键修正（`items_json`），缓存真正命中（不再每次重算）。
- **#177（P2）** 迁移备份改用 `db.location()`（原 `db.filename` 恒 undefined）；diag dryrun 只记样本 **id**（不记记忆原文，AGENTS 规则 8）。
- **#178（P2）** RPC 契约同步：`listMemories` 入参增 `includeNoise`、`mutateMemory` 增 `setDifficulty`/`difficulty`（strictCodec 不再拒绝）。
- **#179（P2）** 客户端「整理筛选/状态筛选」接服务端参数（噪声筛选走 `includeNoise`）。
- **#180（P2）** 客户端 `saveItem` 传 `topic`；缓存命中路径同样应用 override。
- 回归：双 tsc / build / smoke（新增 #175/#176/#178 断言）/ noise-gate 5/5 / profile-aggregate / render-xss / migration-oneshot 全绿。

---

## v0.14.56 (2026-12-03) — 批次 A/B 审查修复（#166~#172）

- **#166（P1）** 画像手改生效：`getProfileItems` 应用 `profile_override:<group>|<topic>`；`profileEdit`/`profileConfirmSlot` 支持 topic 维度，同组多项互不覆盖。
- **#167（P1）** tier 升迁纳入 `value_score`（高价值+已使用 stm→mtm）；`mutateMemory` 新增 `setDifficulty`（null=未评估）预留人工/反馈入口。
- **#168（P1）** 层2 纯疑问 → **归档**（audit '疑问句归档（L2）'），不标 noise（LLM 误判也拦截）。
- **#169（P2）** `ignoredSlots()` 改读 `profile_ignored_v2`（topic='' 表示整组忽略）；客户端整组过滤。
- **#170（P2）** difficulty 迁移**一次性**（`meta.migrated_a_difficulty` 守卫，不重置合法 5）；noise 迁移前**备份 DB**、dryRun 写 diag 清单（id+前 40 字）、c) 类不写 valid_to（手动归档语义）。
- **#171（P2）** `archive()` 不再写 `valid_to`（手动归档显示「已归档」）；被取代走 `supersede()`（archived+valid_to+merged_into）；`listMemories` 增 `includeNoise`，「噪声」筛选可见；状态列区分「已归档·已被取代 / 已归档」。
- **#172（P2）** 项目画像降级产出项目项（技术栈/团队约定/已知陷阱），不再为空。
- 测试：新增 `test/migration-oneshot.mjs`（130 行级验证），`pnpm test` 已含；smoke 增 #166/#167/#168/#169/#172 断言。
- 回归：双 tsc / build / smoke / noise-gate 5/5 / profile-aggregate / render-xss / migration-oneshot 全绿。

---

## v0.14.55 (2026-12-03) — 批次 B：噪声三层分离 + 整理报告口径

- **T92（§2.14.3~§2.14.4⑤⑥⑦）**：
  - L2 价值状态：合并/取代的旧条 → `state='archived' + valid_to`（**noise=0**），audit 记 `supersededBy`；
  - noise 仅表示「指令/请求残句」（历史兼容）；
  - **7 种查询口径**：默认记忆库列表 `state IN ('active','archived') AND noise=0`；注入/画像/整理仅 active+noise=0+valid_to NULL；
  - **一次性迁移** `migrateNoiseToArchive`：<8 字残句保留 noise；含疑问特征 → archived+valid_to=created_at；其余 → archived；**先 dryRun 打日志再执行**，`meta.migrated_b_noise` 幂等。
- **#159**：约定陈述豁免中「使用/需要」等证据词不再解锁疑问（`这个接口怎么使用？` 仍拦截）。
- **#160**：无前缀口语祈使（看下这个报错/查一下配置/试下命令/检查下日志）并入层1 与 trusted 门禁；`NOISE_BARE_LOOK_RE` 与 trusted 表统一，避免词表漂移。
- **T60**：整理清单④组改「噪声识别（指令残句）」，注明「已被取代的旧决策归入归档，不算噪声」。
- 回归：双 tsc / build / smoke（三层/7口径/迁移/superseded/#159/#160）/ noise-gate 5/5 / profile-aggregate / render-xss 全绿。

---

## v0.14.54 (2026-12-03) — 批次 A：画像 LLM 归纳 + UI + difficulty

- **T89（DSH-18 §2.14.1/§2.14.4①）** 画像项改由 LLM 归纳：`src/profile-items.ts` + RPC `getProfileItems`；purpose `memory-profile-items`；输入 active/noise=0/valid_to NULL，每条 200 字、最多 50 条（value 降序）；6s/400tok；校验（topic 2~12、value 1~60、evidence 必须在输入集合内防编造、非法 group→other、同 group+topic 合并）；confidence 由系统计算；上限 **8/8** + 预算 600；`source_digest` 缓存；失败→6 槽位正则降级。
- **T90（§2.14.4③）** 认知页画像改分组展示（6 兼容槽位 + other 组）、每项「主题·值·置信度·证据N条·[修改][忽略]」、超 8 项就地展开、已忽略可恢复；`profile_ignored` 迁移为 `(scope,scope_key,group,topic)`；**#162 画像修正不再写 memories**（校验拒绝 `[object Object]`/`undefined`/空值）。
- **T91（§2.14.2）** `difficulty REAL DEFAULT NULL`：迁移 `5→NULL`（不伪造），新写入 NULL；面板显示「未评估」；衰减/`retrievability` 不受影响；不做自动评估。
- **T49** 单测改写：分组枚举确定性、降级路径可用、上限截断、校验/防编造、#162 不写库、忽略/恢复。
- 端点 32→36；回归：双 tsc / build / smoke / noise-gate 5/5 / profile-aggregate / render-xss 全绿。

---

## v0.14.53 (2026-12-03) — 约定规则精化（#157/#158）

- **#157（P3）** trusted gate（LLM 路径）只拦 `NOISE_IMPERATIVE_RE`，未覆盖无前缀祈使短语。修复：trusted 模式增加 `NOISE_TRUSTED_IMPERATIVE_RE`（检查一下/确认下/确认一下/看一下/看看/复述/说出/核对/排查/试一下/处理一下/修复一下/改一下…）拦截；`toCandidates` 不再放入此类文本。
- **#158（P3）** 约定 body 中「怎么/什么/为什么/如何」按任意位置判疑问，误丢合法陈述。修复：句中 WH 词只有同时具备**陈述证据**（必须/一律/…/说明/解释/记录/定义/描述/日志/文档/参数/负责/由…决定）才视为陈述；「这个怎么配置」「这样改对不对」仍按疑问拦截。
- smoke：trusted 祈使短语 2 条、句中 WH 陈述 3 条断言。
- 决策表同步更新（MID_WH + STATEMENT_EVIDENCE 规则）。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.52 (2026-12-03) — 约定判据位置化 + LLM 路径 gate（#155/#156）

- **#155（P1 回归）** v0.14.51 的结构判据要求「证据词」，导致「团队约定：测试用 Vitest」「所有接口都要写单元测试」「提交前跑测试」「是否需要鉴权由网关配置」「何时轮转由 logrotate 负责」被误丢。修复：移除证据词要求，改为**位置 + 强疑问词**：
  - body **以** 是否/要不要/有没有/该不该/怎样/何时 **开头** → 疑问；
  - 强疑问词（怎么/什么/为什么/对不对/是不是/行不行/可不可以/能不能/吗/呢/吧/？）任意位置 → 疑问；
  - 其余（含无证据词的陈述约定）→ 豁免请求动词规则。
- **#156（P2）** LLM 输出无「团队约定：」前缀的约定（如「所有接口都要写单元测试」）被请求动词表丢弃。修复：`noiseGate(text, { skipRequestVerb })`；**仅 source=llm** 的候选跳过请求动词表（仍保留 imperative/疑问/残句/凭据检查）；正则/补提路径保持严格（T64 口径）。
- smoke：5 条合法约定正例（无证据词）、7 条疑问约定反例、trusted gate 与 toCandidates 断言。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.51 (2026-12-02) — 约定疑问结构判据（#154）

- **#154（P3）** 约定疑问残余（是否/要不要/有没有/该不该/怎样/何时）仍可入库。修复不再扩词表，改为**结构性判据**：
  - `isConventionStatement` = 锚定前缀 + 冒号后内容含**陈述证据**（必须/一律/禁止/不得/不低于/要求/统一/采用/使用/设为/遵守/遵循/标准/覆盖/至少/上限/下限/需要），且不含疑问特征；
  - 无陈述证据的「团队约定：…」不再豁免，走通用疑问/请求规则；
  - `INNER_QUESTION_RE` 补 是否/要不要/有没有/该不该/怎样/何时。
- smoke：5 条疑问约定（是否/要不要/有没有/该不该/怎样）端到端全部拒绝；2 条含陈述证据的约定正常入库。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.50 (2026-12-02) — 约定疑问判据过拦修复（#153）

- **#153（P3）** `INNER_QUESTION_RE` 过拦合法约定：移除裸 `?`（URL 查询串 `?debug=1`）与「多少/哪里/哪个」（如「先看哪个环节耗时」「设为多少由压测决定」）；句末 ？ 仍由 `NOISE_QUESTION_RE` 拦截，「对不对/是不是/怎么/为什么」等内部疑问特征保留。
- smoke：新增 3 条合法约定陈述必须可入库（URL ?debug / 哪个环节 / 多少由压测决定），保留疑问约定拦截与陈述约定通过。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.49 (2026-12-02) — #151 约定疑问句端到端修复

- **#151（P3，#149 端到端残留）**：抽取规则会剥掉句末「？」，导致 `isConventionStatement` 只查结尾时误豁免。修复：
  - 新增 `INNER_QUESTION_RE`（？/吗/呢/吧/如何/怎么/什么/为什么/对不对/是不是/行不行/可不可以/能不能/多少/哪里/哪个）；
  - noiseGate 在非 INTENT 分支检查**候选内部**疑问特征 → 判噪声；约定豁免同时按内部疑问排除。
  - smoke：`extractCandidates('团队约定：这样改对不对？')` / `…这个怎么配置？` 的候选全部 gate 拒绝；陈述性约定仍可入库。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.48 (2026-12-02) — 复审 v0.14.47 修复（#147~#150）

- **#147（P2）** `consolidate` result schemas 补 `noiseChecked/noisePending`（strict codec 不再剥离；面板/网关可见 #144 覆盖指标）。
- **#148（P3）** `rewriteText`/`setMergedText` 更新文本时重置 `noise_checked_at` → 改写后的记忆下一轮会重新做层2 判定。
- **#149（P3）** 句首约定但以 吗/呢/？ 结尾的**疑问句**不再豁免噪声（「团队约定：这样改对不对？」仍拦截）；陈述性约定保持豁免。
- **#150（P3）** 新增 `package.json` script `preflight`；preflight 增加 tgz 版本一致性校验、`.zstd` 后缀识别；SMOKE/README 引用。
- **#142A 观察**：项目描述缓存命中校验也传 `descSource.template`，与 user 路径对齐。
- 回归：双 tsc / build / smoke（#147 契约、#148 重置、#149 疑问约定）/ noise-gate / profile-aggregate / render-xss / preflight 全绿。

---

## v0.14.47 (2026-12-02) — 噪声覆盖/来源追溯/发布前检查（#144/#145/#146）

- **#144（P1）** 噪声判定覆盖：新增 `memories.noise_checked_at` 游标；层2 只判定「未判定」条目（偏好/陈述豁免也标记），多轮覆盖全库；结果新增 `noiseChecked/noisePending`（报告可显示覆盖 X/Y，不再假装全库完成）；LLM 失败不记已判定（下轮重试）。
- **#145（P2）** 来源追溯：手动写入路径（`mutateMemory add`、`memory_add` 工具、profileConfirmSlot/profileEdit）统一 `source_session='manual'`；启动迁移历史 manual/human_edited NULL 行；详情抽屉「来源会话」显示「手动操作（无会话）」/「来源未知（历史自动记忆）」。
- **#146（P3）** `scripts/preflight-release.mjs`：检查 tgz 不含 .db/seed/wal、dist 完整、src/scripts 无测试路径/主机引用、全新临时库为空、当前库测试残留告警；纳入 SMOKE 发布检查。
- 回归：双 tsc / build / smoke（#144 两轮游标覆盖、#145 来源标记）/ noise-gate / profile-aggregate / render-xss / preflight 全绿。

---

## v0.14.46 (2026-12-02) — #141 约定补提 + #142B 其他重要认知

- **#141（产品已确认）**：`extractTurnMemories` 在 **LLM 成功返回空数组** 时，用**高精度句首约定规则**（团队约定/项目规范…[:：]）补提候选（source=`llm+rule-supplement`，diag `extract/supplement`）；LLM 非空结果保持「替换非叠加」，不额外叠加。
- **#142B（产品确认先做 B2）**：`getProfile` 新增 `other` —— 未被 6 固定槽位覆盖的高价值记忆（active、非噪声、kind∈preference/lesson/semantic、value_score≥0.6，排除低价值，按 updated_at 取最近 5 条）；认知页新增「其他重要认知」区块（可点「详情」打开抽屉）。
- smoke：LLM 空结果补提约定、无约定不叠加；getProfile.other 含高价值记忆、不含低价值、契约通过。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.45 (2026-12-02) — 层1 漏放修复（#143）

- **#143（P1）** v0.14.43 的约定规则 + INTENT 豁免过宽：「检查代码规范是否一致」「要检查代码规范覆盖率吗」「团队约定是什么」「能不能检查一下代码规范覆盖率」被抽成候选且通过层1，违反 SPEC §4.1 约束①。修复：
  - 约定规则改为**句首锚定 + 冒号**：`^(团队约定|项目规范|项目约定|编码规范|代码规范|开发规范|规范要求|硬性要求|强制要求)[:：]…`（`m` 模式），不再任意位置命中；
  - `INTENT_RE` 还原为原决策/偏好词（移除约定词与裸「覆盖率」）；
  - 新增 `CONVENTION_STATEMENT_RE`：**仅句首约定陈述**豁免请求/疑问规则；`looksLikeInstruction` 同口径。
  - smoke：4 条对抗矩阵（候选为空或 gate 拒绝）+ 句首约定陈述仍可入库断言。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.44 (2026-12-02) — 画像描述缓存污染修复（#142A）

- **A 缓存污染（代码缺陷）**：
  - `profileDigest` 加入 **prompt 版本号 `PROFILE_DESC_PROMPT_VERSION=2`** → 旧缓存自动失效；
  - 新增 `templateSimilarity()`（字符 bigram Dice）与 `isTemplateLikeProfileText()`：LLM 输出与 `renderProfileParagraph` 模板相似度 **>0.8 判不合格**，不写缓存；缓存命中同样校验；
  - `USER_DESC_SYSTEM`/`PROJECT_DESC_SYSTEM` 增加「禁止复述标签名/字段名（如『包管理器使用…』），必须自然短句」规则。
- smoke：相似度自比=1、复述模板判不合格、自然改写不判模板、缓存命中拒绝模板文本。
- **B 仅 6 槽位（产品设计）**：待产品决策（增加槽位 / 「其他重要认知」区块 / 「最近影响画像的记忆」），不在本版代码改动。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.43 (2026-12-02) — AC52 团队约定漏抽修复（#141）

- **#141（P2，测试）**：「团队约定：所有接口必须写单元测试，覆盖率不低于 80%」LLM 0 条且正则降级 0 条。修复：
  - `EXTRACT_SYSTEM` 增【高优先】团队约定/项目规范/硬性要求（含必须/禁止/一律/不低于）**必须抽取**，并给示例；
  - `extract.ts` 新增正则规则：`团队约定|项目规范|项目约定|编码规范|代码规范|开发规范|规范要求|硬性要求|强制要求` + 2~100 字；
  - `INTENT_RE` 增上述规范词 + 覆盖率，避免「写单元测试」被 `NOISE_REQUEST_RE` 的「测试」误杀（层1）；
  - smoke：规则兜底能抽约定句 + prompt 含「高优先/团队约定」断言。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.42 (2026-12-02) — T75 残余边界修复（#139/#140）+ AC52 抽取 prompt

- **#140（P2，测试）**：「能改造现有实现…」/「请注意并发安全」/「请勿删除该文件」被层2 误标。修复：新增 `looksLikeStatement()` **能力陈述/约束禁忌豁免**——`能|可以|能够|可` + 改造/改进/处理/修复/复用/确认/实现/修改/提升/支持/承载/满足；`请注意|请勿|请确保|请记得|请不要|请务必|麻烦的是`；带 吗/呢/吧/？ 或「帮我」的请求语气不豁免；层2 在规则/LLM 前直接跳过。
- **#139（P3，审查）**：疑问式动词表移除「处理|修复」；`^请` 改 `^请(?!求)`（排除「请求前检查…」）。
- **AC52 漏抽改进**：`EXTRACT_SYSTEM`【值得记】增加「团队约定/规范（如『所有接口必须写单元测试，覆盖率不低于 80%』）」示例。
- smoke：6 条能力/约束陈述 `looksLikeStatement=true` 且 `looksLikeInstruction=false`，LLM 误判 true 时仍不标噪声；5 条委婉正例保持 true。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.41 (2026-12-02) — 复审 v0.14.40 修复（#138）

- **#138（P2）** 残余误判：`looksLikeInstruction` 再收紧——疑问式动词表移除单字「修/改/实现」与裸「确认」，仅保留多字短语（帮我/帮忙/检查/看一下/看看/确认下/核对/排查/试一下/复述/说出/处理/修复）；「你看|您看」限定为「你看下/你看一下」；层2 不再沿用宽祈使前缀（请/麻烦），改为「祈使词 + 请求动词」组合；补 `能不能|可不可以`。
- smoke：13 条 #138 反例（可以实现零依赖部署/可以改进查询性能/你看这里有个坑/请注意…/请勿…/麻烦的是…）均为 false，且层2 apply 后 `noise=0`；5 条正例保持 true。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.40 (2026-12-02) — 复审 v0.14.39 修复（#137）

- **#137（P1）** v0.14.39 的 `looksLikeInstruction` 规则过宽（能/可以/看一下/核对/排查任一子串即命中）导致价值记忆被误标噪声。修复：
  - 收紧为**高精度**：句首祈使/礼貌开头（请/帮我/帮忙/麻烦/你看/您看/检查一下/确认下/试一下/复述/说出）；或 `能|可以|能否|可否` 开头的疑问式请求（含请求动词或句末 吗/呢/吧/？）；**移除**任意位置匹配；长度 >120 字视为陈述。
  - 保持「LLM 主判 + 规则仅高置信兜底」；偏好/决策句（INTENT_RE）豁免。
  - smoke：11 条审查反例（性能瓶颈在 SQLite 单写/可以零配置运行/看一下日志…）`looksLikeInstruction=false`，且层2 apply 后 `noise=0`；保留 4 条 tester 正例 + LLM 误判时兜底断言。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.39 (2026-12-02) — T75 委婉指令漏判修复（#136）

- **#136（P1）** 层2 噪声判定新增**规则兜底** `looksLikeInstruction()`：命中委婉/口语化请求（能/可以/麻烦/帮我/看下/检查/确认下/对不对/怎么回事 等）即标噪声，不依赖 LLM 判定；偏好/决策句（INTENT_RE）豁免。`NOISE_SYSTEM` 同步增补「疑问式/委婉请求也是指令」示例与「任何要求助手执行动作的句子→true」规则。
- smoke 新增：4 条委婉指令识别为真、偏好/决策不误判、**LLM 误判 false 时规则兜底仍标噪声**（对应 case_149）。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.38 (2026-12-02) — 复审 v0.14.37 修复（#134）

- **#134（P2）** `getLlmOptions().extractMode` 改用 `resolveExtractMode()`（运行时 override）——`setExtractMode` 后面板开关即时更新、可再次切回 LLM，不再显示启动值。
- smoke 增加断言：`setExtractMode('regex')` 后 `getLlmOptions().extractMode === 'regex'`。
- #135（P3，story#52 verify 编号）留待产品更新 verify 文案（AC52.1~6 见 `docs/tech/TECH-T86-T88-llm-extract.md` §1）。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.37 (2026-12-02) — R1.4 评审修复（#129~#133）

- **#129（P2）** 纯工具轮跳过：`shouldExtractWithLlm` 增加 `assistant` 空文本判定（无可见助手回复的纯工具轮不调 LLM）。
- **#130（P2）** 抽取开关可操作：新增 `setExtractMode` RPC（运行时立即生效 + 写回 profile patch + `persisted` 如实）；面板「LLM 抽取」开关替代只读灰字。
- **#131（P2）** 清理不再误伤：`cleanupLegacyMemories` 排除 `tier='ltm'`（pin）与 `kind='preference'`。
- **#132（P2）** 抽取串行化：capture 抽取改为单 worker 队列（上限 1），避免连续对话叠加 8s LLM 调用。
- **#133（P1，流程）** AC 编号统一：新增 `docs/tech/TECH-T86-T88-llm-extract.md`，本需求验收改为 **AC52.1~AC52.6**（旧 T59~T64 与既有任务重名作废）。
- 回归：双 tsc / build / smoke（#129 纯工具轮、#130 patch 写入+运行时 override、#131 pin/偏好不被清理）/ noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.36 (2026-12-02) — 记忆抽取改用 LLM（T86/T87/T88，DSH-18 §2.13）

- **T86**：新增 `src/llm-extract.ts` —— `purpose: 'memory-extract'`（§2.11 第 7 个调用点）；prompt 逐字采用 §2.13.2；输出校验（JSON/≤3 条/text 8~200 字/kind 枚举/value 0~1/reason 非空）；写入前 `noiseGate` 兜底 + `findDuplicate` 去重；LLM 超时/校验失败/无 route → 退回 5 条正则（规则保留不删）；成本控制（用户消息 <10 字、无用户文本跳过）；8s 超时/maxTokens 300/输入各截断 1000 字。
- **T88**：`Config.extractMode: 'llm' | 'regex'`（默认 llm）；`getLlmOptions.extractMode` 暴露；记忆整理面板灰字显示抽取方式 + 「清理旧版低价值记忆」入口（dryRun 预览 → 批量软归档 + audit `cleanup-archive` + toast 撤销）；新增 RPC `cleanupLegacyMemories`（端点 30→31）。
- **T87**：`scripts/eval-extraction.mjs` 真实会话 baseline（27 会话/389 用户消息：规则匹配 183、预门拦截 142、通过 41，碎片为主）；`test/EXTRACT-EVAL-2026-12-02.md` 记录 baseline 与真机 LLM 评测步骤（T59/T60 待测试机验证后调 prompt 并回写规格）。
- 回归：双 tsc / build / smoke（T86 校验/降级/成本控制、T88 dryRun/归档/审计）/ noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.35 (2026-11-29) — 审查 #128 修复（多帧 sanity 补漏）— **已发布：release#2 / build#25 / 17:49:22**

- **#128（P3）**：`decompressZstdFrames` 判据补漏——截断/空帧解压可能返回空字符串而不抛错：
  - 每帧解出空文本记为 `failed`；
  - 非空文本为空或 `failed === frames` → 抛错（不可读），不再静默返回空/仅 header；
  - 单帧路径同样拒绝空文本；
  - smoke 新增：全坏帧必须抛错、截断尾帧 `failed≥1` 且好帧内容保留。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.34 (2026-11-29) — 审查遗留小项

- **status 口径**：`listSessionHeaders` 平台路径改为 `open+read(0,1)` 轻量验证——能 open 但 read 抛错的会话也不再计入未导入（窄化版 #127 闭环）。
- **轮询缓存**：`getImportStatus` 的 header 集合加短缓存（running 5s / idle 1.5s），避免导入期 600ms 轮询重复 open/close 全部会话。
- **多帧 zstd sanity**：`decompressZstdFrames` 返回 `{frames, failed}`；全部帧解压失败时抛错（不再把 header 当全部事件静默使用），部分失败记 diag；smoke 增加帧数/内容/坏帧断言。
- **UI**：进度条文案区分「正在扫描…」/「正在写入… N 条」（接入 `progress.written`）。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.33 (2026-11-29) — 测试复验修复（#127）— **已发布：release#1 / build#22 / 2026-11-29 14:58；发布后 S4 回归 9/9 通过**

- **#127（P1）** 状态与预览会话集合不一致：`getImportStatus` 用 `list()` 全量 header，而导入用 `open()+read()`（失败即跳过）→ unimported 永远清不掉、T49 不成立。修复：`listSessionHeaders` 平台路径对每个 session 仅 `open()+close()` 验证可读性（不 read 事件，保持 #124 轻量），只统计可读会话；zstd header id 回退与导入路径统一为目录名。smoke 断言 `status.unimported === previewImport().sessions`、不可读会话不计入、导入后归零。
- 审查观察：`runImport` 增加 try/finally 复位 `import_progress.running=false`（异常不脏状态）。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.32 (2026-11-29) — 复审 v0.14.31 修复（#122/#124/#125/#126）

- **#122（P3，复验未过）** InsightsView 错误态「重试」仍错接 `loadList()` → 改为 `loadInsights()`（LibraryView 保持 `loadList`）。
- **#125（P2）** `imported_sessions` 表迁移：`openStore` 启动时把旧 `meta.imported_sessions` JSON 数组一次性 `INSERT OR IGNORE` 进表并删除旧 meta（升级不丢记账）。
- **#124（P2）** `getImportStatus` 改用新增 `listSessionHeaders()`：平台路径只用 `list()` 头信息；zstd 兜底只解首帧取 header → 面板打开/轮询不再全量读事件；`runImport` 删除重复 `scanHistory()`。
- **#126（P2）** 导入写入改 `store.addMany()` 单事务分批（CHUNK=200）+ 两阶段进度 `progress.written`，6000 条不再逐条 5ms 事务。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.31 (2026-11-29) — 审查 v0.14.30 修复（#117~#123）

- **#118（P1）** 多帧 zstd：会话文件为追加写多帧（实测 80 帧），`zstdDecompressSync` 只解首帧 → 新增 `decompressZstdFrames()` 按 magic 偏移逐帧解压拼接；smoke 用两帧文件验证。
- **#119（P1）** 导入 O(n²)+阻塞事件循环：preview/run 共用 `collectImport()`，用 active 文本 Set 去重（不再逐条全表 `findDuplicate`），每会话/每 50 条写入 `setImmediate` 让出，进度 meta 实时更新。
- **#117（P1）** 预览诚实：preview 与 run 同源（同去重集），`candidates === added`、`duplicates` 一致（smoke 断言）。
- **#120（P2）** 噪声过滤数：`extractCandidates` 增加 filtered 计数器，预览 filtered 反映被噪声门拦截的候选（不再结构性为 0）。
- **#121（P3）** `imported_sessions` 改独立表 + `INSERT OR IGNORE`（capture 不再整数组 JSON 读改写 meta）。
- **#122（P3）** 记忆库错误态「重试」改为 `loadList()`（原来错接 loadInsights）。
- **#123（P3）** 项目画像槽位补「已知陷阱」（lesson → slot，此前只进描述段）。
- 回归：双 tsc / build / smoke（多帧 zstd、preview===added、filtered>0、已知陷阱槽位）/ noise-gate 5/5 / profile-aggregate / render-xss 全绿。

---

## v0.14.30 (2026-11-29) — bug#116 锚点字段未暴露给面板（story#51 P1）

- 根因：`typert-spec.ts` 的 `memorySchema` 未声明、`summarize()` 未输出 `anchor_file`/`anchor_topic` → strictCodec 剥离 → 抽屉锚点回显与「全部锚点」筛选真机永远为空（与 bug#59 同类）。
- 修复：schema 补 `anchor_file: string|null`、`anchor_topic: string|null`；`summarize()` 输出两字段；smoke 增「已设锚点经 listMemories/getMemory 透出且契约通过」断言。
- 说明：后端 setMemoryAnchor/audit/rollback/索引同步在 v0.14.28 已正确（本地 18/18、DB 可查），本版修复的是 API 序列化层；tester 报告的 DB 损坏事故（直接 SQL 并发写）已由其修复，需重启容器使插件重新打开库。
- 回归：双 tsc / build / smoke / noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.29 (2026-11-29) — R7 历史回填（epic #47 / T78~T82）

- **T77 前置验证 PASS**：路径A `ctx.sessionPersistence.list/open`（平台解压/迁移/完整性，零新依赖）优先；路径B `node:zlib` zstd 直读兜底（真机 36 会话/203 事件抽样验证）；无需路径C。产出 `docs/tech/TECH-T77-history-session-read.md` + `scripts/probe-history-sessions.mjs`。
- **T78**：meta 表（`imported_sessions`/`onboarding_import_dismissed`/`last_import_at`/`import_progress`/`import_batch:*`）+ `getImportStatus` RPC（未导入数/来源/进度）；capture 实时捕获同时写 `imported_sessions`。
- **T79**：记忆库空且未导入>0 且未 dismiss 时显示首次提示条（导入 / 以后再说）。
- **T80**：工具栏「从历史会话导入（N）」仅在未导入数>0 时显示。
- **T81**：`src/history.ts`（平台优先、zstd 兜底、只读 fail-open）；`previewImport`（dryRun：会话/候选/过滤/重复，不写库）+ `runImport`（逐会话 extractCandidates→noiseGate→去重→写入，scope 按 session cwd、source_session 记录；batch 记账）；`undoImport`（软删除 + 解除 session 标记，可再导入）；`dismissImport`。
- **T82**：预览（扫描N/预计新增X/噪声过滤Y）→ 确认 → 进度（轮询 `import_progress`，不锁界面）→ 结果（扫描/新增/过滤）→ 查看记忆库 / 撤销本次导入；无 emoji。
- 端点 25→30；回归：双 tsc / build / smoke（平台路径+zstd 兜底+预览/导入/撤销/dismiss/capture 记账）/ noise-gate / profile-aggregate / render-xss 全绿。

---

## v0.14.28 (2026-11-29) — 新需求#51 / T83~T85 锚点可编辑

- **T83 RPC `setMemoryAnchor({id, file?, topic?, expected_updated_at?})`**：file/topic 独立编辑、可共存、各自可清除（空串=清除）；校验 file ≤200 字符、topic 2~12 字；乐观锁；审计 `op='anchor_edit'`（before/after 含 anchor_file/anchor_topic）→ 通用 rollback 可还原；保存即时生效（注入索引/按锚点检索实时读库）。
- **T84 UI**：详情抽屉「锚点」区块行内编辑（不弹窗、无图标）：文件/主题各一行，显示值+[编辑]；编辑态=输入框+[保存][取消][清除锚点（红字）]；未设置显示「未设置」+[添加]；保留 [查看该文件全部记忆]；删除旧「可在整理『锚定补全』中生成」文案。
- **T85 协同**：自动整理只处理无锚点记忆（不覆盖人工锚点）；清除锚点后可再次被「锚定补全」补全（smoke 双向断言）。
- 端点 24→25；回归：双 tsc/build/smoke（T83 独立/共存/校验/乐观锁/审计/回滚/自动整理不覆盖与再补全）/noise-gate/profile-aggregate/render-xss 全绿。

---

## v0.14.27 (2026-11-29) — bug#58 方案A：项目 scope 数据链路自动化覆盖

- 新增 `src/scope.ts`：`resolveMemoryScope(cwd)` 纯函数（project=workspace：非根 cwd → `scope_type='project'`+`scope_key=cwd`；根/空/未提供 → user），与既有内联判定行为一致，便于单测/审查。
- `index.ts` capture 路径改用该函数（不再内联）。
- smoke 新增 13 条断言：纯函数 6 种 cwd 形态 + capture 真链路 2 组（项目 session header.cwd → 落库 scope_type=project/scope_key 正确；根目录 → user/scope_key 空）。
- 说明：SPEC §3.1 rule 4「子目录 cwd 归一化到 workspace 根」未额外实现（与既有行为一致，session header.cwd 通常即 workspace 根）；若真机验证发现子目录场景不满足，再单独修。
- 回归：双 tsc / build / smoke / noise-gate 5/5 / profile-aggregate / render-xss 全绿。

---

## v0.14.26 (2026-11-29) — active bug 复核修复

- 复核 20 个 active bug：13 项已随历史版本修复（提供证据）；本版新修 6 项：
  - **#57**：删除/归档/恢复/噪声/修订/纠正后自动 `loadProfile()` 重算画像，toast 追加「画像已更新」（SPEC §7 T13）。
  - **#77**：项目槽位下沉复用 `projectDescSource` —— tech_stack 多值聚合、known_pit 取 lesson 完整概括（不再首 40 字截断）、中文槽位名；项目列表最近 2 个默认展示、>2 可「展开全部 N 个项目」。
  - **#89**：记忆库工具栏新增「全部锚点」筛选（按 anchor_file/topic 过滤）。
  - **#91**：统一空/加载/错误文案（「正在加载…」「记忆服务暂不可用：…」+ 重试按钮；空态给动作：清除筛选/刷新）；确认弹窗按钮带动作名（确认删除/确认归档…），危险动作红色描边。
  - **#100**：`pnpm test` 现在同时跑 smoke + render-xss；新增 `test:all`；SMOKE.md 记录。
  - **#86**（部分）：抽屉新增「按批次查看」（审计列表+逐条回滚）与「锚点」区块（查看该文件全部记忆）；文件锚点「编辑」留待下批（需新增 anchor 写入 RPC）。
- 未修：#58（测试用例缺口，非产品代码；需测试员补 project scope 用例/真机证据）。
- 回归：双 tsc / build / smoke / noise-gate 5/5 / profile-aggregate / render-xss 全绿。

---

## v0.14.25 (2026-11-29) — 审查 v0.14.23 修复（#115）

- **#115（P3）空态模板不合规**：`renderProfileParagraph([])` / `renderProjectParagraph([], [])` 原先返回「；其余偏好尚待更多证据确认」（13 字）/「；该项目其它约定尚待更多记忆补充」（16 字），以「；」开头且低于 20 字下界，过不了 `validateProfileParagraph`；现给完整合规空态文案（≥20 字、不以「；」开头、可过校验）。
- smoke 新增空态模板断言（长度/前缀/validate）。回归：双 tsc、build、smoke、noise-gate、profile-aggregate、render-xss 全绿。
- 说明：tester FINAL 报告的 B4/B6/C3 三项 blocked 为测试环境触发能力限制（自动整理回调未触发 / 历史 session 不可读 / 会话 cwd 非 workspace），非产品缺陷；已在 testtask 备注复验方式。

---

## v0.14.24 (2026-11-29) — 复验反馈：T75 偏好误杀 + 测试数据修复

- **T75 误杀修复**：噪声层2 对 `kind='preference'` 直接跳过（偏好/约定陈述永不判为指令噪声），prompt 增加「偏好陈述即使含动词也不是指令」示例；修复「回答风格保持简洁」被标 noise=1 导致 weak 槽位消失的问题（smoke 新增断言）。
- **复验环境**：测试恢复/构造数据 —— 取消误标 noise、补 weak 槽位（style 单会话）、补可读真实会话来源的「过度概括」样本（B6 verify 可触发）、`autoAnchor` 调低 45 以在下一次 turn/end 触发自动整理（B4）、测试环境 `llmTimeoutMs=20000`（规范默认仍 5000ms，用于定位真机 workbuddy 5s 超时）。
- 说明：tester 的 RECHECK 报告基于 v0.14.22；模板 weak「（待确认）」问题已在 v0.14.23（#114）修复，请以 v0.14.24 复验。
- 回归：双 tsc、build、smoke、noise-gate 5/5、profile-aggregate、render-xss 全绿。

---

## v0.14.23 (2026-11-29) — 审查 v0.14.22 修复（#114）

- **#114（P2，#113 未达成部分）**：
  - `renderProfileParagraph`：weak 槽位逐项标注「（待确认）」；不足 20 字时追加说明，最终长度 20~120 → 模板兜底也能过 `validateProfileParagraph`。
  - `renderProjectParagraph`：保证 20~150 字、保留「已知陷阱」。
  - `getProfile`：user paragraph 与项目 `desc` 的缓存读取均用 `profileDescCacheValid()` 复验（digest 匹配但内容不合规 → 回退模板），消除首屏闪现不合规文案。
- 回归：双 tsc、build、smoke（新增模板弱槽位/长度/getProfile 拒绝不合规缓存/项目模板陷阱断言）、noise-gate、profile-aggregate、render-xss 全绿。

---

## v0.14.22 (2026-11-29) — testtask#6 反馈 #113 + 测试数据

- **#113（P2）** 画像描述段缓存可能绕过「待确认」校验：新增 `profileDescCacheValid()`，`generateProfileParagraph` 缓存命中时按**当前标签**复验（weak 槽位必须含「待确认」）；不合格视为 miss → 重新生成/模板兜底，并写 `profile-llm/cache-invalid` diag。
- 诊断：测试机当前聚合结果中无 weak 槽位（缓存 digest 与当前标签一致，文本本身合规）；已构造测试数据复现 weak 场景供复验。
- 测试数据（仅测试机）：44 条 —— style weak 槽位（单会话）、24 条低价值、4 组近似重复、1 条文件锚定、1 个项目技术栈 + 1 条已知陷阱 lesson；用于解除 testtask#6 B/C 段 blocked。
- 回归：双 tsc、build、smoke（新增缓存复验断言）、noise-gate、profile-aggregate、render-xss 全绿。

---

## v0.14.21 (2026-11-29) — 审查 v0.14.20 修复（#111/#112）

- **#112（P2）LLM 整理开关即时生效**：新增共享状态 `llmRuntimeState.consolidateOverride`（`src/llm-call.ts`）与 `resolveConsolidateEnabled()`；`setLlmConsolidate` 写入 override，`index.ts` 自动整理与 `MemoryRemote.currentLlm()` 读同一状态 → 面板开启后**无需重启**即对自动整理生效（不再只写 patch 等待重启）。
- **#111（P3）persisted 不再谎报**：`patch-edit.ts` 新增 `hasDshMemoryEntry()`；`setLlmRoute`/`setLlmConsolidate` 在 patch 找不到 dsh-memory entry 时返回 `{ok:false,persisted:false}` 且不改文件（原 #108 同类问题只修了 memory-only 分支）。
- 回归：双 tsc、build、smoke（#112 共享 override 生效断言；#111 无 entry 文件不变且 persisted=false）、noise-gate、profile-aggregate、render-xss 全绿。

---

## v0.14.20 (2026-11-29) — 审查 v0.14.19 修复（#109/#110）

- **#109（P2）LLM 整理面板可达**：记忆整理设置区新增「LLM 整理（实验）」开关（如实说明关闭时仅规则、预演不调用模型）；`getLlmOptions` 增加 `consolidate`，新增 RPC `setLlmConsolidate({enabled})`（写 profile patch，返回 persisted；24 个端点）；`llmConsolidate` 改为 volatile 配置，切换即时生效；预演仍规则层 0 次 LLM 调用（#104 不回退）。
- **#110（P3）patch 值类型/白名单**：写入值统一 `JSON.stringify` 加双引号（`123`/`true`/`null` 不再被 YAML 解析成非字符串）；白名单放宽为 `^[A-Za-z0-9@/][A-Za-z0-9._@/-]{0,63}$`（允许 `deepseek-ai/DeepSeek-V3` 类 id），仍拒绝空白/冒号/#/引号/换行。
- 回归：双 tsc、build、smoke（24 descriptors、#109 开关持久化/面板可达断言、#110 引号与 / 断言）、noise-gate、profile-aggregate、render-xss 全绿。

---

## v0.14.19 (2026-11-29) — 审查 v0.14.18 修复（#103~#108）

- **#103（P1）** patch 写入防 YAML 注入：provider/model 白名单 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`（拒绝空白/冒号/#/换行/引号），非法输入直接拒绝且不改文件；写前自动备份 `.bak-<ts>`，原子替换。
- **#104（P1）** 整理预览不再阻塞：`consolidate(apply=false)` **只跑规则层，0 次 LLM 调用**（面板「查看整理清单」立即返回）；LLM 仅在执行路径（apply=true 且显式开启）发生；busy 文案改为「规则预演，不调用模型」。
- **#106（P2）** 整理 LLM 新开关 `llmConsolidate`（默认 **false**）：与画像 `llmProfile` 解耦；自动整理在未显式开启时不产生任何模型调用（成本/隐私）。
- **#105（P2）** 面板勾选执行合并也写回 LLM 合并表述：`ConsolidateSelection.merge.mergedText` + `ConsolidateResult.merged[].mergedText` + descriptor 同步；`applyConsolidationSelection` 命中时 `setMergedText`。
- **#107（P2）** diag：主日志与 /tmp 镜像均 0600、超 1MB 轮转；`pre-step/query` 不再记录用户提示词原文（只记字符数）。
- **#108（P3）** `setLlmRoute` 返回 `persisted:boolean`；仅内存生效时 UI 明确提示「重启后会回退」，不再假装保存成功。
- 回归：双 tsc、build、smoke（新增 #103 注入拒绝、#104 预演零调用、#105 面板合并写回、#108 persisted 断言）、noise-gate、profile-aggregate、render-xss 全绿。

---

## v0.14.18 (2026-11-29) — T76 切换导致 dsh web 重连修复

- 现象：切换「手动指定 / 使用 DSH 默认模型」导致整个 dsh web 断开重连。
- 根因：v0.14.17 改用 `configEditor.edit(ctx.fiber.entry, …)` 后，对 `- insert:` 注入的 entry **写错位置**——配置被写进下一个 top-level entry，并在 profile patch 末尾新建了**重复的 `- id: typert-gateway`** entry；api-gateway 配置改变触发重载，RPC 连接中断 → 浏览器重连。dsh-memory 自身配置反而没写进。
- 修复：
  - 新增 `src/patch-edit.ts`：**定向文本编辑** profile patch，只改 `- insert:` 内 `- id: dsh-memory` 块 `config:` 下的 `llmProvider/llmModel`（清除时删除），保留其余字节；原子写回，不调用 loader reconcile → 不重载、不重连；进程内 `manualRoute` 立即生效，下次启动由 Loader 读取。
  - `setLlmRoute`：patch 文本写入（首选）→ settings.update（兜底）→ 内存生效（最后兜底，diag 记录）；移除 configEditor.edit 路径。
  - 已修复测试机被写坏的 `cordis.patch.yml`（删除误加的重复 typert-gateway entry；dsh-memory 块恢复原状）。
- 回归：smoke 新增 patch 文本编辑断言（缩进正确、不写下一个 entry、清除删键、重复保存不重复、其余字节不变）；双 tsc/build/smoke 全绿。

---

## v0.14.17 (2026-11-29) — T76 真机根因：settings 拒写 patch 注入 entry

- 真机 diag（v0.14.16）证据：`llm/settings-error` = `Configuration for "dsh-memory" is overridden by a home patch or command-line overlay` → 本插件由 `cordis.patch.yml` 的 `- insert:` 注入，DSH settings 服务拒绝写其配置；`setLlmRoute` 返回 ok=false → 前端回退到「DSH 默认」，表现为「选中手动指定后立刻跳回」。
- 修复：`setLlmRoute` 优先使用 **`ctx.configEditor.edit(entry, change)`**（config-editor 专用于写当前 profile 的 patch，即 `cordis.patch.yml`；agent-default-model.saveSelection 同款路径），`ctx.fiber.entry` 定位自身 entry；`change()` 合并现有 raw config 并写入/删除 `llmProvider/llmModel`；`settings.update` 降为兜底（非 patch 注入部署可用）。
- diag：`llm/settings-saved`（via configEditor/settings）、`llm/settings-error`、`llm/settings-unsupported`。
- 回归：smoke 新增 configEditor 路径断言（写入 provider/model、清除时删除键、保存后立即 manual 不跳回）；双 tsc/build/smoke 全绿。

---

## v0.14.16 (2026-11-29) — T76 手动指定保存后跳回默认修复

- 现象：选中「手动指定」后立即跳回「使用 DSH 默认模型」。
- 根因：`settings.update` 写入后，volatile 配置的运行时传播可能滞后/被宿主忽略；前端保存成功后 `loadLlm()` 重读 `getLlmOptions`，此时 source 仍为 default → radio 被重置回默认。
- 修复（服务端为准，不依赖传播时序）：
  - `MemoryRemote` 新增进程内 `manualRoute`：`setLlmRoute` 成功后立即记住手动路由（清除时置 null）；`currentLlm()`/`getLlmOptions()` 优先使用它，保存后立刻 `source=manual`，不会再跳回。
  - `setLlmRoute` 增加 `llm/settings-verify` diag：写入后 `settings.describe()` 校验是否真的落到 `dsh-memory` 命名空间（T40 可核查）。
- 回归：smoke 新增「保存后立即 manual / 清除后回 default / 写入命名空间正确」断言；双 tsc、build、smoke 全绿。

---

## v0.14.15 (2026-11-29) — T76 手动指定无法选中修复

- 现象：认知 Tab「AI 模型」中点「手动指定」无反应/无法选中。
- 根因：①radio 选中态直接绑定服务端返回的 `llm.source`，点击后若保存未完成/失败就回到「DSH 默认」；②候选模型来自 `llm.listModels(provider)`，某些 adapter 返回空/失败时 `llmManual.model` 为空 → `setLlmRoute` 被当作「清除手动指定」（前端 payload 空串被 clean），于是永远回到默认。
- 修复：
  - 前端 radio 使用本地 `llmSource` 选中态：点击先选中 → 保存 → 成功刷新/失败回退；「手动指定」缺少 provider/model 时给明确错误，不再静默无反应。
  - 候选模型兜底：`getLlmOptions` 在 `listModels` 为空时把 `defaultRoute`/`custom` 的模型补进 providers；前端初始手动候选也回退到 DSH 默认模型。
  - 诊断：`getLlmOptions` 写 `llm/options`（providers 及各自模型数）；`setLlmRoute` 写 `llm/settings-saved` / `llm/settings-error`（定位 settings 写入是否成功）。
- 回归：双 tsc / build / smoke（新增兜底模型与本地选中态守卫）/ render-xss 全绿。

---

## v0.14.14 (2026-11-29) — T76 AI 模型设置

- DSH-18 §2.11.2 定稿：记忆插件 LLM 模型来源两级——①手动指定（插件配置 llmProvider+llmModel，两者都有才生效）②DSH 全局默认 agentDefaultModel；二者皆无 → route=null 全部降级；**不跟随会话**。
- Config schema（schemastery）新增并在 `index.ts` 导出；`llmProvider/llmModel` 用 `.volatile()` 声明（普通字段 settings.update 写不进去），运行期用 `readVolatileString()` 解包；`MemoryRemote` 的 LLM 选项改为 getter，配置变更即时生效。
- 新 RPC：`getLlmOptions()`（current/source/defaultRoute/providers[{id,models}]/custom；providers 来自 `llm.listProviders()+listModels()`，不硬编码模型名）与 `setLlmRoute({provider,model}|null)`（null=清除手动指定；实现 `ctx.get('settings').update('dsh-memory',…)`，写后 `probeLlm` 使 diag route 同步；无 settings 服务时返回 ok=false 不抛错）。
- UI：认知 Tab 最下方「AI 模型」折叠单元（默认收起；收起显示来源标签+当前 provider/model；展开 radio 切换默认/手动 + 两个下拉 + 影响范围 5 点；无 emoji、无新增说明文案）。
- 端点 23 个（21+2）；契约/前端/descriptor/smoke 同步。
- 回归：双 tsc、build、smoke（23 descriptors + getLlmOptions/setLlmRoute 契约 + 来源优先级 + UI 守卫）、noise-gate、profile-aggregate、render-xss 全绿。

---

## v0.14.13 (2026-11-28) — 整理能力 LLM 化（T73/T74/T75/T62）

- **纠错**：此前 T54/T61 说明「dsh-llm 无面向插件的文本生成 API」**不成立**；`ctx.llm.stream(options)` 可用（T72 已验证）。本批次按 DSH-18 §2.11 总表把 4 个整理能力改为 LLM。
- 新增 `src/llm-call.ts`：统一 5s AbortController 超时、purpose、JSON 解析、校验失败返回 null（不抛界面）、diag 埋点；`createLlmCaller/getLlmService/getDefaultSelection/probeLlm`（Cordis `ctx.get` 豁免 inject）。
- 新增 `src/llm-guard.ts`（防编造/去围栏/JSON 提取）与 `src/llm-prompts.ts`（四套 System 提示词+输入模板）。
- **T73 原文校验**（memory-verify, 300）：输出 `{problem,suggested,reason}`，问题类型/建议/理由进报告；失败退回规则近似。
- **T74 语义合并**（memory-merge, 200）：Jaccard≥0.3 仅预筛 → LLM `{isSame,merged}`；保留较长条并写回合并表述（`setMergedText`），其余 tombstone+merged_into；rollback 同时还原原文本；LLM 明确不同不合并，失败退回 Jaccard≥0.7。
- **T62 锚定主题**（memory-anchor, 80）：file 仍正则；topic 由 LLM 抽 2~12 字（无标点/防编造），失败不生成 topic。
- **T75 噪声层2**（memory-noise, 60）：`{isInstruction,reason}`；命中 `markNoise`（noise=1 + noise_samples）；失败不标记；预览清单 ④ 可勾选执行（applyConsolidate.noise）。
- 成本/开关：能力开关关闭时**零 LLM 调用**；单批上限 校验20/噪声20/合并10对/锚定20。
- 契约：`consolidate` 结果 +`noiseMarked`；`applyConsolidate` 输入 +`noise`；端点仍 21。
- 回归：双 tsc、build、smoke（新增 T73/T74/T75/T62/零调用断言）、noise-gate 5/5、profile-aggregate、render-xss 全绿。

---

## v0.14.12 (2026-11-28) — T72 真机 LLM 路由诊断 + 审查 A1

- 背景：testtask#5（v0.14.11）报告 T72 的 A2/A3/A5 因「环境未配置 llmProfile / LLM 未启用」被 block；需定位真实原因（路由/provider/凭据/超时），不能仅以模板兜底视为通过。
- 修复（审查 A1，P3）：`ctx.get('llm', false)` → `ctx.get('llm')`（Cordis `reflect.get` 默认 strict=true，只取 active 提供者，语义更严谨；原 false 可能拿到已卸载实现）。
- 新增真机诊断（仅 diag.log，不增加任何 UI 元素）：
  - 启动时 `probeLlm()`：记录 llm 服务是否存在、`listProviders()` 已注册 provider、宿主 `agentDefaultModel.currentSelection()`、最终 route、route.provider 是否已注册。
  - `generateProfileParagraph` 埋点：cache 命中 / start（route+providers）/ ok（字符数）/ error（错误消息）。
- 目的：重启后读 `~/.dsh/memory/diag.log` 即可判定 T72 失败在「无 llm 服务 / 无默认模型 / provider 未注册 / 鉴权失败 / 5s 超时 / 输出校验失败」哪一类，再针对性修复或调整环境配置。
- 回归：双 tsc、build、smoke（新增 probeLlm 断言）、noise-gate、profile-aggregate、render-xss 全绿。

---

## v0.14.11 (2026-11-28) — #102 T72 LLM 真机失效修复

- 根因（v0.14.10 审查 A1/#102）：Cordis 代理禁止直接读取未 `inject` 的服务；`this.ctx.llm` 抛 `cannot get property "llm" without inject` 后被兜底 try/catch 吞掉 → 描述段**恒为模板**，story #38 AC「描述段由 LLM 生成」未达成。
- 修复：改用 `ctx.get('llm', false)`（Cordis `reflect.get` 显式豁免 inject 要求，未提供返回 undefined，天然 fail-open）；未为此加 required `inject: ['llm']`（会让无 llm 的 profile 无法激活插件）。
- 测试补强（A2）：原 smoke 用普通对象 mock 绕过 Cordis proxy 导致假绿。现用**真实 Cordis 4.1.0** 构造「兄弟插件提供 llm、本插件 inject 不含 llm」场景：断言直接读抛错、`ctx.get` 可读，并 end-to-end 断言 `generateProfileParagraph` 返回 `source='llm'`（旧代码此断言必失败）。
- A3（描述段数据发往模型路由）/A4（1+N 次串行调用）为审查观察项，属 DSH-18 §2.4 已批准设计/缓存后即快，不阻塞。

---

## v0.14.10 (2026-11-28) — Bug#101 再修复：viewBox 动态自适应

- 问题：v0.14.8 把 viewBox 写死为 1000×210，只在「容器≈1018px」时接近 1:1；容器 700px/1400px 时仍分别缩到 0.70x/1.40x（字号 7px/14px），属设计缺陷而非参数问题。
- 修复（DSH-18 §2.10.2）：新增 `useChartWidth()` Hook（`ResizeObserver` 测量容器 `contentRect.width`，`Math.max(下限, round(w))`）：
  - 趋势图：`viewBox={`0 0 ${W} 210`}`，W 动态=容器实际宽；所有 x 坐标基于动态 W；字号 10/10.5、线宽 1.6/1.2 保持常量 → 任意窗口宽度恒 1:1；高度固定 210 不缩放；下限 320。
  - 衰减曲线：同原则动态测量（下限 260，初始 520），并移除 CSS `max-width:520px`。
- smoke T36 守卫更新：要求 `useChartWidth`+`ResizeObserver`、`viewBox` 使用动态 W、禁写死 viewBox、禁 `max-width`/`max-height` 限制 SVG、禁 `preserveAspectRatio=none`。

---

## v0.14.9 (2026-11-28) — 删除认知页自加说明行

- 认知 Tab 项目画像区末尾的「项目 = DSH 工作区（Workspace），不是会话；支持多项目并列。」系 v0.11.5（commit 85f5499）去 demo 数据时自加的说明性文案，原型 V4 与 DSH-18 均无该独立 UI 元素（原型仅空态 `.warn` 内有类似句「…当前 31 条记忆全为用户级」，属演示数据提示）。按「UI 以原型 V4 为基线」删除该行；原型固有的脚注「画像由记忆自动聚合（6 个固定槽位）…」保留。

---

## v0.14.8 (2026-11-28) — Bug#101 图表字线失真

- 根因：趋势图 viewBox 720×230 与容器实际渲染宽 ≈1018px 不匹配 → 整体放大 1.41x（11px 实显 15.6px、2.2 线宽实显 3.1px）。
- 修复：viewBox 改 `0 0 1000 210`（≈1:1，缩放≈1.02x）；内边距 padL=46/padR=14/padT=26/padB=30；Y 刻度 0/50/100 字号 10、fill-opacity .5；X 刻度每 2 天+「今天」字号 10、.45；5 条网格 stroke-opacity .07/基线 .16、线宽 1；命中率线 1.6；召回虚线 1.2（dash 4 3、opacity .22）；数据点 r=2/stroke 1.3；面积 .05；图例 10.5/opacity .6。
- 衰减曲线同类修复：viewBox 宽 400→520（与 CSS max-width 520 对齐，消除 1.3x）、曲线 2→1.6、Y 刻度 9→10。
- 字号梯度：正文 14 → 标题 13 → 诊断 12 → 图表 10/图例 10.5；禁 preserveAspectRatio=none、禁 max-height 硬压。
- smoke 增加 T36 静态守卫（viewBox/内边距/线宽/禁非等比拉伸/禁 max-height）。

---

## v0.14.7 (2026-11-28) — T72 画像描述段 LLM 生成

- 「认知」Tab 用户画像/项目画像的「描述段 · 注入给模型」由 LLM 生成（DSH-18 §2.4.3/§2.4.4 两套 System 提示词逐字），6 槽位聚合/标签行/证据/待确定交互/UI 结构不变。
- 调用：`ctx.llm.stream({ provider, model, system, messages, temperature:0.3, maxTokens:200, purpose:'memory-profile', signal })`（5s 超时；无 `ctx.llm.generate` 一次性 API，按 rc.1 的 prepare/stream 事实实现）。
- 降级：LLM 不可用/无默认模型/超时/finish 非 stop/输出校验失败 → 模板兜底（renderProfileParagraph / 新增 renderProjectParagraph），UI 不报错、无「生成失败」提示。
- 校验：长度（用户 20~120、项目 20~150）、防编造工具名、weak 必须标注「待确认」、项目画像必须保留「已知陷阱」（T35）。
- 缓存：`profile_desc_cache` 表 + `source_digest`（标签值/证据/可信度/陷阱哈希），未变不重复调 LLM；打开「认知」Tab 惰性触发。
- 模型路由：插件配置 `llmProvider/llmModel` 优先，否则 `ctx.get('agentDefaultModel').currentSelection()`。
- 回归：tsc×2、build、smoke（新增 21 descriptors + T72 断言）、noise-gate、profile-aggregate、render-xss 全绿。

---

## v0.14.6 (2026-11-28) — 审查 A1~A5 安全/规格修复

- **#95 存储型 XSS（P1）**：记忆库浏览模式此前把原文直接拼进 `dangerouslySetInnerHTML`。修复：彻底移除该属性——浏览模式用 React children 纯文本，命中测试模式用 `highlightParts()` 返回 React 片段（`<mark>` 真元素）渲染；顺带修正 `<` 曾被显示成 `\u003c` 的观感问题。新增 `test/render-xss.mjs`（esbuild+react-dom/server 真实渲染）断言两种模式都不产生 `<img>` 元素。
- **#96 整理能力开关后端生效（P1 影响）**：`runConsolidation` / `applyConsolidationSelection` 均读取 `consolidation_config.switches`，关闭的能力整段跳过、不写库；自动整理走同一判定。
- **#97 自动整理阈值**：不再按 turn/end 次数计数，改为「自上次自动整理以来新增记忆条数 ≥30」，锚点 `autoAnchor` 持久化于 consolidation_config（重启不丢），首次 turn/end 只建基线不触发。
- **#98 merged_from 容错**：新增 `src/safe-json.ts`（safeJsonArray/isUnparseableJsonArray），非法 JSON 降级空数组并在抽屉显示「合并记录不可解析」，不再中断渲染。
- **#99 去 emoji**：用户「UI 不要图标」口径 —— 用户画像/矛盾/无此类记忆三处 emoji 全部改纯文字。
- 回归：tsc×2、build、smoke（新增 #95~#99 断言）、noise-gate 5/5、profile-aggregate、render-xss 全绿。

---

## v0.14.x (2026-11-28) — 全局洞察/记忆整理 UIUE 修复批次

- **v0.14.5 提示1② 勾选式整理**：清单逐项勾选框（原型 `.integChk`，默认全勾选）→ 只执行勾选项。新增 RPC `applyConsolidate`（endpoints.ts 单一来源，第 20 个 descriptor）：review/archive/merge/anchor 四类逐项落 audit（op='consolidate:*'）并返回 auditIds，客户端 toast「撤销」逐个 `rollback(auditId)`，10 秒窗口。reason：v0.14.3 声称的逐项勾选在组件重写时丢失（死代码 `toggleChecked`），属未验证声称的修复。
- **v0.14.5 bug#92-8 就地抽屉**：`DetailDrawer`/`ConfirmDialog` 上移到面板级（position:fixed 全局浮层），`loadDetail` 不再强制切到记忆库视图——诊断区「查看」就地打开抽屉（原型 `openDetail`），关闭后停留在全局洞察。
- **v0.14.4 提示2 图表规范**：`viewBox 720×230`、删除全部 `preserveAspectRatio="none"` 与 `max-height` 硬钳制；Y 轴 0~100% 右对齐、X 轴每 2 天 + 末日「今天」、5 条网格线 opacity .10/基线 .22、命中率实线 #3f74d8 width 2.2 round、召回虚线 `5 4` opacity .3、数据点 r=2.8 白底蓝边 1.8、面积 fill opacity .07、图例左上、最小字号 11px。
- **v0.14.3 提示1① 只读清单**：「查看整理清单」+ 旁注「只查看，不改动任何记忆」；删除「立即整理（预演）」「预演不写改动」旧文案。
- **v0.14.2 自动整理默认开启**：store 默认 `autoOnTurnEnd=true`（原型 `data-on="true"`），turn/end 累积 30 条新记忆后台执行 `runConsolidation(apply=true)`（不打断、不弹预演）。
- **v0.14.1 字号污染修复**：全局 `.dsh-memory__lb`（10px/uppercase）污染整理设置行 → 独立类 `st-lb`/`st-ds`。
- **v0.14.0 bug#94 整理卡片重建**：`.integ/.ih/.ib/.setting/.sw/.report/.rstat/.grp/.gh/.gbody/.rc` 按原型 CSS 逐字；后端 `consolidate` 增加 apply 参数（dry-run 不写库）。

---

## v0.9.x (2026-11-26~27) — Sprint 2 完成（当前版本）

- **v0.9.1 批次4**：T62 锚定补全（consolidate 回填 anchor_file/topic）、T60 整理报告四项分区渲染、T65~T68 测试用例文档（test/CASES-sprint2.md）
- **v0.9.0 批次3**：T51 待确定三选一（keep/switch/ignore）、T52 画像编辑（human_edited 证据追加）、RPC profileConfirmSlot/profileEdit
- **v0.8.0 批次2**：T50 认知 Tab（用户画像+项目画像+整理配置）、T64 项目画像 UI、T55 合并 UI 三处、T58 定时整理交互、T59 四项能力开关
- **迭代 #5 全部 20 任务处理完毕**（T54/T61 规则近似实现，LLM 增强标注为后续 story——dsh-llm 是 provider 注册框架无直接推理 API）
- 真机：v0.9.1 已部署 profile（docker restart 生效）

---

## v0.6.x (2026-11-25~26) — 需求变更落地

- **v0.6.3 T42~T45 R6 离线整合模块**：src/consolidate.ts（面板/RPC 显式触发，不进主循环）；#42 原文校验（inject 'session' 服务按 source_session 读 transcript，token 重叠<15% 标记漂移）；#43 去重合并（CJK 字符级 Jaccard≥0.7 聚类，保留来源链审计，重复 tombstone）；#44 淘汰（按内容质量 value_score<0.3 && 强化≤1 && 非 preference，与 decaySweep 时间维度不重叠）；#45 全部变更写 audit_log（op='consolidate:*' + 理由），回滚复用现有路径
- **v0.6.2 T41 导航表征**（story #40）：anchor_file/anchor_topic 列（migration）+ capture 自动锚定（文件路径正则/主题词）+ memory_getByAnchor 工具 + 注入索引按锚点分组 + countByAnchor 上限护栏
- **v0.6.1 T40 三级证据**（story #33）：中证据增幅封顶 REINFORCE_CAP=1.15（用于回答小幅强化）；强证据 pin 重置 last_review_at（衰减曲线归零重跑）；弱证据（召回）不强化不变；偏好豁免不动
- **v0.6.0 T38/T39**：#27 可重建性判据（行号引用/代码片段/路径陈述前置过滤，判据 diag 可解释）；#9 索引摘要注入（wrapUntrustedIndex 一行一指针、预算 1200、memory_get 指针解引用工具）

---

## v0.5.11 (2026-11-21)

### 新增（T30/T31）
- **T30**：`PLUGIN_VERSION` 常量（createRequire 读 package.json）消除 index.ts 硬编码 0.5.1 漂移；`getVersion` RPC 注册为第 12 个 descriptor
- **T31**：footer 左品牌/右版本号（等宽右对齐），启动调 getVersion，失败显示「版本未知」fail-open
- 真机验证：`getVersion` → `{"version":"0.5.11"}`；6 端点回归全 200

---

## v0.5.9~v0.5.10 (2026-11-21) — bug #9 真根因 + #36/#37

- **bug #9 真根因**（测试人员诊断）：`firstTurnQuery` 只认扁平 `{type,text}` 块，真实 pre-step 消息是 UserMessage（文本在 `content[].text`）→ query 恒空 → 注入跳过。修复：从 `content[]` 提取
- **bug #36（P1 sev1）**：`textSnapshot` 返回 ContentBlock 缺 `content[]` → agent-loop `session.append` 遍历 undefined → "content is not iterable" → **每轮 turn error，捕获/强化链死亡**。修复：`createUserMessage` + declare module 扩展 `MessageSourceMap`（`memory-inject` kind，capture 不误捕）
- **bug #37**：`restore` SQL 放宽 `state IN ('tombstone','archived')`
- **bug #35**：抽屉按钮状态感知（ltm→"已固定为长期"提示；archived/tombstone→只显示"恢复"）

---

## v0.5.8 (2026-11-21) — 当前版本

### 修复
- **bug #33**：带参 RPC 端点真机全挂。三层根因逐层修复：
  1. `./typert` host-face manifest 缺少必填的 `model` 字段 → loader 校验拒绝 → 补 `model:{services:[],events:[],objects:[]}`
  2. 插件 inject 未声明 `typert` → cordis proxy 拒绝访问（"cannot get property without inject"）→ inject 加 `'typert'`
  3. plain object provide 被 cordis 代理包装 → gateway `readBinding` 的 `value.service !== original` 校验失败 → `MemoryRemote extends TypertRemoteService`（cordis Service 保证 receiver 一致性）
- **无参端点** `{args:{}}` 与带参端点 `{args:{input:{...}}}` 的 payload 形状区分（gateway remoteRequest 强校验恰好一个 args 键）
- **listMemories** 统一 `{args:{input:{...}}}` 包装

### 真机验证（dsh-harness-test v0.5.8）
- getStats/getDiagnostics/listMemories/mutateMemory/getMemory/previewRecall 全部 200 + 数据正确
- previewRecall 中文"包管理器"召回 4 条 + 三因子分解 + 命中词高亮

---

## v0.5.6 (2026-11-21)

### 变更
- **全部端点统一走 Typert Gateway 分发**，删除 Fetch 精确路由（v0.4.x 时代空 payload Fetch 可靠但带参 Fetch 挂起——bugs #5/#7/#32）
- 删除 `managementFetch` envelope 手写代码（gateway 官方分发替代）
- 移除插件侧 Fetch 路由注册（`registerHttpRoutes` 保留为 no-op 兼容）

---

## v0.5.1~v0.5.5 (2026-11-21)

### 修复（代码审查 21 项缺陷）
- **bug #31/#8**：自动捕获根因——`turn/end` 事件判 `data.kind` 而真实 rc.1 为 `data.reason.kind`（兼容两种形状）
- **bug #10**：`onRecall` 全仓无调用点——注入时 `noteInjection(sessionId,id,text)`，轮末 `confirmUsedInAnswer(sessionId,assistantText)` 检测回答引用，命中才 `onRecall`（守住"仅用于回答才强化"）
- **bug #13**：`markInjectionUsed` 无 sessionId 时只标记最近一条注入行（跨会话放大修复）
- **bug #16**：wrapUntrusted 先转义反斜杠再转 `<`
- **bug #17**：凭据过滤扩展 sk-/ghp_/AKIA/PWD= 等模式
- **bug #11**：capture 按 seq 游标切片（resume 不重抽历史消息）
- **bug #12**：capture 写入前 `findDuplicate/mergeDuplicate` 近重复合并
- **bug #14/#15**：审计记录完整行快照；add 回滚 tombstone；correct 回滚联动新行
- **bug #18~#30**：候选窗口扩大、pin/ltm 豁免衰减、配置透传、列表默认 500 条、冲突刷新、切 Tab 自动刷新、archive 写 valid_to、sweep 用 last_review_at

---

## v0.4.4 事故 (2026-11-21) — bug #32

### 根因
插件注册 `rpc.intercept('/api', ...)`，但 `/api` interceptor 已被 `dsh-api-gateway` 占用（index.js:790）。`registerInterceptor` 在 effect body 内抛 "already has an interceptor" → cordis effect body 抛错使插件 fiber FAILED → 宿主启动组合失败 → **整个 web 不可用（502）**。

### 教训
**插件永远不要注册 /api 的 rpc.interceptor**（gateway 独占）；effect body 抛错会拖垮 fiber，外层 try/catch 救不了。

---

## v0.4.3 (2026-11-21) — bug #9 双根因修复

### 根因 1：scope filter
`agent/pre-step` 是 scope-filtered 事件，root 注册的监听器被 `Context.filter` 拒绝 → 监听器加 `global: true`。

### 根因 2：FTS5 中文分词
FTS5 unicode61 不分词 CJK，整句=单 token，中文查询永远 0 候选 → 索引侧 CJK 按字预分词（`ftsIndexText`），`openStore` 时重建存量索引。

### 新增
集成测试 `test/integration-prestep.mjs`（真实 cordis Context + scoped dispatch receiver）。

---

## v0.4.0~v0.4.2 (2026-11-18~21) — 可视化面板

- v0.4.0：story #17 面板融合（LibraryView/DetailDrawer/命中测试/mutateMemory/InsightsView）+ 4 新 RPC 端点
- v0.4.1：T28 审查补齐（编辑/审计回滚/冲突提示/命中趋势）
- v0.4.2：代码审查 21 项缺陷修复（P0 捕获+强化+安全+审计+指标口径）

---

## v0.3.x (2026-11-19) — 真机反馈修复

- v0.3.2：bug #7 真机 timeout（listMemories 空 payload 修复）；#5 来源追溯卡住；#6 R(t) t 起点
- v0.3.1：#15 字段 tooltip + R 百分比；#16 零值可解释空态

---

## v0.2.x (2026-11-18~19) — 浏览器半 + 可视化

- v0.2.2：T18 浏览器半骨架（原生 RPC 路由 + esbuild client bundle + 侧边栏入口）
- v0.2.3：T19 三 Tab 面板 + 条目列表 + 来源追溯
- v0.2.0~0.2.1：T17 Node 只读 RPC + T20 前置命中埋点

---

## v0.1.0 (2026-11-18) — 阶段 1 完成

自动捕获→敏感过滤→规则抽取→价值评分→分层晋升→强化节流→decaySweep 定时→agent/pre-step 首轮 untrusted 注入。

---

## v0.0.x~v0.3.0 前期 (2026-11-17~18) — 阶段 0 + T16 装机

- v0.0.1~0.0.3：T15 骨架 + T16 装机验证
- v0.1.0~0.3.0：阶段 0 存储+工具、阶段 1 全链路、bug #1~#4 修复

---

## 关键真机铁律（持续累积，详见 Obsidian DSH-07）

1. **Fetch 精确路由**：空 payload `{}` 可靠；非空 payload（含 undefined）真机挂起
2. **Gateway 带参分发**：payload 必须 `{args:{input:{...}}}`；无参端点 `{args:{}}`
3. **agent/pre-step**：scope-filtered 事件，root 监听器必须 `global:true`
4. **FTS5 unicode61**：不分词 CJK，索引/查询两端按字预分词
5. **`dsh plugin remove→add`**：会丢失 bundle patch 注入，add 后手动检查 cordis.patch.yml
6. **agent/pre-step 触发链**：确认 pre-step listener 收到事件（diag 埋点）→ recall 候选数 > 0 → logInjection 落库
