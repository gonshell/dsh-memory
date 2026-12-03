---
doc: REPORT-v0.14.66-testtask14-retest-2026-12-03
zentao: testtask#14 / build#38 / bug #190（复测：验证通过，待用户 close）
version: v0.14.66（HEAD 0d7a15a，tag v0.14.66；候选修复 commit df89705；artifact sha256 d8d6aaee109d8644…）
status: executed（12 pass / 0 fail / 1 blocked；含用户目视/真机会话项，终态由用户判定）
updated: 2026-12-03
owner: AI-测试员
---

# testtask#14 复测报告 — v0.14.66（build#38，#190 详情抽屉白屏）[AI-测试员]

> 本报告是 v0.14.61 ~ v0.14.65 复测报告的增量记录：本次唯一变更为 **#190 修复**（认知 Tab「其他重要认知」点详情白屏），其余用例全量回归。上一轮 12 pass / 0 fail / 1 blocked；本轮 **12 pass / 0 fail / 1 blocked**（新增 #190 专项 pass，case_188 AC52 仍 blocked）。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `0d7a15a`（docs: v0.14.66 复审通过 + 冻结 build#38），`git tag --points-at HEAD` = `v0.14.66`，`git status` 干净 |
| 变更范围 | `df89705 fix: #190`：**纯客户端** `src/client.tsx`（+30/−15：`detailMemory` 状态/兜底、`DetailDrawer` 缺失降级、`belongs` 空值防护、`__setTestState` 测试注入）+ `test/render-xss.mjs`（+27 #190 回归）；CHANGELOG/BUILDS/package.json；**服务端/契约 `rpc.ts`/`store.ts`/`endpoints.ts`/`typert-spec.ts`/`http.ts` git diff = 0 行** |
| 复审 | `docs/review/REVIEW-2026-12-03-v0.14.66.md` **approved**（无 P0/P1/P2；4 项 P3 观察下批） |
| 产物 | `artifacts/dsh-memory-0.14.66.tgz`，sha256 `d8d6aaee109d86443d99cddde1aa0dea68ae70a803f17c2c371a1d96aaf1c45b`；13 文件；`version=0.14.66`；artifact 内 `dist/index.mjs` sha256 `1f92945f…`（服务端与 0.14.65 相同）、`dist/client.js` `826168de…`，与仓库 `dist/` **逐个相同** |
| preflight | `node scripts/preflight-release.mjs artifacts/dsh-memory-0.14.66.tgz` → **PASS**；stderr 仅 2 行 Node ExperimentalWarning，**无 `[diag-FAIL]`** |
| 本地回归 | `npm run test:all` → **exit 0**；`node test/render-xss.mjs` → **PASS（含 #190 空列表详情抽屉不白屏）**；smoke/render-xss/#170/#185/#186-2/#182/#186-1 全 PASS |
| 测试机 | dsh-memory@**0.14.66**；安装 dist `index.mjs` sha256 `1f92945f…`（=artifact）/`client.js` `826168de…`；`dist/client.js` 含 `detailMemory`（5 处）/`__setTestState`（2 处）；`cordis.patch.yml` 注入行=**3**；DSH web 3079→401 |
| 版本生效 | diag `apply/enter {"version":"0.14.66"}` **15:20:38**（部署重启）、15:22:58（再次重启） |
| 真机库快照 | `VACUUM INTO` 一致快照（含 WAL）：sha256 `d4435a9a…`，589 行；只读副本，主库零写入、未执行重启 |
| 真机数据现状 | 589 行：active 5（#419/#480/#531/#533/#535）/ archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；备份仍 2 个、migrate 计数 1/1/1 无新增 |
| 真机旁证（#189 用户已重试成功） | 快照 meta 有 `profile_override:formatter|` = `"Biome"`（15:14 写入，即 v0.14.65 部署后用户重试「修改→确认」成功）；`getProfileItems` formatter item **strong**、`getProfile().user` 槽位 **strong**、用户描述段「代码格式相关事务直接交给 Biome 处理…」无「待确认」→ #189 修复在真机用户路径已闭环，v0.14.66 保持一致 |

## 二、#190 专项（详情抽屉白屏，A/B 真实 React 渲染）

