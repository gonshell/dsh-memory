---
doc: REPORT-v0.14.57-testtask14-BLOCKED
zentao: testtask#14 / build#32 / case_186~#195 / bug #182
version: v0.14.57
status: blocked
updated: 2026-12-03
owner: AI-测试员
---

# testtask#14 执行报告（v0.14.57）—— 阻塞

## 结论：**被 bug #182 阻塞，测试中断，需修复后全量重跑**

| 用例 | 结果 | 说明 |
|---|---|---|
| case_195 preflight | ✅ pass | 新包 PASS |
| case_194 迁移 | ❌ fail | b-noise 迁移 diag 正常且无原文；但 difficulty schema 未迁移 |
| case_191 难度未评估 | ❌ fail | 代码 nullable，DB 仍 NOT NULL DEFAULT 5，NULL=0 |
| case_186~193（8 条） | ⚠️ blocked | 全部依赖构造数据，add 失败无法执行 |

## 阻塞缺陷 #182（P1）

```
POST mutateMemory {op:'add'} → NOT NULL constraint failed: memories.difficulty
```

**根因**：代码 `store.ts:96` 已改 `difficulty REAL DEFAULT NULL`（T91 NULL=未评估），
但实际 DB schema 仍是旧版 `difficulty REAL NOT NULL DEFAULT 5`；迁移只 `UPDATE ... SET NULL WHERE difficulty=5`，
没有改表结构，SQLite 的 NOT NULL 约束阻止写入。

迁移 diag 有 `migrate/b-noise-dryrun` / `migrate/b-noise`，但**无 difficulty 迁移记录**。

## 未执行项（修复后重跑）
T75 矩阵（正例5/反例12/豁免6/纯疑问/教训）、AC52 约定抽取、画像分组/手改/忽略/降级、tier 晋升、三层口径、迁移幂等。

## 环境状态
- 备份：/tmp/memory.db.pre-t14-1796302948、~/.dsh/memory/*.pre-batchB-*
- 未改代码、未 close 任何对象；testtask#14 保持 doing 并标注阻塞

## 修复建议
1. openStore 检测 difficulty 列 NOT NULL → 重建表/ALTER 为 nullable（SQLite 需重建）
2. 顺序：改 schema → UPDATE difficulty=NULL WHERE difficulty=5 → meta 守卫
3. 迁移 diag 增加 difficulty 步骤
4. smoke 补旧 schema 模拟用例
