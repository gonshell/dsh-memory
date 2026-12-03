---
doc: REPORT-v0.14.64-testtask14-retest-2026-12-03
zentao: testtask#14 / build#36 / bug #186（复测：验证通过，待用户 close）；#181 第 2~5 项复验通过（保持 active）
version: v0.14.64（HEAD 399177a，tag v0.14.64；artifact sha256 73bb5d374fa3e820…）
status: executed（12 pass / 0 fail / 1 blocked；含用户目视/真机会话项，终态由用户判定）
updated: 2026-12-03
owner: AI-测试员
---

# testtask#14 复测报告 — v0.14.64（build#36，P3 批次回归）[AI-测试员]

> 本报告是 [REPORT-v0.14.61-testtask14-2026-12-03.md](REPORT-v0.14.61-testtask14-2026-12-03.md) / [REPORT-v0.14.62-testtask14-retest-2026-12-03.md](REPORT-v0.14.62-testtask14-retest-2026-12-03.md) / [REPORT-v0.14.63-testtask14-retest-2026-12-03.md](REPORT-v0.14.63-testtask14-retest-2026-12-03.md) 的增量复测记录：本次为 **P3 批次清理（16 项）**，重点为 #186-1/#186-2/#184-6/画像缓存清洗/CJK query/#181 第 2~5 项。上一轮 12 pass / 0 fail / 1 blocked；本轮 **12 pass / 0 fail / 1 blocked**（P3 批次专项并入 pass，case_188 AC52 仍 blocked）。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `399177a`（docs: v0.14.64 复审通过 + 冻结 build#36），`git tag --points-at HEAD` = `v0.14.64`，`git status` 干净 |
| 变更范围 | `9e49041` P3 批次 + `a4bbbe1` 二次复核（P3-A/#181-5、P3-B1/项目描述段缓存清洗）；`src/store.ts`(+50/−12)、`rpc.ts`(+54/−20)、`client.tsx`(+17/−6)、`profile-items.ts`(+15/−1)、`profile-llm.ts`(+5/−2)、`diag.ts`(+3/−2)、legacy/migration/smoke 测试；**契约 `endpoints.ts`/`typert-spec.ts`/`http.ts` 无 diff**、无新增依赖（复审报告核对） |
| 复审 | `docs/review/REVIEW-2026-12-03-v0.14.64.md` **approved**（含 P3-A/P3-B1 二次复核；无 P0/P1/P2；仅 P3-C/D/E/F 记录项） |
| 产物 | `artifacts/dsh-memory-0.14.64.tgz`，sha256 `73bb5d374fa3e8205bea994e7c8dbab8fe6ea50c0a1c6e97363d619c1e033d06`；13 文件；`version=0.14.64`；artifact 内 `dist/index.mjs` sha256 `759297ce…`、`dist/client.js` `5e70c429…`，与仓库 `dist/` **逐个相同** |
| preflight | `node scripts/preflight-release.mjs artifacts/dsh-memory-0.14.64.tgz` → **PASS**；**stderr 仅 2 行 Node ExperimentalWarning，无 `[diag-FAIL]`**（#184-6 生效）；`/tmp/dsh-memory-diag.log` 镜像仍有 `migrate/*` 行（调试保留） |
| 本地回归 | `npm run test:all` → **exit 0**：smoke OK / render-xss PASS / noise-gate 5/5 / profile-aggregate PASS / #170 PASS / #185 PASS / **#186-2 PASS** / **#182 PASS** / **#186-1 PASS**；跑完 `/tmp` 无 `dsh-mem*.pre-*` 备份残留（#186-3/#184-4 生效） |
| 测试机 | dsh-memory@**0.14.64**；安装 dist `index.mjs` sha256 `759297ce…`（=artifact）/`client.js` `5e70c429…`；`cordis.patch.yml` 注入行=**3**；DSH web 3079→401 |
| 版本生效 | diag `apply/enter {"version":"0.14.64"}` 14:34:57（开发者升级重启）；此前 0.14.63 的两次 apply/enter 保留 |
| 真机库快照 | 容器稳定后 `VACUUM INTO` 一致快照（含 WAL）取回：sha256 `716ca235…`，589 行；只读副本，主库零写入、未执行重启 |

