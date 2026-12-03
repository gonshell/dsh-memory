---
doc: REPORT-v0.14.65-testtask14-retest-2026-12-03
zentao: testtask#14 / build#37 / bug #189（复测：验证通过，待用户 close）
version: v0.14.65（HEAD 77ef4be，tag v0.14.65；候选修复 commit 266c4e1；artifact sha256 7921f18bcae82ce1…）
status: executed（12 pass / 0 fail / 1 blocked；含用户目视/真机会话项，终态由用户判定）
updated: 2026-12-03
owner: AI-测试员
---

# testtask#14 复测报告 — v0.14.65（build#37，#189 画像手改/确认）[AI-测试员]

> 本报告是 v0.14.61 ~ v0.14.64 复测报告的增量记录：本次唯一变更为 **#189 修复**（用户真机「修改→确认」后画像项仍「待确认」，网关对象参数被当位置参数），其余用例全量回归。上一轮 12 pass / 0 fail / 1 blocked；本轮 **12 pass / 0 fail / 1 blocked**（新增 #189 专项 pass，case_188 AC52 仍 blocked）。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `77ef4be`（docs: v0.14.65 复审通过 + 冻结 build#37），`git tag --points-at HEAD` = `v0.14.65`，`git status` 干净 |
| 变更范围 | `266c4e1 fix: #189`：`src/rpc.ts`（+47/−16：profileEdit/profileIgnoreSlot 形状兼容、applySlotOverrides、userDescSource/getProfile 槽位同步、projectDescSource override 同步）、`src/store.ts`（+13 `profileOverrides()`）、`test/smoke.mjs`（+27）、TECH/CHANGELOG/BUILDS/package.json；**契约 `endpoints.ts`/`typert-spec.ts`/`http.ts`/`client.tsx` 无 diff**（wire descriptor 未变，客户端本就按 input 对象调用） |
| 复审 | `docs/review/REVIEW-2026-12-03-v0.14.65.md` **approved**（无 P0/P1/P2；5 项 P3 记录下批） |
| 产物 | `artifacts/dsh-memory-0.14.65.tgz`，sha256 `7921f18bcae82ce18fe63fa7d0a16e2ae01e56a936039e5a76c63dd10a863a65`；13 文件；`version=0.14.65`；artifact 内 `dist/index.mjs` sha256 `1f92945f…`、`dist/client.js` `5e70c429…`，与仓库 `dist/` **逐个相同** |
| preflight | `node scripts/preflight-release.mjs artifacts/dsh-memory-0.14.65.tgz` → **PASS**；stderr 仅 2 行 Node ExperimentalWarning，**无 `[diag-FAIL]`** |
| 本地回归 | `npm run test:all` → **exit 0**：smoke OK（含 #189 新断言）/ render-xss PASS / noise-gate 5/5 / profile-aggregate PASS / #170/#185/#186-2/#182/#186-1 全 PASS |
| 测试机 | dsh-memory@**0.14.65**；安装 dist `index.mjs` sha256 `1f92945f…`（=artifact）/`client.js` `5e70c429…`；`cordis.patch.yml` dsh-memory 注入行=**3**；DSH web 3079→401 |
| 版本生效 | diag `apply/enter {"version":"0.14.65"}` **15:08:23**（开发者部署重启）；此后 15:09:21 有真实 `profile-llm/cache` 命中行（安装版在跑） |
| 真机库快照 | `VACUUM INTO` 一致快照（含 WAL）取回：sha256 `f86446ba…`，589 行；只读副本，主库零写入、未执行重启 |
| 真机数据现状（用户试用产生） | 589 行：**active 5**（#419/#480/#531/#533/#535 用户恢复的记忆）、archived 102、tombstone 482、noise=7；difficulty 589 行全 NULL；archived 中 valid_to 非空 54 / 空 48；**meta 无 `profile_override:*`（修复前用户手改均失败）**；`profile_desc_cache(user)` 为 LLM 生成的 weak 描述（含「待确认」）；`profile_items_cache(user)` 为 `{formatter, Biome, weak, evidence[419]}`——即用户真机「格式化工具 Biome 待确认」场景 |

## 二、case_189 专项（#189 修复，A/B）

