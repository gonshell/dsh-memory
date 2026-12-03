---
doc: HANDOFF-BUGS
zentao: bug #135/#159~#165
version: v0.14.53 (build#31)
updated: 2026-12-03
owner: AI-测试员 → AI-开发者
---

# 修复交接：8 个 active bug（分 2 批，禁止碎发版本）

## 批次 A（P1，先做）—— 画像与生命周期

| Bug | 现象 | 代码位置 | 修复要点 |
|---|---|---|---|
| **#163** | 用户画像仅 6 槽位（45% 记忆进不去）；项目 tech_stack 仅 8 个白名单技术，PostgreSQL 选型完全不体现 | `profile.ts:17-31` SLOTS / PROJECT_SLOTS | 用户画像扩槽位或动态主题聚类；项目 tech_stack 改动态抽取或扩充白名单 |
| **#164** | difficulty 恒 5（26/26）；tier 不看 value_score；衰减不看难度——LLM 价值没进生命周期 | `store.ts:274` / `tier.ts:decideTier` / `decay.ts:retrievability` | difficulty 由 LLM/kind 给初值；decideTier 纳入 value_score；衰减接入难度；恒 5 显示"未评估" |
| **#162** | `画像修正：[object Object] 使用 undefined` 垃圾记忆（已复现 2 次 #588/#589） | `rpc.ts:337,350` profileEdit/profileConfirmSlot | slotKey 白名单 + value 非空字符串 + `[object Object]`/undefined 文本检测；否则不写入 |

**批次 A 前置**：先写 `docs/tech/TECH-*.md`（槽位方案、生命周期决策表、测试矩阵）；判定类改动先改 `docs/tech/TECH-memory-linguistic-decision-table.md`。

## 批次 B（P2）—— 语义判定

| Bug | 现象 | 修复要点 |
|---|---|---|
| #161 | T75 疑问句（是否/要不要/有没有/该不该/怎样）5/5 误标噪声 | `looksLikeInstruction()` 排除纯疑问；或降级为"保留不注入"而非 noise |
| #165 | 被取代的旧决策（yarn）标 noise=1，而非 archived/valid_to——用户看到"噪声"实为历史决策 | 冲突/取代统一用 `state='archived' + valid_to=now`；noise 仅用于指令残句；历史数据一次性修正 |

**批次 B 前置**：#161/#165 同为判定问题，按 AGENTS「同一规则被打回 2 次 → 结构 redesign」，须先更新决策表并出 redesign 说明，不再打补丁。

## P3（不进本批，下一迭代）
#135（story#52 verify 无 AC 编号）/ #159（约定问句含证据词）/ #160（trusted 祈使表缺看下/查一下变体）

## 门禁（每批必须走）
1. 自检：双端 tsc → build → test → preflight → 契约/对抗矩阵
2. 审查 approved → 冻结版本 → 一个 build → 一张测试单
3. commit 带 bug ID；测试期不改代码；终态由用户执行

## 测试侧验收（我按 story verify 逐条建用例，不跟修复清单）
- 批次 A：画像是否随新认知变化（用户感知）；difficulty/tier 是否随 value 变化（验证闭环）
- 批次 B：疑问正反例矩阵；冲突处理的 archived/valid_to 与 noise 分离
- 依据：`test/VERIFY-COVERAGE-GAP-2026-12-03.md`（8 个 story 未覆盖项）