## 二、P3 批次专项（本轮重点）

测试方法：artifact 解包 dist（新 v0.14.64 `759297ce…`）与 v0.14.63 旧 artifact dist 做 **A/B**；构造库均在 `/tmp/t14/`（`[TEST]`/独立目录），真机数据用只读快照副本。汇总断言：`probe-main64` 36/36、`probe-186` 16/16、`probe-cache64` 10/10。

### 2.1 #186-1 迁移残局恢复（A/B）

构造「`memories` 空（旧 schema）+ `memories_new` 2 行（新 schema）」同库：

| 检查 | 旧 v0.14.63 | 新 v0.14.64 |
|---|---|---|
| 打开后行数 | **0（DROP 丢数据）** | **2（从 memories_new 恢复）**，文本内容一致 |
| `memories_new` 残留 | 已 DROP | **无残留**（RENAME 后消失） |
| FTS | 0 | **2 行且可 MATCH** |
| difficulty | — | `notnull=0`（可空） |
| diag | — | `migrate/a-rescue-memories-new {"rescued":2}` |
| 变体 memories 非空 + memories_new 非空 | — | 保留 memories 数据（1 行）、清理残留 ✅ |

### 2.2 #186-2 迁移持久失败备份去重（A/B）

构造会失败的重建（旧 schema `stability REAL` 可空 + 1 行 NULL stability）：

| 场景 | 旧 v0.14.63 | 新 v0.14.64 |
|---|---|---|
| 连续 3 次 open 的 `.pre-a-difficulty-*` | **3 个整库备份** | **恒 1 个**（[1,1,1]），备份文件 mtime 未变（复用） |
| 失败后旧 schema | — | 每次 `difficulty notnull=1` 保留、原 1 行数据保留 |
| meta | — | 未写 `migrated_a_difficulty`（无假成功） |
| 备份可回溯 | — | integrity=ok |
| diag | — | `a-difficulty-nullable-failed` 记录（每次失败），不静默 |

### 2.3 #186-3 / #184-4 / #184-6

- `npm run test:all` 全绿（含新增 #186-1/#186-2 用例）；跑完 `/tmp` 无 `dsh-mem*.pre-*` 残留（legacy 测试 cleanup 生效，断言已含「恰好 1 个备份/旧 schema 可回溯/残留自愈」）。
- preflight **stderr 无 `[diag-FAIL]`**（仅 Node ExperimentalWarning 2 行）；`/tmp/dsh-memory-diag.log` 镜像仍写入 migrate 行（观测性保留）。

### 2.4 画像缓存清洗（B1/B2，A/B 10/10）

| 检查 | 旧 v0.14.63 | 新 v0.14.64 |
|---|---|---|
| 用户描述段命中缓存（含 `</think:abc>` + 合法文本） | 返回**原文含标签** | 返回**清洗文本**（无标签，内容保留） |
| 项目描述段命中缓存（含 `</think:xyz>` + 合法文本） | 返回原文含标签 | 返回清洗文本（`projects[].desc`） |
| 正常合法缓存 | 原样 | **原样返回、不误伤**（非空态模板） |
| 画像项旧缓存 digest（真实库 v1 `0623fc8d…`） | 旧版无版本感知 | **v1→v2 自愈**：首次 regex-fallback 重算写 v2 `2d1be3ea…`，二次 source=cache |
| 画像项缓存命中清洗 | 返回未清洗 topic（`</think:7>数据库`） | 返回 `数据库`/`SQLite`（topic/value 清洗） |

### 2.5 CJK query（C1）与 7 口径

