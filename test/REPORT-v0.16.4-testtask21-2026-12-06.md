---
doc: REPORT-v0.16.4-testtask21-2026-12-06
zentao: testtask#21 / build#45 / bug #204（真机刷新超时根因；复测：验证通过，待用户 close）/ story #38
version: v0.16.4（TAG v0.16.4 = commit 28128bf；artifact sha256 bc877ad1f68722d3…）
status: executed（超时 helper/请求信号 + v0.16.3 失败语义回归 + 契约/迁移 + 真机刷新证据 pass；0 fail；真实 UI/LLM 已由用户确认一次，可再目视）
updated: 2026-12-06
owner: AI-测试员
---

# testtask#21 执行报告 — v0.16.4（build#45，画像项 LLM 超时修复）[AI-测试员]

> 批次：真机 dsh-harness-test 刷新失败根因——画像项 LLM 超时原硬编码 **6s**，改为 **`max(6s, 配置 llmTimeoutMs)`**；测试机已配置 `llmTimeoutMs=60000`，用户 14:05 真实点击刷新成功（user 8 项、project `/app` 5 项、recalc `{targets:2,count:12,failed:0}`）。审查 `REVIEW-2026-12-06-v0.16.4` approved（无 P0/P1/P2，P3 不阻断）。测试数据隔离；主库零写入（只读快照/查询）。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `28128bf`（docs: v0.16.4 复审通过 + 真机刷新确认 + 冻结 build#45），`git tag --points-at HEAD` = `v0.16.4`，工作树干净 |
| 变更面 | `profile-items.ts`（新增 `profileItemsTimeoutMs`）、`rpc.ts`（items 超时改用配置值）、`index.ts`（导出 helper）、`test/profile-recalc.mjs`（5000→6000/20000→20000 断言）、CHANGELOG/BUILDS/package.json；**`src/store.ts`/`http.ts`/client/契约逻辑无 diff**（DB schema 无变化） |
| 复审 | `REVIEW-2026-12-06-v0.16.4` **approved**（无 P0/P1/P2；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.4.tgz`，sha256 `bc877ad1f68722d3e9a3132aa59331c984e951006ee439ae4108e90884fb1cab`；13 文件；`version=0.16.4`；artifact 内 `dist/index.mjs` sha256 `731aa0be…`、`dist/client.js` `41b10b4a…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc（主/client）**exit=0**；`DSH_HOME=/tmp/t21/local-diag DSH_MEMORY_DB=/tmp/t21/local-smoke/memory.db npm run test:all` → **exit=0**（smoke/render-xss/迁移 5 项/profile-injection/profile-scope-ignore/rule-proposals/**profile-recalc**、noise-gate 5/5、profile-aggregate 全 PASS）；preflight → **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.4**；安装 `dist/index.mjs` sha256 `731aa0be…`（=artifact）/`client.js` `41b10b4a…`；`cordis.patch.yml` 注入行=**3**；**`llmTimeoutMs: 60000`**（cordis.patch.yml:545）；DSH web 3079→401；`apply/enter {"version":"0.16.4"}` 14:04:49 |
| 测试机 DB | 611 行 / active **27** / archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611 行/中文 MATCH=116；备份仍 **2 个**（无新增）；migrate 计数 1/1/1 无新增 |
| 测试机 items cache | **user 8 项（1256 bytes）+ project `/app` 5 项（747 bytes）**——与 desc 真机证据一致（14:05 用户点击后写入） |
| 快照 | `VACUUM INTO` 一致快照 `99aa4047…`（只读副本，主库零写入、未重启） |

## 二、聚焦结果（独立探针 `probe-164.mjs` 29/29 PASS）

### 2.1 超时解析 helper — ✅ pass

`profileItemsTimeoutMs(configured) = max(6000, configured)`（非法/非正回退 6s）：

| 输入 | 输出 |
|---|---|
| `undefined` / `0` / `5000` / `5999` / `-5` / `NaN` | **6000** |
| `6000` | 6000 |
| `6001` | 6001 |
| `20000` | **20000** |
| `60000` | **60000** |

### 2.2 items 请求信号实际使用配置值（monkey patch `AbortSignal.timeout`） — ✅ pass

| llmOptions.timeoutMs | 捕获的 items `AbortSignal.timeout` |
|---|---|
| 60000 | **60000ms** |
| 20000 | **20000ms** |
| 5000 | **6000ms**（保底） |
| 0 | **6000ms**（保底） |

捕获信号为真实 `AbortSignal`，fake LLM 合法空数组请求正常完成；代码核对 `src/rpc.ts` items 路径仅 `AbortSignal.timeout(profileItemsTimeoutMs(llmOpts.timeoutMs))` 一处（无其它 6s 硬编码）。

### 2.3 v0.16.3 失败语义不回归 — ✅ pass

- 全非法 items（编造 evidence）→ `recalc ok=false`、message「1 个目标未更新（LLM 异常/输出非法/超时）」、**旧缓存 items_json 不变**、force 返回旧项 source=cache；
- 合法空数组 → `ok=true/count=0`、写空缓存 `[]`；
- 非法 JSON → `ok=false` + 同上 message、旧缓存不变；
- LLM 关闭 → 「LLM 未启用（设置页开启后重试）」；无路由 → 「未配置可用模型」；
- 部分失败（user 成功/project 全非法）→ `ok=false/failed=1/count=1/targets=2`；
- 客户端失败 toast 带原因、成功「已重算（N 项）」、计算中「计算中…」disabled 保留；diag `profile-items/recalc` 含 message。

### 2.4 回归 — ✅ pass

| 项 | 实测 |
|---|---|
| #204 | force recalc 成功并写缓存、diag recalc 存在（v0.16.3 语义保持） |
| #205 | 项目 items source=llm + project cache 写入；workspaces 含记忆项目 + currentWorkspace |
| #207 | `generateProfileParagraph(force)` 后 `getProfile.paragraph == buildUserProfileText == 注入 user` |
| #208 | `refreshProfile` 含 `await loadItems()` + `loadProjectItems`（静态） |
| T101 | `PROFILE_ITEMS_PROMPT_VERSION=4` |
| 契约 | endpoints/descriptors/`GATEWAY_METHODS`=**43**；recalcProfile result `message` 可选（strict parse 含/不含均通过） |
| DB schema | 真机快照 `main163` vs `main164` **`sqlite_master` 完全一致**（无 schema 变化） |
| 迁移幂等 | 升级 0.16.4 重启后备份仍 2 个、migrate 计数 1/1/1 无新增；611 行/active27/difficulty NULL/noise7/FTS611 不变 |
| 既有链路 | `npm test`/`test:all`（隔离）全绿；AC1~AC11 探针 **61/62**（唯一差异=预期 prompt 版本 3→4）；规则 AC39 探针 **59/61**（2 项=预期 endpoints 42→43）；#203 探针 **41/41** |

### 2.5 真机刷新证据（dsh-harness-test，用户点击；diag 实测） — ✅ pass

| 时间/版本 | 证据 |
|---|---|
| 13:29（0.16.3，llmTimeoutMs=20000） | user/project 均 6s abort：`profile-items/error llm finish aborted`；recalc `{targets:2,failed:2}` |
| 14:03（0.16.4，20000） | project 12s 成功 `profile-items/llm project count:5`；user abort；recalc `{targets:2,count:5,failed:1}` |
| 14:04（0.16.4，20000，另一次） | both `llm finish error`；recalc failed=2 |
| **14:05:37 / 14:05:52（0.16.4，60000）** | **user count:8、project count:5**；**recalc `{targets:2,count:12,failed:0}`（无 message）** |
| 快照/缓存 | `profile_items_cache` user **8 项/1256 bytes**、project `/app` **5 项/747 bytes**；普通读取命中缓存（user 可见 7 项=formatter 被 ignored 过滤，#198；project 5 项）；全非法 LLM 对真实快照 recalc → ok=false「2 个目标未更新…」且旧 8/5 缓存**未被清空** |

> 注：recalc `count=12` = 可见项 user 7 + project 5；cache 原始 user 8（含被 ignored 的 formatter）——与 #198「缓存原始项、读取时过滤」一致，属已知 P3 count 语义，不判 fail。

## 三、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #204 复测验证通过（build#45 / v0.16.4）**：已在 bug steps 追加 `[AI-测试员]` 验证结论（真机超时根因已修，保持 `resolved/fixed(43)` 由开发者/用户更新终态，**未 close**）。
- **已知 P3（按任务不作 fail）**：recalc 多项目串行各最长 `llmTimeoutMs`（可能 2×60s）；`llmTimeoutMs` 原注释只写描述段（现也用于 items，文档待补）；描述/规则 LLM 各自 timeout 未改；helper 对 <6s 保底 6s；真实 UI/LLM 已由用户确认一次，可再目视；#181-6 等既有 P3 不变。

## 四、需用户真机 / 目视

1. **真实浏览器 proxy 刷新**：用户 14:05 已确认一次成功（user 8/project 5/recalc 12 项、无报错）；建议升级 proxy 后**同样设置 `llmTimeoutMs=60000`** 再目视确认 toast/计算中/列表更新。
2. **真实 LLM**：慢模型/多记忆场景下 60s 超时表现；本环境为 fake LLM + 真实 DB 快照验证，真机 diag 已证 14:05 成功。
3. 真机 items_cache 现状：user 8（可见 7，formatter ignored）+ project `/app` 5；真机仅 `/app` 一个有记忆项目。

## 五、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 测试数据隔离：全部探针/独立库在 `/tmp/t21/`（`[TEST]`）；未改 `/app` 真实 AGENTS.md；主库零写入（只读快照/查询）；未在测试机执行重启。
- testtask#21 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
