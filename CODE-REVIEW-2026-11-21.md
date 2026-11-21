# dsh-memory 代码审查报告（2026-11-21）

- 审查基线：`HEAD = 8e9ea66`（v0.4.1），工作区干净（`pnpm-lock.yaml` 的构建副作用已还原）
- 依据：禅道 story #6~#17、task #1~#28、bug #1~#8；AGENTS.md 开发规则；与本机已安装的 rc.1 类型声明逐条对照
- 基线验证（本机复跑）：`tsc --noEmit` 双目标通过；`pnpm build` 通过；`smoke` 通过（仅限 `DSH_MEMORY_DB=/tmp/...` 显式指定路径）
- 本机限制：1) 当前会话为 DSH 文件沙箱（workspace-write），`/root/.dsh/memory` 不可写，插件默认路径下 `apply()` 进入 `degraded` 分支（沙箱问题，非代码缺陷）；2) Obsidian 未配置 `OBSIDIAN_KEY`，DSH-04/06 全文未能读取，设计条款引用自 task desc + AGENTS.md；3) 无运行中的 web 服务，UI 视觉未验证（按规则标注"未验证"，不作结论）。

## 一、总体结论

**不通过（有条件）**：UI 层（story #17）与存储层（#7）的实现质量较好，但**核心记忆闭环（#6/#8/#9/#10/#12）存在 2 个阻断级缺陷**，其中 1 个（自动捕获失效）长期带病，即 BUG #8，#8 仍为 active，本次审查另以 bug #31 复核同一根因。v0.4.x 的"面板融合"把一个不会捕获、不会强化、指标口径错误的后端暴露给了用户，面板上看到的数字不可信。

| 编号 | 级别 | 问题 | 对应需求/任务 |
|---|---|---|---|
| P0-1 | 阻断 | 自动捕获从未生效：`turn/end` 判 `data.kind`，rc.1 实际为 `data.reason.kind`（#31；原 BUG #8 仍 active，无法 activate） | story #6 / T1 |
| P0-2 | 阻断 | `onRecall` 全仓无调用点，注入记忆永不强化、永不计为 used → 命中率/精确率恒为 0/100%，stability/tier 永不晋升（#10） | story #8 #9 / T9 T11 T20 |
| P1-1 | 严重 | 同一事实跨轮/跨会话重复入库，无合并（违反 story #6 验收"语义等价合并"，#12） | story #6 |
| P1-2 | 严重 | 捕获读取会话全量事件，resume/超长会话会把历史用户消息作为本会话记忆写入（#11） | story #6 / T1 |
| P1-3 | 严重 | 命中率被跨会话放大：`markInjectionUsed(id)` 无 sessionId 时把该记忆所有历史注入行置 used；精确率口径被算到 100%（#13） | story #8/#14 / T20 |
| P1-4 | 严重 | 审计不可完整回滚：`add` 的 audit `before=null`，无法回滚新增（#14）；回滚 correct 后新行仍 active 且 FTS 残留（#15） | story #17 / T26 |
| P1-5 | 严重 | 注入内容反斜杠未转义：`\u003c` 序列可还原为 `<`，违反 AGENTS.md 规则 5（"<" 转义，#16） | story #9 / T11 |
| P1-6 | 中 | `snapshotEvents()`（全量会话读取）在同步钩子内执行，长会话下抖动；抽取本身已在 setImmediate 后，规则 4 核心目标满足（未单独提单） | AGENTS.md 规则 4 |
| P2-1 | 中 | UI 筛选/搜索在已加载 50 条上做 includes，归档/墓碑受页大小限制不可见，搜索语义与 FTS 不一致（#24） | story #14/#17 |
| P2-2 | 中 | 乐观锁用陈旧 items.updated_at 提交，冲突后不刷新详情，用户只能关闭重开（#25） | story #17 / T26 |
| P2-3 | 中 | 面板无订阅/轮询，注入与强化后数据不变，与 story #14 验收"随使用更新"不符（#26） | story #14 |
| P2-4 | 中 | archive 不写 valid_to，失效语义不一致（#27） | story #7 / task #6 |
| P2-5 | 中 | 配置项 `promoteAfter`/`midHalfLifeDays` 定义后从未生效（tier.ts 硬编码，#20） | story #12 / T14 |
| P3-1 | 低 | `<private>` 外的凭据模式覆盖不足（已并入 #17）；decaySweep 的 ">30 天" 以 created_at 起算（#28） | story #6/#8 |
| P3-2 | 低 | tier 的 `pinned` 推断逻辑错误，store 无 pinned 持久化（已并入 #19） | task #7 |
| P3-3 | 低 | T28 标 done 但 getHitTrend 读 reviews 恒空（#23）；"最近会话挑一句"实际读记忆库（#29） | T26/T28 |
| P1-7 | 严重 | 凭据过滤覆盖不足：sk-/ghp_/PWD= 等常见密钥格式原样入库（#17） | story #6 / T1 |
| P1-8 | 严重 | previewRecall 只检索 50 条、候选上限 20，60 条相关记忆只显示 24 条（#18） | story #17 / T25 |
| P2-x1 | 中 | decaySweep 不豁免 pin/ltm 条目，pin 的“不衰减”承诺失效（#19） | story #7/#8 / T10 |
| P3-4 | 低 | smoke 假事件用 data.kind 掩盖 BUG #8；无 \u003c 转义用例；不覆盖 CSS 注入（#30） | story #13 / T16 |

