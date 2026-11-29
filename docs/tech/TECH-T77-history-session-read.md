---
doc: TECH-T77-history-session-read
zentao: epic #47；task T77
version: 结论稿（v0.14.28 基线）
status: draft
updated: 2026-11-29
owner: AI-开发者
---

# T77 会话读取方案验证（DSH-19 §五）

## 结论（PASS）
**R7 可行。推荐路径 A（DSH 平台 sessionPersistence 服务）为主，路径 B（node:zlib zstd）为兜底；不需要路径 C 降级，不引入任何新依赖。**

## 路径 A（优先）——平台会话读取服务 ✅ 可用
平台已提供 `ctx.sessionPersistence`（`@deepseek-ai/dsh-session-persistence`，web profile 的 dsh-base 已加载 `session-persistence-jsonl`，root = `$DSH_HOME/sessions`，默认 zstd）：

- `sessionPersistence.list({ signal? })` → `SessionPersistenceSnapshot[]`
  - `snapshot.header` 为 `SessionHeader`：含 `id`、`cwd`、`createdAt`、`agentPreset` 等（真实会话文件首行同字段）
  - `formatStatus`（current / migration-required）、`eventCount`、`sizeBytes`、`location`（诊断/导出用）
- `sessionPersistence.open(id, 'read')` → `SessionHandle`
  - `handle.read(offset=0, length=all)` → `{ events: SessionEvent[] }`（只读，可与其它 write handle 并存）
  - 平台负责 zstd 解压、格式版本迁移链、完整性校验与 fail-closed，插件**无需解析文件格式**
- 插件访问：`ctx.get('sessionPersistence')`（reflect.get 豁免 inject；与 llm 同法，fail-open 缺服务时走 B/C）
- 与实时链路同构：`SessionEvent` 与 `session.snapshotEvents()` 同类型；`user/message` 的 `data.source.kind==='user'` + `data.content` text 块与 `humanTextOf()` 完全一致 → T81 可直接复用抽取/噪声/去重逻辑

## 路径 B（兜底）——node:zlib zstd ✅ 可用（Node 24.12）
```
$ node -e "const z=require('node:zlib'); console.log(typeof z.zstdDecompressSync, typeof z.zstdCompressSync)"
function function
```
真实文件验证（测试机 `~/.dsh/sessions`）：
- 36 个会话文件、约 1.1MB（压缩后）；抽样最大文件：压缩 118,931 B → 解压 459,927 B、203 个 JSONL 事件
- 事件类型覆盖：session / turn/start / turn/end / step/start / step/end / user/message(6) / assistant/message(18) / tool/call(38) / tool/result(38) 等
- 首行 `type: "session"`，字段：`type, version, id, createdAt, cwd, isSeeded, delegationDepth, agentPreset`
- 验证脚本：`scripts/probe-history-sessions.mjs`（只读统计 + 解压抽样，可直接在真机运行）
- 注意：B 需自行处理「格式版本（v4）/压缩后缀/多代文件/截断尾」；建议仅作为 A 不可用时的兜底

## 路径 C（降级）— 不需要
A 已可用且覆盖全部历史会话，无需降级。

## 对 T78~T82 的实现建议
1. **T78**：`imported_sessions` 同时记录「导入」与「实时 capture 命中」的 session id（capture 回调里 `turn.sessionId` 入库），`onboarding_import_dismissed`、`last_import_at` 用 meta 表；未导入数 = `persistence.list()` 中未记录的会话数。
2. **T81**：逐会话 `open(id,'read')` → `read(0)` 取 events → 复用 `humanTextOf` 同构逻辑抽取用户消息 → `extractCandidates`/`scoreValue` → `noiseGate` 过滤 → 去重（`findDuplicate`）→ 预览统计；写入走 `store.add` 并打同一 import batch 标识（复用 R6 batch/rollback）。
3. **性能**：36 会话/1.1MB 很小；仍建议分页/分批（每会话一 promise，限并发 3~5），进度按会话数上报。
4. **安全**：历史内容可能含敏感信息，遵循现有 `sanitizeText`/`<private>`/凭据过滤；不新增出网。
5. **兼容**：若 `ctx.get('sessionPersistence')` 不可用 → 用 B 的 `node:zlib` 直接扫 root（fail-open），并在 diag 记录降级路径。

## 风险与限制
- `sessionPersistence` 属平台内部接口（version 0.2.2-rc.1），需在 `inject` 或 `ctx.get` 下确认可用性；已确认 web profile 加载 jsonl backend。
- `list()` 包含**当前活跃会话**（也落盘）→ T78 需与 `imported_sessions`（含实时捕获）去重，避免重复导入/误算未导入。
- 历史会话格式版本可能迁移（v4 当前）；A 路径由平台处理，B 路径需按 `dsh-session-format` 版本链解析（兜底时实现）。

## 补充（v0.14.35 / #128）
- 多帧解压对「截断尾帧」的行为：Node `zstdDecompressSync` 可能返回已解出的部分内容且不抛错；实现仅在「解出空文本」「非空文本为空」「全帧失败」时判为不可读。截断尾导致的部分事件会被逐行 `JSON.parse` 的 try/catch 丢弃（只少末尾事件，不产生坏数据）。
