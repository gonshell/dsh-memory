---
doc: REPORT-v0.14.22-testtask6-RECHECK
zentao: testtask #6 / bug #113 / case_100 / case_88~#95
version: v0.14.22 (build#11)
status: draft
updated: 2026-11-29
owner: AI-测试员
---

# testtask#6 复验报告（v0.14.22，#113 + B/C 段）

## 环境
- v0.14.22（commit 6a9df74/80ec464），部署 bundle 与本地 MD5 一致（index 36a89460… / client a481e64e…）
- LLM 配置 llmConsolidate:true / llmProfile:true

## #113 复验：缓存路径修复通过
- profileDescCacheValid(weak无标注文本)=false、(带「（待确认）」)=true → 缓存命中按当前标签复验，旧缓存绕过修复确认
- case_100 pass；验证结论已回填 bug#113（建议用户关闭）
- **观察项**：真机 LLM 持续 5s 超时（profile-llm/error: llm finish aborted）走模板兜底，模板文本仍无 weak 标注——属模板路径覆盖问题，非 #113 缓存根因

## B 段复验
- 重新构造 7 条样本后 consolidate(apply=true) 86.4s：merged8/anchored4/noiseMarked3/archived1；diag LLM 调用 merge20/anchor15/noise40 → B3/B5 pass
- B2 预演 0 调用（bug#104 设计）仍 pass
- B4 自动路径 blocked（auto-consolidate=0）；B6 原文校验 blocked（memory-verify=0，来源会话不可读）

## C 段复验
- C1 自然措辞 pass；C2 weak 标注（缓存路径）pass；C4 缓存/模板兜底 pass
- C3 项目陷阱 blocked（projects=0）

## 纪律
- bug#113 验证结论已回填，未 resolve/close；终态由用户执行
- testtask#6 保持 doing（B4/B6/C3 blocked 未清）
