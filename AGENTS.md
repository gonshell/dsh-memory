# AGENTS.md — dsh-memory 开发规范

## 项目定位
独立 Cordis 插件包，通过 peerDependencies 引用已发布的 @deepseek-ai/* 包，**不在本目录内修改 deepseek-harness 源码**。源码仓库在 ../deepseek-harness（仅供查阅，不直接改动）。

## 必读
- 完整设计：Obsidian vault `dsh/DSH-04-记忆功能-完整方案.md`
- 技术调研：Obsidian vault `dsh/DSH-05-侧边栏入口实现调研-dsh-ssh-workspaces.md`
- 实施方案：Obsidian vault `dsh/DSH-06-记忆可视化实施方案-产品UIUE技术.md`
- 传输层铁律：Obsidian vault `dsh/DSH-07-原生RPC传输层真机事实.md`
- 版本/事故/根因：仓库 `CHANGELOG.md`
- 交付节奏/批次冻结：`docs/ops/DELIVERY-RHYTHM.md`
- 语义判定决策表（噪声/约定/抽取）：`docs/tech/TECH-memory-linguistic-decision-table.md`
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
9. **版本按批次递增，不按单个 bug**：批次结束才 tag/打包；禁止为单 bug 碎发版本（见「批次交付」）。
10. **插件永远不要注册 /api 的 rpc.interceptor**（gateway 独占，重复注册 effect body 抛错使插件 fiber FAILED，宿主 web 崩溃——bug #32 事故）。
11. **插件只能通过 `./typert` host-face artifact（typert-host.ts）让 typert-loader 在宿主 realm 注册 descriptor**——插件 fiber 内的 `ctx.typert.local.register` 被 realm 隔离，gateway 看不到。
12. **带参端点的 client payload 必须为 `{args:{input:{...}}}`**（gateway remoteRequest 强校验）；无参端点必须为 `{args:{}}`。参数字段名 = descriptor parameters[0].wire。
13. **`dsh plugin remove → add` 循环会丢失 bundle patch 注入**——add 后必须手动检查 cordis.patch.yml 是否仍包含插件行，丢失则手动追加并重启。

### 开发前（先读、再设计、后编码）
- **先读**：story verify/spec + task desc + 相关 `DSH-0X` 设计 + 既有 `TECH-*`/`REVIEW-*`/`CHANGELOG`；列出待满足 AC、未知项与依赖。
- **再设计**：写 `docs/tech/TECH-<task>.md`（AC 映射、不变式/决策表、失败态与降级、测试矩阵、回滚、批次范围）；**非小改须用户确认方案后再编码**。
- **深度思考三问**：属于哪类边界？同类变体有哪些？哪条不变式最容易被破坏？答不清不改代码。
- 小改可缩短设计，但**不得跳过阅读与自检**；设计未过不提审。

### 批次交付（硬规则）
- **一批 = 一次审查 = 一个 build = 一张测试单**；批次内可多 commit，结束才 tag/打包。
- **提审前自检**：双端 tsc → build → test → preflight → 契约/对抗矩阵；未过不提审。
- **判定类改动先改决策表**；同一规则被同类问题打回 2 次 → 停止补丁，做结构 redesign。
- **审查后冻结**：approved → build → 测试；提审后/测试期不改代码；仅剩 P3 即进测试，P3 转下一迭代。
- 细则：`docs/ops/DELIVERY-RHYTHM.md`；判定表：`docs/tech/TECH-memory-linguistic-decision-table.md`。

## 命名与提交
- 包名 dsh-memory；任务用禅道 ID 引用（如 T15=task #15）。
- commit 消息必须带禅道 ID，格式：`<type>: <摘要> (T<id>)` 或 `refs #<id>`。
- 不要在本目录提交 deepseek-harness 仓库内容。

## 角色与协同（AI 四角色 + 用户验收）

### 角色定义
| 角色 | 标签 | 拥有对象 | 可推进 | 禁止 | 产出物 |
|---|---|---|---|---|---|
| **AI产品师** | `[AI-产品师]` | story | draft→active；需求变更（新建变更 story 链接原 story） | 不 close story；不改已确认的 verify | 需求分析 md、story spec/verify |
| **AI开发者** | `[AI-开发者]` | task、bug(修复侧)、build | task start→doing→finish；bug confirm/resolve(fixed)；build create；**主提测**（基于自建 build 提交测试单） | 不 close task/bug；不改 verify；**无审查通过不得建 build** | 技术方案 md、commit、build |
| **AI代码审查** | `[AI-审查]` | 审查报告、缺陷 bug | 出具结论（通过/有条件通过/不通过）；提审查发现的 bug | **不改代码（只审）**；不 close bug；审查未通过不得进入构建 | `docs/review/REVIEW-*.md` |
| **AI测试员** | `[AI-测试员]` | testcase、testtask(**含自提测**)、bug(提交侧) | 建用例；执行用例(pass/fail/block)；提 bug；bug 验证结论；**基于已有 build 按 S1~S6 场景自提测试单（辅提测）** | 不 close bug；不判"验收通过"；**自提测不得新建 build、不得绕过审查门禁** | 用例、执行记录、bug、测试报告初稿、自提测试单 |
| **用户（验收人）** | — | 一切终态 | 确认需求/技术方案；close task/bug/story；生成正式测试报告；建 release；验收产品 | — | 确认记录 |

**账号与追溯**：AI 四角色共用禅道 `admin` 账号，所有写操作备注/描述**必须打角色标签**（`[AI-开发者]` 等）。

### 六条门禁（硬规则）
1. **无 verify 的 story 不得进入开发**——验收标准是测试用例的唯一来源。
2. **无审查通过结论不得建 build**——AI 代码审查是构建前的强制门。
3. **build 名 = 版本号**（如 `v0.5.13`），构建与 tag 不搞两套。
4. **bug close / task close / story close / 回归失败 activate——只能由用户执行**。
5. **bug 修复必须挂 commit**（commit 消息带 bug ID）。
6. **测试单必须有 build；测试员自提测必须标注场景(S1~S6)+触发原因+依据，且不得新建 build、不得绕过审查门禁**。

### 测试六条（AI-测试员方法规范）
1. **用例来源 = story verify**：逐条对照 verify 建用例（正例+反例+边界），不得以 developer 的 testtask 修复清单代替验收标准。
2. **验证闭环，不止输入**：确认产出被下游真正使用（例：LLM 的 value_score 是否影响 tier/衰减，而非只写进库）。
3. **先验覆盖范围**：确认样本进入被测逻辑窗口（cap/分批/过滤），否则误判为功能缺陷。
4. **LLM 异步等 ≥10s** 再判 fail；抽取/整理/描述段均异步。
5. **测试数据隔离**：构造数据只写独立库或打 `[TEST]` 标记；不得污染主库与画像槽位。
6. **通过 ≠ 用户可用**：以用户感知复核（画像是否随记忆更新、难度是否为有意义值），不接受"接口返回 200"式通过。

### 测试单发起双轨机制

| 轨道 | 发起者 | 场景 | 约束 |
|---|---|---|---|
| **主提测** | `[AI-开发者]` | 常规：审查通过 → build create → 提交测试 | 基于自建 build；正常开发闭环 |
| **辅提测（自提测）** | `[AI-测试员]` | S1 bug 修复回归 / S2 验收补测 / S3 发布前独立评估 / S4 周期性回归 / S5 开发者漏提或不可用 / S6 跨 build 对比 | **必须基于已有 build**；不得新建 build；desc 必须标注 `[AI-测试员][自提测-Sn]` + 触发原因 + 依据（审查报告/commit/bug ID/用户要求）；自提测后在相关 bug/story 备注留测试单 ID 形成双向追溯 |

**为什么双轨**：build 仍由开发者产出（打包是研发动作）；但测试活动的发起不应被开发者单点阻塞。质量验证需要"第二双眼睛"，测试员对回归/补测/独立评估有自主发起权。这**不侵犯终态边界**——bug/task/story close 与正式报告生成仍由用户执行。

## 完整流转（九环节）

```
① 需求   你提想法 → [AI-产品师] story(spec+verify) + REQ md + Obsidian 背景
         → 你确认需求
② 分解   [AI-产品师] 分解 task（每 task 引 AC 编号）
③ 方案   [AI-开发者] task start → TECH md → 你确认技术方案
④ 开发   [AI-开发者] 编码 → tsc/build → commit → task finish(附证据)
⑤ 审查   [AI-审查] 逐条对照 AC + 铁律 + .d.ts + 真机契约 → 出结论
         ├─ 不通过: 提 bug(P0/P1) → [AI-开发者] 修 → 回 ⑤（批内修完）
         └─ 通过/仅剩P3: 门禁放行 → 冻结版本
⑥ 提测   [AI-开发者] build create（批次版本=build名）→ 主提测 → 生成测试单（只指该 build）
    └─ 辅提测: [AI-测试员] 基于已有 build + S1~S6 自提测试单（标注场景+依据；不改 build）
⑦ 测试   [AI-测试员] 关联用例 → 执行 → 记录结果（代码冻结，不改指 build）
         ├─ 失败: 提 bug → [AI-开发者] 新批次修 → [AI-测试员] 验证 → 你 close
         └─ 全通过
⑧ 报告   [AI-测试员] 出 REPORT md（通过率/遗留bug）→ 你生成禅道正式测试报告
⑨ 验收   [AI-测试员] 无 → 你 close task/story + 建 release + 验收产品
         → [AI-开发者] RELEASE/BUILDS/CHANGELOG 落本地 md
```

## 文档三库分工（一个事实只有一个权威）

**判定原则**：会「变」的状态只进禅道；长期知识进 Obsidian；可执行细节与证据进本地 md。

| 内容 | 禅道（状态/验收权威） | Obsidian（知识权威） | 本地 md（细节/证据权威） |
|---|---|---|---|
| 需求背景 | story spec | `dsh/DSH-REQ-*.md` | `docs/req/REQ-*.md` |
| 验收标准 AC | **story verify** | — | REQ 内 AC 编号副本 |
| 需求变更 | 新变更 story（链接原） | 变更理由 | 原 REQ + 新 REQ 链接 |
| 产品设计 | — | **`DSH-0X`（DSH-04/06）** | 只留指针 |
| 技术方案 | task desc 摘要 | 架构摘要 | **`docs/tech/TECH-*.md`** |
| 算法/机制/真机铁律 | — | **`DSH-04`/`DSH-07`** | — |
| 代码审查 | 缺陷→bug；结论摘要进 task 备注 | — | **`docs/review/REVIEW-*.md`** |
| build | **build 对象** | — | `release/BUILDS.md` 一行 |
| 测试用例 | **testcase 对象** | — | `test/CASES-*.md` 副本 |
| 测试单(发起方式) | **testtask 对象；desc 标注主提测/自提测-Sn** | — | REPORT 头部注明发起轨道 |
| 用例执行结果 | **testtask 记录** | — | `test/REPORT-*.md` 明细 |
| Bug | **bug 对象全文** | — | — |
| 测试报告 | 正式（系统生成） | — | **`test/REPORT-*` 明细** |
| release | **release 对象** | — | `release/RELEASE-*.md` |
| 版本历史/事故根因 | — | 机制教训可进 DSH-07 | **`CHANGELOG.md`** |
| 打包/装机/冒烟 | — | — | **`SMOKE.md`** |
| 部署运维 | — | 环境事实 DSH-01 | `docs/ops/DEPLOY-*.md` |
| 索引 | — | DSH-00 | **`NOTES.md`（只放链接）** |
| 规范/角色/铁律 | — | — | **`AGENTS.md`** |
| 任务状态/工时/指派 | **task 对象** | — | 不写 |

**三条防漂移规则**：
1. 状态永不进 md/Obsidian（md 只写文档自身 `status: draft|approved|obsolete`）。
2. 同一内容不写两遍正文，三库互相用链接/ID 引用。
3. 每个文档头部必须带 `zentao:` 关联 ID，保证反向追溯。

## 目录结构
```
dsh-memory/
├── AGENTS.md  NOTES.md  README.md  CHANGELOG.md  SMOKE.md
├── docs/req/     REQ-<storyID>-<slug>.md       AI产品师
├── docs/tech/    TECH-<taskID>-<slug>.md       AI开发者
├── docs/review/  REVIEW-<date>.md              AI代码审查
├── docs/ops/     DEPLOY-*.md                   AI开发者
├── test/         CASES-*.md  REPORT-*.md  smoke.mjs  integration-*.mjs
├── release/      BUILDS.md  RELEASE-<ver>.md
├── artifacts/    历史 tgz（gitignore）
├── src/  dist/（gitignore）  scripts/
```

## 文档更新规则
| 信息类型 | 写到哪里 | 不写到哪里 |
|---|---|---|
| 版本变更/事故根因 | 仓库 `CHANGELOG.md` | 不写进 AGENTS.md |
| 架构/算法/设计决策 | Obsidian `dsh/DSH-0*.md`（REST API PUT） | 不写仓库 docs 的"状态"字段 |
| 需求/任务/bug 执行状态与工时 | **禅道**（唯一） | 不写进任何 md |
| 代码变更历史 | git commit | 不复制进 md |
| 构建/安装/配置命令 | `README.md`、`SMOKE.md` | 不放设计全文 |
| 资料访问入口 | `NOTES.md`（只放索引，key 用 `$OBSIDIAN_KEY`） | 不放凭据、不放全文 |
| 开发规范与闭环流程 | 本文件 `AGENTS.md` | 不放具体状态数据 |

## 禅道 CLI 速查
- 读：`zentao --format json story get <id>` / `task get <id>` / `bug get <id>` / `testcase get <id>` / `testtask list --execution 4` / `build list --execution 4`
- 列表：`task list 4` / `story list --scope executions --scope-id 4` / `bug list --scope products --scope-id 1`
- 流转：`task start|finish` / `bug create|confirm|resolve|activate` / `testcase create` / `testtask create` / `build create` / `release create`
- 提测：主提测 `[AI-开发者]` 基于自建 build；辅提测 `[AI-测试员]` 基于**已有** build、desc 标注 `[自提测-Sn]`+原因+依据，不新建 build
- 终态（仅用户执行）：`task close` / `story close` / `bug close`
- 写操作前先确认字段必填项（`zentao <cmd> --help`）。

**已知 CLI 坑（实战）**：
- `story list` **不返回 verify**，必须 `story get <id>` 或 REST API 读。
- **`spec` 与 `verify` 只在 create 时能写，update 时不可写**（2026-12-05 实测）：
  - CLI `story update --data '{"verify":...}'` → `Error(E2009): 选项 data.verify 的值无效，不是此操作的请求体字段`（spec 同样被拒）。
  - REST `PUT http://zentao:80/api.php/v1/stories/<id>` 体 `{"verify":"..."}` → 返回 200 但**字段被静默忽略**（回读仍为空）；`spec` 同。
  - **唯一可行**：`story create --product-id 1 --data @payload.json`，payload 内含 `title/parent/pri/source/assignedTo/spec/verify`。要改已建 story 的 spec/verify，只能**新建后删除旧 story**（并用 `story delete <id> --yes`）。
- `story create --category` **必须传数字**（1=feature/2=interface/3=performance...），传 `feature` 报 `必须为有限数字`（help 文本里的 `feature 功能` 只作说明，不可直接传）。
- `story delete` **必须显式 `--yes`**，否则报"非交互或机器可读模式下删除必须显式传入 --yes"。
- `testcase` 只有 CRUD，**无"执行用例"命令**；执行结果需 GUI 或 API。
- `testreport` 无独立命令：测试报告由 testtask 在 GUI 生成。
