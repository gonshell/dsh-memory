---
doc: REPORT-v0.14.61-testtask14-2026-12-03
zentao: testtask#14 / build#33 / bug #187（本轮新提，P2）
version: v0.14.61（HEAD d9ab62c，tag v0.14.61；候选 artifact sha256 3b4d1ece549eeea6…）
status: executed（10 pass / 1 fail / 1 blocked；含 5 类需用户目视/真机会话项，终态由用户判定）
updated: 2026-12-03
owner: AI-测试员
---

# testtask#14 执行报告 — v0.14.61（build#33）[AI-测试员]

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | `/root/dev/dsh-memory`，HEAD `d9ab62c`（docs: v0.14.61 复审通过 + 冻结 build#33），`git status` 干净，`git tag --points-at HEAD` = `v0.14.61` |
| 产物 | `artifacts/dsh-memory-0.14.61.tgz`，sha256 `3b4d1ece549eeea6af4d7e071320b5ac61318af358edcab565887872f6449a3d`（与审查/交付事实一致） |
| preflight | `node scripts/preflight-release.mjs artifacts/dsh-memory-0.14.61.tgz` → **PASS**（exit 0）；stderr 仍有已知 P3 `[diag-FAIL migrate/a-difficulty] ENOENT /root/.dsh/memory/diag.log`（#184-6，fail-open 正常行为，不作 fail） |
| 本地回归 | `npm run test:all`（隔离 `DSH_HOME=/tmp/t14/local-diag DSH_MEMORY_DB=/tmp/t14/local-smoke/memory.db`）→ **exit 0**：smoke OK / render-xss PASS / noise-gate 5/5 / profile-aggregate PASS / #170 migration-oneshot PASS / #185 batchB PASS / #182 legacy-schema PASS |
| 测试机 | `dsh-harness-test`：dsh-memory@0.14.61 已安装（`~/.dsh/profiles/web/node_modules/dsh-memory/package.json` version=0.14.61）；`cordis.patch.yml` 中 dsh-memory 注入行=**3**；安装 dist `index.mjs` sha256 `2c262dcd…` 与 artifact/仓库 dist **完全一致**；DSH web 运行中（127.0.0.1:3079 → 401，代理 3080） |
| 版本生效 | diag `apply/enter` 可见 `{"version":"0.14.61"}`（13:37:23、13:39:08、本轮重启 13:41:51，共 3 次）；`remote/registry-check {"localGet":true,"localListCount":180}` |

**用例来源声明**：以 story verify 为唯一验收来源，读取 `zentao story get 38 / 28 / 30` 的 verify 全文（story list 不返回 verify，已用 get）。任务提示中的 `story 173` **不存在**（`Story does not exist`；173 是 bug/测试用例 ID，其中 testcase#173 = T88「开关+清理回归」），故 T88 按 testcase#173 执行、其余按 testcase 186~195 + testtask#14 desc 的 T75/AC52/T92 明细（均回指 story verify）。testtask#14 desc 末尾的「[AI-开发者] 重指 build#33 / 迁移期望更新」已作为迁移口径附件执行。

## 二、总体结论

| 结果 | 数量 | 用例 |
|---|---|---|
| **pass** | 10 | case_185（回归）、186（T75-1）、187（T75-2）、189（画像1 数据层）、190（画像2 降级）、191（画像3 难度/迁移）、192（tier）、194（迁移幂等）、195（preflight/回归）、testcase#173（T88） |
| **fail** | 1 | **case_193（三层/7 口径）**：「噪声」筛选对 state=tombstone 的 noise=1 行不可见 → 真机库 7 条噪声行在「默认/仅噪声/已删除」三个口径均不可达，违反 story#30 verify「noise=1 仅在「噪声」筛选下可见」；已提 **bug #187（P2，sev3/pri2）** |
| **blocked** | 1 | **case_188（AC52 约定抽取）**：真实 LLM 抽取只能在真机会话内触发；本轮完成代码层/门禁层复核（通过），LLM 端到端结论标 ⚠️ 需用户真机会话验收 |
| 需用户目视 | — | 画像分组/手改/忽略恢复视觉与交互、难度「未评估」展示、7 口径筛选视觉、真实 LLM 质量（见 §七） |

