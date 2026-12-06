---
doc: REPORT-v0.16.3-testtask20-2026-12-06
zentao: testtask#20 / build#44 / bug #209（复测：验证通过，待用户 close）/ bug #204（关联复验）/ story #38
version: v0.16.3（TAG v0.16.3 = commit c7d702a；artifact sha256 b4c6e66dc9e237b3…）
status: executed（#209 聚焦回归 + #204/#205/#207/#208/T101/契约/迁移 pass；0 fail；真实浏览器/真实 LLM 列用户真机）
updated: 2026-12-06
owner: AI-测试员
---

# testtask#20 执行报告 — v0.16.3（build#44，#209 刷新失败误报修复）[AI-测试员]

> 批次：真机反馈「点刷新出现重算失败」的语义修复（#204 关联、#209 根因）：LLM 返回**合法空数组**应成功；**原始 items 非空但全部校验失败**应失败并保留旧缓存，不得当合法空数组清空旧画像项；LLM 不可用/无模型/非法输出给出明确失败原因；客户端 toast 拼接原因。审查 `REVIEW-2026-12-06-v0.16.3` approved（2 轮，无 P0/P1；P3 记录不阻断）。测试数据全部隔离（`/tmp` 独立库），未改 `/app` 真实 AGENTS.md、未写主库。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `c7d702a`（docs: v0.16.3 复审通过 + 冻结 build#44），`git tag --points-at HEAD` = `v0.16.3`，工作树干净 |
| 变更面 | `src/rpc.ts`（llmAnswered、rawItems 区分、recalc 预检/失败 message/diag）、`src/client.tsx`（失败 toast 带原因）、`src/typert-spec.ts`（recalcProfile result optional message）、`test/profile-recalc.mjs`（补空数组/非法输出/LLM 关闭/toast 原因）；`src/store.ts`/`src/http.ts` **无 diff**（DB schema 无变化） |
| 复审 | `REVIEW-2026-12-06-v0.16.3` **approved**（2 轮；#209 P2 已批内修复；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.3.tgz`，sha256 `b4c6e66dc9e237b3d275052dbac413242e8aff90ce72af769d0028f079d233ee`；13 文件；`version=0.16.3`；artifact 内 `dist/index.mjs` sha256 `c9abe87c…`、`dist/client.js` `41b10b4a…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc（主/client）**exit=0**；`DSH_HOME=/tmp/t20/local-diag DSH_MEMORY_DB=/tmp/t20/local-smoke/memory.db npm run test:all` → **exit=0**（smoke/render-xss/迁移 5 项/profile-injection/profile-scope-ignore/rule-proposals/**profile-recalc**、noise-gate 5/5、profile-aggregate 全 PASS）；preflight → **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.3**；安装 `dist/index.mjs` sha256 `c9abe87c…`（=artifact）/`client.js` `41b10b4a…`；`cordis.patch.yml` 注入行=**3**；DSH web 3079→401；`apply/enter {"version":"0.16.3"}` 13:27:35 |
| 测试机 DB | 611 行 / active **27** / archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611 行/中文 MATCH=116；备份仍 **2 个**（无新增）；migrate 计数 1/1/1 无新增 |
| 测试机 items cache | `profile_items_cache` 现有 user（4 项）+ **project `/app`（1 项，evidence 419/480/531/533/535）**——真机 #205 项目画像项缓存已写入（用户在认知 Tab 触发过）；真机仅 `/app` 一个有记忆项目 |
| 快照 | `VACUUM INTO` 一致快照 `317efa5c…`（只读副本，主库零写入、未重启） |

## 二、聚焦结果（独立探针 `probe-209.mjs` 31/31 PASS）

### 2.1 #209 全非法 items：失败 + 保留旧缓存（核心） — ✅ pass

- 先造有效旧缓存（fake LLM 合法 items → source=llm、cache 1 项）→ 换 fake LLM 返回**原始 items 非空但全部校验失败**（编造 evidence `[999999]`）：
  - `recalcProfile()` → **`{ok:false,count:0,targets:1,failed:1,message:"1 个目标未更新（LLM 异常/输出非法/超时）"}`**；
  - 旧 `profile_items_cache` 的 **items_json/digest 完全不变**（未被空数组覆盖）；
  - `getProfileItems({force:true})` 失败返回**旧项**（source=cache、1 项），缓存仍未被覆盖；
  - diag `profile-items/invalid` 含 **`rawItems:1, checkedCount:0`**；diag `profile-items/recalc` 含 message。

### 2.2 合法空数组 = 成功 — ✅ pass

