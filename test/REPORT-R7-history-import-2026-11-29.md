---
doc: REPORT-R7-history-import
zentao: story#47 / case_103 / bug #117
version: v0.14.30
status: draft
updated: 2026-11-29
owner: AI-测试员
---

# R7 历史回填 九条验收报告（T43~T51）

## 结论：8 pass / 1 fail
| 编号 | 结果 | 说明 |
|---|---|---|
| T43 首次提示 | ✅ pass | `{unimported:29,total:29,dismissed:false,source:'platform'}` → 条件满足显示提示条 |
| T44 以后再说 | ✅ pass | `dismissImport` → dismissed=true，unimported 仍 29（入口仍在） |
| T45 预览诚实 | ❌ **fail → bug #117** | 预览 candidates=15，实际 added=6（偏差 60%） |
| T46 噪声过滤 | ✅ pass（附条件） | 代码路径显式 noiseGate 过滤；导入 6 条无噪声；**filtered=0，端到端未实际触发** |
| T47 进度不阻塞 | ✅ pass（附条件） | progress 字段齐全、同步返回不阻塞；**686ms 完成过快，未采样到运行中态** |
| T48 整批撤销 | ✅ pass | 两次撤销均精确回到导入前（50→44、removed=6） |
| T49 入口条件 | ✅ pass | unimported>0 显示带数量；导入后归零、撤销后恢复 |
| T50 实时捕获不重复计入 | ✅ pass | 新会话 total 29→30，unimported 仍 29 |
| T51 无新依赖 | ✅ pass | dependencies 为空、无 zstd |

## bug #117（P1）：预览不诚实
```
previewImport → {sessions:29, candidates:15, filtered:0, duplicates:3}
runImport     → {sessions:29, added:6,     filtered:0, duplicates:12}
```
**根因**：preview（rpc.ts:531-545）与 runImport（rpc.ts:548+）去重基准不同——
preview 的 `findDuplicate` 只查当前库，不含"本批次内候选互相重复"；run 边插入边去重。
数字自洽：candidates(15)+duplicates(3) = added(6)+duplicates(12) = 18。

**期望**：preview 使用与执行一致的 dry-run 累积去重集，使 `candidates === added`。

## 关键验证细节
### T48 撤销干净（用户重点）
两次完整往返：
- 导入前 active=44 → 导入 50 → undo → **44**（removed=6）
- 再次导入 50 → undo → **44**（removed=6）
无残留、无少删。

### T46 噪声过滤（用户重点）为何 filtered=0
- 代码路径确认：`if (!noiseGate(c.text).ok) { filtered++; continue }`（rpc.ts:559）
- 导入的 6 条全为正常决策句（决定用什么包管理器/pnpm/Biome/yarn）
- `filtered=0` 原因：历史会话未产出会被 noiseGate 拦截的候选
- **限制**：会话文件为 `session.v4.jsonl.zstd`，无法 grep 佐证；且新造会话会被 capture 记账排除（T50 行为），无法构造噪声端到端样本
- noiseGate 本身单测 5/5 通过（前序用例）

### T47 进度
progress 字段在 `getImportStatus` 中完整（running/scanned/total），前端 600ms 轮询。
但 29 会话仅 686ms 完成，无运行中态可观测。

## 环境与数据说明
| 项 | 需求文档 | 实际环境 |
|---|---|---|
| 历史会话 | 29 | 36（`getImportStatus` 报 total=29，平台过滤后） |
| 现有记忆 | 31（9 噪声） | **229**（此前测试数据累积） |
| source | — | `platform`（非降级路径） |

- 已备份：`/tmp/memory.db.pre-r7-1795922773`
- 测试后环境已恢复：`unimported=29`、`dismissed=false`、`active=44`

## 任务状态漂移（需产品/开发确认）
task#77（会话读取验证）、task#81（批量导入核心）、task#82（预览/进度/撤销 UI）**状态仍为 `wait`**，
但代码已于 commit `97d9dad`（v0.14.29）实现并部署。请开发者同步任务状态，否则
「未完成前置任务却已交付」会破坏门禁可追溯性。

## 纪律
- 未 close 任何 bug/story；未建 build
- bug #117 已提（active），待开发者修复后回归 T45
