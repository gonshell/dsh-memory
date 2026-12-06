---
doc: REPORT-v0.16.7-testtask24-2026-12-06
zentao: testtask#24 / build#48 / bug #210（单一数据流 10 条 AC）/ bug #211（ignore 回归；复测：验证通过，待用户 close）/ story #38
version: v0.16.7（TAG v0.16.7 = commit 12d6d9d；artifact sha256 0800700a73155036…）
status: executed（#210 10 条 AC + #211 ignore + 契约/回归/真机数据 pass；0 fail；真实浏览器 UI 列用户目视）
updated: 2026-12-07
owner: AI-测试员
---

# testtask#24 执行报告 — v0.16.7（build#48，#210 单一数据流 / #211 ignore）[AI-测试员]

> 批次：**#210 单一数据流**（描述段输入=画像项列表（含手改）、digest 含画像项指纹、手改必须逐条进描述且措辞确定、UI 单一列表、无 [恢复]）；**#211 ignore 回归**（忽略项不进入可见列表/描述/注入/LLM prompt，digest 用过滤后 items，restore 恢复）。审查 `REVIEW-2026-12-06-v0.16.7` approved（无 P0/P1/P2；#211 批内修复；P3 不阻断）。测试数据隔离；主库零写入（只读快照/查询）。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `12d6d9d`（docs: v0.16.7 复审通过 + 冻结 build#48），`git tag --points-at HEAD` = `v0.16.7`，工作树干净 |
| 变更面 | `profile-llm.ts`（USER_DESC_SYSTEM 全文、buildUserItemsInput、items digest、PROMPT_VERSION 4、手改校验/weak 注记）、`rpc.ts`（userDescSource 改 items、getProfile/generate 输入 items、ignored 过滤）、`profile-injection.ts`（注入 items/ignored/模板选择）、`profile.ts`（renderItemsParagraph）、`client.tsx`（单一列表/[手改]/计数）、test/profile-overrides、smoke；`src/store.ts` **无 diff**（DB schema 不变） |
| 复审 | `REVIEW-2026-12-06-v0.16.7` **approved**（无 P0/P1/P2；#211 已批内修复；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.7.tgz`，sha256 `0800700a7315503622b1a6cc8dfd7d645d343cfcbee3ba77f270f298b05d99c7`；13 文件；`version=0.16.7`；artifact 内 `dist/index.mjs` sha256 `b261a50e…`、`dist/client.js` `2f508f92…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc（主/client）**exit=0**；`DSH_HOME=/tmp/t24/local-diag DSH_MEMORY_DB=/tmp/t24/local-smoke/memory.db npm run test:all` → **exit=0**（smoke/render-xss/迁移 5 项/profile-injection/profile-scope-ignore/rule-proposals/profile-recalc/**profile-overrides**、noise-gate 5/5、profile-aggregate 全 PASS）；preflight → **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.7**；安装 `dist/index.mjs` sha256 `b261a50e…`（=artifact）/`client.js` `2f508f92…`；`cordis.patch.yml` 注入行=**3**；`llmTimeoutMs=60000`；DSH web 3079→401；`apply/enter {"version":"0.16.7"}` 15:23:11 |
| 测试机 DB | 611 行 / active **27** / archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611 行/中文 MATCH=116；备份仍 **2 个**（无新增）；migrate 计数 1/1/1 无新增 |
| 测试机数据 | items cache user **8 项（raw）** + project `/app` **5 项**；真实 override **4 条**（`other|技术选型`、`other|工程约定`、`lang|沟通语言`、`formatter|`）；ignored `formatter|`；**desc cache(user) 仍为旧文本**（`团队沟通使用中文；依赖管理可能用 pnpm；测试倾向用 Vitest；倾向不使用 npm。`，digest `5ea98370…`，缺手改/含可能倾向）——正好验证旧缓存失效 |
| 快照 | `VACUUM INTO` 一致快照 `a1455af8…`（只读副本，主库零写入、未重启） |

