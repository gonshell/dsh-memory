---
doc: REPORT-v0.16.13-testtask30-2026-12-20
zentao: testtask#30 / build#54 / bug #216（T65 抽取完整性 + T66 输入边界；复测：验证通过，待用户 close）/ story #52
version: v0.16.13（TAG v0.16.13 = commit f873612；artifact sha256 f94aad3d6d99f2d7…）
status: executed（T65/T66 聚焦 + 真机 #34 只读核对 + 回归/契约 pass；0 fail；真实 LLM 行为/真实浏览器列用户）
updated: 2026-12-20
owner: AI-测试员
---

# testtask#30 执行报告 — v0.16.13（build#54，#216 T65 抽取完整性 / T66 输入边界）[AI-测试员]

> 批次：**#216**——第 5 条文本完整性（闭括号/分隔标点开头、括号不配对、以 的/和/或/及/等/（ 结尾、无句末标点 → 单项丢弃 + diag `extract/drop-incomplete`；混合只丢无效；全无效→`[]` 不 regex fallback；结构非法仍 `null`→regex fallback）；T66 输入边界（turn/LLM 输入只含 user text + assistant text；不含 tool-call 参数、tool/result 输出、reasoning；纯工具/推理轮不调 LLM）；prompt 补完整句/不把工具文本当素材；#34 不自动删/不迁移。审查 `REVIEW-2026-12-20-v0.16.13` approved。**仅测试机只读，proxy 未操作。**

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `f873612`（docs: v0.16.13 复审通过 + 冻结 build#54），`git tag --points-at HEAD` = `v0.16.13`，工作树干净 |
| 变更面 | `llm-extract.ts`（`memoryTextCompleteness`/`isCompleteMemoryText`；validate 第 5 条逐项丢弃 + diag；prompt 增补）、`index.ts`（导出 helper / `registerCapture`）、新 `test/extract-216.mjs`、`test/smoke.mjs`（合法样例补句号）；`src/store.ts`/`capture.ts` **无 diff**（DB schema 不变） |
| 复审 | `REVIEW-2026-12-20-v0.16.13` **approved**（无 P0/P1/P2；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.13.tgz`，sha256 `f94aad3d6d99f2d7724656de289d4c904f2aaf5021e067169388dcc6c83f0ff2`；13 文件；`version=0.16.13`；artifact 内 `dist/index.mjs` `fe00d322…`、`dist/client.js` `025cc7ac…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc **exit=0**；`npm run test:all`（隔离）**exit=0**（含 **extract-216 PASS**、T76/llm-route/workspace-list/profile-*/#194~#215 既有套件、smoke 全 PASS）；preflight **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.13**；安装 dist `fe00d322…`（=artifact）/client `025cc7ac…`；patch 注入行=3；`llmTimeoutMs=60000`；`apply/enter 0.16.13` 13:26:51；`web 3079=401`；patch 未改动（sha `f1f5fd88…`，634 行） |
| 测试机 DB（只读） | 611 行 / active **27** / tombstone 482 / archived 102 / audit 1873；active 无 value=1；备份仍 2 个、migrate 计数 1/1/1；快照 `/tmp/t30/main1613.db`（sha `eae98691d1ae758b…`）；`meta.llm_manual_route={workbuddy,hy4flash-free}` |

## 二、T65 完整性 — ✅ pass（隔离探针 `probe-216.mjs` 54/54）

| 输入 | 结果 |
|---|---|
| `选择）后重写 TECH 再开发`（#34 碎片） | `unbalanced-brackets` → 丢弃；`validateExtraction` → `[]`；**value=1 时同样 `[]`**（不通过） |
| `) …。`、`）…。`、`，…。`、`;…。` 开头 | `starts-with-closing-punctuation` → 丢弃 |
| 括号未配对（缺左/缺右） | `unbalanced-brackets` → 丢弃 |
| 以 的 / 和 / 等 / （ 结尾 | `ends-with-fragment`（或括号不配）→ 丢弃 |
| 无句末标点 | `missing-sentence-ending` → 丢弃 |
| 分号结尾 / ASCII `!` 结尾 / 句号后带 `（注）` | 亦丢弃（P3：比 DSH-18 更严） |
| 合法：`确认（A、B、C 选择）后重写 TECH 再开发。`、`！`、`？`、尾 `"`/`”`/`」` | 保留原样、`isCompleteMemoryText=true` |
| 混合 `[碎片, 合法句]` | 只丢无效项、合法完整句保留（不整批失败） |
| 全部不完整 | `[]`（不是 `null`） |
| 结构非法（太短/非法 kind/value>1/reason 空/>3 条/非对象） | 仍 `null`；结构优先（不完整+太短/value>1 → `null`） |
| diag | `extract/drop-incomplete` 记录 `index/reason/kind/length`（实测写入） |
| 既有记录 | 隔离库 seed 半句 value=1 active → 抽取后仍 active、text/value 不变（不自动删） |

**端到端 `extractTurnMemories`**：
- 全不完整（无补充）→ `source='llm'`、`candidates=[]`（**不 regex fallback**；LLM 调用 1 次、输入含 human+assistant）；
- 混合 → `source='llm'`、仅合法完整项成候选；
- 结构非法 → `validator` 返回 `null` → `source='regex-fallback'`（旧契约保持）；
- P3 观察：#141 supplement 绕过 completeness（全不完整 + `团队约定：…` → `llm+rule-supplement` 候选无句末标点）；`mode='regex'` 不走 completeness（按设计仅 LLM）。

