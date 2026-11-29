---
doc: REPORT-v0.14.21-testtask6
zentao: testtask #6 / testcase #80~#99 / bug #103~#113
version: v0.14.21 (build#10)
status: draft
updated: 2026-11-29
owner: AI-测试员
---

# testtask#6 执行报告（v0.14.21）

## 环境核对
- 本地/环境均 v0.14.21，部署 bundle MD5 与本地一致（index b439e21a… / client a481e64e…）
- patch 3 行完整；LLM 探针 llmProfile=true/hasLlm=true/providerRegistered=true（workbuddy/hy4flash-free）
- testtask#5（v0.14.11）已转 done 归档（被本单取代）；testtask#6 已推进 doing

## 执行结果（20 条用例 case_80~#99，结果已回填禅道）
| 段 | 结果 |
|---|---|
| A. T76 AI模型设置（6条） | **6 pass**：折叠单元/来源切换/不重连/patch双引号不串位/persisted如实/非法值拒绝（静态断言+diag llm/options） |
| B. 整理LLM（6条） | 1 pass（B2 预演秒出0调用：consolidate 返回快、diag 无LLM调用）+ **5 blocked**（预演五组全空：flagged/merged/anchored/archived 均0，无待整理数据可触发执行/自动路径LLM调用与写回） |
| C. T72 画像LLM（4条） | 2 pass（自然措辞/缓存+模板兜底）+ 1 **fail（bug #113）** + 1 blocked（projects=0 无法验项目陷阱） |
| D. 回归+UIUE（4条） | **4 pass**（patch安全/diag0600/图表自适应/两步整理/XSS/就地抽屉） |

合计：14 pass / 5 blocked / 1 fail

## 关键发现
- **bug #113（新提，sev2/pri2）**：weak 槽位 pkg_mgr（有冲突 yarn）在 LLM 画像段落中未标注「（待确认）」，而 profile-llm.ts:28 prompt 与 :133 输出校验均要求标注；推断缓存命中绕过校验。
- T72 自然措辞已复验通过（上次 blocked）：「依赖管理方面用 pnpm；测试方面使用 Vitest，并且不要再用 Jest；格式化方面使用 Biome。」；source=cache 复验通过。
- B 段 LLM 整理的 5 条 blocked 是**测试数据不足**（库里无可整理项），不是产品缺陷；需构造待整理样本后复验。
- bug #103~#112 验证结论已逐条回填（部分覆盖的如实标注 blocked）。

## 纪律
- bug #113（active）、#103~#112（resolved）均未由我 resolve/close；终态由用户执行
- testtask#6 保持 doing（B 段 blocked 未清，不标 done）
- 无浏览器 DOM：图表实际渲染/150%缩放清晰度需人工目测
