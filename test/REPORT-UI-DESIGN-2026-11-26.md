---
doc: REPORT-UI-DESIGN-2026-11-26
zentao: bug #82/#83/#84
version: v0.10.2
status: draft
updated: 2026-11-26
owner: AI-测试员
---

# 记忆页面 UIUE 设计符合性检查报告（v0.10.2）

## 环境
- 代码与 dsh-harness-test 环境均为 v0.10.2（commit fca09cc/f35d62a）
- 设计依据：docs/ux/记忆面板-原型V4.html（认知 Tab 画像结构）、docs/ux/UX-R4-R6-interaction.md（§0 入口硬约束、§3.1 整合记录位置）

## 检查结果

| # | 检查项 | 结果 | 说明 |
|---|---|---|---|
| 1 | 认知/全局洞察页签旁不要数字 | ❌ bug #82 | client.tsx:837/854/860 计算并渲染 profBadge/diagCount 角标；设计要求一级入口无数字 |
| 2 | 用户/项目画像按 UIUE 设计 | ❌ bug #83 | 无卡片结构、无"描述段·注入给模型"标签、无 tagrow/slotlist 行式结构、无 strong/weak 徽章、项目画像空态不符；paragraph 带自造"【用户画像】"前缀 |
| 3 | 记忆整理位置 | ❌ bug #84 | 当前在认知 Tab（ProfileView:713）；UX §3.1 要求放全局洞察底部「整合记录」折叠卡片 |
| 4 | 按设计测试当前版本 | ✅ 已执行 | v0.10.2 与设计逐条比对，结论如上；色值/字体沿用 client.css（UX 约定不引入新色板），此项不作为缺陷 |

## 说明
- 生成画像内容（paragraph）本身按聚合逻辑生成且实时更新，但展示形态（前缀/结构）不符合原型 V4。
- evidence 中仍含噪声 id=30，因存量噪声 noise=0 未标记（同 bug #56 根因），本单不重复。
- 三个 bug 均 active，未关闭；终态由用户执行。