## 二、逐条证据

### P0-1 自动捕获失效（BUG #8，open）

`src/capture.ts:104` `data.kind !== 'completed'`；rc.1 事件结构（`dsh-session/lib/types/types.d.ts:279-282`）为 `turn/end: { turn, reason: TurnEndReason }`，`kind` 在 `reason` 内。实测：用真实形状 `{turn:1, reason:{kind:'completed'}}` 触发监听器，DB 中 0 条记忆；用旧形状 `{kind:'completed'}` 才写入 1 条——**BUG #8 的根因仍在 HEAD 上**，bug 状态仍为 active。
影响链：T1、T3、T4 名存实亡；库中长期只有手工 `memory_add` 条目，这正是 story #16 里"用户看到全是 0"的根因。
修复建议：`const reason = data?.reason ?? data; if (reason?.kind !== 'completed') return;`；smoke 中的假事件同步改为真实形状（目前 smoke 用 `data:{kind:'completed'}` 掩盖了该缺陷，见 test/smoke.mjs:106）。

### P0-2 onRecall 无调用者

`src/service.ts:67` 定义的 `onRecall` 在 `src/` 中**仅有定义、没有调用**（grep 结果唯一命中是注释和自身）。后果：

- `markInjectionUsed` 从不执行 → `injected` 有值、`used` 恒 0 → `hitRate` 恒 0；
- `logReview` 从不执行 → `hitTrend`（基于 reviews）、详情页"命中历史"恒空，「✓ 实际被使用」徽章无数据；
- `reinforceStability`/`decideTier`/`recordHitSession` 从不执行 → `reinforcement_count` 停在 1、tier 永不晋升、S 永不增长（story #8 验收"仅用于回答的记忆 stability 增长"、task #7"强化≥3 且跨≥2 会话"均不成立）。

修复建议：在 `agent/pre-step`（或回合结束事件）里，对**本会话上一轮注入的 id 集合**做"该 id 是否出现在本轮 assistant 文本/工具结果中"的判定，命中才 `onRecall(id, grade, true, now, sid)`；只有注入、未被引用的**不**强化（守住规则 6）。

### P1-1 重复入库

实测：连续 `add` 同一句"决定改用 SQLite"两次，库中 2 条；`extractCandidates` 的去重只在单轮 `found[]` 内比较，跨轮、跨会话完全不判。story #6 验收"语义等价合并、语义冲突旧条失效新条入库"未实现。建议在 `MemoryStore.add` 前用 `normalize(text)` 做 FTS `bm25` 近重复检查（阈值可配置），命中则走 merge（提升 reinforcement/value）。

### P1-2 全量事件捕获