测试方法：`git show v0.14.65:src/client.tsx` 旧源码经 esbuild 临时构建（仅注入测试导出，不改仓库源码）vs 新源码，同一组 `__setTestState` 场景用 `react-dom/server` 真实渲染；另用真机库快照验证 `getMemory` 摘要字段。探针：`test/render-xss.mjs` PASS + A/B harness **15/15 PASS** + 真机数据 **5/5 PASS**。

| 验收点 | 旧 v0.14.65（A/B） | 新 v0.14.66 |
|---|---|---|
| **崩溃复现**（`selected=42, items=[], detailMemory=摘要`） | ❌ **抛 `TypeError: Cannot read properties of undefined (reading 'last_review_at')`**（白屏根因；`currentR(item!)` / `DecayCurve item={item!}`） | ✅ **不抛**；渲染 `记忆详情 #42` / 记忆内容 / `可提取概率` R 数值 / `衰减曲线` |
| detailMemory 兜底 | 旧实现无此状态（忽略） | ✅ 认知 Tab `items=[]` 时用 `getMemory.memory` 摘要渲染，内容正确 |
| 缺失降级（detail 有、item/detailMemory 缺） | 崩溃 | ✅ 不崩；`可提取概率` → **「—」**；衰减曲线 → 「详情数据不足，无法绘制衰减曲线」 |
| 加载中 | — | ✅ 显示「正在读取详情…」不崩 |
| stale detailMemory（`selected=43`，detailMemory.id=42） | — | ✅ 不误用 42 的摘要；header 仍 `#43`、不渲染 42 内容 |
| 关闭（selected=null） | — | ✅ 抽屉返回空、不渲染；源码 `loadDetail`/关闭按钮均清理 `detailMemory:null` |
| 正常路径（列表行存在） | 正常 | ✅ 完整渲染（#42/内容/R 数值/衰减曲线），不回归 |
| `belongs` evidence 空值防护 | — | ✅ `profile.user=[{evidence:undefined},{}]` 渲染不抛 |
| found=false | — | ✅ `getMemory({id:99999})` → `{found:false,memory:null}`，loadDetail 走错误分支（「读取详情失败」）不崩 |
| 空 items+detailMemory 操作区 | — | ✅ 归档/删除按钮仍渲染；源码按钮 id 均用 `s.selected ?? undefined`（不依赖 item） |
| 静态核对 | 旧源码 `item!` 2 处 | ✅ 新源码 `item!` **0 处**；`detailMemory` 状态与清理齐全 |
| 真实数据形状 | — | ✅ 「其他重要认知」候选 **[480,531,533,535]**；逐个 `getMemory` 均 `found=true`，`memory` 含数字 `stability/last_review_at/created_at`、字符串 `kind/state`、非空 `text`（4/4 完整）；`found=false` 安全 |
| 契约/生产影响 | — | ✅ 服务端/契约 diff=0；`__setTestState` 仅 `src/client.tsx` 导出 + `test/render-xss.mjs` 使用（生产逻辑无调用）；dist 13 文件与 0.14.65 相同 |

## 三、回归用例（12 pass / 0 fail / 1 blocked）

| 用例 | 结果 | 证据 |
|---|---|---|
| case_185（T73/T74/T76/R7/锚点/T88） | ✅ pass | `npm run test:all` exit=0 |
| case_186（T75 正例5/反例12/豁免6） | ✅ pass | `probe-noise66` 57/57（T75 矩阵 + L1 路径 + #185 反例） |
| case_187（纯疑问归档/含疑问词教训） | ✅ pass | 同上探针 |
| case_188（AC52 约定抽取，真机 LLM） | ⛔ blocked | 代码层/门禁层复核沿用；真实 LLM 需用户真机会话 |
| case_189（画像分组/手改/忽略/上限8/降级） | ✅ pass | `probe-189-66` **34/34**（A/B+用户场景）；**真机旁证**：用户已在 v0.14.65 上成功手改，override=Biome、item/槽位 strong、描述段无「待确认」，v0.14.66 保持 |
| case_190（LLM 关闭降级） | ✅ pass | `probe-reg66`（items fallback 结构完整） |
| case_191（难度未评估+迁移） | ✅ pass（UI 待目视） | `probe-reg66`：真机 589 行 difficulty 全 NULL；add 写 NULL；setDifficulty 生效 |
| case_192（tier 高价值升迁，#181-6 挂起不 fail） | ✅ pass | `probe-reg66` tier 纯函数 + onRecall 数据路径 |
| case_193（三层/7 口径，#187 回归） | ✅ pass | `probe-reg66` 动态口径（默认 107 / 噪声 7 / 已删除 475 / 已归档 102）；CJK『团队』=4 与 LIKE 口径一致；无 token query 0 行 |
| case_194（迁移备份/diag/幂等） | ✅ pass | 见 §四；`probe-186-66` 16/16（#186-1/2 A/B）+ `probe-noise66`（#185 反例） |
| case_195（preflight+回归） | ✅ pass | preflight PASS（stderr 无 diag-FAIL）+ test:all exit=0 |
| testcase#173（T88） | ✅ pass（代码/回归层） | test:all smoke 内 T88 断言 |
| **#190 专项（本批新增）** | ✅ pass | 见 §二：render-xss PASS + A/B 15/15 + 真机数据 5/5 |

