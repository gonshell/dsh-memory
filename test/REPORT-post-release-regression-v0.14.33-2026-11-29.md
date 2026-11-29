---
doc: REPORT-post-release-regression-v0.14.33
zentao: testtask#8 (S4 自提测) / build#22 / case_126~#134
version: v0.14.33（已发布 release#1）
status: final
updated: 2026-11-29
owner: AI-测试员
---

# v0.14.33 发布后回归报告（S4）

## 结论：**9/9 全部通过**，发布质量稳定

| # | 回归项 | 结果 | 关键证据 |
|---|---|---|---|
| G1 | 记忆 CRUD | ✅ pass | 10 项断言：add→get→list→correct→archive→restore→pin→rollback→forget→audit |
| G2 | 注入与召回 | ✅ pass | getStats ok(total365/active47)；noise=1 记忆**不进** previewRecall 候选 |
| G3 | 画像 | ✅ pass | userSlots=4、paragraph=63字、projects=4、项目 slots 含技术栈+已知陷阱 |
| G4 | 整理 | ✅ pass | checked=23/anchored=1/merged=1；active 47→47 预览不写库 |
| G5 | R7 导入 | ✅ pass | preview15===run15；导入后 unimported=0；undo removed=15；恢复29 |
| G6 | 锚点 | ✅ pass | 编辑可读回；清除后整理可补；旧失效/新命中；API 同步 |
| G7 | 安全与数据 | ✅ pass | dangerouslySetInnerHTML=0；render-xss 存在；diag 600；noise 不进召回 |
| G8 | UIUE 基础 | ✅ pass | emoji=0；两步整理文案 7 处；抽屉区块 10 处 |
| G9 | smoke 全套 | ✅ pass | build exit=0；smoke exit=0（"smoke OK"） |

## G1 细节（发现并澄清的 3 个"看似异常"）

回归中发现 3 个初看像缺陷的行为，经代码核对均为**设计正确**：

| 现象 | 真相 |
|---|---|
| `correct` 返回新 id(384)、原记忆文本未变 | **设计**：`store.correct` 将旧版 `state='archived'`+`valid_to=now`，再插一条新记忆（修订留痕，可追溯）。返回新 id 正确。 |
| `archive` 返回 `ok:false (invalid state transition?)` 但状态是 archived | 因为上一步 correct 已把该条归档；`store.archive` 的 SQL 含 `WHERE state='active'` → changes=0 → 返回 false 正确。 |
| `rollback add` 返回 `rollback add failed` | 因为该记忆已 tombstone；`store.forget` 要求 active 状态 → 返回 false 正确。 |

按正确顺序重测后 G1 **10/10 全过**。

## 环境
- v0.14.33 / build#22 / sha a8490e64…（本地与环境一致）
- release#1 已发布（normal，releasedDate 2026-11-29 14:58）
- 回归测试产生的临时记忆已软删（tombstone），active 不受污染

## 禅道数据限制（沿用 testtask#7 结论）
`POST /testcases/{id}/results` 无法写入 real/caseResult/blocked（试 5 种格式），
故 case_126~#134 在禅道仅显示空 pass；**明细已写入 testtask#8 desc**，本报告为权威记录。

## 纪律
- 未新建 build、未改代码、未 close 任何对象
- testtask#8 保持进行中，是否关闭由用户决定
