---
doc: TECH-T73-T75-T62-llm-capabilities
zentao: T73(#42) / T74(#43) / T75(#30) / T62(#46)；T37 验收
version: v0.14.13
status: draft
updated: 2026-11-28
owner: AI-开发者
---

# 整理能力 LLM 化（§2.11 四个调用点）技术方案

> 前提修正：此前 T54/T61 说明「dsh-llm 无面向插件的文本生成 API」不成立。`ctx.llm.stream(options)` 完全可用
> （T72 画像描述段已验证）。本批次把 4 个整理能力从规则近似改为 LLM，失败按 §2.11 总表降级。

## 目标（DSH-18 §2.11 总表）
| # | 用途 | purpose | maxTokens | 降级 | 任务 |
|---|---|---|---|---|---|
| 3 | 原文校验 | `memory-verify` | 300 | 规则近似（token 重叠 <15%） | T73 |
| 4 | 语义合并 | `memory-merge` | 200 | Jaccard≥0.7 规则 | T74 |
| 5 | 锚定主题抽取 | `memory-anchor` | 80 | 不生成 topic（file 正则锚定保留） | T62 |
| 6 | 噪声语义判定（层2） | `memory-noise` | 60 | 不标记（宁可不判） | T75 |

## 模块
| 文件 | 职责 |
|---|---|
| `src/llm-guard.ts` | 输出校验原语：KNOWN_TOOLS 防编造、去代码围栏、提取 JSON 对象、字符长度 |
| `src/llm-call.ts` | 统一调用器 `createLlmCaller(ctx, opts)`：5s AbortController 超时、purpose、JSON 解析、校验失败→null（不抛出）、diag 埋点；`getLlmService`/`getDefaultSelection`/`probeLlm`（Cordis `ctx.get` 豁免 inject） |
| `src/llm-prompts.ts` | 四个用途的 System 提示词 + 输入模板（严格 JSON 输出协议） |
| `src/consolidate.ts` | `runConsolidation(..., caller?)` 异步执行四个能力；能力开关关闭时**不发生 LLM 调用**；单批上限（校验20/噪声20/合并10对/锚定20）控成本 |

## 关键规则
1. **顺序**：原文校验 → 噪声层2（先标记，噪声不参与后续）→ 语义合并 → 锚定补全 → 低价值淘汰。
2. **T73**：输出 `{problem:说错|漂移|过度概括|无, suggested, reason}`；问题类型/建议/理由写入报告 `flagged[].reason`；LLM 失败→规则近似。审计 `consolidate:verify`。
3. **T74**：Jaccard≥0.3 仅做候选预筛 → LLM 输出 `{isSame, merged}`；同一事实时保留较长条并写回 merged 文本（`store.setMergedText`），其余 tombstone+merged_into；回滚同时还原 kept 文本（`rollback` merge 分支）。LLM 明确不同→不合并；LLM 失败→Jaccard≥0.7 规则版。
4. **T62**：file 锚定仍走正则；topic 由 LLM 抽 2~12 字（无标点、防编造）；LLM 不可用/不合格→不生成 topic（不阻断 file 锚定）。
5. **T75**：LLM 输出 `{isInstruction, reason}`；命中→`markNoise`（noise=1，不参与注入/画像/整理）+ `noise_samples`；失败→不标记。预览清单 ④ 噪声识别列出待标记项（可勾选执行，走 `applyConsolidate.noise`）。
6. **四条硬约束**（§2.11.2）：5s 超时 / 输出结构+防编造校验 / 失败降级不抛界面 / 能力开关关闭时无 LLM 调用。

## RPC/契约
- `consolidate` 结果新增 `noiseMarked:number[]`（descriptor strict codec 同步）。
- `applyConsolidate` 输入新增 `noise?:number[]`（只执行勾选的语义噪声标记）。
- 端点数量不变（21）。

## 回归
- smoke：T73 用途+「漂移」报告+失败降级；T74 Jaccard 0.3~0.7 预筛+LLM 合并+kept 文本=merged；T75 指令句标记 noise=1；T62 LLM 主题词；开关全关 **0 次 LLM 调用**。
- 双 tsc / build / noise-gate 5/5 / profile-aggregate / render-xss 全绿。
- 未验证：真机 LLM（依赖宿主 route，沿用 `probeLlm`/`profile-llm` 诊断）；视觉需人工目测。
