---
doc: REPORT-v0.14.38-testtask10
zentao: testtask#10 / build#27 (v0.14.38) / case_140~#152 / bug #136
version: v0.14.38
status: final
updated: 2026-12-02
owner: AI-测试员
---

# 两批功能测试报告（v0.14.38 / build#27）

## 结论：14 项中 **13 pass / 1 fail**

| 批次 | 项 | 结果 |
|---|---|---|
| **第二批** LLM 抽取 | AC52.1 决策/偏好能抽 | ✅ |
| | AC52.2 请求/问句/过程不抽 | ✅ |
| | AC52.3 每轮≤3 + reason 非空 | ✅ |
| | AC52.4 LLM 不可用降级 | ✅ |
| | AC52.5 短消息不调 LLM | ✅ |
| | AC52.6 去重 + noiseGate | ✅ |
| | T88 抽取开关 + 旧记忆清理 | ✅ |
| **第一批** T72~T85 | T73 原文校验 LLM | ✅ |
| | T74 语义合并 LLM | ✅ |
| | **T75 噪声语义 LLM** | ❌ **bug #136** |
| | T76 AI 模型设置 | ✅ |
| | R7 历史导入 | ✅ |
| | 锚点可编辑 | ✅ |

## 关键发现

### 1. T75 未达标（bug #136，P1）
4 条**委婉/口语化指令**全部漏判（noiseMarked=[]，audit 无 consolidate:noise）：
- 能检查一下这个配置吗
- 可以帮我看看这段代码有没有问题吗
- 麻烦确认下这个接口返回值对不对
- 你看下这个报错是怎么回事

对比：`请复述…`/`麻烦把…` 这类显式祈使能判对 → 是**委婉句式识别盲区**。
prompt 已含「检查一下这个」「帮我看看」示例仍判 false，属模型判定能力/示例覆盖问题。
影响：这类句子高频出现，会作为事实记忆注入并参与画像，破坏 R6 噪声三不。

### 2. LLM 抽取是异步且耗时 3.5~6s（测试要点）
首测 AC52.1、AC52.4 都因**等待不足**误判为 fail，修正后通过：
- AC52.1：等 1.5s → 0 条；等 12s → 1 条
- AC52.4：切 regex 后 5s 切回 llm，异步抽取走了 LLM 路径；保持 20s → regex 抽取成功

**建议**：后续测试给出"LLM 抽取等待 ≥10s"的规范，避免误报。

### 3. 抽取质量（AC52.1 实例）
用户原话：「这个项目我们决定用 SQLite 做本地存储，因为它零外部依赖，部署简单。以后所有持久化都走 SQLite。」
抽取结果：「项目本地存储统一采用 SQLite，理由是零外部依赖、部署简单；此后所有持久化需…」
→ 去个人化、保留理由，质量良好。

### 4. T73/T74 LLM 能力确认
- T73：`flagged=1`，diag memory-verify 6 次 → 能识别与原文不符
- T74：同义对均 tombstone 且 `merged_into` 留痕，merged=2，diag memory-merge 30 次

## 环境
- v0.14.38 / build#27 / sha 一致（c0a1aa00…）
- 已 restart 生效（diag apply/enter=0.14.38）
- 配置：llmProfile=true / llmConsolidate=true / timeout 20000

## 遗留
- **bug #136（T75）待开发者修复**，修复后复测 case_149
- 禅道 results API 不能写 real/caseResult，明细已写入 testtask#10 desc

## 纪律
- 未新建 build、未改代码、未 close 任何对象