测试方法：v0.14.64 旧 artifact dist（A/B 对照）与新 v0.14.65 dist，在真机库快照副本上构造同一场景（5 条真实 active + `[TEST]` lang + items 缓存含 `formatter/格式化工具/Biome/weak` 与 `lang/中文/weak`），用 fake ctx 驱动 `memoryRemote`；fake LLM 捕获 prompt。探针 `/tmp/t14/probe-189.mjs` **34/34 PASS**。

| 验收点 | 旧 v0.14.64（A/B） | 新 v0.14.65 |
|---|---|---|
| **网关对象形状** `profileEdit({slotKey:'formatter',value:'Biome + Prettier',topic:'格式化工具'})` | `{ok:false,error:'画像项不合法（主题无效）'}`（与真机 diag 同因） | **`{ok:true,slotKey:'formatter',topic:'格式化工具',value:'Biome + Prettier'}`**；`meta.profile_override:formatter|格式化工具` 落库 |
| **网关对象形状** `profileIgnoreSlot({slotKey:'lang'})` | **抛错** `Provided value cannot be bound to SQLite parameter…` | `{ignored:'lang'}`；`ignoredSlots()` 含 lang（v2 生效） |
| 用户场景：LLM 项（topic 非空、weak）修改/确认 | — | ✅ `getProfileItems` 该 item value 更新、**confidence=strong（不再待确认）**；其它 weak 项仍 weak；缓存命中路径一致 |
| 6 槽位同步 | — | ✅ `getProfile().user` formatter value=`Biome + Prettier`、confidence=strong；lang 仍 weak |
| 用户描述段同步 | — | ✅ 模板 `偏好中文回答（待确认）；格式化用 Biome + Prettier`——手改值**不带（待确认）**，其它 weak 项仍带 |
| LLM 描述段输入同步 | — | ✅ 捕获 prompt 含 `Biome + Prettier（证据 1 条，高可信）`、其它 weak 为「待确定」；fake LLM 返回合法文本 → `source='llm'` |
| 不写 memories（#162） | — | ✅ 手改/确认前后 `memories` 行数不变（无新行/无审计副作用） |
| 重开 store 持久性 | — | ✅ 同库第二次连接（读已提交 WAL）override 仍生效：item strong、槽位/描述段同步 |
| 位置参数兼容（内部/旧测试） | 本就支持 | ✅ `profileEdit('formatter','Vim','')`、`profileEdit('formatter','Vim')`、`profileIgnoreSlot('pkg_mgr')` 均成功 |
| 弱槽「确认」对象形状 | — | ✅ `profileConfirmSlot({slotKey:'lang',action:'switch',value:'中文'})` → override `lang|`、槽位 strong、不写 memories |
| 忽略/恢复对象形状 | 失败/抛错 | ✅ ignore 后画像槽位隐藏、已忽略列表可见；restore 后恢复 |
| #162 非法入参 | — | ✅ `[object Object]`/`undefined`/空 slotKey/空 value/`'undefined'` value 全部 `ok=false` |
| 项目降级槽位 override 同步 | — | ✅ `profileEdit({slotKey:'other',value:'Rust 2021',topic:'技术栈'})` → 项目 slots.技术栈=Rust 2021、desc=`项目用 Rust 2021；…`（「已知陷阱」desc 未同步 pits 为已知 P3-1） |

## 三、回归用例（12 pass / 0 fail / 1 blocked）

| 用例 | 结果 | 证据 |
|---|---|---|
| case_185（T73/T74/T76/R7/锚点/T88） | ✅ pass | `npm run test:all` exit=0 |
| case_186（T75 正例5/反例12/豁免6） | ✅ pass | `probe-noise65` 57/57（T75 矩阵 + L1 路径 + #185 反例） |
| case_187（纯疑问归档/含疑问词教训） | ✅ pass | 同上探针 |
| case_188（AC52 约定抽取，真机 LLM） | ⛔ blocked | 代码层/门禁层复核沿用；真实 LLM 需用户真机会话 |
| case_189（画像分组/手改/忽略/上限8/降级） | ✅ pass | 本报告 §二（A/B 34/34）+ `probe-reg65` 动态回归（真实 active 5 条场景手改 object→strong/槽位同步/不写库） |
| case_190（LLM 关闭降级） | ✅ pass | `probe-reg65`（profile items fallback 结构完整） |
| case_191（难度未评估+迁移） | ✅ pass（UI 待目视） | `probe-reg65`：真机 589 行 difficulty 全 NULL；add 写 NULL；setDifficulty 生效 |
| case_192（tier 高价值升迁，#181-6 挂起不 fail） | ✅ pass | `probe-reg65`：decideTier 纯函数 + onRecall 数据路径 stm→mtm |
| case_193（三层/7 口径，#187 回归） | ✅ pass | `probe-reg65` 动态口径：默认 107 / 仅噪声 7 / 已删除 475 / 已归档 102（=active+archived noise0）；噪声行全 tombstone；无 token query 0 行不抛错 |
| case_194（迁移备份/diag/幂等） | ✅ pass | 见 §四；`probe-186-65` 16/16（#186-1/2 A/B）+ `probe-noise65`（#185 反例） |
| case_195（preflight+回归） | ✅ pass | preflight PASS（stderr 无 diag-FAIL）+ test:all exit=0 |
| testcase#173（T88） | ✅ pass（代码/回归层） | test:all smoke 内 T88 断言 |
| **#189 专项（本批新增）** | ✅ pass | 见 §二：34/34 |

