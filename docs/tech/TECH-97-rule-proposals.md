---
doc: TECH-97-rule-proposals
zentao: story #39（R5.2 画像→规则）、tasks T97~T100
version: v0.16.0（候选）
status: implemented（用户 2026-12-05 确认「LLM 参与提议」；TDD 红→绿完成，待审查）
updated: 2026-12-05
owner: AI-开发者
related: docs/req/REQ-R5-R4-supplement.md §#39、docs/tech/TECH-R5-growth.md §5、Obsidian dsh/03-设计/DSH-18 §2.6、story #39 verify
---

# 技术方案：story#39 R5.2 画像→规则沉淀（v0.16.0）

> 基线 v0.15.1；一批 = 一次审查 = 一个 build = 一张测试单。本批 TDD：先写 `test/rule-proposals.mjs` 红，再实现绿。
> 约束（2026-12-05 用户决策）：**允许 LLM 参与提议发现/措辞**——但触发条件（证据≥3/跨≥2会话/非可重建/冷却/denylist）与证据校验保持**确定性硬门**，LLM 输出必须过 JSON 校验（证据 id 必须指向真实记忆、目标白名单），失败回退确定性模板；文件写入仅限白名单 `.md` 标记段内；所有采纳/回滚入 `audit_log`；终态由用户 close。

## 1. AC 映射（story#39 verify 唯一权威）

| AC | verify 原文要点 | 方案 | 测试 |
|---|---|---|---|
| AC39-1 触发 | 证据≥3 且跨≥2 会话 且 非可重建才提议，否则不提；不频繁打扰 | `generateRuleProposals`：active+!noise+!valid_to，kind∈{preference,lesson,semantic}，按文本 Jaccard≥0.7 聚簇；证据数≥`ruleMinEvidence(3)`、`source_session` 去重≥`ruleMinSessions(2)`、`reconstructabilityReason(text)===null`；denylist/rejected/冷却（`ruleCooldownDays=7`）抑制。**不读源码。** | 2 条证据/同会话 3 条/可重建文本 → 0 提议；3 条跨 2 会话 → 1 提议 |
| AC39-2 diff | 展示=目标文件+定位+增删行+理由+证据 id | 提议行存 `target_file/anchor_section/op/diff/reason/evidence(JSON)/evidence_count/session_count`；diff 文本含 `---/+++/@@` 与 `+`/`-` 行；理由模板确定性生成（跨会话/重复出现/纠正来源）。RPC 返回结构字段齐全 | diff 含 + 行、target、anchor、reason、evidence；op=add/modify |
| AC39-3 只写标记段 | 只写 `<!-- dsh-memory:begin rules -->…<!-- dsh-memory:end rules -->`；段外字节级不变 | `adoptRuleProposal`：读原文（不归一换行）→ 定位 BEGIN/END → 仅替换段内 → 断言前后缀字节相等（不等则不写）→ 临时文件+fsync+rename 原子替换 | 采纳前后 `diff -u` 仅段内；前后缀严格相等 |
| AC39-4 不自动建段 | 标记段不存在不自建，提示初始化 | BEGIN/END 任一缺失 → `{ok:false,code:'NO_MARKER',message:'请在目标文件先加入 dsh-memory 标记段后重试'}`；该分支无任何写文件调用 | 无标记文件采纳 → NO_MARKER 且文件 mtime/内容不变 |
| AC39-5 必须确认 + audit | 采纳必须用户确认；写 audit(op=rule_adopt, diff 全文+证据) | 只有 RPC `adoptRuleProposal({id})` 才写；`audit_log(op='rule_adopt', memory_id=代表证据 id, before=段快照JSON, after=段新快照JSON, batch_id)`；proposal 置 adopted+batch_id | 未调用 adopt 文件不变；adopt 后 audit 有 op/batch/前后段 |
| AC39-6 回滚 | 还原段内快照不影响段外；可回滚 | `rollbackRuleAdopt({batchId})`：读 rule_adopt audit.before → 同样只替换段内 → 段外断言；幂等（当前段==before → `alreadyRolledBack:true` 不写新审计）；写 `audit_log(op='rollback')` | 回滚后段内还原、段外字节不变；二次调用幂等 |
| AC39-7 去重/denylist | 同内容不重复提议；denylist 内不再出现 | `rule_hash=sha1(target_file|normalizedLine)`；pending/adopted 同 hash 不再生成；rejected+deny 写 `rule_denylist`（自身 audit `rule_denylist`）；denylist 可撤销（删+audit）；DB 部分唯一索引兜底 | 重复生成 0 条；reject deny 后不再出现；撤销后可再提议 |

## 2. 关键决策（需确认）

