---
doc: EXTRACT-EVAL-2026-12-02
zentao: task T86/T87/T88；story #52；验收 T59~T64
version: v0.14.36
status: draft
updated: 2026-12-02
owner: AI-开发者
---

# 记忆抽取：规则版 baseline 与 LLM 抽取评测计划（T87）

## 一、规则版 baseline（本机真实会话，脚本 `scripts/eval-extraction.mjs`）
```
sessions: 27（有用户文本 25）
userMessages: 389
规则匹配尝试: 183（candidateHits 41 + 预门拦截 142）
写入候选（通过 noiseGate）: 41
```
> 说明：`extractCandidates` 现为「匹配后先过 noiseGate」，故被「请…/问句」拦截的匹配计入 `noiseBlocked`。这与规格 §2.13.1 的「57 命中→41 拦截→13 碎片」同一量级（语料不同）。
> 典型通过项仍以短碎片为主；真正的决策表述（如「这里开始操作禅道产品，考虑建项目逐步迭代」）**规则未命中** —— 与用户反馈一致。

## 二、LLM 抽取（v0.14.36 实现）
- `purpose: 'memory-extract'`，maxTokens 300，超时 8s；输入截断各 1000 字；成本控制：用户消息 <10 字 / 无用户文本 → 不调用。
- 校验：JSON 可解析、`memories` ≤3、`text` 8~200 字、`kind` ∈ {preference,semantic,lesson}、`value` 0~1、`reason` 非空。
- 写入前：`noiseGate` 兜底 + `findDuplicate` 去重。
- 降级：超时/校验失败/无 route → `extractCandidates`（5 条正则保留）。
- 开关：`extractMode: 'llm' | 'regex'`（默认 llm）；面板「记忆整理」显示抽取方式（灰字）+「清理旧版低价值记忆」入口（软归档+审计+可回滚）。

## 三、待真机验证（T87 关键步骤）
1. 测试机部署 v0.14.36 后，正常聊一轮含决策/偏好的会话（≥10 字用户消息），观察：
   - `diag.log` 出现 `extract/turn {"source":"llm","count":N}`
   - 记忆面板出现对应记忆（价值/理由由 LLM 判定）
   - `diag.log` 出现 `llm/ok {"purpose":"memory-extract"}`
2. 按 T59/T60 人工抽查：正常技术讨论能抽出合理记忆；一次性请求/问句/过程叙述不被抽取。
3. 若漏抽/误抽：调 `EXTRACT_SYSTEM` 后回写 `src/llm-extract.ts` 与 DSH-18 §2.13.2，记录案例到本文件。
4. T62 降级：断开/禁用 LLM（llmProfile=false 或 route 不可用）→ 应退回规则且不报错。
5. T63 成本：发「继续」等短消息不应出现 `llm/ok memory-extract` 调用；纯工具轮同理。

## 四、当前限制
- 本机无法直接调用 DSH ctx.llm 做离线评测（无独立 CLI 入口），故 baseline 为规则版真实数据；LLM 输出质量需在测试机/真机按上节验证。