**计数：12 pass / 0 fail / 1 blocked**（12 pass = 既有 11 项 + #189 专项；blocked 仍为 AC52 真机 LLM）。

## 四、迁移幂等复核（真机）

- 开发者升级 v0.14.65 后重启一次（`apply/enter {"version":"0.14.65"}` 15:08:23）；本测试员**未执行重启/pkill**（容器由 entrypoint 托管）。
- 只读复核：
  - 备份仍 **2 个**（`memory.db.pre-a-difficulty-1796305043646` 21:37 + 历史 `memory.db.pre-batchB-1796302724881` 20:58）；无新增。
  - diag 计数：`[migrate/a-difficulty-nullable]`=**1**、`[migrate/a-difficulty]`=**1**、`[migrate/b-noise-dryrun]`=**1**；最新 migrate 行仍为 13:37，**重启后无新增 migrate/\***（15:09 的 diag 行为 `profile-llm/cache` 缓存命中，非迁移）。
  - 真机库：589 行；difficulty 列 `notnull=0/dflt=NULL`、全 NULL（=5 为 0）；active 5（用户试用恢复）/ archived 102 / tombstone 482；noise=7；FTS 589 行、中文 MATCH=116；索引齐全；无 `memories_new`；integrity=ok；`migrated_a_difficulty=true`、`migrated_b_noise=true`。
  - 说明：archived 107→102、active 0→5 是**用户试用恢复记忆**导致（非 bug）；7 口径动态计算仍一致（默认 107）。

## 五、bug #189 验证结论

- **验证通过（build#37 / v0.14.65）**：网关对象形状调用修复（A/B 旧失败/新成功）；用户真机场景「修改→确认」数据层闭环——item 变 strong、6 槽位/描述段/LLM 输入同步、不写 memories、重开持久。保持开发者 `resolved/fixed(37)`，本测试员**不 close**；验证结论已追加到 bug #189 steps 与 testtask#14 desc。
- **已知 P3（按任务不作 fail，下批）**：①项目「已知陷阱」desc 未同步 pits；②项目 override 键无 scopeKey；③smoke 清理/LLM-topic 覆盖缺口；④`profileIgnoreSlot` 空 key 边界；⑤`applySlotOverrides` 优先级（topic='' 优先于任意 topic）。

## 六、需用户目视 / 真机会话（不冒充）

1. **用户重试「修改→确认」**：真机打开「认知」Tab，对「格式化工具 Biome 待确认」点「修改」输入新值→确认，应变为高可信、不再「待确认」，且描述段同步（数据层已证；浏览器视觉需用户确认）。
2. 画像分组/忽略恢复/弱槽「确定」/难度「未评估」/7 口径筛选视觉。
3. **AC52 约定抽取真实 LLM**：case_188 仍 blocked（需真机会话，≥10~15s 异步）。
4. 真机库现有 5 条 active（用户试用），画像应显示 formatter weak 等；若用户先前失败的编辑未生效属预期（修复前行为），修复后重试即可。

## 七、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 主库零写入（只读快照/查询）；构造库均在 `/tmp/t14/`（`[TEST]`/独立目录）；未在测试机执行重启（容器重启为开发者动作）。
- testtask#14 状态保持 `doing`，desc 追加本轮复测记录；正式测试报告/终态由用户执行。