- 真机快照：`listMemories({query:'团队'})` **total=4**（v0.14.63 为 0）、`query:'团'` **4**；无 token 查询（`'？？'`）**0 行且不抛 FTS 错**；`includeNoise+query:'缓'`=1。
- 7 口径不变：默认 **107** / 仅噪声 **7** / 已删除 **475** / 已归档 **107**；archived `valid_to` 空 **53** / 非空 **54**；difficulty 589 行全 NULL（=5 为 0）；noise=7 全 tombstone。

### 2.6 #181 第 2~5 项（D1~D4）

| 项 | 实测 |
|---|---|
| **#181-2** 项目降级 evidence 真实映射 | 构造 /app 4 行 + /other 1 行：技术栈 evidence=`[592,593,594]`（仅含 token 匹配行，r1 SQLite/Node、r3 FTS5；**不含无关 r4/其它 scope r5**）；团队约定=`[593]`（r2 pnpm/Vitest）；已知陷阱=`[594]`（r3 lesson）；全部指向真实 active+noise=0 行 |
| **#181-3** ignoredSlots 仅整组 | `ignoreTopic('pkg_mgr','team-pkg')` → `ignoredSlots()` 不含 pkg_mgr、`ignoredTopics` 仍记录、getProfile 的 pkg_mgr 槽位仍显示；`ignoreTopic('lang','')` → 整组忽略、lang 槽位隐藏 |
| **#181-4** ignoreSlot 写 v2 | `ignoreSlot('test_fw')` → v2 行 `topic=''`、`ignoredSlots()` 含 test_fw；旧 `profile_ignored` 表不新增；restore 可清 |
| **#181-5** 已被取代改 merged_into | 真机 archived **107 行全部判定「已归档」**（其中 54 行 valid_to 非空但 merged_into NULL；201 条 merged_into 非空均为 tombstone，不在列表口径）；构造真正 superseded（merged_into 非空）→「已归档·已被取代」；`summarize` 透传 merged_into；`dist/client.js` 编译产物含 `merged_into != null ? …已被取代 : …已归档`（unicode 转义） |

## 三、回归用例（12 pass / 0 fail / 1 blocked）

| 用例 | 结果 | 证据 |
|---|---|---|
| case_185（T73/T74/T76/R7/锚点/T88） | ✅ pass | `npm run test:all` exit=0 |
| case_186（T75 正例5/反例12/豁免6） | ✅ pass | `probe-noise64` 57/57（含 T75 矩阵、L1 路径、#185 反例） |
| case_187（纯疑问归档/含疑问词教训） | ✅ pass | 同上探针 |
| case_188（AC52 约定抽取，真机 LLM） | ⛔ blocked | 代码层/门禁层复核通过；真实 LLM 需用户真机会话 |
| case_189（画像分组/手改/忽略/上限8/降级） | ✅ pass（数据层+客户端静态） | `probe-data64` 60/60；本批新增画像项缓存清洗/版本自愈 |
| case_190（LLM 关闭降级） | ✅ pass | `probe-data64` |
| case_191（难度未评估+迁移） | ✅ pass（UI 待目视） | `probe-data64`；真机 589 行全 NULL |
| case_192（tier 高价值升迁，#181-6 挂起不 fail） | ✅ pass | `probe-data64` tier 纯函数+onRecall 闭环；#181-6 仍挂起 |
| case_193（三层/7 口径，#187 回归） | ✅ pass | `probe-retest193-64` 18/18（仅噪声 7/默认 107/已删除 475/已归档 107） |
| case_194（迁移备份/diag/幂等） | ✅ pass | 见 §四；#186-1/#186-2/#185 反例全过 |
| case_195（preflight+回归） | ✅ pass | preflight PASS（stderr 无 diag-FAIL）+ test:all exit=0 |
| testcase#173（T88） | ✅ pass（代码/回归层） | test:all smoke 内 T88 断言 |
| **P3 批次专项（本批新增）** | ✅ pass | 见 §二（#186-1/2、#184-4/6、画像缓存、CJK、#181-2/3/4/5） |

