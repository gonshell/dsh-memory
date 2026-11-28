---
doc: REPORT-INSIGHTS-VISUAL-2026-11-28
zentao: bug #93/#94 / testcase #56
version: v0.13.0
status: draft
updated: 2026-11-28
owner: AI-测试员
---

# 全局洞察视觉样式专项检查（用户反馈整改）

## 测试失职说明（如实记录）
此前 UIUE 审计（bug #85~#92）与 case_56「走用例」只检查了**结构、文案、位置**，**完全漏检用户最关心的视觉还原度**（底色/边框/圆角/卡片/按钮形态）。用户明确指出 4 点问题后，才做了本次 CSS 逐条对照。这是测试方法错误——静态审计不能替代视觉设计核对。

## 用户 4 点反馈 → 对应证据与 bug

| # | 用户反馈 | 根因证据 | bug |
|---|---|---|---|
| 1 | 卡片底色、曲线底色、边框丢失 | 原型 `.chart{background;border;border-radius:9px;padding:13px}`、`.met{border;border-radius:9px}`；实现无 `.chart` 对应类、`.dsh-memory__metric` 无 border、圆角 5px | #93 |
| 2 | 诊断三组没有边框/底色/字体不对，记录与按钮缺失 | 原型 `.dg/.dgh/.dgn/.dgr` 有 border/bg/padding/分隔线；实现仅 `.dsh-memory__diag-group{margin:8px 0}`，`.dgh/.dgn/.dgr` 类**未定义**；按钮用文字链接 `dsh-memory__link` 而非原型 `.btn` | #93 |
| 3 | 记忆整理 6 项交互、下拉方式、边框底色全无 | 原型 `.integ/.ih/.ib/.setting`；实现全未定义，裸 h4+label；无互斥单选/开关形态 | #94 |
| 4 | 立即整理按钮不对（名为预演却直接执行），报告展示全不对 | 实现 `onClick=consolidateRun()` 直接写；原型要求预演清单+三按钮；报告只有 4 组纯文本，无总账行/待确认/diff/回滚 | #94 |

## 与既有 bug 的关系
- #87（激活）：折线语义反转/Y轴网格/指标副行等结构数据问题
- #92：组头条数/行结构/批量按钮/X轴等文案结构问题
- **#93/#94（新提）：视觉样式与交互形态**——此前完全漏检的层面

## 纪律
- 4 个 bug 均 active，未关闭；终态由用户执行
