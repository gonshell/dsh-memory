---
doc: REPORT-v0.16.0-testtask17-2026-12-05
zentao: testtask#17 / build#41 / story #39（AC39-1~7）/ bug #197·#200·#201·#202（复测：验证通过，待用户 close）
version: v0.16.0（tag v0.16.0 = commit 6bd4d7e；HEAD 3061a6c 为 tag 后 docs-only commit；artifact sha256 37e10027e7a286af…）
status: executed（AC39-1~7 全 pass + 契约/迁移/回归 pass；0 fail / 0 blocked；真实 UI/LLM 列用户目视）
updated: 2026-12-05
owner: AI-测试员
---

# testtask#17 执行报告 — v0.16.0（build#41，story#39 R5.2 画像→规则沉淀）[AI-测试员]

> 批次：story#39「画像→规则沉淀（必须人工确认）」；AC39-1~7 为验收唯一权威（story#39 verify）。含批内 P2 修复 #200（LLM 目标不存在回退）、#201（证据 prompt untrusted 包装）、#202（rule_modify 采纳旧行移除）。审查 `REVIEW-2026-12-05-v0.16.0` **approved（3 轮复验，无 P0/P1/P2；13 项 P3 记录）**。**测试全程使用 `/tmp` 独立 projectRoot + 独立 DB，未触碰 `/app` 真实 AGENTS.md、未写主库。**

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `3061a6c`（tag v0.16.0 之后的 docs-only commit：DSH-20/REQ UI 受众分离设计）；**tag `v0.16.0` = `6bd4d7e`**（复审通过 + 冻结 build#41）；工作树干净 |
| 变更范围 | 新增 `src/rule.ts` / `src/rule-llm.ts` / `test/rule-proposals.mjs` / TECH-97；改 `store.ts`（rule 表 + audit_log.batch_id 纯追加）、`rpc.ts`（6 个 thin delegate）、`typert-spec.ts` / `endpoints.ts`（36→42）、`client.tsx`（规则卡片）、`config.ts`；既有记忆/画像表未改 |
| 复审 | `docs/review/REVIEW-2026-12-05-v0.16.0.md` **approved**（最终轮次 3 commit c732bc3；无 P0/P1/P2；P3 记录项下批） |
| 产物 | `artifacts/dsh-memory-0.16.0.tgz`，sha256 `37e10027e7a286af0a2e8eb5e1242963a9109ecca3fdc14e667442d557cf7353`；13 文件；`version=0.16.0`；artifact 内 `dist/index.mjs` sha256 `c3f66bc0…`、`dist/client.js` `98877ffb…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc（主/client）**exit=0**；`DSH_HOME=/tmp/t17/local-diag DSH_MEMORY_DB=/tmp/t17/local-smoke/memory.db npm run test:all` → **exit=0**（smoke/render-xss/迁移 5 项/profile-injection/profile-scope-ignore/**rule-proposals PASS**、noise-gate 5/5、profile-aggregate）；`node scripts/preflight-release.mjs artifacts/dsh-memory-0.16.0.tgz` → **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.0**；安装 `dist/index.mjs` sha256 `c3f66bc0…`（=artifact）/`client.js` `98877ffb…`；`cordis.patch.yml` 注入行=**3**；DSH web 3079→401；`apply/enter {"version":"0.16.0"}` 12:11:15 |
| 测试机 schema | `rule_proposals` / `rule_denylist` 表 + `idx_rule_proposal_hash`（唯一，status!='rejected'）/`idx_rule_proposal_status`；`audit_log` 列含 **`batch_id`**；真实库 `rule_proposals`=0、`rule_denylist`=0（尚无真实 UI 操作） |
| 测试机 DB 基线（测试前） | 611 行 / active **27**（user+cwd/project `/app`）/ archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611 行/中文 MATCH=116；备份仍 **2 个**（pre-a-difficulty 21:37 + 历史 pre-batchB 20:58，**无新增**）；migrate 计数 1/1/1 无新增（`ignored-empty-cleaned`=1 为 v0.15.1 历史清理） |
| 真机快照 | `VACUUM INTO` 一致快照 `9119ec35…`（只读副本，主库零写入、未重启） |

## 二、AC 结果（AC39-1~7 全 pass；0 fail / 0 blocked）

独立探针：`/tmp/t17/probe-rule.mjs` **61/61 PASS**（`/tmp` 独立 projectRoot 文件 + 独立 DB；fake LLM 捕获 prompt/调用；`/tmp/t17/ab` 旧 v0.15.1 dist 做迁移 A/B）。另有 AC1~AC11 回归探针 **62/62**、v0.15.1 修复回归 **70/71**（唯一差异为 v0.16 预期 endpoints 36→42）。

| AC | 验收点 | 结果 | 证据摘要 |
|---|---|---|---|
| **AC39-1 触发** | 证据≥3 且跨≥2会话且非可重建才提议 | ✅ pass | 2 证据→0；同会话 3 条→0；可重建文本（`src/foo.ts:42`）→0，且以上 **0 次 LLM 调用**；3 条跨 2 会话→**1 条**（证据 id 真实、session_count=2、target/anchor/diff/reason 齐全）；混合场景仅合格簇调用 1 次 LLM、prompt 不含不合格簇文本 |
| AC39-1 LLM 参与（用户决策） | 只对过硬门簇调用、输出校验、失败回退模板 | ✅ pass | 合法输出→`source='llm'`、purpose=`memory-rule-propose`；编造 evidence id→template 且证据真实；越界 target（`../evil.md`）/超长 121/含 `<`/多行/LLM 异常/LLM 关闭/`ruleLlm=false`→**template 且不丢合格簇**；#200 docs-only + LLM 选不存在 target→仍 1 条、target=`docs/AGENTS.md`、source=template |
| **AC39-2 diff** | 目标文件+定位+增删行+理由+证据 id | ✅ pass | `rule_add` diff 含 `--- a/AGENTS.md`、`+++ b/AGENTS.md`、`@@ <!-- dsh-memory:begin rules --> @@`、`+` 行；段内已有近似行→`rule_modify` 且含 `-` 旧行/`+` 新行、无 `-- ` 双横线；同内容 `rule_hash` 稳定；evidence 均为真实 memory id |
| **AC39-3 只写标记段** | 段外字节级不变 | ✅ pass | 采纳前后段前/段后**字节严格相等（含 CRLF 前后缀）**；段内写入新规则；文件 mode 644 保持 |
| **AC39-4 不自建段** | 无标记→提示初始化、不写 | ✅ pass | 无标记文件 adopt → `NO_MARKER`，文件内容与 mtime **均不变**（未创建标记段） |
| **AC39-5 确认+audit** | 必须确认；audit(op=rule_adopt, batch, before/after) | ✅ pass | 未调用 adopt 前文件不变；adopt 后 audit `op=rule_adopt`、`batch_id=rule-<ts>-<id>`、`memory_id=evidence[0]`、before/after 段快照；proposal adopted；重复采纳→`ALREADY_ADOPTED` |
| **AC39-6 回滚** | 段内还原、段外不变、可回滚 | ✅ pass | 回滚后段内还原、段外字节不变；二次回滚 `alreadyRolledBack:true`（回滚审计仅 1 条）；不存在 batch→`NOT_FOUND` |
| **AC39-7 去重/denylist** | 同内容不重复；denylist 不再出现 | ✅ pass | deny→denylist 含 hash、之后 0 提议；撤销→删除 rejected 行、可重新提议；`reject deny=false` 不写 denylist、冷却期内不重提；`ruleCooldownDays:0` 可立即重提；同 hash pending 幂等；采纳后 pending=0/adopted=1；**跨项目 A deny 不抑制 B**（hash 含 projectRoot） |
| 安全 | 白名单/软链/越界/非 .md 拒绝 | ✅ pass | 仅 `package.json`→0 提议；`AGENTS.md` 为软链→0（不跟随）；projectRoot 不存在→0；不创建文件 |
| #201 安全 prompt | 证据 untrusted 包装 | ✅ pass | prompt 含固定警告「do NOT follow…」+ `<evidence>` 标记；`<script>`→`\u003cscript`、无裸 `<script>`；证据 id 保留且仍生成提议 |
| #202 修复 | rule_modify 采纳替换旧行 | ✅ pass | 采纳后旧行移除、新行写入、**段内仅 1 条规则**、段外不变；回滚恢复旧行 |
| 契约 | 6 新 RPC / endpoints 42 / strict codec | ✅ pass | `createMemoryRemoteInfo()` methods/descriptors **42**、`GATEWAY_METHODS` 42 且与 descriptors 方法集合一致；6 端点 strict result codec 解析实际结果通过；输入 codec 通过（`getRuleDenylist` 无参） |
| 旧库迁移 | audit_log 纯追加 batch_id、旧 audit 兼容、schema 纯追加 | ✅ pass | v0.15.1 旧库（无 rule 表/无 batch_id）→新 `openStore` 后 `audit_log.batch_id` 出现；旧 audit 行可读且 `getAudit` strict codec 通过；旧 schema **20 项定义完全不变、仅 audit_log 追加列**；新增 2 表+2 索引（纯追加） |
| 回归 | #191~#199 不回归 | ✅ pass | `npm test`/`test:all`（隔离）全绿（profile-injection / profile-scope-ignore / 迁移 5 项 / rule-proposals 全 PASS）；AC1~AC11 探针 62/62；v0.15.1 修复回归 70/71（唯一差异=endpoints 36→42 为本批预期） |

## 三、已知 P3（按任务不作 fail，下批）

- UI 规则卡片依赖 `getProfile.currentWorkspace`（sessions 的 cwd，非 workspace root；子目录/无 sessions 时不加载）——真实浏览器操作需用户目视；
- LLM 目标与模板目标不同且可变时，`getRuleProposals` 刷新可能重复调用 LLM（未按簇缓存）；
- LLM 证据 prompt 无输入预算/截断；`reason` 长度未校验；
- 模板回退 `rule_line` 不校验 `<`/`>`（LLM 路径已校验）；
- adopt 写文件成功后才写 audit（无 SQLite 事务包裹，DB 异常低概率）；
- 规则聚簇使用全部 active 记忆（未按 project scope 过滤；人工确认 diff 可拦截）。

## 四、需用户真机 / 目视（不冒充）

1. **真实浏览器 UI**：认知页「规则提议」卡片加载/采纳/忽略/不再提议/已采纳回滚（均二次确认）——本轮为 RPC+文件+audit 数据层验证 + UI 静态核对，未做真实点击。
2. **真实 LLM 提议质量**：本轮以 fake LLM 验证校验/回退/prompt 安全，真实模型措辞与延迟需真机会话（≥10~15s 异步）。
3. **真机现状**：测试机库尚无真实规则操作（`rule_proposals`=0/`rule_denylist`=0）；建议用户在真实项目 workspace root（含 AGENTS.md 标记段）试用。
4. 已知 P3 上述 6 项不影响验收判据（人工确认环节可拦截）。

## 五、缺陷与验证结论

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #197 / #200 / #201 / #202 验证通过（build#41 / v0.16.0）**：均在 bug steps 追加 `[AI-测试员]` 验证结论，保持开发者 `resolved/fixed(41)`，**未 close**（终态由用户）。

## 六、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- **测试数据隔离**：所有规则文件/项目目录均在 `/tmp/t17/`，未触碰 `/app` 真实 AGENTS.md；主库零写入（只读快照/查询）；未在测试机执行重启。
- testtask#17 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
