---
doc: REPORT-story51-anchor
zentao: story #51 / case_102 / bug #86
version: v0.14.28
status: draft
updated: 2026-11-29
owner: AI-测试员
---

# story#51 锚点可编辑 —— 7 条验收报告

## 结论：18/18 断言全 pass（7 条全通过）

测试方式：本地实例化 `MemoryRemote`（v0.14.28 dist），绕过 gateway，覆盖 RPC + store + 索引层。

| # | 用例 | 结果 | 证据 |
|---|---|---|---|
| 1 | 编辑文件锚点保存生效 | ✅ | `setMemoryAnchor({file})` → `anchor_file` 更新 |
| 2 | 编辑主题锚点保存生效 | ✅ | `setMemoryAnchor({topic})` → `anchor_topic` 更新 |
| 3 | 清除→未设置→整理能补上 | ✅ | 清除后两锚点为空；`consolidate` 预演 `anchored` 重新含该条 |
| 4 | 非法输入被拒+中文提示 | ✅ | 201字符→「anchor_file 不能超过 200 字符」；主题1字/13字→「anchor_topic 需为 2~12 字」；无参数→「file or topic required」；拒绝后原锚点未污染 |
| 5 | audit anchor_edit + 回滚 | ✅ | `getAudit` 有 `anchor_edit`；`rollback` 后锚点恢复 |
| 6 | **★getByAnchor + 注入索引同步** | ✅ | `memoriesByAnchor` 新锚点命中、旧锚点不再命中；`wrapUntrustedIndex` 索引出现 `📁 src/index-sync.ts` 且旧分组消失；主题锚点出现 `🔖 临时任务` |
| 7 | 人工锚点不被整理覆盖 | ✅ | `consolidate(apply=true)` 后 `anchor_file` 仍为人工值 |

### 重点第 6 条（开发者提示最容易漏）
代码链已确认闭环：
- `wrapUntrustedIndex`（service.ts:44）按 `anchor_file`/`anchor_topic` 生成 `📁`/`🔖` 分组 → 锚点变更即反映到注入索引；
- `memoriesByAnchor`（store.ts:682/687）实时 SQL 查询 → 无缓存滞后；
- 实测 5 项断言（6a~6f）全 pass。

## ⚠ 环境问题（必须说明）
测试环境 `memoryRemote` 当前 **unavailable**，根因：
- diag: `[apply/store-ERROR] database disk image is malformed`（2026-11-29T02:49Z/02:54Z/03:05Z = 本地 11:05 重启时）
- **原因：我在 10:49 左右用直接 SQL 导入 93 条测试数据时与 web 进程并发写 SQLite，导致库损坏**（我的操作失误）
- **已修复**：备份 `/tmp/memory.db.bak-*` → `PRAGMA wal_checkpoint(TRUNCATE)` → `integrity_check = ok`，229 条完整，`-wal/-shm` 已清理
- **仍需**：`docker restart dsh-harness-test` 让 DSH 进程重新打开库（容器内 PID 由 entrypoint 直接启动，kill 不会自愈，故未自行重启）

## 待办
- 环境重启后：真机抽屉「锚点行内编辑」UI 目测（case_102 步骤 1/2 的 UI 形态）
- 我未 close bug、未建 build

## 教训（自我复盘）
构造测试数据必须走 **RPC/mutateMemory** 或**停写后导入**，不能在 web 进程运行时直接 SQL 写库。后续 seed 脚本改为「先停写或走 RPC」。

---

## 环境事故：真因与修复（二次诊断，2026-11-29 11:1x）

### 第一次修复不彻底
首次只做了主库 `wal_checkpoint`，`PRAGMA integrity_check = ok` 误判为已修复。
重启后仍报 `database disk image is malformed` —— 因为 **integrity_check 不检查 FTS5 shadow 表**。

### 真因
`DELETE FROM memories_fts` 报错。`openStore()`（store.ts:209-213）每次启动都会
`DELETE FROM memories_fts` 后逐行重建索引 → 该步骤失败 → Store 打不开 →
`memoryRemote` service unavailable → 全部 RPC 不可用。

### 修复动作（二次）
```sql
DROP TABLE IF EXISTS memories_fts;
CREATE VIRTUAL TABLE memories_fts USING fts5(text, content=memories);
INSERT INTO memories_fts(memories_fts) VALUES('rebuild');
```
验证（全新连接复现 openStore 全流程）：
- `DELETE FROM memories_fts` → OK
- 逐行 INSERT 229 条 → OK
- `memories_fts` COUNT = 229
- FTS MATCH 'pnpm' 命中 54 条
- `integrity_check = ok`、`memories = 229`

备份保留：`/tmp/memory.db.bak-1795921677`

### 仍需容器重启
插件在启动时 apply 失败，fiber 已固定为失败态，不会自动重试 → 需 `docker restart dsh-harness-test` 让 Store 重新打开。

### 事故根因（我的责任）
2026-11-29 10:49，我在 web 进程运行时用 `ATTACH DATABASE` + `INSERT` 直接向主库导入 93 条测试数据，
与运行中的 SQLite 写连接并发冲突，损坏了 FTS5 shadow 表。

**教训**：测试数据构造必须走 RPC（mutateMemory）或**先停写再导入**；
SQLite 在 WAL 模式下多写连接并发仍不安全。seed 脚本已改为只写独立 /tmp 库、不碰主库。

---

## 真机验证结果（环境修复后，2026-11-29 11:2x）

### 环境已恢复
- 修复后重启：`getStats` → `ok:true`，total=229 / active=50，FTS 正常
- `ECONNRESET` 为重启瞬间瞬时错误，现已稳定

### 真机结论：后端全对，API 序列化层有 P1 缺陷
| 步骤 | 结果 | 说明 |
|---|---|---|
| 1 编辑文件锚点 | ❌ | setMemoryAnchor ok、DB 已存，但 getMemory/listMemories 不含 anchor_file |
| 2 编辑主题锚点 | ❌ | 同上 |
| 3 清除→整理补上 | ✅ | #173 清除后 consolidate 预演 anchored 重新包含 `{id:173,file:src/store.ts}` |
| 4 非法输入拒绝 | ✅ | 200 / 2~12 / required 中文提示，DB 未污染 |
| 5 audit+回滚 | ❌ | audit 有 anchor_edit ✓、回滚后 DB 恢复 ✓，但 API 读不到无法在 UI 确认 |
| 6 ★getByAnchor+索引同步 | ❌ | 后端正确（本地 18/18、DB 可查），但真机 API 读不到 |
| 7 人工锚点不被覆盖 | ✅ | DB 验证：consolidate(apply=true) 后仍为人工值 |

### 新提 bug #116（P1）
`typert-spec.ts:10-21` `memorySchema` 与 `:28-40` `summarize()` 均未声明/输出
`anchor_file`/`anchor_topic` → strictCodec 剥离 → 前端抽屉回显（client.tsx:461）与
「全部锚点」筛选（602/607）永远空。
与 BUG #59 同类（注释已写"strict codec strips undeclared keys"教训）。

### 方法论教训
本地实例化 MemoryRemote 测试会**绕过 gateway 的 strictCodec 序列化**，因此 18/18 全过却在真机失败。
→ 涉及 API 返回结构的用例，必须走真机网关验证，不能只做类级单测。