- fake LLM 返回 `{"items":[]}` → `recalcProfile()` **`{ok:true,count:0,targets:1,failed:0}`**（无 message）；`profile_items_cache.items_json="[]"`（写空缓存）；随后普通读取命中空缓存（`source=cache`、items=[]）。

### 2.3 失败原因明确 — ✅ pass

| 场景 | recalc 结果 |
|---|---|
| LLM 未启用（`enabled:false`） | `{ok:false,failed:1,message:"LLM 未启用（设置页开启后重试）"}`；diag recalc 含该原因 |
| enabled 但无 provider/model/默认模型（无路由） | `{ok:false,failed:1,message:"未配置可用模型"}` |
| LLM 输出非法 JSON | `{ok:false,failed:1,message:"1 个目标未更新（LLM 异常/输出非法/超时）"}`；旧缓存不变 |
| 全非法 items | 同上「N 个目标未更新（LLM 异常/输出非法/超时）」 |
| **部分失败**（user 成功 / project 全非法） | `{ok:false,count:1, targets:2, failed:1, message:"1 个目标未更新（LLM 异常/输出非法/超时）"}`（count=成功目标项数） |

- **客户端静态**：失败 toast 读取 `rv.message` 拼为「重算失败，已保留上次结果（原因）」；成功「已重算（N 项）」；按钮「计算中…」/disabled 逻辑保留。
- **真机 DB 快照复现**：对 main163 快照（真实 user 4 项 + project `/app` 1 项缓存）用全非法 fake LLM 执行 recalc → `{ok:false, targets:2, failed:2, message:"2 个目标未更新（LLM 异常/输出非法/超时）"}`；**旧 user/project items 缓存 items_json 均未被清空/覆盖且仍非空**。

### 2.4 回归（本批改动面相关） — ✅ pass

| 项 | 实测 |
|---|---|
| #204 | force recalc 成功 `{ok:true,count≥1,failed:0}`；diag `profile-items/recalc` 存在 |
| #205 | 项目 items source=llm + project cache 写入；`getProfile.workspaces` 含记忆项目且 `currentWorkspace` 字段存在 |
| #207 | `generateProfileParagraph(force)` 后 `getProfile.paragraph == buildUserProfileText == 注入 user` 同文本 |
| #208 | `refreshProfile` 含 `await loadItems()` + `loadProjectItems`（静态） |
| T101 | `PROFILE_ITEMS_PROMPT_VERSION=4` |
| 契约 | endpoints/descriptors/`GATEWAY_METHODS`=**43**；`recalcProfile` result 的 `message` 可选（含/不含均可 strict parse） |
| DB schema | 真机快照 `main162` vs `main163` **`sqlite_master` 完全一致**（无 schema 变化） |
| 迁移幂等 | 升级 0.16.3 重启后备份仍 2 个、migrate 计数 1/1/1 无新增；611 行/active27/difficulty NULL/noise7/FTS611 不变 |
| 既有链路 | `npm test`/`test:all`（隔离）全绿；AC1~AC11 探针 **61/62**（唯一差异=预期 prompt 版本 3→4）；规则 AC39 探针 **59/61**（2 项=预期 endpoints 42→43）；#203 探针 **41/41** |

## 三、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #209 验证通过（build#44 / v0.16.3）**：已在 bug steps 追加 `[AI-测试员]` 验证结论，保持 `resolved/fixed(44)`，**未 close**；**bug #204 追加关联复验说明**（保持 resolved/fixed(43)）。
- **已知 P3（按任务不作 fail）**：非 force 自动路径对空数组/全非法仍回退正则；recalc 成功 count=0 时 toast「已重算（0 项）」；LLM 关闭且无目标时 ok=true；真实浏览器 UI/真实 LLM 需用户目视；#181-6 等既有 P3 不变。

## 四、需用户真机 / 目视

1. **真实浏览器（proxy）刷新**：成功「已重算（N 项）」/失败「重算失败，已保留上次结果（原因）」、按钮「计算中…」disabled—需用户真机确认（测试机无浏览器驱入口）。
2. **真实 LLM**：真机刷新时 LLM 输出合法空数组/全非法/超时等场景的实际表现；本环境为 fake LLM 路径 + 真实 DB 快照验证。
3. 真机 `profile_items_cache` 现状：user 4 项 + project `/app` 1 项（已写入）；真机仅 `/app` 一个有记忆项目（≥2 需多项目数据）。

## 五、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 测试数据隔离：全部探针/独立库在 `/tmp/t20/`（`[TEST]`）；未改 `/app` 真实 AGENTS.md；主库零写入（只读快照/查询）；未在测试机执行重启。
- testtask#20 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
