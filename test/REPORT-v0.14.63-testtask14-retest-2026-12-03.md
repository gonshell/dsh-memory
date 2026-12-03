---
doc: REPORT-v0.14.63-testtask14-retest-2026-12-03
zentao: testtask#14 / build#35 / bug #188（复测：验证通过，待用户 close）
version: v0.14.63（HEAD bc5dbe7，tag v0.14.63；artifact sha256 5d62261e4f373fec…）
status: executed（12 pass / 0 fail / 1 blocked；含用户目视/真机会话项，终态由用户判定）
updated: 2026-12-03
owner: AI-测试员
---

# testtask#14 复测报告 — v0.14.63（build#35，#188 画像描述段）[AI-测试员]

> 本报告是 [REPORT-v0.14.61-testtask14-2026-12-03.md](REPORT-v0.14.61-testtask14-2026-12-03.md) / [REPORT-v0.14.62-testtask14-retest-2026-12-03.md](REPORT-v0.14.62-testtask14-retest-2026-12-03.md) 的增量复测记录：唯一变更为 **#188 修复**（用户真机发现的画像描述段 `</think:…>` 泄漏/占位句），其余用例全量回归。上一轮 11 pass / 0 fail / 1 blocked；本轮 **12 pass / 0 fail / 1 blocked**。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `bc5dbe7`（docs: v0.14.63 复审通过 + 冻结 build#35），`git tag --points-at HEAD` = `v0.14.63`，`git status` 干净 |
| 变更范围 | `ddb8605 fix: #188 画像描述段清洗 LLM 泄漏 think 标签/占位句 + 空画像不调 LLM + 旧缓存自愈`：`src/profile-llm.ts`（+23/−3）、`src/profile-items.ts`（+4/−2）、`src/index.ts`（+1 仅新导出）、`test/smoke.mjs`（+19）、CHANGELOG/BUILDS/package.json；**契约 `endpoints.ts`/`typert-spec.ts`/`rpc.ts`/`client.tsx`/`http.ts` 无改动**（复审报告核对） |
| 复审 | `docs/review/REVIEW-2026-12-03-v0.14.63.md` **approved（无 P0/P1/P2）**；含 v0.14.62 旧 artifact vs v0.14.63 新 artifact A/B（旧污染文本 → 新空态模板） |
| 产物 | `artifacts/dsh-memory-0.14.63.tgz`，sha256 `5d62261e4f373fec196b7f4957fd1b7d21c9fbee0279ba383c147fb39d216e81`；13 文件；`package.json version=0.14.63`；artifact 内 `dist/index.mjs` sha256 `79d2dcca…`、`dist/client.js` `2f6bcb38…`，与仓库 `dist/` **逐个相同** |
| preflight | `node scripts/preflight-release.mjs artifacts/dsh-memory-0.14.63.tgz` → **PASS**（exit 0）；stderr 仍为已知 P3 `[diag-FAIL migrate/a-difficulty] ENOENT`（#184-6，fail-open，不作 fail） |
| 本地回归 | `npm run test:all`（隔离 `DSH_HOME=/tmp/t14/local63-diag DSH_MEMORY_DB=/tmp/t14/local63-smoke/memory.db`）→ **exit 0**：smoke OK / render-xss PASS / noise-gate 5/5 / profile-aggregate PASS / #170 PASS / #185 PASS / #182 PASS（smoke 内含 #188、#115 断言） |
| 测试机 | dsh-memory@**0.14.63**；安装 dist `index.mjs` sha256 `79d2dcca…` **= artifact**；`cordis.patch.yml` dsh-memory 注入行=**3**；DSH web 运行中（127.0.0.1:3079 → 401） |
| 版本生效 | diag `apply/enter {"version":"0.14.63"}`：14:10:35（开发者升级重启）与 **14:11:27（容器 22:11:20 被用户侧重启后由 entrypoint 拉起）**；`remote/registry-check {"localGet":true,"localListCount":180}` |
| 真机库快照 | 测试机 `VACUUM INTO` 一致快照（含 WAL，容器重启后导出）：sha256 `a2303c1f…`，589 行；**只读副本，主库零写入**；旧污染缓存原样保留（见 §二） |

**用例来源不变**：story verify #38/#28/#30（#188 属 story#38 画像描述段）；testtask#14 desc + testcase 185~195（testcase#173 = T88）；`story 173` 不存在。case_188（AC52）真实 LLM 仍 blocked（需用户真机会话）。

## 二、#188 专项（用户现象：描述段显示 `</think:6124c78e>暂无可用画像标签。`）

测试方法：新 dist（v0.14.63，sha 与 artifact 一致）以插件自身 `apply()` + fake ctx 捕获 `memoryRemote`，在**真机库快照副本**上驱动 RPC；fak LLM 的 `streamFn` 计数以证明不调 LLM；另用 v0.14.62 旧 dist 做同库 A/B。探针 `/tmp/t14/probe-188.mjs` **32/32 PASS**、`/tmp/t14/probe-ab188.mjs` **3/3 PASS**。

