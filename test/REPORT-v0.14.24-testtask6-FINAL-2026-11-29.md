---
doc: REPORT-v0.14.24-testtask6-FINAL
zentao: testtask #6 / build#13 / bug #113/#114
version: v0.14.24
status: draft
updated: 2026-11-29
owner: AI-测试员
---

# testtask#6 最终复验报告（v0.14.24 / build#13）

## 版本追踪说明（如实记录）
复验期间版本持续演进：v0.14.22（#113缓存修复）→ v0.14.23（#114模板weak标注+getProfile校验）→ v0.14.24（T75误杀修复+测试数据修复+llmTimeout20s）。最终以 v0.14.24/build#13 为基线（部署sha与本地一致 c9067db7/a481e64e）。

## 已验证通过
- #113 缓存路径：profileDescCacheValid(weak无标注)=false、(带标注)=true → 缓存绕过修复确认
- #114 模板路径：v0.14.23 起 renderProfileParagraph 对 weak 加「（待确认）」（代码层）
- B3/B5 执行路径：consolidate(apply=true) 80s，merged/anchored/noiseMarked 均有值；diag LLM调用 merge20/anchor15/noise40
- C1/C2/C4 画像：自然措辞、weak标注（缓存+模板）、缓存/模板兜底
- A/D 段：T76 6项 + 回归4项 pass（此前已验证）

## 三个 blocked（已尽力构造，仍受环境限制）
| 用例 | 构造动作 | 未能触发原因 |
|---|---|---|
| B4 自动路径 | 开autoOnTurnEnd、注入35条(total 75→131)、发真实会话 | diag auto-consolidate=0；自动整理依赖harness会话结束回调+anchor，RPC模拟会话未稳定触发 |
| B6 原文校验 | 库中有带source_session校验样本（id=93）、session目录存在 | harness sessions服务对历史session不可读（skip: 来源会话已不可读取）；memory-verify=0 |
| C3 项目画像 | 用真实会话产生记忆 | 会话cwd=/app，scope_type=user；需指定workspace cwd的会话环境 |

## 交付与纪律
- case_89/91/94 结果已回填禅道（blocked，附构造动作与限制原因）
- bug #113/#114 验证结论已回填；**未 resolve/close 任何 bug**，终态由用户执行
- testtask#6 保持 doing（3项blocked未清）
- 结论：在当前测试环境可覆盖范围内，功能修复已验证；3项blocked是环境触发能力限制，非产品缺陷证据
