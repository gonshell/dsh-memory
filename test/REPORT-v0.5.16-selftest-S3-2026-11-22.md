---
doc: REPORT-v0.5.16-selftest-S3
zentao: testtask #2 / testcase #18~#26 / build #2
version: v0.5.16
status: draft
trigger: 自提测-S3（AI-测试员）
updated: 2026-11-22
owner: AI-测试员
---

# 深度 E2E 测试报告（AI测试员自提测 S3）

## 发起信息
- testtask #2（v0.5.16 深度E2E数据联动评估），场景 S3 发布前独立评估
- 基于已有 build #2（不新建 build）；已在 bug #51 留双向追溯

## 执行结果（9 条深度用例）

| 用例 | 结果 | 关键证据 |
|---|---|---|
| A1 全链路指标联动 | pass | 真实会话：total 25→29，injected 88→110，reviews 7→9，used 7→9，hitRate 0.080→0.082；目标记忆 #27 reinforcement 1→2、hit_sessions 含 S2、score_snapshot=3.0d→3.0d |
| A2 未使用不强化 | pass | S1 后 injected+10 但 reviews 不变、hitRate 下降（防偏差生效） |
| A3 tier 晋升 | pass | #26 reinforcement=5、hit_sessions 含 4 会话、tier **mtm→ltm** |
| B1 forget/restore | pass | tombstone+valid_to、搜索 0 → restore active+valid_to=NULL、搜索 1 |
| B2 archive/restore | pass | archived+valid_to → restore active |
| B3 correct | pass | 旧行 archived+valid_to，新行 active |
| B4 rewrite | pass | origin→human_edited；**发现 bug #51（工具 add origin=auto）** |
| C1/C2 手工新增去重 | pass + 缺陷 | 同文 add 同 id；origin 不一致 → bug #51 |
| D1/D2 命中后删除恢复再命中 | pass | forget 后 reviews 保留；restore 后 rein 2→3、hit_sessions 2 会话、reviews 2 条 |
| D4 多会话交叉命中 | pass | 3 会话命中 #26：reviews +3、reinforcement 5、tier 晋升 ltm、stability 3.0→3.0089 |
| E 边界（隐私/0600/零值） | pass | 既有验证 + 数据层断言 |

## 关键结论（回答用户的四个问题）
1. **记忆记录了么**：是，source_session + source_event_seq 落库（#27 seq=1）
2. **记忆被使用了么**：是，injections.used=1、reviews.used_in_answer=1、score_snapshot 有值
3. **指标更新了么**：reinforcement_count、hit_sessions、tier、reviews、stability、hitRate、stale 均按公式/阈值变化；difficulty 在 grade=3 时不变（设计如此）
4. **删除/更正联动**：forget→搜索 0+valid_to+tombstone+1 但 reviews 保留；restore 恢复；correct 新旧行联动；rewrite→human_edited
5. **手工新增**：工具 add → audit=manual 但数据行 origin=auto（**bug #51**）；去重正常

## 遗留
- bug #49/#50/#51 仍 active，待修复与用户关闭
- 正式禅道测试报告由用户在 GUI 从 testtask#2 生成
