---
doc: REPORT-INSIGHTS-VAULT-V4
zentao: testcase #56 / bug #87 / bug #92
version: v0.13.0
status: draft
updated: 2026-11-28
owner: AI-测试员
---

# 全局洞察 UIUE 严格按 vault 原型 V4 检查报告（v0.13.0）

## 设计基线
- 用户指定：obsidian vault `dsh/03-设计/记忆面板-原型V4.html`
- 实际读取：http://obsidian:27123/vault/dsh/03-设计/... → `/tmp/vault-prototype-v4.html`（MD5 与仓库 docs/ux 版一致：43337732902770f1be81533a2e9a68fb）
- 权威函数：`renderIns()`（指标卡 / 趋势 / 诊断三组 / renderInteg）

## 用例执行（本次走了用例，不再静态审计直接提单）
- 禅道 testcase #56「【UIUE-INSIGHT】全局洞察严格按 vault 原型V4 设计符合性（逐条）」
- 7 步骤执行结果：**6 fail / 1 pass**，结果已通过 REST API 回填到 case_56 的 results（含逐条 real 说明）

| 步骤 | 检查点 | 结果 |
|---|---|---|
| 1 | 指标卡五项+可见副行 | fail（标签✓、副行缺） |
| 2 | 趋势：标题中点/Y轴三网格/X轴N天前/实线=用于回答 | fail（全部不符） |
| 3 | 诊断三组+组头N条 | fail（组名✓、条数缺） |
| 4 | 诊断行结构+空态 | fail |
| 5 | 批量按钮（噪声组批量删除） | fail |
| 6 | 查看详情就地抽屉 | fail |
| 7 | 整合卡片在全局洞察底部 | **pass** |

## Bug
- **#87 重新激活**：v0.13.0 修复了指标卡集合/诊断组名/整合位置，但**趋势折线语义反转、Y 轴 0/50/100 网格、可见副行、组头条数、行结构、批量按钮、就地抽屉、X 轴、标题中点**仍未达标。
- **#92 新提**：覆盖 #87 未含的 8 项剩余差异（副行/组头条数/行结构/批量按钮/空态/标题中点/X轴/就地抽屉），sev2/pri2。

## 符合项（未编造）
- 指标卡五项标签已符合原型
- 诊断三组名称已符合原型
- 整合卡片在全局洞察底部（ConsolidationSection）
- 顶部 MemoryIcon 与原型一致
- 颜色/字体沿用 client.css（UX 约定）

## 纪律
- #87（激活）、#92（active）均未关闭；终态由用户执行
- 执行记录已回填禅道 case_56
