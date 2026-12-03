---
doc: REPORT-v0.14.62-testtask14-retest-2026-12-03
zentao: testtask#14 / build#34 / bug #187（复测：验证通过，待用户 close）
version: v0.14.62（HEAD f52f2ae，tag v0.14.62；artifact sha256 917c95b3607a3e4b…）
status: executed（11 pass / 0 fail / 1 blocked；含用户目视/真机会话项，终态由用户判定）
updated: 2026-12-03
owner: AI-测试员
---

# testtask#14 复测报告 — v0.14.62（build#34）[AI-测试员]

> 本报告是 [REPORT-v0.14.61-testtask14-2026-12-03.md](REPORT-v0.14.61-testtask14-2026-12-03.md) 的增量复测记录：唯一变更为 **#187 修复**（case_193 由 fail→pass），其余用例全量回归。上一轮结论 10 pass / 1 fail / 1 blocked，本轮 **11 pass / 0 fail / 1 blocked**。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `f52f2ae`（docs: v0.14.62 复审通过 + 冻结 build#34），`git tag --points-at HEAD` = `v0.14.62`，工作树干净 |
| 变更范围 | `84a9335 fix: #187「仅噪声」筛选不按 state 收窄`：`src/store.ts` listMemories（+14/−5）、`test/smoke.mjs`（#187 断言）、TECH-T92 §2 一行、CHANGELOG/BUILDS/package.json；契约文件 `endpoints.ts`/`typert-spec.ts`/`client.tsx` 未动（复审报告核对） |
| 复审 | `docs/review/REVIEW-2026-12-03-v0.14.62.md` **approved（无 P0/P1/P2）**；含 v0.14.61 旧 artifact vs v0.14.62 新 artifact 的 A/B（旧 total=0 → 新 total=7） |
| 产物 | `artifacts/dsh-memory-0.14.62.tgz`，sha256 `917c95b3607a3e4b5634d251096e1184c64ddffad81cfa2a04f77a0d5bbc3a21`（与交付事实一致）；13 个文件；`package.json version=0.14.62`；artifact 内 `dist/index.mjs` sha256 `552b35cd…`、`dist/client.js` `2f6bcb38…`，与仓库 `dist/` **逐个相同** |
| preflight | `node scripts/preflight-release.mjs artifacts/dsh-memory-0.14.62.tgz` → **PASS**（exit 0）；stderr 仍为已知 P3 `[diag-FAIL migrate/a-difficulty] ENOENT /root/.dsh/memory/diag.log`（#184-6，fail-open，不作 fail） |
| 本地回归 | `npm run test:all`（隔离 `DSH_HOME=/tmp/t14/local62-diag DSH_MEMORY_DB=/tmp/t14/local62-smoke/memory.db`）→ **exit 0**：smoke OK / render-xss PASS / noise-gate 5/5 / profile-aggregate PASS / #170 PASS / #185 PASS / #182 PASS（smoke 内含 v0.14.62 新增 #187 断言） |
| 测试机 | dsh-memory@**0.14.62**（`~/.dsh/profiles/web/node_modules/dsh-memory/package.json`）；安装 dist `index.mjs` sha256 `552b35cd…` **= artifact**；`cordis.patch.yml` dsh-memory 注入行=**3**；DSH web 运行中（127.0.0.1:3079 → 401） |
| 版本生效 | diag `apply/enter {"version":"0.14.62"}`：开发者重启 13:54:03 + 本轮独立重启 13:55:49；`remote/registry-check {"localGet":true,"localListCount":180}` |
| 真机库快照 | 测试机 `VACUUM INTO` 一致快照（含 WAL）取回：sha256 `6c578db9…`，589 行；与开发者所述基线一致（只读，主库零写入） |

**用例来源不变**：story verify #38/#28/#30（story#30 的「noise=1 仅在「噪声」筛选下可见」为 #187/case_193 的验收依据），testtask#14 desc + testcase 186~195；`story 173` 不存在，testcase#173 = T88。case_188 AC52 真实 LLM 仍标 blocked（需用户真机会话）。

## 二、#187 复测专项（case_193：fail → pass）

测试方法：插件自身 `apply()` + fake ctx 捕获 `memoryRemote`，在**真机库新快照副本**（`/tmp/t14/main62.db` → `/tmp/t14/retest193.db`）上直接驱动 RPC；探针 `/tmp/t14/probe-retest193.mjs` **18/18 PASS**。

