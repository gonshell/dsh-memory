---
doc: TECH-v0.14.64-P3-cleanup
zentao: bug #181（第 2~5 项）、#184（第 4/6 项）、#186（第 1/2/3 项）、v0.14.62 复审 4 项观察、v0.14.63 复审 6 项观察
version: v0.14.64（候选）
status: draft
updated: 2026-12-03
owner: AI-开发者
---

# 技术方案：P3 批次清理（v0.14.64）

> 本批只清 P3（低风险）遗留；产品口径未定的 #181-6（tier mtm→ltm 阈值）**不在本批**，继续挂起等产品口径。
> 门禁：本批仍按「一批 = 一次审查 = 一个 build = 一张测试单」；提审前双 tsc/build/test:all/preflight 全过。

## 1. 范围与映射

| # | 来源 | 问题 | 方案 | 测试 |
|---|---|---|---|---|
| A1 | #186-1 | 旧热修崩溃残局：`memories` 空 + `memories_new` 有数据时被 `DROP` 丢弃 | 打开时若 `memories` 行数=0 且 `memories_new` 行数>0 → 用 `memories_new` 恢复（DROP 空 memories → RENAME），diag `migrate/a-rescue-memories-new`；否则照旧 DROP | legacy 测试构造残局 → 数据保留 |
| A2 | #186-2 | 迁移持久失败时每次启动重复整库备份 | 备份去重：若同目录已存在同名迁移备份（`.pre-a-difficulty-*`/`.pre-batchB-*`）则复用不复制（diag `backupReused`）；成功/失败语义不变 | migration 测试构造失败库 → 连续两次打开仍 1 个备份 |
| A3 | #186-3 / #184-4 | legacy 测试残留 `.pre-*` 备份；缺「备份存在」「残留自愈」断言 | 测试 cleanup 删除 `.pre-*`；补断言：迁移恰好 1 个备份且旧 schema 可回溯、残留 `memories_new` 自愈/恢复、无残留 | `test/legacy-schema-migration.mjs` |
| A4 | #184-6 | preflight stderr 的 `[diag-FAIL ...]` 噪音 | `diag()` 写失败静默（fail-open，不向 stderr 打印）；调试用 `/tmp/dsh-memory-diag.log` 镜像保留 | 手动 preflight 无噪音；smoke 不受影响 |
| B1 | v0.14.63-P3-1 | 描述段缓存命中返回原文而非清洗后文本 | 命中时返回 `validateProfileParagraph(cached.text, input).text`（= 清洗+归一化文本） | smoke：伪造 think 标签缓存 → 返回清洗文本 |
| B2 | v0.14.63-P3-2 | 画像项旧缓存不校验/不清洗 + items 版本未 bump | `PROFILE_ITEMS_PROMPT_VERSION` 1→2 使旧缓存失效；缓存命中时对 items 做 `sanitizeProfileItems`（topic/value 清洗、空值丢弃） | smoke：缓存命中返回清洗后 item |
| B3 | v0.14.63-P3-3 | 流截断未闭合标签（`</think:6124` 无 `>`）不清理 | `sanitizeLlmText` 补尾缀清理（未闭合 think/control 标签） | smoke：截断标签被清理后判合法 |
| B4 | v0.14.63-P3-4 | 占位/拒答黑名单偏窄 | 黑名单扩展：句首「抱歉…无法/没有/暂无」「没有足够的信息」「暂无足够信息」「建议继续使用后再生成」等；**不得误伤 #115 空态模板** | smoke：拒答句 false；#115 模板 true |
| B5 | v0.14.63-P3-6 | `sanitizeLlmText` 压缩空白使换行→「；」失效 | 清洗保留换行（仅压缩行内空白），`normalizeDesc` 继续把换行转「；」；画像项 value 另做 `\s+`→空格 | smoke：多行输出含「；」 |
| C1 | v0.14.62-P3-1 | `listMemories({query})` 用整词正则，多字中文查不到 | 复用 `buildFtsExpression`（CJK 逐字）构造 FTS 表达式 | smoke：`query:'团队'` 可命中 |
| C2 | v0.14.62-P3-2 | 客户端「状态筛选非空 + 仅噪声」视觉 0 行 | 选「仅噪声」时清空状态筛选并重拉；选状态时若在「仅噪声」则退出该整理筛选 | 代码层核对（无浏览器） |
| C3 | v0.14.62-P3-3 | smoke #187 清理无 try/finally、只覆盖 tombstone 变体 | 改 try/finally；补 active/archived 噪声行变体 | smoke |
| C4 | v0.14.62-P3-4 | 显式 state+includeNoise 语义未文档化 | TECH-T92 §2 补一行：显式 state 优先、includeNoise 不叠加 state | 文档 |
| D1 | #181-2 | 项目降级 evidence_ids 启发式（按数量取行 id） | `projectDescSource` 收集每个 label 的真实行 id（tech/pkg/test/fmt/pit 匹配行），fallback 直接使用 | smoke：项目 fallback evidence_ids ⊆ 输入行且指向真实匹配行 |
| D2 | #181-3 | `ignoredSlots()` 把 (group,topic) 忽略当整组 | `ignoredSlots()` 只返回 `topic=''` 的整组忽略；topic 级忽略由画像项过滤（客户端已按 group+topic）处理 | smoke：topic 级忽略不再隐藏整槽位；`ignoreTopic(group,'')` 仍整组忽略 |
| D3 | #181-4 | `ignoreSlot()` 旧 API 写旧表（v2 读，等于无效） | `ignoreSlot(slotKey)` 改为写 v2 整组忽略（`ignoreTopic(slotKey,'')`），保留旧表仅供迁移 | smoke：`ignoreSlot('pkg_mgr')` 后 `ignoredSlots()` 含它 |
| D4 | #181-5 | 迁移 b) 疑问 `valid_to=created_at` → 客户端误标「已被取代」 | 客户端「已被取代」改用 `merged_into != null` 判定（取代语义），不再用 valid_to；`valid_to` 只用于有效期展示 | 代码层核对 + smoke 数据（supersede merged_into） |
| — | #181-6 | tier mtm→ltm 阈值需产品口径 | **挂起**（本批不实施，报告记录） | — |
| — | v0.14.63-P3-5 | sanitize 剥离合法 `<div>` 内容 | **不修**（画像描述为自然语言，风险低；报告记录为已知限制） | — |