`src/capture.ts:109` `snapshotEvents()` 返回的是会话**全部**事件而非本轮；resume/长会话时，历史用户消息会被重新抽成记忆（且 `turn` 里取 `data.turn`，历史回合的文本混入当轮）。风险是否成立取决于 rc.1 `snapshotEvents` 语义，但当前写法在恢复会话下必然引入过时上下文。建议：用 `turn/start` 记录 turn 起始 seq，只取 `seq > turnStartSeq` 的 user/assistant 事件；或在 `snapshotEvents()` 上按 `turn` 过滤。

### P1-3 指标口径

`src/store.ts:352-368`：`precision = relevant/injected`（relevant 才应含 used 状态，设计 §2.3 定义是"注入中使用的比例/相关性"）；`used` 与 `stale` 都由 `markInjectionUsed` 的按条累计得出，且 `markInjectionUsed` 一次会把**该记忆所有未用注入行**（含跨会话的）全部置 1（`WHERE memory_id=? AND used=0`，无 session 时），多条人工/重放日志会被重复计数放大；`used` 计数不是"被使用条目数"，而是"使用次数/注入次数"。smoke 中 `assert.equal(marked, 2)` 恰好把这一放大写成了期望值。建议改为按 `used=1` 去重计数（同一 memory_id 在同一 session 计一次），并明确 precision = used / injected（或 querySim 过滤后的口径），修复后同步修订 smoke 断言。

### P1-4 审计回滚

- `mutateMemory` 的 `add` 分支（`src/rpc.ts:180`）`logAudit(id,'add',origin,null,{id,text})`，`before=null` → `rollback`（`src/rpc.ts:103`）直接返回 `audit entry has no snapshot`，实测复现。新增记录无法回滚，与 story #17"写操作 100% 有审计、可回滚"不符。
- `correct` 写审计时 `before` 是旧行，`after` 只有 `{id,text}`（新行 id），回滚后旧行恢复 active、新行**不会**失效（旧读取方在 FTS 仍能召回新文本）。实测：rollback 后 `searchByText('版本二')` 仍命中。建议 rollback 同时 tombstone "事后新增的行"或按 op 重建 `valid_to`。

### P1-5 `<` 转义

`src/service.ts:31` `text.replace(/</g,'\\u003c')`：仅转义左尖括号，未转义反斜杠本身。输入 `\u003cscript>` 会得到 `\u005cu003cscript>`，字符串被还原后仍含 `<script>`，与"`<` 转义"的防护目标不一致（dsh-session-reference 的做法是 `serialize>` 再 `replaceAll('<','\\u003c')`，同样未处理反斜杠；此处建议改为先 `replace(/\\/g,'\\\\')` 再转 `<`，或直接 base64/JSON 化）。smoke 只测了裸 `<script>`，未覆盖 `\u003c` 输入，属于测试盲区。

### P1-6 同步钩子规则

`src/capture.ts`：抽取与 `store.add` 安排在 `setImmediate` 之后执行，这一点满足"钩子内只入队"的目标；但 `snapshotEvents()`（遍历会话全量事件）在监听器同步段执行，长会话下会造成钩子抖动。建议把整个读取移入 `setImmediate`，并配合 P1-2 按轮裁剪。

### P2-1 UI 筛选/搜索语义

`src/client.tsx:68` `rpc('listMemories')` 空 payload、后端默认 pageSize=50 且 `listMemories` 不带 page/pageSize（后端默认取前 50 条 `updated_at DESC`；smoke 里验证的是 200 上限，但 UI 没传）。`client.tsx:328-330` 的筛选是在**已加载结果**上做 `text.includes`，不是后端 FTS：a) 状态筛选选 `tombstone/archived` 会得到空列表（后端默认按 updated_at 截断，历史归档条目根本不在前 50 中——这与 bug #7 关闭时观察到的"条目列表只显示近期"一致）；b) 搜索框按字面 `includes`，与后端 `searchByText` 的 token OR 语义不一致；后端 `listMemories` 的 `query` 参数从未被 UI 使用。

### P2-2/3 乐观锁与刷新