## 三、T66 输入边界 — ✅ pass

真实 DSH 形状事件（`user/message` text；`assistant/message` content = reasoning + text + tool-call arguments；独立 `tool/call`；`tool/result` `data.message.content`；`turn/end`）经 `registerCapture`：
- `turn.human` = user text；`turn.assistant` = **`先写规格，随后执行命令。`**（仅 assistant text block）；
- `TOOLCALL_BLOCK_ARGS` / 独立 `tool/call` 参数 / `TOOLRESULT_MESSAGE_TEXT` / `REASONING_ONLY_MARKER` **均不出现在** `turn.assistant`、`buildExtractInput`、实际 LLM 输入；
- 包含 assistant 纯文本；`blocksToText` 仅取 `{type:'text'}`；
- **纯工具轮**（assistant 仅 reasoning+tool-call）与**纯推理轮**（assistant 仅 reasoning）→ `assistant=''`、`shouldExtractWithLlm=false`、`extractTurnMemories` → `source='skipped'`、**LLM 调用 0 次**；
- `EXTRACT_SYSTEM` 已补「每条 text 必须是完整陈述句（含句末标点），不得截取半句，也不得把工具参数/输出当素材」；
- 端到端 LLM：实际输入不含工具/推理标记、含 assistant 文本；LLM 返回 `[半句碎片 value=1, 合法完整句]` → 仅合法完整句成候选（#34 碎片不入库）。

## 四、真机 #34 只读核对 — ⚠️ 观察（不作 fail）

- 测试机快照（v0.16.13）**全状态搜索** `TECH` / `再开发` / `选择）` → **0 行**；`memory id 34` 当前是另一条「测试样例低价值碎片2 无关内容」（summary、tombstone、value 0.05）——**bug #216 描述中的半句片段 `选择）后重写 TECH 再开发` 当前不在真机库**；v0.16.12 快照同样不存在该片段（说明在本批部署前已被人工/整理处理，非本批自动处理）。
- 对比 v0.16.12 与 v0.16.13 快照：rows **611**、active **27**、tombstone 482、archived 102、audit 1873 **完全一致**，active id 集合一致 → **本批未自动删除/迁移任何记忆**；真机无 active `value=1` 记录（value=1 均在 archived/tombstone）；部署后尚无新抽取，故无新增 `extract/drop-incomplete` diag。
- 若 proxy/其他库仍存在 #34 片段：本批**不自动删/不迁移**（仍 active、可 recall/注入；需人工/噪声识别/整理处理）——按 P3 记录。

## 五、回归 / 契约 / 迁移

| 项 | 实测 |
|---|---|
| 套件 | `npm test`/`test:all`（隔离）exit 0：**extract-216 PASS**、T76 smoke、llm-route、workspace-list、profile-*、#194~#215 既有套件全过 |
| 旧探针 | #215 探针 **34/34**；#212 探针 **36/36**；v0.16.11 三写入探针 **17/17**；v0.16.10 探针 **20/21**（1 项=预期 diag via 改名 `patch-create`→`patch-file-created`）；AC1~AC11 **51/62**、AC39 **59/61**、#203 **24/41**（均预期旧断言） |
| 契约/DB | endpoints/descriptors/GATEWAY=44；DB schema `main1612` vs `main1613` 完全一致；T101 PROMPT_VERSION=4 |
| 迁移幂等 | 真机 611 行/active27/备份 2 个/migrate 计数 1/1/1 无变化；patch/meta 未改动（本批仅只读快照） |

## 六、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #216 验证通过（build#54 / v0.16.13）**：已在 bug steps 追加 `[AI-测试员]` 验证结论，保持 `resolved/fixed(54)`，**未 close**（终态由用户）。
- **已知 P3（按任务不作 fail）**：①句末校验比 DSH-18 更严（仅 `。！？`；分号/完整短语/ASCII 标点/句号后括号被拒；prompt 原示例无句末标点 → 真实 LLM 可能丢项，需产品确认）；②#34 类既有记录仍 active 可 recall/注入（无自动迁移/标噪声，需人工/整理；真机当前片段已不存在，见 §四）；③#141 supplement 绕过 completeness；④regex 抽取不走 completeness；⑤括号仅计数不校验顺序/起始结尾字符集有限；⑥T66 提交测试 fake 形状与真实略异（独立探针已用真实 `tool/call`/`tool/result data.message.content` 形状覆盖）；⑦prompt 未同步 DSH-18 原文；既有 P3 不变。

## 七、需用户真机 / 目视

1. **真实 LLM 抽取**：新 prompt 要求完整陈述句；因 prompt 示例仍未带句末标点，真实模型可能少产/被丢弃（P3-1），建议产品确认规则与示例并观察真实会话抽取结果。
2. **#34 现状**：测试机真机库当前无该半句片段（v0.16.12 起即无）；若 proxy/其他库存在，本批不自动删（P3-2），需人工忽略/噪声或整理处理。
3. **真实浏览器 UI**：本批为抽取/输入层，无 UI 变更；无需目视（proxy 未操作）。
4. 已知 P3 不作 fail。

## 八、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 仅操作测试机 dsh-harness-test 的只读快照/查询，未改 patch/DB/`/app` AGENTS.md；proxy 未触碰。
- 测试数据隔离：全部探针/独立库在 `/tmp/t30/`（`[TEST]`）；正式测试报告/终态由用户执行。
- testtask#30 状态保持 `doing`，desc 追加本轮执行记录。
