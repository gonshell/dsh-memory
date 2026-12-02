---
doc: TECH-T86-T88-llm-extract
zentao: story #52（R1.4）；task T86/T87/T88；bug #129~#133
version: v0.14.37
status: draft
updated: 2026-12-02
owner: AI-开发者
---

# 技术方案：记忆抽取改用 LLM（R1.4 / DSH-18 §2.13）

## 1. 验收编号统一（bug #133）
原变更请求使用 **T59~T64** 作为本需求验收编号，但与执行 5 中已完成的旧任务（T59 四项整理能力开关等）**重名冲突**，会导致用例错挂。本方案统一改用 **AC52.1~AC52.6**，并在 story#52 备注/测试单中使用新编号：

| 新编号 | 判据 | 旧（作废） |
|---|---|---|
| AC52.1 | 正常技术讨论（不含「决定/以后」等关键词）能抽出合理记忆 | T59 |
| AC52.2 | 一次性请求/问句/过程叙述不被抽取 | T60 |
| AC52.3 | 每轮最多 3 条，输出含 reason | T61 |
| AC52.4 | LLM 不可用时退回正则规则，不报错 | T62 |
| AC52.5 | 短消息（<10字）与纯工具轮不调用 LLM | T63 |
| AC52.6 | 抽取结果仍走 noiseGate 与去重 | T64 |

## 2. 实现
- `src/llm-extract.ts`：EXTRACT_SYSTEM（§2.13.2 逐字）、`shouldExtractWithLlm`（<10 字 / 无用户文本 / assistant 空→跳过）、`buildExtractInput`（各截断 1000）、`validateExtraction`（≤3/8~200/kind/value/reason）、`toCandidates`（noiseGate + anchor）、`extractTurnMemories`（llm→失败 regex-fallback）、`createExtractCaller`（8s/300tok/purpose memory-extract）。
- `src/index.ts`：抽取 worker 队列（**串行，上限 1**，bug#132）；`resolveExtractMode()` 读运行时 override。
- `src/rpc.ts`：`setExtractMode`（patch 写入 + 运行时立即生效 + persisted 如实）；`cleanupLegacyMemories`（dryRun + 软归档 + audit；**排除 pin(ltm)/preference**，bug#131）。
- `src/patch-edit.ts`：`updateExtractModeInPatchText`（定向文本编辑）。
- 契约：端点 30→32（cleanupLegacyMemories、setExtractMode）；`getLlmOptions.extractMode` 暴露。

## 3. AC 验证计划
- AC52.1/2：测试机真机聊天（决策/偏好/请求/问句/过程），检查记忆与 diag（`extract/turn` source=llm + `llm/ok purpose=memory-extract`）。
- AC52.3：校验层 smoke（≤3、reason 非空）。
- AC52.4：`llmProfile=false` 或断 route → source=regex-fallback、无报错。
- AC52.5：短消息 / assistant 空（纯工具轮）→ source=skipped、无 LLM 调用。
- AC52.6：`toCandidates` + index 双层 noiseGate + findDuplicate，smoke 覆盖。

## 4. T75 层2 规则口径（#136~#140 终态，建议回写 DSH-18 §4.2）
- `looksLikeInstruction()` 仅做**高置信**句首/疑问式请求短路；其余交 LLM 主判。
- `looksLikeStatement()` 豁免：能力陈述（能/可以/能够/可 + 改造/改进/处理/修复/复用/确认/实现/修改/提升/支持/承载/满足）与约束禁忌（请注意/请勿/请确保/请记得/请不要/请务必/麻烦的是）**不是指令**；带 吗/呢/吧/？ 或「帮我」的请求语气不豁免。
- 已知取舍：豁免会跳过 LLM（省钱）；手工/直插记忆中的「能实现一下这个功能」类无问句指令可能漏标（capture 路径层1已拦截，风险低）——需在 §4.2 注明口径。
