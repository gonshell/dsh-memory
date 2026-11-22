---
doc: CASES-38-39-verify
zentao: bug #38 / bug #39 / story #20 / task #35 #36
version: v0.5.14
status: draft
updated: 2026-11-22
owner: AI-测试员
---

# bug #38 / #39 修复验证用例

> 验证对象：T35 来源会话/事件（bug #38）、T36 命中历史会话与创建（bug #39）
> 代码基线：commit 66fd608（v0.5.14）
> 方法：真机 dsh-harness-test 发新会话产生真实命中数据 → 查库 → 核对 API 返回 → 核对前端渲染逻辑

## A. bug #38 — 来源会话/事件

| 用例 | 前置 | 步骤 | 预期 | 结果 |
|---|---|---|---|---|
| TC38-1 | 新会话说决策类内容产生自动捕获 | 查 memories 该行 source_session / source_event_seq | 两者均有值 | **pass** — 新记忆 #21 source_session=session-b13a5550…, source_event_seq=**1** |
| TC38-2 | 详情 API getMemory | 检查返回 source_session/source_event_seq/created_at | 三者齐备 | **pass** — getMemory #21 返回 src=b13a5550…, seq=1, created=1795327512392 |
| TC38-3 | 无会话来源（手动添加） | getMemory | 无 source_session → 显示"手动添加（无会话来源）" | **pass** — #8 src=null，前端分支正确 |
| TC38-4 | 历史存量数据 | 查旧 memories | 旧数据 seq=null → 不显示第N轮 | **pass（预期受限）** — #3/#4/#11 仍 null，属修复前数据，不阻塞 |

## B. bug #39 — 命中历史

| 用例 | 前置 | 步骤 | 预期 | 结果 |
|---|---|---|---|---|
| TC39-1 | 新会话命中一次 | 查 reviews 新行 session_id | 非 null | **pass** — review id=3 session_id=session-900ac401… |
| TC39-2 | 同上 | getHitHistory API | 返回 sessionId 字段 | **pass** — items 含 sessionId，新行有值 |
| TC39-3 | 前端渲染 | 代码核对 client.tsx:302 | 显示会话前缀+结果+稳定性变化 | **pass（代码层）** — 实际渲染需 UI 目测 |
| TC39-4 | 创建条目 | 代码核对 client.tsx:300 | 有命中时首条为"创建" | **pass（代码层）**，但见观察项 OBS-1 |
| TC39-5 | 从未命中的记忆 | getHitHistory #21 | items 空 → 空态 | **pass**（items=[]）；但**创建条目也不显示 → 观察项 OBS-1** |
| TC39-6 | 历史存量 reviews | 查旧行 | 旧行 null → 前端显示— | **pass（预期受限）** — review id=1/2 为 null |

## C. 门禁检查（AI-测试员附加）

| 用例 | 检查 | 预期 |
|---|---|---|
| TC-G1 | bug 修复是否挂 commit | 应有 commit 号 | **pass** — commit 66fd608 "fix: bug#38 … bug#39 …" |
| TC-G2 | resolved 备注是否说明修复内容 | 应有说明 | **fail** — bug #38/#39 的 resolve 未填写备注（无修复说明） |


## 观察项（不作为 bug，待产品/用户确认）

**OBS-1（#39 语义冲突）**：`client.tsx:297` 当 hitHistory 为空时显示"还没被用过"空态，**不渲染"创建"条目**；仅当有命中时才在时间线首条插入"创建"。T36 要求命中历史含"创建"结果类型——对一份从未被用过的记忆，用户看不到它何时创建。建议：空态时也显示创建条目（或把"创建"移到独立位置）。

**OBS-2（存量数据）**：修复前产生的 memories（#3/#4/#11）source_event_seq 与 reviews（#1/#2）session_id 仍为 null，前端对应位置显示"—"。属历史数据，不影响新数据；如需完整回填需单独做数据迁移（不建议）。

## 结论
- bug #38：TC38-1/2/3/4 全部 pass → **可验证修复**
- bug #39：TC39-1/2/3/4/6 pass；TC39-5 空态 pass 但有 OBS-1 语义问题 → **可验证修复**（建议关注 OBS-1）
- 门禁 TC-G2 fail（resolve 未写备注）
- **最终 close 由用户执行**；如需按 OBS-1 提改进，由用户决定是否提 bug/需求。


## 禅道用例（已创建 2026-11-22，可在禅道「测试-用例」查看）

| 禅道用例 | 关联 story | 标题 |
|---|---|---|
| case_1 | #20 | T35 来源会话/事件字段修复验证（bug#38） |
| case_2 | #6 | 记忆捕获与写入：决策/偏好/教训抽取、凭据过滤、语义合并 |
| case_3 | #7 | 记忆存储：0600权限、三层分层可配置、valid_to 软失效 |
| case_4 | #8 | 遗忘曲线：R 单调下降、引用 stability 增长、陈旧归档 |
| case_5 | #9 | 召回与注入：首轮注入、untrusted 包装、fail-open |
| case_6 | #10 | 用户控制：forget/pin/correct/explain |
| case_7 | #11 | 记忆与知识转换（P2 暂缓） |
| case_8 | #12 | 配置与运维：开关、参数、统计 |
| case_9 | #13 | 插件包形态：add/remove、HMR、dump-config、断网、fail-open |
| case_10 | #14 | 侧边栏入口与三视图（视觉需人工） |
| case_11 | #15 | 面板字段可解释说明 |
| case_12 | #16 | 命中统计零值可解释空态 |
| case_13 | #17 | 面板融合两视图与写操作审计 |
| case_14 | #18 | 版本号显示与无硬编码漂移 |
| case_15 | #19 | 全局洞察：折线图与诊断语义化 |
| case_16 | #20 | 详情抽屉六字段人话化 |
| case_17 | #20 | T36 命中历史会话与创建条目修复验证（bug#39） |

> 权威在禅道 testcase；本表为本地索引。用例由各 story 的 `verify` 验收标准派生，逐条 AC 对应步骤/期望。