| 验收点 | 期望 | 实测 |
|---|---|---|
| **「仅噪声」可见（核心）** | `listMemories({includeNoise:true})` 含 7 条 `noise=1`（即使 tombstone） | ✅ **total=7，items=7**，ids `453/454/556/557/558/559/560`，全部 `noise=1` 且 `state=tombstone` |
| **修复非恒真（A/B 反例）** | 旧 WHERE（叠加 `state IN ('active','archived')`）同库=0 | ✅ 旧 WHERE 同库 = **0**；新口径 = **7**（旧 artifact total=0 的 A/B 已由复审报告记录） |
| 默认列表 | active+archived、noise=0 | ✅ total=**107**，全 `noise=0`，不含 tombstone、不含 7 个噪声 id |
| 「已删除」口径 | 继续隐藏噪声 | ✅ `state='tombstone'` → total=**475**，全 `noise=0`（482 tombstone 中 7 条 noise 不出现） |
| 「已归档」/「已被取代」 | 107；valid_to 空 53 / 非空 54 | ✅ total=107；`valid_to` 空 **53** / 非空 **54**；getMemory 分别返回 null / 时间戳 |
| 显式 state + includeNoise | 按 state 过滤、不混入其它 state | ✅ `state='tombstone'+includeNoise` → **482**（含 7 条噪声行，全部 tombstone）；`state='active'+includeNoise` → 0（真机库无 active），不混入 tombstone |
| 注入/画像/整理范围 | 仍为 `active AND noise=0 AND valid_to IS NULL` | ✅ 副本构造 2 条 `[TEST]` active + 1 条 noise 行：`activeMemories()` 仅含 2 条 active（排除噪声/归档）；`previewRecall` 只返回 active 范围且不含噪声行；代码未改动（复审核对） |
| 修复不影响默认列表 | 新增 [TEST] 正常行可见、噪声行不可见 | ✅ 默认列表含新 active、不含构造 noise 行 |
| 构造 active 噪声行后 | 噪声口径 total=8、全 noise=1 | ✅ total=8 且全 `noise=1`（证明 includeNoise 逻辑对 active/tombstone 均正确） |

**case_193 结论：pass**（上一轮 fail 的唯一子项已修复，其余 7 口径子项回归无变化）。

## 三、回归用例

| 用例 | 结果 | 证据 |
|---|---|---|
| case_185（T73/T74/T76/R7/锚点/T88 回归） | ✅ pass | `npm run test:all` exit=0（smoke 内含上述断言） |
| case_186（T75 正例5/反例12/豁免6） | ✅ pass | 探针 `probe-noise62`：5/5 判指令、12/12 不判、豁免 6/6 不判；L1 抽取路径放行；noise-gate 5/5 |
| case_187（纯疑问归档 / 含疑问词教训） | ✅ pass | `looksLikeQuestion` 正/反例；构造未迁移库疑问行迁移后 noise=0/archived/valid_to=created_at |
| case_188（AC52 约定抽取，真机 LLM） | ⛔ blocked（真机） | 代码层/门禁层复核通过（shouldExtractWithLlm、validateExtraction、toCandidates 正反例）；真实 LLM 端到端需用户真机会话 |
| case_189（画像分组/手改/忽略/上限8/降级） | ✅ pass（数据层+客户端静态） | 副本 `[TEST]` 数据：首次 regex-fallback、二次 cache 命中、字段完整、evidence 真实、上限纯函数 8、防编造、confidence 规则；profileEdit 生效且不写 memories；ignore/restore 客户端过滤口径；项目降级技术栈/已知陷阱 |
| case_190（LLM 关闭降级） | ✅ pass | LLM 不可用 → regex-fallback，用户 6 槽位/项目技术栈+已知陷阱；描述段模板兜底不抛错 |
| case_191（难度未评估+迁移） | ✅ pass（数据层；UI 待目视） | 真机库 589 行 difficulty 全 NULL（=5 为 0）；add 写 NULL；setDifficulty 4/null/0→1/99→10；重开合法 5 不被重置；client.tsx:474 显示「未评估」 |
| case_192（tier 高价值升迁） | ✅ pass | decideTier 纯函数 + onRecall 数据路径 stm→mtm；value 不达标不升；不越级；使用后 difficulty 由 grade 更新 |
| case_193（三层/7 口径） | ✅ **pass（本轮由 fail 修复）** | 见 §二：18/18 PASS |
| case_194（迁移备份/diag/幂等） | ✅ pass | 见 §四：无新增备份/diag，DB 事实不变；#185 构造库反例 1 次备份/重启不重复 |
| case_195（preflight+回归） | ✅ pass | preflight PASS + test:all exit=0 |
| testcase#173（T88 开关+清理回归） | ✅ pass（代码/回归层） | smoke T88 断言（regex 不调 LLM、cleanup dryRun 不写库、归档+审计可回滚） |

