---
doc: REPORT-v0.14.5-testtask4
zentao: testtask #4 / testcase #57~#66 / bug #87/#92/#93/#94
version: v0.14.5 (build#7)
status: draft
updated: 2026-11-28
owner: AI-测试员
---

# testtask#4 执行报告（v0.14.5 UIUE 修复验证）

## 环境核对
- 本地/环境版本均 v0.14.5；部署 bundle 与本地 MD5 一致（8f3b243d30d0cf7b6e755eaad2221cd8）
- testtask#4 已由 AI-测试员推进为 doing（测试活动状态）

## 执行结果（10 条用例，case_57~#66，结果已回填禅道）
| 段 | 用例 | 结果 | 关键证据 |
|---|---|---|---|
| A1 | 整理卡片视觉+开关 | pass | CSS .dsh-memory__integ/.setting 有 border/9px圆角/padding；autoOnTurnEnd |
| A2 | 查看整理清单只读 | pass | 文案与旁注齐全 |
| A3 | 五项勾选 | pass | defaultKeys + 待确认组 |
| A4 | 取消勾选不执行 | pass | applySelected 只执行 checked；真机空选择 applied=0、库未变 |
| A5 | toast+10s撤销 | pass(部分) | 文案/rollback 逻辑在；真机五组为空未产生可撤销实改 |
| A6 | 旧文案消失 | pass | 三个旧文案均不存在 |
| B7 | 图表规格 | pass(静态) | viewBox720×230、Y轴0/25/50/75/100、今天、5网格、实线蓝2.2、虚线5 4、点r2.8、面积.07、图例/字号——31项断言全过 |
| C8 | 就地抽屉 | pass | openDetail 无 fromInsights 跳转 |
| C9 | 副行/条数/按钮/空态 | pass | 均有 |
| C10 | 后台不打断 | pass | autoOnTurnEnd 后台逻辑 |

## 31 项静态断言：全 PASS（见 /tmp/tt4-static.mjs 输出）
## 真机行为：consolidate 预览 noApplied=true、五组字段齐；applyConsolidate 空选择 applied=0/auditIds=[]；库 total31/reviews20 未变

## 结论与纪律
- bug #87/#92/#93/#94 所列问题在 v0.14.5 中已修复；我已在 4 个 bug 备注写"验证通过，建议用户关闭"
- **我没有 resolve/close 任何 bug，也没有把 testtask 标 done**——终态由用户执行
- A5 撤销实改、B7 视觉渲染观感仍需人工目测（我无浏览器）
