# AGENTS.md — dsh-memory 开发规范

## 项目定位
独立 Cordis 插件包，通过 peerDependencies 引用已发布的 @deepseek-ai/* 包，**不在本目录内修改 deepseek-harness 源码**。源码仓库在 ../deepseek-harness（仅供查阅，不直接改动）。

## 必读
- 完整设计：Obsidian vault `dsh/DSH-04-记忆功能-完整方案.md`
- 技术调研：Obsidian vault `dsh/DSH-05-侧边栏入口实现调研-dsh-ssh-workspaces.md`
- 实施方案：Obsidian vault `dsh/DSH-06-记忆可视化实施方案-产品UIUE技术.md`
- 传输层铁律：Obsidian vault `dsh/DSH-07-原生RPC传输层真机事实.md`
- 版本/事故/根因：仓库 `CHANGELOG.md`
- 禅道：产品 dsh 需求 #6~#17、任务 #1~#29、bug #1~#33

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
10. **插件永远不要注册 /api 的 rpc.interceptor**（gateway 独占，重复注册 effect body 抛错使插件 fiber FAILED，宿主 web 崩溃——bug #32 事故）。
11. **插件只能通过 `./typert` host-face artifact（typert-host.ts）让 typert-loader 在宿主 realm 注册 descriptor**——插件 fiber 内的 `ctx.typert.local.register` 被 realm 隔离，gateway 看不到。
12. **带参端点的 client payload 必须为 `{args:{input:{...}}}`**（gateway remoteRequest 强校验）；无参端点必须为 `{args:{}}`。参数字段名 = descriptor parameters[0].wire。
13. **`dsh plugin remove → add` 循环会丢失 bundle patch 注入**——add 后必须手动检查 cordis.patch.yml 是否仍包含插件行，丢失则手动追加并重启。

## 命名与提交
- 包名 dsh-memory；任务用禅道 ID 引用（如 T15=task #15）。
- commit 消息必须带禅道 ID，格式：`<type>: <摘要> (T<id>)` 或 `refs #<id>`。
- 不要在本目录提交 deepseek-harness 仓库内容。

## 禅道驱动的开发闭环（执行态的唯一事实源 = 禅道）

**总原则**：禅道是"任务做没做、做到哪、有没有 bug"的唯一事实源；Obsidian 是"设计与知识"的唯一事实源；git 是"代码变更历史"的事实源。三者分工，**禁止把执行状态抄进 md 文档**（版本历史/事故根因进 `CHANGELOG.md`；流程状态不进 vault；仓库内 docs 同理）。

### 闭环的七个环节（每个任务都要走完）
1. **读需求/分析任务**：`zentao --format json story get <id>` 读 spec/验收；`zentao --format json task list 4` 看任务与依赖。
2. **拉取任务（start）**：`zentao task start <id> --task-id <id> --real-started '...' --assigned-to admin`。
3. **开发 + git 提交**：写代码 → `tsc --noEmit` → `build` → commit（带禅道 ID）。
4. **报进度/完成（finish）**：`zentao task finish <id> ...`——**任务/需求/bug 的终态操作（task close/story close/bug close）一律由用户确认后执行，我只提交证据标"待用户确认"**。
5. **测试**：`test/smoke.mjs` + 打包装机。发现缺陷 → 提 bug。**测试环境一律以 dsh-harness-test 为准**。
6. **提/修 BUG（bug 闭环）**：提 → 修 + commit（带 bug ID）→ resolve(fixed) + 整理证据 → **close 由用户执行**。
7. **docs 收尾**：版本变更进 `CHANGELOG.md`；架构/设计进 Obsidian；执行状态进禅道。

### 文档更新规则
| 信息类型 | 写到哪里 | 不写到哪里 |
|---|---|---|
| 版本变更/事故根因/根因分析 | 仓库 `CHANGELOG.md` | 不写进 AGENTS.md |
| 架构/算法/设计决策 | Obsidian `dsh/DSH-0*.md`（REST API PUT） | 不写仓库 docs 的"状态"字段 |
| 需求/任务/bug 的执行状态与工时 | **禅道**（唯一） | 不写进任何 md |
| 代码变更历史 | git commit | 不复制进 md |
| 构建/安装/配置命令 | 仓库 `README.md`、`SMOKE.md` | 不放设计全文 |
| 资料访问入口（API 地址、索引） | 仓库 `NOTES.md`（key 用 `$OBSIDIAN_KEY`） | 不放凭据、不放全文 |
| 开发规范与闭环流程 | 本文件 `AGENTS.md` | 不放具体状态数据 |

### 禅道 CLI 速查
- 读：`zentao --format json story get <id>` / `task get <id>` / `bug get <id>`
- 列表：`zentao --format json task list 4` / `story list --scope executions --scope-id 4` / `bug list --scope products --scope-id 1`
- 流转：`task start|update|finish|close` / `bug create|confirm|resolve|close|activate`
- 写操作前先确认字段必填项（`zentao <cmd> --help`）。