| 验收点 | 期望 | 实测 |
|---|---|---|
| 旧污染缓存基线 | 真机库 user 描述缓存仍为 v2 污染文本 | ✅ `profile_desc_cache(kind=user,scope_key="")`：`digest=c693f64318665ec7`、`text="</think:6124c78e>暂无可用画像标签。"`；active=0 |
| **描述段不再展示污染** | `getProfile().paragraph` 无 `<`/think/占位句 | ✅ `getProfile().paragraph = "还没有足够证据形成用户画像，继续使用后会逐步补充偏好信息。"`（29 字，#115 空态模板；无 `<`、无 `think`、无「暂无可用画像标签」） |
| 旧缓存自愈（无需手工清） | v2 缓存失配 + 读时校验拒绝 | ✅ 新 `profileDigest({kind:'user',labels:[]}) = f77a6deeafcf6154`（v3）≠ 旧 `c693f64318665ec7`；`profileDescCacheValid('</think:6124c78e>暂无可用画像标签。') = false`；旧缓存行原样保留但**不被使用** |
| 空画像**不调 LLM** | `generateProfileParagraph(user/project)` → source=template，LLM 0 调用 | ✅ fake `streamFn` 调用 **0 次**（user 与 project `/app` 两次均 0）；diag 仅 `profile-llm/start` + `profile-llm/error message:"no profile labels: skip llm"`，**无 `profile-llm/ok`** |
| 不写缓存 | `profile_desc_cache` 逐行不变 | ✅ getProfile + 2 次 generateProfileParagraph 前后缓存 rows 完全一致（无新增/覆盖） |
| 画像项空态 | `getProfileItems(user)` items=0、空态文案正确 | ✅ `items=[]`、`source=cache`、`emptyState="还没有形成画像（记忆满 3 条后开始归纳）"`；project `/app` items=0、结构完整 |
| 清洗纯函数 | 统一剥离 think/控制标签 | ✅ `sanitizeLlmText('</think:6124c78e>暂无可用画像标签。')='暂无可用画像标签。'`、`'</think>偏好中文回答'→'偏好中文回答'`、`'<|im_end|>用 pnpm…'→'用 pnpm…'`、残留 HTML 标签被剥离 |
| 占位/无内容句拦截 | 校验拒绝 | ✅ `validateProfileParagraph('</think:x>暂无可用画像标签。')` → `{ok:false,reason:'placeholder/no-content'}`；纯标签 → `{ok:false,reason:'empty'}` |
| 不误伤合法描述 / #115 模板 | 通过 | ✅ 含标签的合法描述清洗后通过并保留「待确认」；#115 用户空态模板 `validateProfileParagraph(...).ok=true` |
| 画像项 topic/value 清洗 | 清洗后再校验，空则丢弃 | ✅ `</think:7>数据库` → topic `数据库` 保留；value 仅标签 → 清空丢弃；topic 仅控制 token → 清空丢弃 |
| **A/B 反例（修复非恒真）** | 旧 dist 显示污染、新 dist 显示模板 | ✅ 同一快照：**v0.14.62 旧 dist** `getProfile().paragraph = "</think:6124c78e>暂无可用画像标签。"`；**v0.14.63 新 dist** = 空态模板；两者不同 |
| 真实安装环境旁证 | 测试机 0.14.63 diag 出现空画像跳过 | ✅ 14:11:05 测试机 diag：`[profile-llm/error] {… "message":"no profile labels: skip llm"}`（安装在测 dist 行为一致） |

**#188 结论：验证通过**（用户现象不再复现；旧污染缓存在库但已不被展示，无需手工清理）。

## 三、回归用例（12 pass / 0 fail / 1 blocked）

