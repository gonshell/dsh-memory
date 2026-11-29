---
doc: REPORT-ACTIVE-BUG-REVIEW
version: v0.14.25
status: draft
updated: 2026-11-29
owner: AI-测试员
---

# Active Bug 复核报告（v0.14.25）

## 背景
用户要求检查现有 20 个 active bug 中，哪些已随需求变更失效、哪些已被修复。

## 复核方法
1. git log 查 bug ID 引用（修复痕迹）
2. 对照当前源码逐条验证 bug 原始断言
3. tsc --noEmit + npm run build 均通过（exit=0）

## A. 已修复（13 个）——建议用户验证后关闭
| bug | 原断言 | 当前证据 |
|---|---|---|
| #49 | 诊断第三组不可见（body 无滚动） | client.css:15 `.dsh-memory__body{flex:1 1 0;min-height:0;overflow-y:auto}` |
| #54 | 记忆库无滚动条 | 同上（0522f53 修复） |
| #56 | 整理报告只给数字缺组 | client.tsx:1069~1102 ①原文校验②语义合并③锚定补全④噪声识别⑤待你确认 五组齐全 |
| #63 | 原型空引用 projMeta 未复现 | 代码已重写，projMeta 引用=0（该代码路径不存在了） |
| #80 | tsconfig 重复 noEmit | tsconfig.client.json 仅 1 处 noEmit |
| #81 | ⚠ 残留 / ✓注入 徽章 | 两处 grep=0 |
| #83 | 画像无卡片/描述段/槽位行 | client.tsx:787 card-h、791 card-b、801 slotlist、803 slotrow；无「【用户画像】」自造前缀 |
| #87 | 趋势实/虚语义反转 + 诊断三组错 | client.tsx:655 虚线=召回、657 实线=命中率；1135/1138/1141 三组名称正确 |
| #88 | 命中测试非表格/无高亮 | client.tsx:476 命中词列、489 `<mark>` 内联高亮 |
| #90 | 整理配置缺自动整理开关 | client.tsx:1005 自动整理开关 + 905 LLM整理开关 |
| #92 | 指标副行/组头条数/X轴/批量按钮/抽屉 | 602 副行可见、1166 组头N条、642 今天/N天前、1137 批量删除、openDetail 就地 |
| #93 | 视觉样式全丢 | client.css:325 `.chart` bg+border+radius+padding、329 `.dg` border+radius |
| #94 | 整理卡片无边框底色 | client.css:341 `.integ`、342 `.ih`、346 `.setting` 齐全 |

## B. 部分修复（2 个）——仍 active，需确认
| bug | 现状 |
|---|---|
| #77 | 项目画像 known_pit 仍 `r.text.slice(0, 40)` 截断（rpc.ts:386）；多项目排序/折叠未确认 |
| #86 | 抽屉 8 区块齐全（内容/基本信息/来源/使用情况/衰减曲线/命中历史/相关/操作）+ 噪声条+合并条已实现；但「按批次查看」「文件锚点编辑」未找到 |

## C. 仍有效（5 个）——保持 active
| bug | 证据 |
|---|---|
| #57 | doMutate() 删除/归档后只 loadList+loadDetail，**无 loadProfile()**，画像不重算无提示 |
| #58 | 项目画像/T67 相关用例数=0，仍无用例覆盖 |
| #89 | 工具栏仅 类型/状态/整理 三个筛选，**无「全部锚点」** |
| #91 | 「暂无趋势数据。」（1159）、「正在预演…」（522）、'unavailable'、'action failed' 仍在 |
| #100 | package.json `"test":"node test/smoke.mjs"`，不含 render-xss.mjs |

## 结论
- 13 个已修复（证据充分，建议用户逐条验证后关闭）
- 2 个部分修复（需用户判断是否拆分/保留）
- 5 个仍有效
- 未由我 resolve/close 任何 bug；终态由用户执行