## 二、聚焦结果（独立探针 `probe-210c.mjs` 49/49 PASS）

### 2.1 #210 单一数据流 10 条 AC — ✅ 全 pass

| AC | 实测证据 |
|---|---|
| **1 画像项数≥6** | fake LLM 8 项 → 合并/上限后 `getProfileItems` 可见 8 项 |
| **2 描述段含全部手改 value** | 3 条长手改（技术选型/工程约定/沟通语言）逐条出现在最终描述段；输入=「【用户画像项】- topic：value（证据N条，用户手改/高可信/待确认）」；prompt 实测含用户手改/高可信/待确认标记；**短手改+低模板相似**场景 source=llm 并写缓存（见 §2.3 P3-3 长手改例外） |
| **3 手改措辞确定** | 描述段不含「可能/倾向/也许」；validator 强制全部 manual value 逐字出现且整段禁 可能/倾向；不合规 → 回退 items 模板仍含手改值 |
| **4 digest 随画像项变化并重算** | `PROFILE_DESC_PROMPT_VERSION=4`；手改值变化 → `buildUserProfileText` digest 变化；非 force 下 digest 变化实际重新调 LLM（descCalls 增加）且新值进描述；新缓存 digest=新 items 指纹 |
| **5 无「已手动调整」分区/单一列表** | UI 静态：无「已手动调整」、无 deleteOverride/[恢复]；单一 `all` 列表每项原位 `[手改]`/`[高可信]`/`[待确认]` + 证据 + 修改；weak 才有忽略；顶部「共 N 项 · M 项手改」；无 pill 标签行重复 |
| **6 >8 手改不被截断** | `rankAndCapProfileItems` 10 LLM+2 manual → 8（2 manual+6 LLM）；实际 getProfileItems 10 LLM+3 manual → 8（3+5） |
| **7 LLM 重归纳不覆盖手改** | items cache 只存 LLM raw（无 manual/无手改值）；force 重归纳后 技术选型/工程约定 手改值不变 |
| **8 无 [恢复]** | UI 无 override 恢复入口/无 deleteOverride（保留「已忽略项恢复」入口）；点 [修改] 可再编辑 |
| **9 topic 无空** | cache 项与合并项 topic 均非空；真机 user 8/project 5 topic 全非空 |
| **10 高可信不重复** | 单一列表每项唯一；无旧 slotlist/pill 标签行；high-confidence 只在列表中出现一次 |

### 2.2 #211 ignore 回归 — ✅ 全 pass

- **单项 ignore**（lang|语言偏好）：`getProfileItems` 可见列表隐藏；`getProfile.paragraph`/`buildUserProfileText` 不含被忽略值「中文」；描述 LLM prompt 不含该话题/值；desc digest 变化；**restore 后**列表/描述/注入恢复包含。
- **整组 ignore**（test_fw|）：列表/描述/注入排除该组值（Vitest）。
- **memoryId ignore**：items cache 失效；重算 prompt 排除该记忆 id 与文本（唯一标记 `UNIQUE_TOKEN_9f3`）；restore 后可重建。
- **真机**：ignored formatter| → 描述/注入不含 Prettier/Biome；items 可见 7（8 raw - ignored formatter），符合「忽略项不参与画像/注入」。

### 2.3 真机快照与 P3 边界（不作 fail）