> 结论口径：**不通过（1 fail + 1 blocked）**。fail 项为可确定复现的口径缺陷（#187），修复后需复测 case_193；本轮**未**判「验收通过」，终态由用户执行。

## 三、逐用例结果

| 用例 | 来源 | 期望（摘要） | 结果 | 证据摘要 |
|---|---|---|---|---|
| case_185 | 回归用例（story 45 等） | T73/T74/T76/R7/锚点/T88 回归 | ✅ pass | `npm run test:all` exit=0；smoke 内含 T73/T74/T76/R7/T88/锚点断言（smoke.mjs:293-430、1085+、1201+） |
| case_186 | story 44 / T75 | 正例5判指令、反例12/豁免6不判指令 | ✅ pass | 纯函数 `looksLikeInstruction`：5/5 true、12/12 false、豁免 6 全部 false 且 `looksLikeStatement` true；L1 抽取路径（skipRequestVerb）12 反例放行；smoke noise-gate 5/5 |
| case_187 | story 44 / T92 | 纯疑问归档 noise=0；含疑问词教训保持 active | ✅ pass | `looksLikeQuestion('是否启用 Redis 缓存？')=true`、`looksLikeQuestion('FTS5 报错是因为查询里带了版本号，为什么需要转义')=false`；构造未迁移库纯疑问行迁移后 `noise=0,state=archived,valid_to=created_at` |
| case_188 | story 52 / AC52 | 约定三类可抽、约定疑问不入库、无前缀祈使拒绝（真机 LLM） | ⛔ blocked（真机）；代码层通过 | `shouldExtractWithLlm`（约定陈述 true/短指令 false）、`validateExtraction` 保留合法约定、`toCandidates` 对「团队约定：所有接口必须写单元测试…」放行、「这个接口怎么使用？」「看下这个报错」「查一下配置」拦截；**真实 LLM 端到端未触发（需真机会话）** |
| case_189 | story 38 / T89/T90 | 分组/每项主题·值·置信度·证据N·修改忽略、手改生效、忽略消失恢复、上限8、LLM关闭降级 | ✅ pass（数据层+客户端静态）；视觉待目视 | 隔离副本 `[TEST]` 数据：`getProfileItems` 首次 `source=regex-fallback`（LLM 关闭）、二次 `source=cache`（#176 缓存命中）、items 字段完整、evidence_ids 均指向真实 active 记忆、上限纯函数 8 项、编造 evidence 被丢弃、confidence 系统计算（跨会话2证据=strong/单证据=weak）；`profileEdit('lang',…)` 立即生效且 memories 行数不变；`profileConfirmSlot` 生效且不写库；ignore/restore 写入 v2 表，客户端 `client.tsx:1005/1030` 按 ignoredList 过滤后消失/恢复；项目降级取技术栈/已知陷阱 |
| case_190 | story 38 / T89 降级 | LLM 关闭：用户走 6 槽位、项目走技术栈/已知陷阱，不报错 | ✅ pass（服务端降级路径） | fake ctx 无 llm 服务 → `source=regex-fallback`，用户项 group=lang/pkg_mgr/test_fw、项目项 topic=技术栈/已知陷阱；`generateProfileParagraph` fail-open 返回模板（`source=template`，不抛错） |
| case_191 | story 38 / T91 | 新记忆难度「未评估」；旧记忆迁移后 NULL | ✅ pass（数据层）；UI 待目视 | 真机库 589 行 difficulty **全部 NULL、=5 行数 0**；`mutateMemory add` 写 NULL（#182 回归修复）；`getMemory` detail.difficulty=null；setDifficulty 4/1/10 生效（0→1、99→10 clamp）；重开已迁移库合法 5 不被重置；客户端 `client.tsx:474` difficulty==null 显示「未评估」 |
| case_192 | story 33 / T91#167 | value≥0.8 的 stm 使用后升 mtm；不看 difficulty | ✅ pass | 纯函数：stm+value0.9+hit1→mtm；stm+value0.9+hit0→stm；mtm 不越级 ltm；数据路径 `service.onRecall(id,3,true,session)` 后 stm→mtm；低价值(0.4)+使用后仍 stm；`decideTier` 输入无 difficulty 字段（只由 value/使用情况） |
| case_193 | story 30 / 28 / T92 | 默认列表 active+archived+noise=0；噪声筛选可见 noise=1；archived valid_to 空/非空区分；注入/画像/整理只取 active+noise=0+valid_to NULL | ❌ **fail（1 子项）** | 默认列表=107（全部 archived、tombstone 不出现、noise=0）✅；archived 中 `valid_to` 非空 54（已被取代）/空 53（手动归档）✅；注入/画像/整理= active+noise=0+valid_to NULL（副本构造 6 条 active，`previewRecall` 仅返回 active 且排除 archived/noise）✅；**「仅噪声」筛选：真机库 noise=1 共 7 行且全部 state=tombstone，`listMemories({includeNoise:true})` total=0（期望 7）→ 见 bug #187**；构造 active+noise=1 行则筛选可见（说明缺陷限定 tombstone）；「已删除」筛选 475 行（482 tombstone 中 7 条 noise 被 noise=0 基数排除）→ 7 条噪声行三口径不可达 |
| case_194 | story 17 / 迁移 | 备份+diag+重启幂等、difficulty=5 不被重置 | ✅ pass | 见 §四.2/§四.3：真机库迁移后 589 行/难度全 NULL/状态 107+482/noise=7/FTS 589+中文 MATCH=116；备份恰好 2 个历史文件且 schema 为旧 NOT NULL DEFAULT 5；diag `a-difficulty-nullable`=1（backedUp:true）、`a-difficulty`=1（nulled:589）、`b-noise-dryrun`=1（12:58 历史）、`b-noise`=1（12:58 历史），本轮重启**无新增**；#185 反例构造库首开恰好 1 个 `.pre-batchB`、二/三次打开不新增、diag 不含记忆原文 |
| case_195 | story 47 / preflight | 新包 preflight PASS；6 项回归 | ✅ pass | 本地 preflight PASS（见 §一）；test:all exit=0（6 脚本含 smoke 内 T73/T74/T76/R7/锚点/T88 断言） |
| testcase#173（T88） | testcase#173 / story 52 | 开关+清理回归（软归档+审计+可回滚） | ✅ pass（代码/回归层） | smoke.mjs:1201-1220：extractMode=regex 不调 LLM、cleanup dryRun 不写库、批量归档低价值、审计 `cleanup-archive` 可回滚 |

