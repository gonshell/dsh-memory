---
doc: REPORT-v0.16.16-testtask33-2026-12-27
zentao: testtask#33 / build#57 / bug #222（P1）；bug #223（P2，已修复复验）/ story #38
version: v0.16.16（TAG v0.16.16 = commit a03ab08；artifact sha256 a778c0337ba49027…）
status: executed（0.2.2-rc.1 实装回归 + 真实 app-boot/真实 semver 兼容矩阵 + 回归/契约 pass；0 fail；0.3/0.4 实装列环境 P3）
updated: 2026-12-27
owner: AI-测试员
---

# testtask#33 执行报告 — v0.16.16（build#57，#222/#223 新版 dsh 安装兼容）[AI-测试员]

> 批次：#222 新版 dsh 安装兼容（`engines.dsh` 放宽/peers 放宽/cordis≥4.1.0）+ #223 peers 标准 semver 覆盖预发布 + engines 上界排除 0.5.0 预发布。**仅 package.json/测试/文档变更，运行时 JS 未改**。审查 `REVIEW-2026-12-27-v0.16.16` 二轮 approved。**仅测试机 dsh-harness-test（0.2.2-rc.1），proxy 未操作**；本轮只做这一次聚焦测试。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `a03ab08`（docs: v0.16.16 复审通过 + 冻结 build#57），`git tag --points-at HEAD` = `v0.16.16`，工作树干净 |
| 变更面（vs v0.16.15） | `package.json`（engines.dsh + peers 范围）、`test/compat-222.mjs`（新）、README/TECH-222/CHANGELOG/BUILDS/REPORT；**`src/`、`dist/` 无 diff（运行时 JS 未改）** |
| 产物 | `artifacts/dsh-memory-0.16.16.tgz`，sha256 `a778c0337ba49027b94aee232eea0bf1c4b66b17fc99686db47921b882ff6cc7`；`version=0.16.16`；artifact 内 `dist/index.mjs` `d78a04b9…`、`dist/client.js` `4e4a7ae9…`（= v0.16.15） |
| 自检（本机） | 双 tsc **exit=0**；`npm run test:all`（隔离）**exit=0**（含 **compat-222 PASS**、perf-220、batch-217-104、smoke、profile-*、llm-route、workspace-list、extract-216、T76 全过）；preflight **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh **0.2.2-rc.1**；v0.16.16 已通过 `dsh plugin remove/add` 重装成功：profile deps `dsh-memory: file:/tmp/dsh-memory-0.16.16.tgz`、`profile.bundles` 含 dsh-memory；node_modules/dsh-memory/package.json sha256 `4dc6efe0…` = artifact 内 package.json；dist `d78a04b9…`/`4e4a7ae9…` = artifact；`apply/enter 0.16.16` 16:51:03；`web 3079=401` |
| 测试机 diag（安装后） | 0 条 `error`/`fail`/`FAILED`/contract/module 错误；`apply/config` 完整（llmTimeoutMs=60000、user/project 256、context 120、route workbuddy/hy4flash-free）；`llm/probe` providerRegistered true；`remote/registry-check` localGet:true/localListCount 190 |
| 测试机 patch/DB | patch 保留 dsh-memory 3 行（652 行、insert 条目、llmTimeoutMs=60000、sha `49b327d2…`）；memories **611**/active **27**、`session_context` 0 行、view 缓存 1 行；备份 2 个、migrate 1/1/1；快照 `/tmp/t33/main1617.db`（sha `dbcf5219…`）；DB schema 与 v0.16.15 **完全一致** |

## 二、隔离探针 `probe-compat.mjs` 53/53 PASS（真实 app-boot + 真实 semver）

### 真实 `dsh-app-boot` `evaluatePluginCompatibility`（0.2.2-rc.1 安装包；engines.dsh 决定）
| runtime | 结果 |
|---|---|
| 0.2.2-rc.1 | **COMPATIBLE**（undefined） |
| 0.3.0-rc.5 | **COMPATIBLE** |
| 0.4.0-alpha.2 | **COMPATIBLE** |
| 0.2.2-rc.0 / 0.5.0-rc.1 / 0.5.0 / 0.5.0-alpha.1 | **INCOMPATIBLE**（`requirements={engines.dsh}`） |
- 无 engines.dsh 的仅 dsh-* peers 路径：0.2.2-rc.1/0.3.0-rc.5/0.4.0-alpha.2 兼容；0.5.0-rc.1/0.5.0/0.2.2-rc.0 不兼容（列 5 个 dsh-* peer）；engines.dsh 优先于 peers；exemption 精确版本标记 `exempted=true`。

### 真实 semver 7.8.6 标准口径（peers/cordis）
- dsh-* 新 OR 范围：0.2.2-rc.1 / **0.3.0-rc.5** / **0.4.0-alpha.2** / 0.3.0 / 0.4.0 / 0.4.9 → **true**；0.2.2-rc.0 / 0.5.0-rc.1 / 0.5.0 → **false**。
- **对照**：旧范围 `>=0.2.2-rc.1 <0.5.0-0` 对 0.3.0-rc.5/0.4.0-alpha.2 为 **false**，新 OR 为 **true**（#223 核心修复）。
- cordis 新 OR：4.1.0 / 4.2.1 / **4.2.2-alpha.4** / 4.2.2 / 4.9.9 → **true**；4.0.0 / 5.0.0 / 5.0.0-rc.1 / 4.2.3-alpha.4 → **false**；旧范围对 4.2.2-alpha.4 false、新 OR true。
- engines.dsh（includePrerelease）：0.2.2-rc.1/0.3.0-rc.5/0.4.0-alpha.2 true；0.5.0-rc.1/0.5.0/0.2.2-rc.0/0.5.0-alpha.1 false（与真实 evaluator 一致）。

