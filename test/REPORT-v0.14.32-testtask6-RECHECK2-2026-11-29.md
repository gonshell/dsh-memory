---
doc: REPORT-v0.14.32-testtask6-RECHECK2
zentao: testtask#6 / build#21 / case_105 / bug #122-#127
version: v0.14.32
status: draft
updated: 2026-11-29
owner: AI-测试员
---

# testtask#6 二次复验（v0.14.32 / build#21）

## 结论：4 项通过 + R7 回归发现 1 个新缺陷（#127）

| # | 复验项 | 结果 | 关键证据 |
|---|---|---|---|
| 1 | 洞察页错误重试 | ✅ #122 | InsightsView(1302)→`loadInsights()`；LibraryView(722)→`loadList()` |
| 2 | 升级记账不丢 | ✅ #125 | 表 1 行、旧 meta 键已删、imported(1)+unimported(36)=total(37) |
| 3 | 轮询轻量 | ✅ #124 | 5 次 98/49/38/36/37ms（avg 52ms），此前 3700~4300ms |
| 4 | 导入 written 进度/耗时 | ✅ #126 | 882ms/15候选；最终态 `{running:false,scanned:29,total:29,written:15}`，written===added |
| 5 | R7 其余项 | ⚠️ T49 fail | T43/44/45/46/47/48/51 pass；**T49「导入后入口消失」不成立** → #127 |

## 新缺陷 #127（P1）：状态与预览的会话集合不一致

**实测**（source=platform）：
```
getImportStatus  → {unimported:36, total:37}
previewImport    → {sessions:29, ...}       ← 差 7
runImport        → {sessions:29, added:15}
导入后 status    → unimported=7（非 0）
磁盘核对：37 个会话文件全部可解压可读（0 损坏）
imported_sessions 表：1 行
```

**根因**（#124 优化引入的口径分裂）：
- `getImportStatus` → `listSessionHeaders` → 平台 `persistence.list()`，**只取 header，不验证 open**
- `previewImport`/`runImport` → `scanHistory → listHistorySessions` → 平台路径 `open()+read()`，**失败即 catch 跳过**

平台 `list()` 返回 37，`open()` 仅 29 成功 → 8 个会话被 status 计为"未导入"却永远无法被导入。

**影响**：
1. T49 验收不成立（入口永不消失）
2. 提示 36 实际导入 29 —— 与 #117「预览诚实」同类的信任问题
3. 用户会反复尝试导入无法归零

**建议修复**：统一口径——status 也用"可读会话"集合，或对 open 失败会话显式排除并给出说明。
**建议断言**：`status.unimported === previewImport().sessions`（smoke）。

## 性能对比（#124 + #126 效果）
| 指标 | 修复前 | 修复后 |
|---|---|---|
| getImportStatus | 3700~4300ms | **52ms（avg）** |
| runImport（6000 条基准/15 候选实测） | 29.8s/6000条 | **882ms/15条** |
| 写入事务 | 逐条独立事务 | 单事务 addMany 分批200 |

## 环境
- 部署 sha 与本地一致（df273d74…），v0.14.32
- 测试后已撤销导入（active 46→46）

## 纪律
- #122/#124/#125/#126 备注已写"验证通过，建议关闭"；**#127 新提 active**
- 未 close 任何 bug；未建 build
