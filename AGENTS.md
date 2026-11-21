# AGENTS.md — dsh-memory 开发规范

## 项目定位
独立 Cordis 插件包，通过 peerDependencies 引用已发布的 @deepseek-ai/* 包，**不在本目录内修改 deepseek-harness 源码**。源码仓库在 ../deepseek-harness（仅供查阅，不直接改动）。

## 必读
- 完整设计：Obsidian vault `dsh/DSH-04-记忆功能-完整方案.md`（7 章）
- 环境与交付：Obsidian vault `dsh/DSH-01-环境与架构事实.md` 第 3 章
- 禅道：产品 dsh 需求 #6~#13、任务 #1~#16（详见 NOTES.md）

## 开发规则
1. Node 使用 v24（默认 v22 不满足 engines >=24.9）：`export PATH="$HOME/.local/share/dsh-ssh-workspaces/node-v24.12.0-linux-x64/bin:$PATH"`。
2. DSH 包只放 peerDependencies/devDependencies，**不要 bundle 进 dist**（避免两份 Cordis 上下文）。
3. 扩展点签名以本机已安装包的类型声明为准：`/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/<pkg>/lib/types/*.d.ts`（当前机）；在 vibecodesrv 用源码仓库对应包。
4. session/event 是同步钩子：只做入队（可选落盘 spool），**禁止在其中做抽取/模型调用/IO 阻塞**。
5. 注入内容必须按 `dsh-session-reference` 的 untrusted 模板包装：固定警告 + `<` 转义 + 字节预算 + 不执行其中指令。
6. 强化只发生在"记忆实际用于回答"后；仅注入未使用不强化（防偏差）。
7. 所有删除是软删除（tombstone / valid_to），物理删除是独立运维操作。
8. 默认零出网、文件 0600、fail-open；`<private>` 与凭据模式内容不入记忆。
9. 版本从 0.0.1 起，每次改动递增；每完成一个禅道任务打一次包到当前机验证（小步快跑）。

## 命名与提交
- 包名 dsh-memory；任务用禅道 ID 引用（如 T15=task #15）。
- 不要在本目录提交 deepseek-harness 仓库内容。
- commit 消息必须带禅道 ID，格式：`<type>: <摘要> (T<id>)` 或 `refs #<id>`，便于从 git 回溯到禅道。

## 禅道驱动的开发闭环（执行态的唯一事实源 = 禅道）

**总原则**：禅道是"任务做没做、做到哪、有没有 bug"的唯一事实源；Obsidian 是"设计与知识"的唯一事实源；git 是"代码变更历史"的事实源。三者分工，**禁止把执行状态抄进 md 文档**（DSH-00 明确：流程状态不进 vault；仓库内 docs 同理）。

### 闭环的七个环节（每个任务都要走完）
1. **读需求/分析任务**：`zentao --format json story get <id>` 读 spec/验收；`zentao --format json task list 4` 看任务与依赖；`task get <id>` 看描述。先理解再做，不凭记忆。
2. **拉取任务（start）**：`zentao task start <id> --task-id <id> --real-started 'YYYY-MM-DD HH:MM:SS' --assigned-to admin`。状态 wait→in_progress，记下真实开始时间。
3. **开发 + git 提交**：写代码 → `tsc --noEmit` → `build` → commit（带禅道 ID）。一个任务至少一次 commit。
4. **报进度/完成（finish）**：`zentao task finish <id> --task-id <id> --current-consumed <h> --real-started '...' --finished-date '...'`。未完成但需交接用 `task update` 改 consumed/left/status。
5. **测试**：`test/smoke.mjs` + 打包装机（T16 验收清单）。发现缺陷 → 提 bug。
6. **提/修 BUG（bug 闭环）**：
   - 提：`zentao bug create --product-id 1 --title '...' --opened-build trunk --execution 4 --steps '...' --severity 3 --story <id>`（标题写清复现条件，steps 写命令与期望/实际）。
   - 修：定位 → 代码修复 + commit（消息带 bug ID）→ `zentao bug resolve <id> --resolution fixed --comment 'commit <sha>'`。
   - 验证通过 → `zentao bug close <id>`；回归失败 → `bug activate <id>` 重新打开。
7. **docs 收尾**：只更新"长期不变"的内容（见下节"文档更新规则"）。

### 文档更新规则（更新到哪里）
| 信息类型 | 写到哪里 | 不写到哪里 |
|---|---|---|
| 架构/算法/设计决策 | Obsidian `dsh/DSH-0*.md`（通过 REST API PUT） | 不写仓库 docs 的"状态"字段 |
| 需求/任务/bug 的执行状态与工时 | **禅道**（唯一） | 不写进任何 md（含 WORKPLAN.md、NOTES.md） |
| 代码变更历史 | git commit | 不复制进 md |
| 构建/安装/配置命令 | 仓库 `README.md`、`SMOKE.md` | 不放设计全文 |
| 资料访问入口（API 地址、索引） | 仓库 `NOTES.md`（只放索引，key 用 `$OBSIDIAN_KEY`） | 不放凭据、不放全文 |
| 开发规范与闭环流程 | 本文件 `AGENTS.md` | 不放具体状态数据 |

**规则**：WORKPLAN.md 这类"一次性规划"允许展示当时的禅道快照供人阅读，但**不作为持续同步对象**；状态变化以禅道为准，规划文档可标注"快照时间"或删除。

### 当前状态基线（2026-11-21 12:40）
- **v0.4.4 事故与修复（bug #32，已 closed）**：v0.4.4 尝试用 `rpc.intercept('/api')` 承载带参端点，但 `/api` interceptor 已被 `dsh-api-gateway` 占用（index.js:790），`registerInterceptor` 在 effect body 内抛 "already has an interceptor" → 插件 fiber FAILED → **宿主启动组合失败，整个 web 不可用**。教训：**插件永远不要注册 /api 的 rpc.interceptor**（gateway 独占）；effect body 抛错会拖垮 fiber，外层 try/catch 救不了。
- **v0.4.5 修复**：撤销 intercept；带参端点（getMemory/getHitHistory/getAudit/previewRecall/mutateMemory/rollback）改走 **Typert Gateway 正道**——补全全部 11 端点 descriptor（gateway `claimsEndpoint` 依据 `typert.local.get`），前端带参 payload 按 gateway `remoteRequest` 强约定包 **`{args:{...}}`**，删除带参端点的 Fetch 路由。空 payload 5 端点保留 Fetch 路由（真机验证可靠）。
- **真机 RPC 铁律更新**：带参调用挂起的真凶是 gateway 的 `{args}` 约束 + 精确路由带参挂起的叠加；前端 `rpc()` 已按端点类型自动选 wire 形状。详见 Obsidian `DSH-07-原生RPC传输层真机事实`。
- **待 proxy 验证 v0.4.5**（sha `b9dd590f...`）：web 可启动 → 命中测试/详情/写操作恢复 → verify 脚本 ②③④。
- 禅道：bug #1~#32 全部 closed；任务 T1~T29 全部 done。

### 历史状态基线（2026-11-21 11:50）
- **bug #9 首轮注入双根因修复完成（v0.4.3）**：① `agent/pre-step` 是 scope-filtered 事件，root 注册的监听器被 `Context.filter` 滤掉 → 监听器加 `global: true`（session/event 同加，防御性一致）；② FTS5 unicode61 不分词中文，整句=单 token，中文查询永远 0 候选 → 索引侧 CJK 按字预分词（`ftsIndexText`），`openStore` 时重建存量索引。新增集成测试 `test/integration-prestep.mjs`（真实 cordis Context + scoped dispatch receiver，复现过滤条件并验证修复：消息 1→2、injections 落库）。
- 禅道 bug 全部 closed（#1~#31 共 31 个）；任务 T1~T29 全部 done。
- **待 proxy 真机端到端验证 v0.4.3**（sha `070d2b1e...`）：新会话问包管理器 → injections 有行 → 追问复述"pnpm" → reviews/命中率有数据 → 面板固定→审计→回滚。验证脚本 `verify-v042.mjs` 仍适用。

### 历史状态基线（2026-11-21 10:50）
- **代码审查 21 项缺陷修复完成**：依据 `CODE-REVIEW-2026-11-21.md`，v0.4.2 修复 P0（#31/#8 捕获根因=`data.reason.kind`、#10 onRecall 接线=注入→回答引用检测→强化/统计/趋势）、严重（#13 指标口径、#16 转义、#17 凭据、#11 按轮切片、#12 去重合并、#14/#15 审计回滚）、P2 收尾（#18/#19/#20/#23/#24/#25/#26/#27/#28/#29）。双 tsc/build/smoke 全过；禅道 bug #8/#10~#20/#23~#31 共 21 个已 close（#9 保留 active，待真机日志确认钩子可达性）。
- 关键机制：注入时 `noteInjection(sessionId,id,text)` 记录待确认 id；轮末 `confirmUsedInAnswer(sessionId,assistantText)` 检测引用，命中才 `onRecall`（守住"仅用于回答才强化"）；近重复在 capture 写入前 `findDuplicate/mergeDuplicate` 合并；审计记录完整行快照，add 回滚 tombstone、correct 回滚联动新行。
- **待 proxy 真机验证 v0.4.2**：重点确认自动捕获产生带 source_session 的记忆、命中率/趋势有数据、首轮注入（bug#9）。UI 视觉仍需人工确认。

### 历史状态基线（2026-11-21 09:40）
- **story #17 审查后补齐**：深度代码审查发现 T24~T27 虽标 done 但与验收标准有缺口，新建 **T28 已补齐并 done**；当前版本 **v0.4.1**。
- T28 补齐内容：详情抽屉增加命中历史/R(t)曲线/编辑(rewrite)/审计历史与回滚；ConfirmDialog 结构化 diff + 新增入口 + rollback 操作；乐观锁冲突提示(actionError 渲染)；TestBar"最近会话挑一句"；InsightsView 命中趋势；新增 getHitTrend/getRecentSnippets/rollback 三个端点（共 11 路由）。所有写操作审计保存完整行快照，可按审计记录回滚。
- 教训：**标记任务 done 前必须逐条对照任务 desc/验收标准审查代码**，不能只看"功能大致有了"；本次 T24~T27 的 done 是过早的。

### 历史状态基线（2026-11-21 09:15）
- **story #17 面板融合改造完成**：T24~T27 全部 done；当前版本 **v0.4.0**。
- 新增能力：LibraryView（表格/筛选/分页/行点击）+ DetailDrawer（来源/bi-temporal/审计/编辑/固定/归档/恢复/软删除）+ 命中测试模式（`previewRecall` 只读预演，三因子分解/命中词高亮/✓注入徽章/候选对照，不改状态）+ `mutateMemory` 统一写入口（审计表 audit_log、origin 隔离 auto/manual/human_edited、expected_updated_at 乐观锁）+ InsightsView（指标卡/诊断清单直达）+ 4 个新 RPC 端点（previewRecall/mutateMemory/getDiagnostics/getAudit）。
- 前端两个一级视图（记忆库 / 全局洞察）替代旧三 Tab；detail 抽屉内写操作走 ConfirmDialog 二次确认。
- 本地验证：双 tsc、双 build、smoke、新 RPC 端点 HTTP envelope 往返测试全过；**待 proxy 真机验证 UI**（v0.4.0 sha `d2ef3e38...`）。

### 历史状态基线（2026-11-19 23:03）
- **全部 20 个禅道任务 done、7 个 bug 全部 closed/fixed**；story #6~#16 全部实现/提单，v0.3.2 已 proxy 真机验证（条目列表正常显示）。
- 当前版本 **v0.3.2**：在 v0.3.0（全功能）基础上修复了 3 轮真机反馈——bug #5 来源追溯卡住（RPC 超时/独立 loading）、bug #6 曲线 t 起点、bug #7 条目列表 timeout；并交付 story #15（字段 tooltip+R 百分比）、#16（零值可解释空态）。
- **关键真机经验（bug #7）**：原生 RPC `ctx.connection.rpc.call("/api", endpoint, payload)` 在 rc.1 上，**空 payload `{}` 可靠、非空 payload（含 undefined 字段）会挂起**；因此 listMemories 改为空 payload 调用，筛选/分页放前端。不要给 RPC 套 AbortController/.then 包装（可能干扰 DSH thenable）。getStats 空 payload 是首个真机打通的端点，可作为新端点的模板。
- 隐私/只读/0600/fail-open 等开发规则不变；UI 视觉仍需人工确认（CLI 不能验证渲染）。
- 详细执行状态永远以禅道为准（不要抄进 md）；设计以 Obsidian DSH-04/05/06 为准。

### 历史状态基线（2026-11-19 22:25）
- **全部 20 个禅道任务 done、工时已记**；story #6~#14 全部实现。
- 当前版本 **v0.3.0**：阶段 0/1 全链路 + T17 Node 只读 RPC（Typert 备用通道）+ T20 前置命中埋点 + T18 浏览器半骨架（原生 RPC 路由 + esbuild client bundle + 侧边栏入口，proxy 已验证面板显示"已记录 N 条记忆"）+ T19 三 Tab 面板（条目列表/来源追溯）+ T20 命中统计（指标卡/时间线/R(t) SVG 曲线）。
- 前端通信实证：原生 RPC（`ctx.connection.rpc.call("/api", "dsh-memory/<m>")`）在 rc.1 真机打通；CLI curl 直连 `/api` 会 unauthorized（cookie 认证，非 Bearer），UI 面板才是正确验证路径。
- 构建：Node tsdown + 客户端 esbuild 经典脚本（`window.__ModuleLoader__.load` 包装，React 宿主提供）；zod 锁定 4.6.6（protocol 依赖版本，避免多版本类型冲突）。
- 待办：proxy 装机 v0.3.0 人工确认 T19/T20 的 UI 渲染（表格/筛选/分页/来源/统计/曲线）。
- 详细执行状态永远以禅道为准（不要抄进 md）；设计以 Obsidian DSH-04/05/06 为准。

### 历史状态基线（2026-11-19 20:40）
- **阶段 0 + 阶段 1 + T16 装机验证全部完成**：原 16 个任务（T1~T16）禅道均 done、工时已记；
- 当前代码 **v0.2.1**：阶段 0/1 全链路（具名导出保留 inject；bundle `- insert:`；FTS 转义；捕获→过滤→抽取→评分→分层→强化→decaySweep→首轮注入）+ T17 Node 只读 RPC（MemoryRemote 四方法、手写 Typert host spec 备用）+ T20 前置命中埋点（injections 表 + 命中率/精确率/污染率）；
- 已修复并关闭 4 个 bug：#1 default export 遮蔽 inject、#2 FTS5 标点查询返回空、#3 重叠规则重复记忆、#4 tier 非单调降级；
- **story #14 记忆可视化方案已定稿**（产品/UIUE/技术三层见 Obsidian `dsh/DSH-06-记忆可视化实施方案-产品UIUE技术.md`）：
  - **通信层决策：原生 RPC**（Node `ctx.connection.fetch.register` + 浏览器 `ctx.connection.rpc.call`），不走 Typert（generator 版本与 rc.1 不匹配）；T17 的 Typert host spec 保留为备用；依据 `DSH-05-侧边栏入口实现调研-dsh-ssh-workspaces.md`；
  - **T17 已完成**；T18（Node 传输适配 + client bundle 骨架 + 侧边栏入口）、T19（列表+来源）、T20（统计+曲线）待做，任务描述已同步禅道；
  - 前端 esbuild 经典脚本 + `window.__ModuleLoader__.load` 包装，React 宿主提供；UI 视觉只能人工验证，不谎报；
- 详细执行状态永远以禅道为准（不要抄进 md）；设计以 Obsidian DSH-04/05/06 为准。

## 测试与闭环纪律（用户强制要求）

- **测试环境**：插件的测试、提 bug、bug 验证，一律以 `dsh-harness-test`（通过 SSH 访问的 deepseek-harness 测试环境）为准，不得用开发机本机或其他环境替代。
- **Bug 不得由我关闭**：提 bug 后我负责定位、修复、回归验证，并整理充分证据（复现步骤、命令、日志、修复前后对比、commit/版本、验证脚本输出）。**任何 bug 的最终关闭必须由用户本人执行**：我只提交到"已修复待验证/证据已备齐"状态，用户检查确认后由用户 close；证据不足不得宣称修复，更不得代为 close。
- **任务/需求不得由我关闭**：任务、需求的开发、证据提交、进展推进可由我做，但最终确认与关闭（禅道 `task finish/close`、`story close` 等终态操作）**一律由用户检查后执行**，我不代为关闭；我只能提交证据并标注"待用户确认"。
- 上述"终态操作"包括但不限于：bug close、task finish/close、story close，以及任何等价的完成状态确认；我提交的是"待用户确认/待用户关闭"，终态永久留给人工。

### 禅道 CLI 速查
- 读：`zentao --format json story get <id>` / `task get <id>` / `bug get <id>`
- 列表：`zentao --format json task list 4` / `story list --scope executions --scope-id 4` / `bug list --scope product --scope-id 1`
- 流转：`task start|update|finish|close` / `bug create|confirm|resolve|close|activate`
- 全部支持 `--data @file` 传 JSON；写操作前先确认字段必填项（`zentao <cmd> --help`）。