## 四、关键证据（命令 + 实测输出摘要）

### 4.1 包/环境一致性
- `sha256sum artifacts/dsh-memory-0.14.61.tgz` → `3b4d1ece549eeea6…f6449a3d`（与交付事实一致）。
- 解包 artifact 后 `dist/index.mjs` / `dist/client.js` sha256 与仓库 `dist/` **逐个相同**（`2c262dcd…` / `2f6bcb38…`），artifact 内 `package.json version=0.14.61`。
- 测试机安装包 `dist/index.mjs` sha256 同为 `2c262dcd…`，patch 注入行 3。

### 4.2 真机库只读复核（`VACUUM INTO` 导出副本+只读 SQL，未写主库）
```
rows=589; difficulty={"type":"REAL","notnull":0,"dflt_value":"NULL"};
difficulty IS NULL=589, =5=0; states archived:107 / tombstone:482 / active:0;
noise=1 共 7（全部 tombstone，长度 4~7 字残句）; FTS=589，MATCH '记'=116;
indexes=idx_memories_state,idx_memories_scope; 无 memories_new; integrity=ok;
meta: migrated_b_noise=true, migrated_a_difficulty=true;
archived valid_to: 非空 54（已被取代）/ 空 53（手动归档）
```
- 备份：`memory.db.pre-a-difficulty-1796305043646` 与 `memory.db.pre-batchB-1796302724881` 均 589 行、`difficulty {type:REAL, notnull:1, dflt:'5'}`、difficulty=5 589 行、integrity ok（旧 schema 可回溯）。

