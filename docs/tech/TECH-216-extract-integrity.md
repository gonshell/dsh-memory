---
doc: TECH-216-extract-integrity
zentao: bug #216（story #52；DSH-18 §2.13.2）
version: v0.16.13（候选）
status: implemented（TDD 红→绿，待审查）
updated: 2026-12-20
owner: AI-开发者
---

# 技术方案：#216 记忆抽取半句碎片 + 抽取源污染

## 根因
1. 输出校验只有长度/枚举，没有文本完整性：`选择）后重写 TECH 再开发` 通过并入 memory（#34，value=1）。
2. 抽取输入边界：核对当前 `capture.ts` 的 `blocksToText` 只取 `{type:'text'}`；真实 DSH 事件 `assistant/message` 的 tool-call 是 `{type:'tool-call', arguments}`、工具输出是独立 `tool/result` 事件，当前路径已排除；本批补回归测试 T66 锁定该边界（含 reasoning/tool-call/tool-result 标记）。
3. 校验失败语义：第 5 条失败项应丢弃而不整批失败（其余结构校验保持原契约）。

## 实现
- `src/llm-extract.ts`：
  - `memoryTextCompleteness(text)` / `isCompleteMemoryText(text)`：
    - 不得以 `） ) ] } ， 、 ；` 开头（含 ASCII `,`/`;`）；
    - `（） () [] {}` 各类型括号计数相等；
    - 不得以 `的 和 或 及 等 （ (` 结尾；
    - 必须以 `。！？` 结尾（允许尾随引号/空白）。
  - `validateExtraction` 第 5 条：完整性失败 → 该项丢弃 + `diag('extract/drop-incomplete', {index, reason, kind, length})`，不整批失败；结构非法项保持 null 契约；全部不完整 → `[]`。
  - prompt 增补：每条 text 必须完整陈述句、不截取半句、不把工具参数/输出当素材。
- 输入边界：`capture.ts` 已只取 user/message text（source=user）+ assistant/message text；不修改取文逻辑，补 T66 回归测试（tool-call 参数、tool/result、reasoning 均不进入 LLM 输入）。
- #34 不自动删除（保留证据）；新抽取不会再产生同类碎片；已有记录可由噪声识别/人工处理。

## T65/T66 映射
| 用例 | 测试 |
|---|---|
| T65 完整性 | extract-216：`选择）后重写 TECH 再开发`、闭括号开头、括号不配对、以的/和/等/（结尾、无句末标点 → 丢弃；合法完整句保留；混合时只丢无效项；全无效→[]；结构校验仍 null |
| T66 输入边界 | extract-216：真实形状 capture（user text + assistant text/reasoning/tool-call + tool/result + turn/end）→ turn.assistant/buildExtractInput/实际 LLM 输入均不含 tool args/工具输出/reasoning 标记；含 assistant 纯文本；端到端仅完整项成候选 |

## 失败态/兼容
- 第 5 条失败项丢弃；若 LLM 返回全部不完整 → `validateExtraction` 返回 `[]`，`extractTurnMemories` 视为 LLM 合法空结果（可走 #141 约定补充），不再回落正则。
- 其余结构校验（长度/kind/value/reason/>3）仍返回 null → 现有正则降级链路不变。
- `toCandidates`/noiseGate 不变；已有半句碎片不自动迁移/删除。
- `memoryTextCompleteness`/`isCompleteMemoryText` 导出供测试/后续整理；`registerCapture` 导出供 T66 测试。

## 测试
新增 `test/extract-216.mjs`（T65/T66）；`smoke` 合法抽取样例补句末标点（按新口径）；全量 test:all 通过。
批次：v0.16.13 单批，一次聚焦审查 + 一次测试；仅测试机，proxy 等用户指示。
