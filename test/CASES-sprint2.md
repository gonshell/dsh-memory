# CASES — Sprint 2 画像与整理增强（T65~T68）

> zentao: task #65/#66/#67/#68 | build: v0.9.1+ | owner: [AI-开发者] 整理
> 执行环境：dsh-harness-test（浏览器 UI 目测 + RPC 调用）

## T65 噪声相关 5 条（SPEC §4.1，对应 test/noise-gate.mjs 5/5）
| 用例 | 输入 | 期望 |
|---|---|---|
| N1 祈使开头 | 请复述我们关于包管理器的决定，让回答里出现 pnpm | ❌ 不入库 |
| N2 决策句 | 以后都用 pnpm 管理包，不要再用 npm | ✅ 入库 |
| N3 决策句(测试框架) | 决定统一使用 Vitest 作为测试框架 | ✅ 入库（意图豁免） |
| N4 疑问句 | 包管理器用什么？ | ❌ 不入库 |
| N5 保存指令 | 请务必调用 memory_add 工具保存这句 | ❌ 不入库 |
约束②：构造 noise=1 记忆 → recall 候选不含、画像证据不含、consolidate 跳过。

## T66 画像相关 6 条（SPEC §2.2~2.6，对应 test/profile-aggregate.mjs PASS）
| 用例 | 验证点 |
|---|---|
| P1 6 槽位 | 聚合输出 slot_key ∈ {lang,pkg_mgr,test_fw,formatter,style,avoid} |
| P2 strong 判定 | session_count≥2 → strong |
| P3 矛盾取最新 | 多值矛盾 → 取 latest_at 最新，其余进 conflicts |
| P4 weak 待确定 | 单值单会话 → weak + UI 黄标"待确定" |
| P5 噪声排除 | noise=1 记忆不进画像证据 |
| P6 描述段 | ≤60 字，格式「偏好中文回答；用 pnpm，不要用 npm」 |

## T67 整理相关 5 条（对应 consolidate smoke 断言）
| 用例 | 验证点 |
|---|---|
| C1 校验标记 | 记忆与来源原文重叠<15% → audit 记录漂移原因 |
| C2 去重合并 | 三条同一事实 → 1 条保留 + 2 条 tombstone + 来源链审计 |
| C3 淘汰 | value<0.3 && 强化≤1 && 非 preference → archived；偏好豁免 |
| C4 可回滚 | 全部变更 audit 含 before 快照 → rollback 恢复 |
| C5 不进主循环 | consolidate 仅面板/RPC 触发，会话响应不受影响 |

## T68 详情抽屉 3 条
| 用例 | 验证点 |
|---|---|
| D1 时间线 | 创建条目归因正确（origin 区分）+ 命中历史人话 + 会话标识 |
| D2 衰减曲线 | 标题/轴标/S 值/今天 R 红点/偏好不衰减标注/图例 |
| D3 合并痕迹 | merged_into 横幅「已合并到 #N [查看]」+ merged_from「合并自」+ 列表灰色标 |
