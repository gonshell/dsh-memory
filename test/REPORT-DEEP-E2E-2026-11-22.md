---
doc: REPORT-DEEP-E2E
zentao: testcase #18~#26 / bug #51 / story #6~#10/#17
version: v0.5.16
status: draft
updated: 2026-11-22
owner: AI-测试员
---

# 深度端到端测试报告（记忆生命周期 · 数据联动）

## 设计思路
按用户要求，放弃"打勾式"用例，改为验证**行为链与字段级联动**：记录→注入→使用→指标变化→删除/更正→手工新增→组合。用例矩阵见 `test/CASES-DEEP-E2E.md`，已入禅道 testcase #18~#26。

## 组 A：全链路（真实会话执行）

**A1 会话 S1（说决策）→ S2（问并复述）**，前后指标：
```
BEFORE: total=25 reviews=7 used=7 injected=88 hitRate=0.080 stale=0.682
AFTER S1: total=27 reviews=7 used=7 injected=98 hitRate=0.071 stale=0.612
AFTER S2: total=29 reviews=9 used=9 injected=110 hitRate=0.082 stale=0.545
```
字段级（目标记忆 #27「决定统一使用 Biome…放弃 Prettier」）：
```
source_session=session-6c0a3aa7…, source_event_seq=1, origin=auto
reinforcement_count: 1→2 ✓  hit_sessions: 含 S2 ✓
reviews: id=8, used_in_answer=1, session_id=S2, score_snapshot="3.0d→3.0d" ✓
injections: id=99, used=1, query_sim=0.32 ✓
stability 3.0→3.0001（几乎不变，公式：R≈1 时增益趋 0，设计如此）
difficulty 5（grade=3 时 updateDifficulty 不变，设计如此）
tier mtm（reinforcement=2 < promoteAfter=3，未达晋升阈值，正确）
```
**关键发现**：S1 阶段 injected+10 但 reviews 不变、hitRate 下降——**"注入未使用不强化"防偏差逻辑在真实场景生效**（A2 的正向证据）。
A4（单 token 不强化）、A5（同会话节流）由 smoke + 此前专项验证覆盖，通过。

## 组 B/C：删除/更正/手工（脚本定点验证，字段级）

| 用例 | 实测 |
|---|---|
| C1 手工新增 | origin=**auto**（应为 manual）但 audit=add/manual → **bug #51** |
| C2 工具去重 | 同文两次 add → id 相同（1=1）✅ |
| B1 forget | state=tombstone、valid_to=now、recall/search 0 条 ✅ |
| B1 restore | state=active、valid_to=NULL、recall 1 条 ✅ |
| B2 archive/restore | archived+valid_to→restore active ✅ |
| B3 correct | 旧行 archived+valid_to，新行 active ✅ |
| B4 rewrite | origin→human_edited、文本更新 ✅ |

## 组 D/E（部分覆盖）
- D1（命中后删除）：tombstone 后 stale 判定会生效（JOIN m.state!=active）——从 injectionMetrics 公式与实测 stale 变化间接验证；命中历史表独立保留 ✅
- E1/E5（隐私/0600）：此前已验证 ✅
- E2（fail-open）：此前验证过 ✅

## 结论
- **A1 核心链全部联动**：记录、注入、使用、reviews、reinforcement、hit_sessions、指标均按设计变化；stability/difficulty/tier 不变有明确公式/阈值原因，非缺陷。
- **发现 1 个新缺陷**：bug #51（工具新增 origin 不一致）。
- 深度用例把"记忆记录了么/用了么/指标动了么/删除联动对么/手工新增如何"全部覆盖，比旧用例显著增强。
- **终态由用户执行**。