1. **候选来源（用户 2026-12-05 决策：LLM 参与提议）**：先做**确定性预筛/聚簇**（active 记忆 kind∈{preference,lesson,semantic}，Jaccard≥0.7；证据≥3、跨≥2会话、`reconstructabilityReason===null`、denylist/rejected/冷却）——不合格簇**永不送模型**；合格簇送 `memory-rule-propose`（purpose）让 LLM 产出 `{rule_line, target, reason, evidence_ids}`，校验：evidence_ids ⊆ 簇证据且真实存在、rule_line 4~120 字单行、target 白名单；任一失败/超时/无 LLM → 回退确定性模板（代表文本 + 理由模板）。触发/证据/去重/写入仍是确定性硬门。
2. **目标文件**：RPC 入参 `projectRoot`（客户端用当前工作区）；候选 `<root>/AGENTS.md` → `<root>/docs/AGENTS.md` → `<root>/docs/CONVENTIONS.md`（按序取第一个存在文件）；**不创建文件**；路径必须 realpath 在 root 下、非软链、扩展名 `.md`，否则不提议/拒绝采纳。
3. **规则行**：去前缀（`团队约定[:：]`/`项目约定（…）[:：]`/`约定[:：]`）、去首尾空白与句末标点、压缩空白，保留原句（4~120 字）；不再改写语义/不加动词前缀（避免误改）。
4. **标记段**：常量 `<!-- dsh-memory:begin rules -->` / `<!-- dsh-memory:end rules -->`；段内每行一条；新增行追加到段内末尾；diff `-` 行用于同义替换（`rule_modify`）。
5. **UI**：认知页新增「规则提议」卡片：展示 target/anchor/diff（`+/-` 等宽）/理由/证据、按钮「采纳/忽略/不再提议」；已采纳区显示 batchId +「回滚」。确认才调用 adopt（AC39-5）。
6. **审计**：audit_log 增 `batch_id TEXT`（可空 migration 追加）；规则采纳用代表证据 id 作 `memory_id`（audit_log.memory_id NOT NULL，避免改约束）；规则拒绝/denylist 也写 audit。
7. **配置**：`ruleMinEvidence=3`、`ruleMinSessions=2`、`ruleCooldownDays=7`、`ruleLlm=true`（非 volatile；默认值即可）。`ruleLlm=false` 或 LLM 不可用 → 纯确定性模板。

## 3. 数据与模块

- `src/store.ts`：新增表 `rule_proposals`、`rule_denylist`（CREATE IF NOT EXISTS，纯追加）；`audit_log` 增 `batch_id` 列（PRAGMA 检查+ALTER）；方法：`insertRuleProposal/pendingRuleProposals/proposalsForTarget/ruleProposalById/ruleProposalByHash/resolveRuleProposal/denylistRule/isRuleDenylisted/removeRuleDenylist/logAuditBatch/auditsByBatch`。
- `src/llm-call.ts`：新增 purpose `memory-rule-propose`（JSON 输出，5s 超时，失败 fail-open）。
- `src/rule.ts`（新）：标记段常量、`tokenize/Jaccard`、`clusterRuleCandidates`（确定性门）、`normalizeRuleLine`、`ruleHash`、`renderRuleDiff`、`generateRuleProposals`（async：LLM 提议 + 校验 + 模板回退）、`adoptRuleProposal`、`rollbackRuleAdopt`、`rejectRuleProposal`、`revokeRuleDenylist`、文件白名单/安全校验、`validateRuleProposal`。
- `src/rule-llm.ts`（新，可选）：`induceRuleLine(ctx, cluster)`——构造 prompt（untrusted 包装、只读证据文本）、解析 JSON、校验；失败 null。
- `src/rpc.ts`：MemoryRemote 增 `getRuleProposals/adoptRuleProposal/rejectRuleProposal/rollbackRuleAdopt/getRuleDenylist/revokeRuleDenylist`（thin delegate）。
- `src/typert-spec.ts`：新增 6 个端点（endpoints 36→42）+ strict codec。
- `src/client.tsx`：认知页规则提议卡片（加载/采纳/忽略/不再提议/回滚）+ 空态/失败 toast。
- `src/config.ts`：三个规则阈值。
- `src/index.ts`：导出 rule 模块（测试/复用）。

## 4. 失败态与安全

| 场景 | 行为 |
|---|---|
| projectRoot 缺失/非目录/越界/软链 | 返回空提议或 `{ok:false,code:'BAD_TARGET'}`；不写 |
| 目标文件不存在 | 不生成提议（不创建文件） |
| 标记段缺失 | 提议可生成（diff 展示），采纳返回 NO_MARKER，提示初始化；**代码级该分支禁止 writeFile** |
| 文件读取/解析失败 | fail-open 返回空/错误码；不改文件、不抛界面 |
| 并发采纳同一提议 | SQLite 事务 + 状态条件更新（pending→adopted）幂等；第二次 `{ok:false,code:'ALREADY_ADOPTED'}` |
| 回滚时文件已缺失/段被改 | 读不到/段缺失 → `{ok:false,code:'NO_MARKER'/'FILE_MISSING'}`；不写 |
| 段外字节断言失败 | 不写，返回 `{ok:false,code:'OUTSIDE_CHANGED'}`（理论不可达，防御） |
| LLM 返回编造证据/越界 target/超长行 | 校验失败 → 回退确定性模板；不写文件；diag `rule-llm/invalid` |
| LLM 超时/限流 | fail-open → 模板提议（不影响 AC39-1 触发） |
| 规则行含 `<`/换行 | 单行化；`<` 不进入上下文（规则文件本身，不注入）；diff 显示转义 |

