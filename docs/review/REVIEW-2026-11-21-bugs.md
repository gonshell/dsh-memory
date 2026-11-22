# dsh-memory 审查问题 → 禅道 Bug 对照（2026-11-21）

审查报告：[CODE-REVIEW-2026-11-21.md](CODE-REVIEW-2026-11-21.md)
报告基线：v0.4.1 / commit 8e9ea66
禅道：产品 #1，执行 #4，opened-build=trunk

## 已建 Bug

| 报告编号 | 禅道 Bug | 级别 | 标题（摘要） | 关联需求 |
|---|---|---|---|---|
| P0-1 | **#31**（BUG #8 根因复核；#8 仍 active，无法 activate） | 阻断 | 自动捕获失效：`capture.ts:104` 仍判 `data.kind`，真实为 `data.reason.kind` | #6 |
| P0-2 | **#10** | 阻断 | `onRecall` 全仓无调用点：不强化、不计命中、tier 不晋升 | #8 |
| P1-2 | **#11** | 严重 | 捕获未按轮切片：全量 snapshotEvents，resume 写入历史消息 | #6 |
| P1-1b | **#12** | 严重 | 重复入库：同事实跨轮/跨会话无合并 | #6 |
| P1-3 | **#13** | 严重 | 命中率被跨会话 `markInjectionUsed` 放大 | #14 |
| P1-4 | **#14** | 严重 | 审计不可完整回滚：add 无 before → rollback 必失败 | #17 |
| P1-4b | **#15** | 严重 | 回滚 correct 不联动新旧两行，新行 FTS 残留 | #17 |
| P1-5 | **#16** | 严重 | `\u003c` 序列可还原尖括号，违反规则 5 | #9 |
| P1-7 | **#17** | 严重 | 凭据过滤不足（sk-/ghp_/PWD=） | #6 |
| P1-8 | **#18** | 严重 | previewRecall 候选截断（50/20） | #17 |
| P2-x | **#19** | 中 | decaySweep 不豁免 pin/ltm 条目 | #7 |
| P2-5 | **#20** | 中 | `promoteAfter`/`midHalfLifeDays` 从未生效 | #12 |
| P3 | **#23** | 低 | getHitTrend 依赖 reviews，恒空；T28 验收存疑 | #17 |
| P2-1 | **#24** | 中 | 前端筛选/搜索在已加载 50 条上做 includes | #14 |
| P2-2 | **#25** | 中 | 乐观锁冲突后不刷新，提示不可操作 | #17 |
| P2-3 | **#26** | 中 | 面板不随使用更新 | #14 |
| P2-4 | **#27** | 中 | archive 不写 valid_to，"失效"语义不一 | #7 |
| P3 | **#28** | 低 | decaySweep ">30 天"以 created_at 起算（待设计确认） | #8 |
| P3 | **#29** | 低 | "最近会话挑一句"实际读记忆库 | #17 |
| P3 | **#30** | 低 | smoke 盲区：假事件掩盖 BUG #8 等 | #13 |

## 合并关闭（不单独修）

| 禅道 Bug | 状态 | 合并去向 |
|---|---|---|
| #21 | resolved / willnotfix | 并入 #15 的验收清单（连续 rewrite 的回滚版本语义） |
| #22 | resolved / willnotfix | 并入 #14/#15（回滚 target before/after 参数） |

## 未提交 Bug 的项（报告中已记录，建议仅作为注释沉淀到设计/任务）

- P1-6 `snapshotEvents()` 在同步钩子内全量读取：规则 4 核心目标满足，属性能建议，非缺陷，未提单。
- P3 `pinned` 推断逻辑（`tier==='ltm' && kind==='preference'`）：已被 #19 的"豁免 pin/ltm"覆盖，未单独提单。

## 历史遗留（非本次新建，仍 active）

- **#8** 自动捕获完全失效（story #6）：与 #31 同一根因；#8 为 active 状态，禅道不允许 activate，修复以 #31 为准。
- **#9** 首轮注入从未触发（story #9，v0.3.0，未解决）：提单人认为 `agent/pre-step` 在真机不可达。审查复核：本机 rc.1 中 `dsh-agent-loop/lib/index.js:685` 确以 `dispatch.waterfall("agent/pre-step")` 触发，钩子可达；用 apply 注册的钩子手工触发 turn=1/step=1 时，messages 由 1 变 2、injections+1。建议开发者补真机日志后重开复核，再决定关闭或转换。

## 建议修复顺序（与报告 §四 一致）

1. #31（捕获根因）→ 重新装机确认自动捕获产生带 source_session 的记录
2. #10（onRecall 接线）→ 指标/强化/趋势才有数据
3. #13（指标口径）+ #30（smoke 同步）
4. #16（转义）+ #17（凭据过滤）
5. #11/#12（按轮切片 + 去重合并）
6. #14/#15（审计快照与回滚联动）
7. #18/#19/#20/#24/#25/#26/#27 等 P2 收尾
