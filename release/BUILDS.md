# BUILDS — 构建清单

> 构建名 = 版本号（如 v0.5.13）。建 build 前必须已有 AI 审查报告且结论允许。
> 状态权威在禅道 build 对象；本表为本地清单。

| build | 日期 | 关联 story | 审查报告 | 产物 tgz | 测试单 | 备注 |
|---|---|---|---|---|---|---|
| v0.5.14 | 2026-11-22 | #14/#17 | **docs/review/REVIEW-2026-11-22-T18-20.md**（[AI-审查] 有条件通过，门禁放行；历史 REVIEW-2026-11-21 针对 v0.4.1，不可作本 build 依据） | artifacts/dsh-memory-0.5.14.tgz | test/UI-TASKS-T30-T37-REPORT.md | tag v0.5.14 已打；bug#38/#39 修复；审查遗留 A1~A5 → bug #40/#41/#43/#44/#45 |
| v0.5.15 | 2026-11-22 | 全部 | REVIEW-2026-11-22-T18-20 放行 + 审查问题全量修复（#40/#41/#43/#44/#45/#46/#47/#48） | artifacts/dsh-memory-0.5.15.tgz | — | tag v0.5.15 |
| v0.5.16 | 2026-11-22 | 全部 | 同上 + getVersion 改 readFileSync 直读（修 require cache 版本漂移，门禁3） | artifacts/dsh-memory-0.5.16.tgz | testtask#1（build#2） | tag v0.5.16；**当前待测版本** |