不变式：**零 LLM/零出网**；仅写白名单 `.md` 标记段；段外字节不变；所有采纳/回滚/denylist 有 audit；denylist 可撤销；不 close。

## 5. 测试矩阵（TDD `test/rule-proposals.mjs`）

1. 触发（确定性）：2 证据→0；同会话 3 条→0；可重建（行号/纯路径）→0；3 条跨 2 会话→1 条（target/anchor/diff/reason/evidence 齐全）。
1b. LLM 提议：fake LLM 返回合法 `{rule_line,target,reason,evidence_ids}` → 采用 LLM 措辞；返回编造 evidence/越界 target/超长行 → 回退模板；LLM 抛错/超时 → 模板；`ruleLlm=false` → 不调 LLM。
2. diff：`+` 行含规则文本；段内已有同义行→op=modify 且有 `-` 行；rule_hash 稳定。
3. 采纳：标记段存在→文件仅段内变化、段外字节相等；audit op=rule_adopt + batch_id + before/after；proposal adopted。
4. 无标记：NO_MARKER、文件不变。
5. 回滚：段内还原、段外不变；二次 alreadyRolledBack。
6. 去重/denylist：重复生成不重复；reject deny→denylist→不再提议；撤销后可再提议。
7. 安全：projectRoot 越界/软链/`.ts` 目标拒绝；文件不存在不创建。
8. 回归：npm test/test:all 全绿；endpoints 合同；无 DB schema 破坏（migration 纯追加）；#191~#199 不回归。

## 5.5 实现落点（编码完成后补充）

| 文件 | 内容 |
|---|---|
| `src/store.ts` | `rule_proposals`/`rule_denylist` 表；`audit_log.batch_id`（存量 ALTER）；insert/list/resolve/denylist 方法；`logAuditBatch/auditsByBatch` |
| `src/rule-llm.ts`（新） | purpose `memory-rule-propose`：只对已过确定性硬门的簇生成 `{rule_line,target,reason,evidence_ids}`；JSON 校验（证据⊆簇且真实、target 白名单、单行 4~120、无 `<`/换行）；失败/超时 null |
| `src/rule.ts`（新） | 标记段常量/`pickRuleTarget`（白名单+realpath+非软链+.md）/`clusterRuleCandidates`（active+kind+非可重建+Jaccard≥0.7）/`normalizeRuleLine`/`ruleHash`/`buildDiff`/`generateRuleProposals`（确定性门+LLM 校验+模板回退）/`adoptRuleProposal`（段内写+段外断言+atomic write+audit+batch）/`rollbackRuleAdopt`（幂等）/`rejectRuleProposal`/`revokeRuleDenylist` |
| `src/rpc.ts`/`src/typert-spec.ts`/`src/endpoints.ts` | 6 端点（getRuleProposals/adopt/rollback/reject/getRuleDenylist/revoke），endpoints 36→42；strict codec |
| `src/config.ts` | `ruleMinEvidence=3`/`ruleMinSessions=2`/`ruleCooldownDays=7`/`ruleLlm=true`（LLM 参与仍受现有 LLM 开关约束） |
| `src/client.tsx` | 认知页「规则提议」卡片：target/diff/理由/证据 + 采纳/忽略/不再提议；已采纳 batchId+回滚 |
| `test/rule-proposals.mjs`（新） | AC39-1~7 + LLM 合法/编造证据/越界 target/LLM 失败/关闭 回退 + strict codec 42 端点，纳入 test/test:all |

实现取舍/补充：
- LLM 只参与「已通过硬门的候选簇」的措辞与理由；证据/触发/去重/写入均确定性。
- 规则行不做动词前缀改写（避免改变语义），只去前缀/单行化/去句末标点。
- 目标文件同一 projectRoot 下按白名单优先级选择；LLM 改选其它白名单文件时重新算 hash/diff，返回该 root 下全部提议。
- 拒绝（deny=false）保留 rejected 行；`deny=true` 写 denylist；撤销 denylist 同时删除 rejected 行以允许重新提议。
- 客户端采纳/忽略/回滚均二次确认；后端同样只由显式 RPC 触发。

## 6. 批次与回滚

- v0.16.0 单批：TDD 红→绿→双 tsc/build/test:all/preflight→审查→build#41→testtask#17→测试。
- 失败回滚：不触碰既有记忆/画像表；新增表/列可保留（旧版本忽略）；文件写入失败不半写（临时文件+rename）。
- P3/非目标：不读源码、不自动初始化标记段、不做多文件批量、不做 LLM 提议。
