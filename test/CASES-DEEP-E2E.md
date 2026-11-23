---
doc: CASES-DEEP-E2E
zentao: story #6/#7/#8/#9/#10/#17
version: v0.5.16
status: draft
updated: 2026-11-22
owner: AI-测试员
---

# 深度端到端测试用例（记忆生命周期 · 数据联动）

> 目标：验证「记录→注入→使用→指标→强化→删除/更正→手工新增→组合」整条数据链，断言每一步的**字段级变化**。
> 方法：真实会话（Agent 自主调用工具/自然捕获）+ 定点查库 + API 读回。**禁止直接调内部方法代替真实场景**（除非构造特定边界态）。

## 组 A：记录 → 注入 → 使用 → 指标联动（核心链）

| 用例 | 前置 | 步骤（真实场景） | 断言（字段级） |
|---|---|---|---|
| A1 全链路基线 | 空库或已知基线 | 会话说「决定用 X 框架，不用 Y」→ 等完成；新会话问「用什么框架？」→ 让回答复述 X | ①memories +1，source_session/source_event_seq 非空；②injections +N，injected 增长；③回答引用后 reviews +1、used_in_answer=1；④该记忆 stability↑、difficulty 变化、reinforcement_count+1、hit_sessions 含会话 ID、score_snapshot 形如 `a→b`；⑤getStats.totalReviews/usedInAnswer 同步；⑥injectionMetrics.hitRate 变化。每一步前后截图/查库对比 |
| A2 未使用不强化（防偏差） | 有可注入记忆 | 新会话首句问一个会注入但不引用记忆的问题，回答不提记忆内容 | injections 新增但 used 仍 0；reviews 不新增；stability/reinforcement_count 不变；hitRate 下降（分母增大） |
| A3 tier 晋升 | 造 mtm 记忆 | 让同一记忆在 2+ 不同会话命中 | reinforcement_count 达阈值、hit_sessions 含 2 个 ID、tier 由 mtm→ltm（decideTier 规则） |
| A4 单 token 不强化 | 有多 token 记忆 | 回答只提一个 token（如仅"Vitest"） | reviews 不新增（bug#47 规则）；嵌入 A1 的变体 |
| A5 同会话节流 | 已命中一次 | 同一会话再次触发引用 | reinforcement_count 不再增长（REINFORCE_WINDOW_MS 节流） |

## 组 B：删除 / 更正 / 归档的联动

| 用例 | 步骤 | 断言 |
|---|---|---|
| B1 forget 软删除 | 对 A1 的记忆执行 forget → 搜索/召回 → 再 restore | state=tombstone、valid_to=非空；searchByText/recall 不再返回；memories_fts 不可搜；restore 后 state=active、valid_to=NULL、可再次召回；audit_log +2 |
| B2 archive 历史保留 | 对记忆 archive → 查 valid_to → 详情历史提示 → restore | state=archived、valid_to=归档时刻（bug#27）；valid_from 不变；详情显示"已失效（因归档）"+历史提示（bug#43）；restore 成功（bug#37） |
| B3 correct 新旧联动 | 对记忆 correct 新文本 | 旧行 state=archived/valid_to=now；新行入库 origin=manual；FTS 只命中新文本；审计两条（correct + add）；rollback 旧审计后新行 tombstone（bug#15） |
| B4 rewrite 编辑 | 对记忆 rewrite 新文本 → 查 origin | origin=human_edited；text 更新；auto 抽取不得覆盖人工条目（origin 隔离）；审计 before/after 全行快照；rollback 可恢复 |
| B5 rollback 一致性 | 依次 add→rewrite→pin→archive，逐个 rollback | 每次 rollback 后行快照与操作前一致；审计链完整；origin 保持；case#25 冲突提示逻辑 |

## 组 C：手工新增（manual）行为

| 用例 | 步骤 | 断言 |
|---|---|---|
| C1 工具 add | 会话请 Agent 用 memory_add 存一句 | origin=manual、source_session 为空、审计 add/manual（bug#46）；出现在列表 |
| C2 手工去重 | 同文 add 两次 | 只 1 条（bug#40 工具去重） |
| C3 手工条目防覆盖 | 手工条目存在 → 会话说相似内容触发自动捕获 | 不产生重复；人工条目 origin 保持 human_edited/manual，不被 auto 覆盖 |
| C4 手工条目的注入 | 新会话问与手工条目相关的问题 | 手工条目同样参与首轮注入（prefRows/scored），injections 可含其 id |
| C5 手工条目删除/恢复 | forget→restore 手工条目 | 与 auto 条目行为一致；审计 origin=manual |

## 组 D：组合场景（复杂交互）

| 用例 | 步骤 | 断言 |
|---|---|---|
| D1 命中后再删除 | A1 命中（reviews/injections 有数据）→ forget 该记忆 | injections 关联行仍在但 JOIN 后 stale 判定生效（state!=active）；getStats.tombstone+1；面板陈旧污染率上升；命中历史仍可查（历史不可篡改） |
| D2 删除后再恢复再命中 | D1 → restore → 新会话再命中 | hit_sessions 追加新会话；reinforcement_count 续增；tier 可晋升；reviews 历史保留多条 |
| D3 手工→编辑→自动抽取冲突 | C1 add → B4 rewrite → 会话重复该内容 | 不新增重复；origin 保持 human_edited；审计链有 add/rewrite |
| D4 多会话交叉命中 | 3 个会话分别命中同一记忆，间隔超过节流窗口 | hit_sessions 含 3 个会话；reinforcement_count +3；stability 单调增；tier 晋升；getHitTrend 近 14 天 used/total 增长 |
| D5 大量记忆下的召回 | 造 60 条相关记忆 → previewRecall | 候选窗口/上限生效（bug#18）；三因子分解；纯只读（injections/reviews/memories 不变） |
| D6 归档+审计回滚+再注入 | archive 后经审计 rollback 恢复 active → 新会话注入 | rollback 后 valid_to=NULL；可再次被召回注入；审计含 rollback 行 |

## 组 E：边界与异常

| 用例 | 步骤 | 断言 |
|---|---|---|
| E1 隐私不入记忆 | 会话说 `<private>密钥</private>` 与 `TOKEN=abc` | 记忆库无该内容；sanitizeText 过滤生效 |
| E2 记忆服务异常 | 删除/锁定 db 后操作 Agent | fail-open：Agent 不中断；面板显示"记忆服务暂不可用" |
| E3 空库/零值 | 全新库打开面板 | 指标全 0 但显示解释性空态；无报错 |
| E4 凭据过滤扩展 | sk-/ghp_/AKIA/PWD= 等 | 不入记忆（bug#17） |
| E5 db 0600 | stat 库文件 | 权限 600 |

## 执行证据要求
- 每个用例记录：操作前后 `getStats`、`injectionMetrics`、目标行的完整字段（memories/reviews/injections/audit_log）、会话 ID 与 prompt 原文。
- 断言"变化量"而非仅"有值"（例：stability 从 3.0→4.3 而非 stability>0）。
