# WORKPLAN — 接下来做什么（开发/迭代/需求/任务 四层对齐）

> **⚠️ 状态快照（2026-11-18），仅供当时规划阅读，不再持续同步。**
> 当前任务/工时状态以禅道为准（`zentao --format json task list 4`）；设计以 Obsidian 为准。
> 数据来源：Obsidian `DSH-04-记忆功能-完整方案.md`（开发计划）、禅道 Sprint #4 / story #6~#13 / task #1~#16。
> 本文件是**一次性工作参考**，不复制知识全文、不承担状态同步职责。

## 0. 一句话结论

**当前卡在 T16「挂载验证」关口**：骨架代码已写（3 次提交），但插件从未真正装进 dsh 验证。
距迭代截止 2026-11-24 只剩 **6 天**，禅道 16 个任务中 **15 个 `wait`、总消耗 0h、进度 0%**。
应先打通「打包→安装→dump-config 可见→fail-open」链路，再按阶段 0 最小闭环推进。

---

## 1. 四层现状

### 1.1 开发计划（Obsidian DSH-04 §6 分阶段实施）
| 阶段 | 内容 | 本迭代？ |
|---|---|---|
| **阶段 0（验证价值）** | 显式 `memory_add/search` + SQLite FTS5 + 基础 scope 过滤；**不做自动抽取、不做遗忘调度** | ✅ 应收敛于此 |
| 阶段 1（加入生命周期） | `session/event` 轮末抽取、S/D/t 状态、R 衰减排序、decaySweep、复习强化 | 视余量 |
| 阶段 2（升华与治理） | 记忆→知识确认流程、bi-temporal 失效、审计、用户反馈 | ❌ 暂缓 |
| 阶段 3（可选重型） | 本地 embedding 语义召回、claude-mem/Cognee 集成 | ❌ 不在范围 |

> 设计注记：`P0 共 12 项构成最小可用闭环`；#11（记忆↔知识转换）是 P2，依赖后续「知识库设计」大需求。

### 1.2 迭代计划（禅道 Sprint #4「基础梳理与小步优化」）
- 周期 2026-11-16 → 2026-11-24，`status=wait`
- 估算 **92h** / 已消耗 **0h** / 进度 **0%**
- 6 天做完 92h ≈ 15h/天，**不现实** → 建议收敛范围或改截止日期

### 1.3 开发需求（story，全 P1、active、stage=projected）
| # | 标题 | 要点 |
|---|---|---|
| 6 | 记忆捕获与写入 | 轮末抽取决策/偏好/教训/事实，敏感过滤，新建/合并/纠正 |
| 7 | 记忆存储与生命周期 | SQLite 0600 + FTS5 + bi-temporal + S/M/L 三层 + 晋升/归档 |
| 8 | 遗忘与巩固引擎 | `R(t)=(1+F·t/S)^(-D)`；仅"实际用于回答"才强化；每日 decaySweep 软删除 |
| 9 | 召回与注入 | 首轮 top-k（默认4）+ ≤4000 字符 + untrusted 包装；后续按需 search；fail-open |
| 10 | 用户控制与可解释 | forget/pin/correct/explain 四工具 |
| 11 | 【暂缓·P2】记忆与知识转换 | 依赖第二个大需求，未入迭代 |
| 12 | 配置与运维 | enabled/topK/injectBudgetChars/forgetThreshold/promoteAfter + 命中率统计 |
| 13 | 插件包形态交付 | 独立包、peerDeps 不打包、cordis.patch.yml 装载、HMR、dump-config 可见 |

### 1.4 开发任务（task #1~#16，估算合计 92h）
| # | 任务 | 状态 | 估时 | 依赖 | 所属阶段 |
|---|---|---|---|---|---|
| 1 | F1.1 订阅 session/event 捕获 | wait | 4h | 无 | 阶段 1 |
| 2 | F1.2 显式 memory_add 工具 | wait | 4h | F3 | **阶段 0** |
| 3 | F2.1 规则抽取器 | wait | 8h | F1 | 阶段 1 |
| 4 | F2.2 value_score 评分 | wait | 4h | F2.1 | 阶段 1 |
| 5 | F3.1 SQLite+FTS5+0600 | wait | 8h | 无 | **阶段 0** |
| 6 | F3.2 生命周期/bi-temporal | wait | 4h | F3.1 | **阶段 0** |
| 7 | F3.3 S/M/L 分层与晋升 | wait | 8h | F3.1/F4 | 阶段 1 |
| 8 | F4.1 R(t) 衰减计算 | wait | 4h | F3.2 | **阶段 0** |
| 9 | F4.2 成功复习 S 增长+防偏差 | wait | 8h | F4.1/F5 | 阶段 1 |
| 10 | F4.3 每日 decaySweep | wait | 8h | F4.1 | 阶段 1 |
| 11 | F5.1 首轮 top-k 注入 | wait | 8h | F3/F4 | 阶段 1 |
| 12 | F5.2 打分排序 + memory_search | wait | 8h | F4.1/F3.1 | **阶段 0** |
| 13 | F7.1 forget/pin/correct | wait | 4h | F3 | 阶段 1 |
| 14 | F8.1 配置项与默认值 | wait | 4h | 全部 | **阶段 0** |
| 15 | T15 插件骨架 | changed | 4h | 无 | ✅ 代码已写未验 |
| 16 | T16 patch 挂载验证 | changed | 4h | T15 | ⚠️ **当前关口** |

---

## 2. 建议执行顺序

### 第 1 步（今天）：过 T16 验证关口
按 AGENTS.md「每完成一个任务打一次包到当前机验证」：
```bash
pnpm install && pnpm pack          # → dsh-memory-0.0.1.tgz
dsh plugin --profile web add /tmp/dsh-memory-0.0.1.tgz
dsh --profile web --dump-config | grep -i memory
dsh plugin --profile web remove dsh-memory   # 验证无残留
```
验收要点（T16）：add/remove 无残留、dump-config 可见、HMR 生效、断网可用、**fail-open**（记忆异常不阻断 Agent）。

### 第 2 步：同步禅道状态
T15 → 已完成；T16 → 进行中（当前均为 wait/changed，与实际不符）。

### 第 3 步：阶段 0 最小闭环（按依赖序）
`T5`（SQLite+FTS5+0600）→ `T2`（memory_add）→ `T6`（生命周期字段）→ `T8`（R(t) 纯函数）→ `T12`（打分+search）→ `T14`（配置项）

### 第 4 步（视余量）：阶段 1
T1/T3/T4（捕获+抽取+评分）→ T7/T9/T10（分层+强化+decaySweep）→ T11（首轮注入）→ T13（控制工具）

### 暂缓
story #11（记忆↔知识转换，P2）；阶段 2/3。

---

## 3. 风险与取舍（需你拍板）
1. **工期**：6 天 / 92h 不可行 → 收敛本迭代到阶段 0（约 40h）或改截止日期。
2. **验证缺失**：骨架从未装机验证，先补 T16 再写功能。
3. **禅道状态失真**：15 个任务仍 wait、消耗 0h，需随进度更新。
4. **版本纪律**：每次改动版本递增（当前 0.0.1），每完成一任务打一次包验证。

## 4. 当前代码状态
- `src/index.ts`：仅 `apply(ctx, config)` 做配置合并，3 个 hook 点为 TODO 注释。
- 本地 git：3 次提交（骨架 / 语法修复 / NOTES 补 REST API），工作区 clean。
- Obsidian REST 用法已记入 NOTES.md；key 用 `$OBSIDIAN_KEY` 环境变量，不入库。