| 用例 | 结果 | 证据 |
|---|---|---|
| case_185（T73/T74/T76/R7/锚点/T88 回归） | ✅ pass | `npm run test:all` exit=0 |
| case_186（T75 正例5/反例12/豁免6） | ✅ pass | `probe-noise63`：5/5 判指令、12/12 不判、豁免 6/6；L1 抽取路径放行；noise-gate 5/5 |
| case_187（纯疑问归档 / 含疑问词教训） | ✅ pass | `looksLikeQuestion` 正/反例；迁移构造库疑问 → archived+valid_to=created_at |
| case_188（AC52 约定抽取，真机 LLM） | ⛔ blocked（真机） | 代码层/门禁层复核通过（shouldExtractWithLlm / validateExtraction / toCandidates 正反例）；真实 LLM 端到端需用户真机会话 |
| case_189（画像分组/手改/忽略/上限8/降级） | ✅ pass（数据层+客户端静态） | `probe-data63`：regex-fallback/缓存命中/字段完整/evidence 真实/上限8/防编造/confidence；profileEdit 生效且不写 memories；ignore/restore；项目降级 |
| case_190（LLM 关闭降级） | ✅ pass | 无 llm 服务 → regex-fallback、描述段模板兜底不抛错 |
| case_191（难度未评估+迁移） | ✅ pass（UI 待目视） | 真机库 589 行 difficulty 全 NULL（=5 为 0）；add 写 NULL；setDifficulty 生效/clamp；合法 5 不被重置 |
| case_192（tier 高价值升迁） | ✅ pass | decideTier 纯函数 + onRecall 数据路径 stm→mtm；低价值不升；不越级 |
| case_193（三层/7 口径，#187 回归） | ✅ pass | `probe-retest193-63` **18/18**：仅噪声 total=7（ids 453/454/556/557/558/559/560 全 tombstone/noise=1）、默认 107、已删除 475、已归档 107（valid_to 空53/非空54）、显式 state+includeNoise=482、注入/画像/整理范围不变 |
| case_194（迁移备份/diag/幂等） | ✅ pass | 见 §四：容器重启后无新增备份/migrate diag；DB 事实不变；#185 构造库反例 1 次备份/重启不重复（`probe-noise63` 57/57） |
| case_195（preflight+回归） | ✅ pass | preflight PASS + test:all exit=0 |
| testcase#173（T88 开关+清理回归） | ✅ pass（代码/回归层） | smoke T88 断言 |
| **#188 专项**（本轮新增） | ✅ pass | 见 §二：32/32 + A/B 3/3 |

**计数：12 pass / 0 fail / 1 blocked**（与上一轮 11 pass 相比新增 #188 专项 pass；case_193/#187 继续 pass；blocked 仍为 AC52 真机 LLM）。

## 四、迁移幂等与容器重启复核

- 用户侧在 22:11:20（14:11:20Z）重启测试机容器；DSH web 由 entrypoint 重新托管（3079→401，PID 存活）。**本测试员未执行 pkill/重启**（遵循 lead 指示，避免误杀）。
- 重启后事实（只读复核）：
  - `apply/enter` 最新两条均 `{"version":"0.14.63"}`（14:10:35 开发者升级 → 14:11:27 容器重启后 entrypoint 拉起）。
  - 备份仍 **2 个**：`memory.db.pre-a-difficulty-1796305043646`（21:37，旧 schema `NOT NULL DEFAULT 5`/589 行）+ 历史 `memory.db.pre-batchB-1796302724881`（20:58）；**无新增**。
  - diag 计数：`migrate/a-difficulty-nullable`=**1**、`[migrate/a-difficulty]`=**1**（nulled:589）、`[migrate/b-noise-dryrun]`=**1**（12:58 历史）；**重启后无任何 migrate/* 新增**（diag 尾部仅启动/画像/registry 行）。
  - 真机库逐项不变：589 行；difficulty 列 `notnull=0/dflt=NULL`、NULL=589、=5 为 0；archived:107 / tombstone:482；noise=7；FTS 589 行、中文 MATCH=116；索引齐全；无 `memories_new`；integrity=ok；`migrated_a_difficulty=true`、`migrated_b_noise=true`。
  - 旧污染 `profile_desc_cache` 行仍在库（未删除，仅不再使用），符合「读时拒绝+版本失配自愈」设计。

## 五、bug #188 验证结论

- **验证通过（build#35 / v0.14.63）**：用户真机现象不再复现；`getProfile().paragraph` 为空态模板、空画像不调 LLM/不写缓存、旧污染缓存自愈；A/B 证明修复非恒真。
- 禅道 #188 保持开发者已置的 `resolved/fixed (resolvedBuild=35)`，本测试员**不 close**；验证结论已追加到 bug #188 steps 与 testtask#14 desc，终态由用户执行。

## 六、需用户目视 / 真机会话（不冒充）

1. **画像描述段视觉**：打开「认知」Tab 后用户画像描述段应显示空态模板（「还没有足够证据形成用户画像…」），不再出现 `</think:`/「暂无可用画像标签」——数据层已证，浏览器视觉需用户目视；建议顺便清缓存前后对比（无需手工清）。
2. **AC52 约定抽取（真机 LLM）**：case_188 blocked；代码层/门禁层已复核，端到端需真机会话（≥10~15s 异步）。
3. **画像 UI 视觉**：分组展示、手改刷新后仍在、忽略/恢复、上限 8、项目画像降级。
4. **难度「未评估」、7 口径筛选整体视觉**（默认/仅噪声/已删除/已归档/已被取代；#187 修复后「仅噪声」应有 7 行 tombstone 噪声行）。
5. **真机库 active=0** → 画像/注入空态属数据状态而非本 build 缺陷；建议真实会话产生新记忆后目视「画像是否随记忆更新」。

## 七、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 主库零写入（仅只读查询与快照；探针均在 `/tmp/t14/` 副本、构造行 `[TEST]` 前缀）；未在测试机执行重启（容器重启为用户侧动作）。
- testtask#14 状态保持 `doing`，desc 追加本轮复测记录；正式测试报告/终态由用户执行。