- 旧 user desc 缓存（含「可能/倾向」、缺手改）因 **promptVersion 4 + items 指纹**失效；无 LLM 时 `getProfile.paragraph` == `buildUserProfileText`（renderItemsParagraph）且**含手改值**（`主库用PostgreSQL…；API用RESTful…；团队沟通用中文`），无 可能/倾向；items 可见 7、manual 3；items cache raw（8、无 manual）；project 不受 user override 污染。
- **P3-3 模板相似误判（实测）**：当 3 条长手改 value 同时存在时，合法 LLM 描述与 items 模板 bigram 相似度 >0.8 → `isTemplateLikeProfileText` 判复述 → 回退 template（最终描述仍含全部手改值且措辞确定；短手改场景 source=llm 正常）。属审查 P3-3（下批调阈值/模板策略），按任务不作 fail。
- **#203 口径覆盖（测试注明）**：v0.16.7 按用户最新 DSH-18 允许 weak 句末「（待确认）」，旧 #203 禁注记规则被覆盖；`validateProfileParagraph` 已移除「含待确认/待确定即无效」拦截——因此**项目描述**旧含「待确定」缓存不再被校验拦截（合成项目缓存实测复用，项目 prompt 本身无注记要求）。#203 探针 35/41 的 6 项差异均属该口径覆盖，非本批回归；建议产品确认项目侧是否保留禁注记（P3 观察）。

### 2.4 契约 / 回归 — ✅ pass

| 项 | 实测 |
|---|---|
| 契约 | endpoints/descriptors/`GATEWAY_METHODS`=**44**；`getProfileItems` item.source strict；旧 v0.16.6 schema 可解析新结果 |
| DB schema | 真机快照 `main166` vs `main167` **`sqlite_master` 完全一致**（`src/store.ts` 无 diff） |
| 回归 | `npm test`/`test:all`（隔离）exit 0（profile-overrides 重写 PASS）；#204 recalc / #205 items / #208 refresh / T101 v4 通过；AC1~AC11 探针 **61/62**（差异=预期 prompt 版本 3→4）；AC39 探针 **59/61**（2 项=预期 endpoints 42→44）；#203 探针 **35/41**（6 项=预期 #203 旧口径覆盖，见 §2.3） |
| 迁移幂等 | 升级 0.16.7 重启后备份仍 2 个、migrate 计数 1/1/1 无新增；611 行/active27/difficulty NULL/noise7/FTS611 不变 |

## 三、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #210 / #211 验证通过（build#48 / v0.16.7）**：均在 bug steps 追加 `[AI-测试员]` 验证结论，保持 `resolved/fixed(48)`，**未 close**（终态由用户）。
- **已知 P3（按任务不作 fail）**：no-LLM fallback 下 custom topic ignore 边界（#196 语义）；无手改/ignored 时 desc 兜底仍用 6 槽位模板；**模板相似误判（P3-3，实测长手改场景回退 template）**；>120 字手改值空；DSH-18 UI 表文字歧义；counts 口径；ignored 过滤在 rank 后；getProfile 同步 items 未 rank；旧 cache 迁移；另观察：**#203 口径覆盖导致项目描述旧注记缓存不再被拦截**（建议产品确认）。

## 四、需用户真机 / 目视

1. **真实浏览器认知 Tab**：单一列表展示全部画像项（每项 `[手改]`/`[高可信]`/`[待确认]` + 证据 + 修改，weak 有忽略；顶部「共 N 项 · M 项手改」）；描述段含手改项；无「已手动调整」/无 [恢复]；刷新后 digest 重算——数据层/静态已证，真实渲染/点击需用户目视。
2. **真实 LLM 描述**：真机旧 desc 缓存已失效，下次生成将用 items 输入重算；**若存在多条长手改值，可能命中模板相似回退（P3-3）**，回退文本仍含手改且措辞确定，请用户目视确认可接受性。
3. **#203 口径**：weak「（待确认）」按用户最新 DSH-18 允许；项目描述注记拦截已被一并移除，请产品确认项目侧口径。
4. 真机 items cache user 8（raw）+ project `/app` 5；ignored formatter；4 条 override 并入画像。

## 五、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 测试数据隔离：全部探针/独立库在 `/tmp/t24/`（`[TEST]`）；未改 `/app` 真实 AGENTS.md；主库零写入（只读快照/查询）；未在测试机执行重启。
- testtask#24 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