`client.tsx:110-115` 取 `state.items.find(...)?.updated_at`，而 `state.items` 可能已过期（`loadList` 只在挂载/手动刷新）；冲突时后端返回 OK 的 `conflict`，前端只把消息塞进 `actionError`，不会重新拉取最新值供用户重试。另有：`LibraryView` 只在 `useEffect` 挂载时刷新一次，`InsightsView` 同理；会话使用后数据不会更新（story #14 验收"命中统计有数据且随使用更新"未达成）。建议接入 `ctx.events` 订阅 `session/event` 或在切换视图/操作后自动刷新（只读刷新，不改状态）。

### P2-4 valid_to/软删除语义

`archive`（store.ts:243）只改 state 不写 valid_to；`forget` 有写 valid_to 但 `restore` 回 null——store 层尚可，但 `decaySweep`（service.ts:111）判定不含 padded 的 `valid_to` 一致性检查（例如 correct 后旧行 `archived`+`valid_to` 有值，新行 active）；`injectionMetrics` 的 stale 判定 `m.state != 'active'` 用 join 会把注入行在记忆被归档后仍计为污染——口径说明里"R<0.2 或失效"的"失效"实际等价于归档，尚算合理，但与"失效写 valid_to 不删行"（task #6）的预期不同，管理面板"归档/恢复"会越权改变历史有效性。建议归档时也写 valid_to，恢复时按审计回滚。

### P2-5 配置未生效

`config.ts` 的 `promoteAfter` 默认 3、`midHalfLifeDays` 默认 3 在 `tier.ts` 中被硬编码 `PROMOTE_REINFORCEMENTS=3`、`MTM_THRESHOLD_DAYS=7` 替代；`injectBudgetChars`/`forgetThreshold`/`topK` 生效，`promoteAfter`/`midHalfLifeDays` 属"挂着但不生效"。story #12"关键参数可调"需补：把 promoteAfter 透传到 decideTier，或删除未使用配置项（减少误导）。

### P3 其他

- `<private>` 处理（capture.ts:31）只删块内文本，块外紧邻的"记住 secret=xxx"仍会被 SECRET_RE 捕获为 `[redacted] KEY=xxx`？——实测 `SECRET_RE` 是 `/KEY...\s*[:=]\s*\S+/i` 匹配 `KEY` 后跟冒号/等号，所以 `记住 KEY: xxx` 会被替换为 `[redacted]`，但 `Remember KEY is xxx`（无冒号）不命中。建议改为对 `<private>` 之外仍需 credential 模式（含 `sk-`、`ghp_`、`AKIA` 等前缀）的过滤。
- `decaySweep`（service.ts:113）遍历 `activeMemories()` 并 `this.store.archive(row.id, now)`，`row.last_review_at` 判 30 天用的是 `created_at`（line 114），task #10 描述"&gt;30天"没有指明以哪个时间起算，代码取 created_at，若期望"最近复习距今 >30 天"则语义不符；请与设计 §4.3 对齐后统一。
- tier.ts:98 `pinned: updated.tier === 'ltm' && updated.kind === 'preference'`：pin 操作过的 semantic 记忆是 ltm 但 `pinned` 为 false，下一次强化时 `decideTier` 仍可能按稳定性降回 mtm？——不会，`decideTier` 只在对称 `rank` 升序时返回，原 tier 保留；但当它没有 pin 标记时，`memory_pin` 后的条目在 decaySweep 中不会被豁免（swweep 只看 R/value/age，不看 tier），即 pin 说"不衰减"但 sweep 仍会把它归档——需在 sweep 内跳过 ltm/pinned。
- T28 标 done 的质检：`getHitTrend` 读 `reviews`（但 onRecall 从不调用 → 永远空）；`rollback` 对 add 场景不可用；`recentSnippets` 名为"最近会话挑一句"实际读的是记忆库（语料来源不对，不算错但名不副实）。

## 三、与禅道任务验收的逐项核对