### 4.3 重启幂等（本轮实际触发一次 DSH 重启）
- 重启命令（只匹配精确进程）：`pkill -f "^node /usr/local/bin/dsh web"; sleep 2; cd /app && nohup dsh web --port 3079 > /app/.dsh-web.log 2>&1 < /dev/null &`；重启后 3079 → **401**（进程存活）。
- 重启前：diag 3079 行、备份 2 个；重启后：diag 3088 行（仅启动/画像日志），新增 `apply/enter {"version":"0.14.61"}`、`apply/store-open`，**无任何 migrate/* 新增行**；备份仍 2 个、无新 `.pre-*`；DB 事实与 4.2 **逐项不变**（589/589 NULL/107+482/noise=7/FTS589/MATCH116）。
- 迁移 diag 全量仅 2 条（13:37:23 `a-difficulty-nullable {"rebuilt":true,"backedUp":true}`、13:37:25 `a-difficulty {"nulled":589}`）；`b-noise-dryrun/b-noise` 各 1 条、时间 12:58（v0.14.57 历史），0.14.61 首启/重启均未新增。

### 4.4 数据层探针（隔离副本，`/tmp/t14/probe-data.mjs`）
在 `cp` 出的真机库副本上以插件自身 `apply()` + fake ctx 捕获 `memoryRemote`，直接驱动 RPC：
```
SUMMARY pass=60 fail=0
```
覆盖：7 口径基线/默认列表 107/tombstone 475/archived valid_to 53 vs 54；T91 add NULL→setDifficulty 4/null/0→1/99→10、合法 5 不重置；构造 6 条 [TEST] active 后 previewRecall 只取 active+noise=0+valid_to NULL 且排除 archived/noise；T89 降级/缓存/证据防编造/上限 8/confidence 规则；T90 手改不写 memories、confirmSlot 不写库、ignore/restore（客户端过滤口径）；T91 tier 纯函数+onRecall 数据路径闭环。**其中「includeNoise 真机库 total=0（期望 7）」即 bug #187 的失败证据。**

### 4.5 T75 + 迁移反例探针（`/tmp/t14/probe-noise.mjs`）
```
SUMMARY pass=57 fail=0
```
- T75：正例 5/5 `looksLikeInstruction=true`；反例 12/12、豁免 6/6 `false`（豁免同时 `looksLikeStatement=true`）；L1 抽取路径（skipRequestVerb）12 反例放行；「请注意/请勿」按 story#30「祈使开头 L1 拦截」符合预期（与层2 不标 noise 不冲突）。
- #185 反例（真机库副本删 `meta.migrated_b_noise` + 构造 1 条 noise=1 疑问）：首开恰好 **1 个** `.pre-batchB` 备份；疑问 → `noise=0,state=archived,valid_to=created_at`；真实库 7 条短残句保留 `noise=1`；二次/三次打开备份数仍 1；diag `b-noise-dryrun {"residual":7,"question":1,"other":0,"sampleIds":[...]}` / `b-noise {"archived":1,"noiseKept":7}`，**不含任何记忆原文**。

### 4.6 真实 LLM 可用性旁证（非 AC52 验收）
测试机 diag 13:40 有 `llm/probe {hasLlm:true, providers:[deepseek-official,deepseek-account,workbuddy], route:{provider:workbuddy,model:hy4flash-free}, providerRegistered:true}` 与 `profile-llm/ok {chars:26}`、`profile-items/cache {count:0}` —— 说明宿主 LLM 路由存在且画像描述 LLM 真调用成功；但**图像项/AC52 抽取的真实 LLM 端到端仍需用户真机会话触发**（本会话无浏览器/无真实会话驱动通道），不伪造 pass。

## 五、缺陷

| ID | 级别 | 标题 | 状态 | 说明 |
|---|---|---|---|---|
| **#187** | P2（severity 3 / pri 2，opened-build=33，type=codeerror，story=30） | `[AI-测试员] v0.14.61 T92「仅噪声」筛选对 state=tombstone 的 noise=1 行不可见（真机库 7 条全部不可达）` | active（新建，未 close） | 复现与根因：`src/store.ts listMemories` 在 `includeNoise=true` 且未显式 state 时仍保留 `state IN ('active','archived')`，真机库 7 条 `noise=1` 全为 tombstone → `listMemories({includeNoise:true})` total=0（期望 7）；客户端「仅噪声」只传 includeNoise（`client.tsx refreshForFilter`），「已删除」筛选固定带 noise=0 → 7 条在三个口径均不可达。违反 story#30 verify 与 TECH-T92 §2 7 口径表。建议：includeNoise 且无显式 state 时不限 state（或产品明确「已删除噪声行不展示」并同步 verify/决策表）。不影响注入/画像/整理（`activeMemories()` 已过滤 noise=0，已实测）。 |

**已知 P3（按交付事实不作 fail，本轮复核仍存在）**：#186（4 项）、#184 第 4/6 项、#181 第 1~6 项；另 #181-1 项目降级 evidence_ids 为启发式映射（本轮项目降级项的 evidence_ids 指向现有 active 行但未按语义绑定，属已知 P3，不计 fail）。

## 六、环境与数据隔离

- 所有构造数据均写入 `/tmp/t14/` 下的**真机库副本**（`cp` 或 `VACUUM INTO` 导出的 589 行快照），构造行一律 `[TEST]` 前缀；探针使用 `DSH_MEMORY_DB=/tmp/t14/*.db`，**未写测试机主库、未写 `/root/.dsh`、未写画像槽位**。
- 真机主库仅做**只读**查询与一次**重启**（重启会写 WAL/checkpoint，但数据行零变更：重启前后 589 行事实逐项一致）；未执行任何 `mutateMemory`/迁移于主库。
- 本地 `npm run test:all` 使用 `DSH_HOME=/tmp/t14/local-diag DSH_MEMORY_DB=/tmp/t14/local-smoke/memory.db` 隔离；`#185` 构造库位于 `/tmp/t14/noise-probe/`。
- 测试机重启使用精确匹配 `^node /usr/local/bin/dsh web`，未误杀其它进程；重启后 3079 返回 401，`apply/enter 0.14.61` 已确认。
- 未修改任何产品代码/测试源码（`git status` 干净；本轮仅新增本报告与禅道记录）。

## 七、需用户目视 / 真机会话项（本轮不冒充通过）

1. **真实 LLM（AC52 约定抽取 / T89 画像项归纳 / T75 层2 语义判定）**：需用户在测试机 DSH web 真机会话触发并按 ≥10~15s 异步等待；本轮只做代码层+门禁层复核与既有真机 LLM 路由旁证。
2. **画像 UI 视觉/交互**：分组展示（6 兼容槽位+其他重要认知）、每项「主题·值·置信度·证据N条·[修改][忽略]」、手改刷新后仍生效、忽略后消失/恢复后回来、上限 8、降级展示。数据层已验，浏览器行为未目视。
3. **难度「未评估」展示**：客户端静态核对 `client.tsx:474`；真机抽屉视觉需目视（真机库全部旧记忆 difficulty=NULL；新建记忆亦 NULL）。
4. **7 口径筛选视觉**：默认列表/仅噪声/已删除/已归档/已被取代；其中「仅噪声」在真机库当前为 0 行（**bug #187**），修复后请复测。
5. **真机画像/注入可用性提醒**：测试机真机库 **active=0**（589 行全部 archived/tombstone），因此真机 UI 画像会显示空态（「还没有形成画像」类）、注入候选为 0，`profile-items/cache count=0` 与之一致；这属于测试机数据状态而非本 build 缺陷，请用户在真实会话产生新记忆后目视验证「画像是否随记忆更新」。

## 八、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story。
- 未判「验收通过」；本报告仅为 testtask#14 执行明细，终态与正式测试报告由用户执行。
- 新提 bug #187 已带 `[AI-测试员]` 标签并挂 build#33 / story#30；未指派、未 close。
- testtask#14 状态保持 `doing`，desc 追加本轮执行记录（保留原 desc）。