### 清单 / 静态 / 运行时回归
- version 0.16.16；artifact package.json ≡ 仓库 package.json；engines.node `>=24.9.0`；engines.dsh `>=0.2.2-rc.1 <0.5.0-0`。
- 5 个 dsh-* peers（llm/session/system-prompt/tools/typert-protocol）均为 `>=0.2.2-rc.1 <0.5.0-0 || >=0.3.0-rc.5 <0.5.0-0 || >=0.4.0-alpha.2 <0.5.0-0`；无 `@deepseek-ai/dsh` peer；cordis `>=4.1.0 <5.0.0-0 || >=4.2.2-alpha.4 <5.0.0-0`；zod `4.6.6`；schemastery `^3.19.0`。
- 保留：`dsh.bundle.patch=./cordis.patch.yml`、`dsh.client.platform=web`/`inject=[connection]`、exports `.`/`./client`/`./typert`、`@deepseek-ai/dsh-system-prompt` peer。
- 源码全部 `src/*.ts|tsx` 无 `ctx.root`；运行时 dist JS 与 v0.16.15 完全一致、artifact = 仓库 dist。
- 运行时回归（0.16.16 dist + 真机快照 main1617）：`getProfile` workspaces=1（`/root/workspace`）/projects=0；`getProfileItems` 含 ignored 且 strict 解析；endpoints 46；二次 getProfile 命中；memories 611/active27 不变。

## 三、回归 / 契约 / 迁移

| 项 | 实测 |
|---|---|
| 套件 | `npm test`/`test:all`（隔离）exit 0：**compat-222 PASS**、perf-220、batch-217-104、smoke、profile-*、llm-route、workspace-list、extract-216、T76 全过 |
| 旧探针（预期差异） | perf-220 探针 **32/32**；#215 **32/34**、#216 **52/54**、三写入 **15/17**（均 2 项=旧断言 endpoints 44/prompt v4）；#212 **24/36**（预期 T102 格式/256/旧契约）；bundle **18/21**（diag via 改名 + prompt v4 + 旧静态切片因 init effect 上移失效，**已人工核对 #214 仍成立**：loadLlm→confirmSlot 无 actionError、`setLlmError(null)`、role=alert）；AC1~AC11 **49/62**、AC39 **58/61**、#203 **23/41**（预期旧断言） |
| 契约/DB | endpoints=46；strict 不变；DB schema `main1615` vs `main1617` **完全一致**（本批无 DB 变更）；memories 611/active27 不变 |
| 迁移幂等 | 真机备份 2 个、migrate 计数 1/1/1 无变化；本批仅只读快照，未改 patch/DB |

## 四、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #222 / #223 验证/复验通过（build#57 / v0.16.16）**：均已在 bug steps 追加 `[AI-测试员]` 结论，保持 `resolved/fixed(57)`，**未 close**。
- **已知 P3（按任务不作 fail）**：本机/测试机仅有 0.2.2-rc.1，无 0.3.0-rc.5 / 0.4.0-alpha.2 实装 + 面板/diag + 真实 `pnpm peers check`（以真实 app-boot 兼容函数 + 真实 semver 标准口径替代，审查已接受）；cordis 4.2 无运行时实测；未来预发布（0.4.1-alpha、cordis 4.2.3-alpha 等）不在显式 OR；zod 4.6.6 精确钉；`@deepseek-ai/dsh-system-prompt` peer 保留；artifact 与独立 repack 的 `d.mts` 顺序/import 路径差异（JS/runtime 一致）；既有 P3 不变。

## 五、需用户真机 / 目视

1. **0.3.0-rc.5 / 0.4.0-alpha.2 环境**：请用户在 0.3.0 / 0.4.0 环境执行 `dsh plugin remove/add` 实装 + 面板 + diag + 真实 `pnpm peers check` 确认（本机/测试机无 0.3/0.4 包与网络，环境限制 P3；已由真实 app-boot 兼容函数 + 真实 semver 7.8.6 矩阵覆盖）。
2. **0.2.2-rc.1 测试机**：v0.16.16 已重装成功（apply/enter、web 401、diag 0 错误、patch/bundles 保留）；真实浏览器认知 Tab 画像/上下文接口回归由用户目视确认（接口/快照回归已通过）。
3. **proxy**：未操作，待用户指示部署后验证。
4. 已知 P3 不作 fail。

## 六、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 仅操作测试机 dsh-harness-test 的只读快照/查询，未改 patch/DB/`/app` AGENTS.md；proxy 未触碰。
- 测试数据隔离：全部探针/独立库在 `/tmp/t33/`（`[TEST]`）；正式测试报告/终态由用户执行。
- testtask#33 状态保持 `doing`，desc 追加本轮执行记录。