**计数：11 pass / 0 fail / 1 blocked**（blocked = case_188 真机 LLM；与上一轮相比 case_193 fail 已清除）。

## 四、迁移幂等复核（含本轮独立重启）

- 开发者升级 0.14.62 后已重启一次（`apply/enter 0.14.62` 13:54:03）。本轮为独立复核**再触发一次精确重启**（`pkill -f "^node /usr/local/bin/dsh web"`，重启后 3079 → 401，进程存活，`apply/enter {"version":"0.14.62"}` 13:55:49）。
- 重启前后对比：
  - `.pre-*` 备份：仍 **2 个**——`memory.db.pre-a-difficulty-1796305043646`（21:37，旧 schema `difficulty NOT NULL DEFAULT 5`、589 行/5 值）与历史 `memory.db.pre-batchB-1796302724881`（20:58）；**无新增**。
  - diag：3100 → 3109 行，新增仅 `apply/config`、`apply/store-open`、`remote/*`、`llm/probe` 等启动行；`migrate/a-difficulty-nullable` 仍 **1**、`migrate/a-difficulty` 仍 **1**（nulled:589）、`migrate/b-noise-dryrun` 仍 **1**（12:58 历史），**无任何 migrate/* 新增**。
  - DB 事实逐项不变：589 行；`difficulty` 列 `notnull=0/dflt=NULL`、NULL=589、=5 为 0；archived:107 / tombstone:482；noise=7；FTS 589 行、中文 MATCH=116；索引 `idx_memories_state/idx_memories_scope` 存在；无 `memories_new`；integrity=ok；`migrated_a_difficulty=true`、`migrated_b_noise=true`。
  - #185 反例（真机库新快照删 meta 标记 + 构造 noise=1 疑问）：首开恰好 1 个 `.pre-batchB`、二/三次打开不新增、diag 不含记忆原文（`probe-noise62` 57/57）。

> 环境观察（非缺陷）：复核期间曾见两个备份文件旁出现 `-shm/-wal` 侧文件（外部探针以读写方式打开备份库所致），本轮重启后已消失；备份本体大小/旧 schema 均未变。

## 五、bug #187 验证结论

- **验证通过（build#34 / v0.14.62）**：修复行为与 story#30 verify / TECH-T92 §2 一致；旧行为反例（旧 WHERE=0）证明修复非恒真。
- 禅道 #187 保持开发者已置的 `resolved/fixed (resolvedBuild=34)`，本测试员**不 close**；验证结论已追加到 bug #187 steps 与 testtask#14 desc，终态由用户执行。

## 六、需用户目视 / 真机会话（不冒充）

1. **「仅噪声」面板视觉**：#187 修复后真机库应有 7 行（全部为 tombstone 行，状态列显示「已删除」+「噪声」标记）——数据层已证 total=7/ids 正确，浏览器视觉与状态列可读性需用户目视。
2. **AC52 约定抽取（真机 LLM）**：case_188 blocked；代码层/门禁层已复核，端到端需真机会话（≥10~15s 异步）。
3. **画像 UI 视觉/交互**：分组、手改刷新后仍在、忽略/恢复、上限 8、降级展示（数据层已验，浏览器未目视）。
4. **难度「未评估」、7 口径筛选整体视觉**（默认/仅噪声/已删除/已归档/已被取代）。
5. **真机库 active=0**（589 行全部 archived/tombstone）→ 真机画像/注入显示空态属数据状态而非本 build 缺陷；建议用户在真实会话产生新记忆后目视「画像是否随记忆更新」。

## 七、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 主库零写入（仅重启动作；所有探针在 `/tmp/t14/` 快照副本；构造行均 `[TEST]` 前缀）；`git status` 除本报告外无改动。
- testtask#14 状态保持 `doing`，desc 追加本轮复测记录；正式测试报告/终态由用户执行。