| Story | 结论 | 关键缺口 |
|---|---|---|
| #6 捕获与写入 | ❌ 未验收 | P0-1（捕获全灭，BUG #8 open）、P1-1（不去重合并）、P1-2（全量事件） |
| #7 存储 | ✅ 基本通过 | 0600、FTS5、bi-temporal 实现正确；`valid_to` 归档语义待统一（P2-4）；晋升规则被映射到硬编码阈值（P2-5） |
| #8 遗忘与巩固 | ❌ 未验收 | P0-2（无强化、无 used 标记）、P2-4（sweep 口径） |
| #9 召回与注入 | ⚠️ 部分通过 | 首轮注入、预算、fail-open 可用；`<` 转义不完整（P1-5）；偏好"always-on"注入绕开了 topK/预算的一致性（注入数量=偏好条数+topK，不封顶于注入预算的外部检查，`wrapUntrusted` 只按字符预算截断，可能把 scored 全部截掉而只剩偏好——可接受但需说明） |
| #10 用户控制 | ✅ 通过 | forget/pin/correct/explain 工具齐全且软删除；pin 不衰减的语义只在 tier 层，sweep 未豁免（见上） |
| #12 配置 | ⚠️ 部分通过 | P2-5 两项配置未生效 |
| #13 插件交付 | ✅ 真机验收过 | `inject` 为具名导出、patch `insert` 语法正确（bug #1/#2 已 close） |
| #14 可视化 | ⚠️ 部分通过 | 列表/来源/统计/曲线 UI 已实现；P2-1 筛选语义、P2-3 不自动更新、P1-3 指标口径 |
| #15 字段解释 | ✅ 通过 | tooltip 与 R% 已实现 |
| #16 零值空态 | ✅ 通过 | InsightsView 空态文案到位 |
| #17 面板融合 | ⚠️ 部分通过 | 两视图、抽屉、测试模式、mutateMemory、审计均在，但 P1-4 回滚不完整、P2-2 乐观锁交互、T28 的 done 标签与实测（getHitTrend 恒空/add 不可回滚）不符 |

## 四、给开发者的修复顺序（与禅道 Bug 一一对应）

> 状态：2026-11-21 已全部提单。对照表见 [CODE-REVIEW-BUGS.md](CODE-REVIEW-BUGS.md)。每条修复须走 AGENTS.md 闭环：start → 修 + tsc/build + commit（带 bug ID）→ resolve(fixed) → 验证通过 close。

1. **#31**（P0，story #6）：`capture.ts:104` 改为判 `data.reason.kind`（兼容旧 `data.kind`）；同步修正 `test/smoke.mjs:106` 假事件为真实形状。验收：真实形状 turn/end 产生 1 条带 `source_session` 的记忆。
2. **#10**（P0，story #8）：把注入 id 集合落库/内存表，在后续轮判定 assistant 是否引用，命中才 `onRecall(id,3,true,now,sid)`；仅注入不强化（规则 6）。
3. **#13**（严重）+ **#30**（低）：`injectionMetrics` 按 memory_id+session 去重计 used，precision 口径对齐设计 §2.3；smoke 断言同步更新。
4. **#16 + #17**（严重，安全）：wrapUntrusted 先转义反斜杠再转 `<`（或走 tag-safe JSON）；SECRET_RE 扩展 sk-/ghp_/AKIA/PWD= 等。
5. **#11 + #12**（严重，story #6）：turn/end 只处理本轮事件；写入前近重复检查与合并/纠正。
6. **#14 + #15**（严重，story #17）：审计记录完整行快照；add 可回滚（tombstone 新行）；correct 回滚联动新旧两行。
7. **#18/#19/#20/#24/#25/#26/#27/#23/#28/#29**（中低）：previewRecall 候选口径、pin/ltm 豁免、配置透传、列表筛选下推、冲突刷新、自动刷新、archive 写 valid_to、趋势数据源、sweep 年龄口径、文案修正。

## 五、边界与未验证项（说明给开发者）

- 未修改任何源码；未在 `/root/.dsh` 写文件（沙箱限制），因此未经真实 web 装载验证。
- UI 视觉未验证；smoke 只做 Node 层断言。
- 禅道状态：本次提单共 21 条 active（#31, #10~#20, #23~#30；另有历史遗留 #8/#9 仍 active）+ 2 条合并关闭（#21/#22）；BUG #8 因状态为 active 无法 activate，以 #31 复核同一根因。
- P1-6（同步钩子内全量读取）与 pinned 推断两项未单独提单，已在此报告与相关 bug 的修复建议中注明。