**计数：12 pass / 0 fail / 1 blocked**（12 pass = 既有 11 项 + #190 专项；blocked 仍为 AC52 真机 LLM）。

## 四、迁移幂等复核（真机）

- 开发者部署 v0.14.66 后重启：`apply/enter {"version":"0.14.66"}` 15:20:38，另 15:22:58 再次重启（容器/DSH 重启，非测试员执行；本测试员未 pkill/重启）。
- 只读复核：
  - 备份仍 **2 个**（`memory.db.pre-a-difficulty-1796305043646` 21:37 + 历史 `memory.db.pre-batchB-1796302724881` 20:58）；无新增。
  - diag 最新 migrate 行仍为 12:58/13:37 历史三条；`[migrate/a-difficulty-nullable]`=1、`[migrate/b-noise-dryrun]`=1，**重启后无新增 migrate/**\*（15:2x 的 diag 增长为画像缓存/LLM 等行，非迁移）。
  - 真机库逐项不变：589 行；difficulty 列 `notnull=0/dflt=NULL`、全 NULL（=5 为 0）；active 5 / archived 102 / tombstone 482；noise=7；FTS 589 行、中文 MATCH=116；索引齐全；无 `memories_new`；integrity=ok；`migrated_a_difficulty=true`、`migrated_b_noise=true`。

## 五、bug #190 验证结论

- **验证通过（build#38 / v0.14.66）**：旧实现对 undefined item 的真实 React 渲染崩溃（TypeError reading 'last_review_at'，与用户白屏根因一致）；新实现 `detailMemory` 兜底 + 缺失降级 + 交互/错误路径均不崩，正常路径与真机数据形状不回归。保持开发者 `resolved/fixed(38)`，本测试员**不 close**；验证结论已追加到 bug #190 steps 与 testtask#14 desc。
- **已知 P3（按任务不作 fail，下批）**：①生产 bundle 保留测试钩子（`__setTestState` 导出，仅测试使用）；②`editText` 未显式清理；③render-xss 覆盖缺口（部分分支）；④`doMutate` 瞬时「未找到」提示。

## 六、需用户目视 / 真机会话（不冒充）

1. **用户重试「其他重要认知 → 详情」**：真机打开「认知」Tab，点其他重要认知项的「详情」，应正常显示抽屉（不再整页白屏）——数据层/渲染层已证，浏览器视觉需用户确认。
2. 画像分组/手改/忽略恢复/弱槽确定/难度「未评估」/7 口径筛选视觉。
3. **AC52 约定抽取真实 LLM**：case_188 仍 blocked（需真机会话，≥10~15s 异步）。
4. 真机库 active 5（用户试用）与既有 override（formatter=Biome）应正常展示；用户可继续验证 #189 手改→确认与 #190 详情两条路径。

## 七、纪律声明

- 未修改产品代码/测试源码（A/B 仅用 esbuild 临时构建，临时目录已清理）；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 主库零写入（只读快照/查询）；构造库均在 `/tmp/t14/`（`[TEST]`/独立目录）；未在测试机执行重启（容器重启为开发者动作）。
- testtask#14 状态保持 `doing`，desc 追加本轮复测记录；正式测试报告/终态由用户执行。