**计数：12 pass / 0 fail / 1 blocked**（12 pass = 既有 11 项 + P3 批次专项；blocked 仍为 AC52 真机 LLM）。

## 四、迁移幂等复核（真机）

- 开发者升级 v0.14.64 后重启一次（`apply/enter {"version":"0.14.64"}` 14:34:57）；**本测试员未执行重启/pkill**（容器由 entrypoint 托管）。
- 只读复核：
  - 备份仍 **2 个**（`memory.db.pre-a-difficulty-1796305043646` 21:37 + 历史 `memory.db.pre-batchB-1796302724881` 20:58）；**无新增**。
  - diag 计数：`[migrate/a-difficulty-nullable]`=**1**、`[migrate/a-difficulty]`=**1**（nulled:589）、`[migrate/b-noise-dryrun]`=**1**（12:58 历史）；最新 migrate 行仍为 13:37，**重启后无新增 migrate/\***。
  - 真机库逐项不变：589 行；difficulty 列 `notnull=0/dflt=NULL`、NULL=589、=5 为 0；archived:107 / tombstone:482；noise=7；FTS 589 行、中文 MATCH=116；索引齐全；无 `memories_new`；integrity=ok；`migrated_a_difficulty=true`、`migrated_b_noise=true`。

## 五、bug #186 / #181 验证结论

- **bug #186 验证通过（build#36 / v0.14.64）**：#186-1 残局恢复（A/B 旧 0→新 2 行）、#186-2 备份去重（旧 3→新恒 1）、#186-3/#184-4 legacy 测试清理+断言、#184-6 diag 静默均已独立复验；保持开发者 `resolved/fixed(36)`，本测试员**不 close**；已追加验证结论到 bug #186 steps。
- **#181 第 2~5 项复验通过**（真实 evidence 映射/整组忽略语义/ignoreSlot v2/merged_into 标签）；第 6 项 tier 口径按任务挂起（不 fail）；#181 保持 active，终态由用户。

## 六、已知 P3（按任务不作 fail）

- #181-6 tier mtm→ltm 阈值（需产品口径，挂起）；
- P3-C 备份去重复用可能使用陈旧备份（取舍，手动回滚需注意）；
- P3-D diag 写失败静默后观测性下降（本次 `/tmp` 镜像实测正常）；
- P3-E `sanitizeLlmText` 剥离合法尖括号内容（如 `<div>`）、topic 级忽略不影响描述段槽位（设计）；
- P3-F 项目技术栈 token 启发式子串噪声（`Vitest`→`Vite`、lesson 中 `FTS5` 计入技术栈），本批未引入。

## 七、需用户目视 / 真机会话（不冒充）

1. **「仅噪声」与状态筛选组合**（C2 客户端改动）：代码层已核对（选噪声清空状态、选状态退出噪声口径），真机浏览器视觉需用户确认不再 0 行。
2. **「已归档 / 已归档·已被取代」标签**：数据侧已证真机 archived 107 行均为「已归档」、构造 superseded 为「已归档·已被取代」；列表/抽屉视觉需用户目视（尤其 54 行 valid_to 非空的历史迁移 b) 类）。
3. **画像描述段/项目描述段缓存清洗视觉**：打开「认知」Tab 应无 `</think`/占位句（数据层已证）；画像项证据数/手改/忽略恢复视觉需用户目视。
4. **AC52 约定抽取真实 LLM**：case_188 仍 blocked（需真机会话，≥10~15s 异步）。
5. **真机库 active=0** → 真机画像/注入空态属数据状态而非本 build 缺陷。

## 八、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 主库零写入（只读快照/查询）；构造库均在 `/tmp/t14/`（`[TEST]`/独立目录）；未在测试机执行重启（容器重启为开发者动作）。
- testtask#14 状态保持 `doing`，desc 追加本轮复测记录；正式测试报告/终态由用户执行。
