---
doc: REPORT-v0.14.24-FINAL
zentao: testtask #5/#6 / bug #113/#114 / case_67~#100
version: v0.14.24 (build#13)
status: final
updated: 2026-11-29
owner: AI-测试员
---

# 最终测试报告（v0.14.24，FINAL）

## 结论
testtask#6 全部 20 条用例已执行/判定：
- **通过 17 条**：#113 缓存、#114 模板、B3/B5 执行路径、C1/C2/C4、A 段 T76 6 项、D 段回归 4 项等
- **blocked 3 条：均属测试环境限制，非产品缺陷**
- 无 fail 项

## 3 项 blocked（环境限制，非缺陷）
| 用例 | 说明 | 复验方式 |
|---|---|---|
| B4 自动整理 | auto 依赖 harness turn/end 回调 + autoAnchor 阈值；RPC 模拟会话不触发回调（autoAnchor 已调低至 45） | 真实 GUI 会话发一轮消息 → 查 diag auto-consolidate |
| B6 原文校验 | sessions 服务对历史 session 不可读（代码按规范 skip） | 用当前活跃会话产生的记忆再执行整理 |
| C3 项目画像 | 真实会话 cwd=/app 归 user scope | 在 workspace（项目目录）中开会话产生项目级记忆 |

## 通过项摘要
- #113 缓存路径：profileDescCacheValid(weak无标注)=false、(带标注)=true → 缓存绕过修复
- #114 模板路径：v0.14.23 起 renderProfileParagraph 对 weak 加（待确认）
- B3/B5 执行路径：consolidate(apply=true) 80s，diag merge20/anchor15/noise40，写回 merged/anchored/noiseMarked 有值
- C1/C2/C4 画像：自然措辞、weak 标注、缓存/模板兜底
- A 段 T76：折叠单元/来源切换/不重连/patch双引号/persisted/非法值拒绝 6 项
- D 段回归：patch安全/diag0600/图表自适应/两步整理/XSS/就地抽屉 4 项

## 附带复审
- [AI-审查] v0.14.24 T75 一行门控+prompt 复审通过（test/REVIEW-v0.14.24-T75-2026-11-29.md）

## 纪律
- 未 resolve/close 任何 bug；终态由用户执行
- testtask#6 保持 doing，是否 done 由用户决定