## 2. 不变式

1. 迁移仍一次性、可回溯：成功才落 meta；失败保留旧 schema、备份不重复增长。
2. 丢数据风险：任何 `DROP TABLE memories_new` 之前必须确认「memories 非空」或「memories_new 为空」。
3. 画像/画像项读取路径：缓存命中必须经过与写入时同等级的清洗/校验；旧缓存通过版本 bump/读时清洗自愈。
4. 7 口径：默认列表/已删除/已归档均不含 noise；噪声只在「仅噪声」筛选出现（含 tombstone）；注入/画像/整理仍 `active+noise=0+valid_to IS NULL`。
5. 忽略语义：整组忽略 = `topic=''`；topic 级忽略只影响该 (group,topic) 项。
6. 取代语义：`merged_into != null` = 已被取代；`valid_to` = 时间性失效/有效期，不单独决定标签。

## 3. 失败态与降级

- 备份去重复用失败（读目录失败）→ 退回「照常备份一次」，不阻塞启动。
- `memories_new` 恢复失败（schema 不兼容）→ 不删数据？恢复失败时保留 `memories_new` 并 diag，避免二次丢数据；启动继续（fail-open）。
- diag 写失败静默，不影响功能；`/tmp` 镜像仍尽力写。
- 画像清洗后为空 → 丢弃该项/回退模板，不报错。

## 4. 测试矩阵

| 层 | 用例 |
|---|---|
| 单测/ smoke | B1/B2/B3/B4/B5、C1、C3、D1/D2/D3、D4 数据侧 |
| migration | A2（失败重试备份去重）、#170/#185 回归 |
| legacy | A1（残局恢复）、A3（备份/残留断言）、#182 回归 |
| 手动 | A4 preflight stderr 无 diag 噪音；双 tsc/build/test:all/preflight |

## 5. 回滚

- 单 commit 批次；若测试期失败，回退到 v0.14.63（tag 已存在），构建/测试单改指旧 build。
- 本批不改 DB schema（仅逻辑与数值清理），无迁移回滚风险。

## 6. 范围外（下批/产品）

- #181-6 tier mtm→ltm 阈值（需产品口径）。
- 其它新发现的 P0/P1/P2 按测试期流程另开批次。
