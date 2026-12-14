---
doc: REPORT-v0.16.9-testtask26-2026-12-14
zentao: testtask#26 / build#50 / bug #213（AI 模型手动指定 6 AC）/ bug #214（局部错误；复测：验证通过，待用户 close）/ story #38
version: v0.16.9（TAG v0.16.9 = commit 4d39224；artifact sha256 97965f1681f851ac…）
status: executed（#213 6 AC + #214 局部错误 + 契约/回归/真机数据 pass；0 fail；真实浏览器 UI 列用户目视）
updated: 2026-12-14
owner: AI-测试员
---

# testtask#26 执行报告 — v0.16.9（build#50，#213 AI 模型手动指定 / #214 局部错误）[AI-测试员]

> 批次：**#213**（默认选第一个有模型 provider、下拉过滤 0 模型 provider、精确报错、服务端校验+error 契约、合法保存 patch+meta 兜底、重启仍 manual、清除回 default、旧误导文案移除）；**#214**（LLM 错误改为 AI 模型单元局部 `llmError`，卡片内 role=alert 折叠也可见；load/choose/radio 不写全局 actionError；成功清空、失败恢复后写局部、persisted:false 局部提示；洞察页不出现/残留）。审查 `REVIEW-2026-12-14-v0.16.9` approved（2 轮复验，无 P0/P1/P2；#214 批内修复；P3 不阻断）。测试数据隔离；主库零写入（只读快照/查询）。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `4d39224`（docs: v0.16.9 复审通过 + 冻结 build#50），`git tag --points-at HEAD` = `v0.16.9`，工作树干净 |
| 变更面 | `client.tsx`（firstUsable/下拉过滤/精确报错/保存失败恢复/旧文案移除；#214 局部 llmError 与生命周期）、`rpc.ts`（setLlmRoute 校验/error/meta 兜底/currentLlm/savedManualRoute/persistManualMeta；patch 无 entry 具体 error）、`typert-spec.ts`（setLlmRoute result 可选 error）、新 `test/llm-route.mjs`；`src/store.ts` **无 diff**（DB schema 不变） |
| 复审 | `REVIEW-2026-12-14-v0.16.9` **approved**（最终复验轮次 2 commit acb453c；#214 已批内修复；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.9.tgz`，sha256 `97965f1681f851ac5cf734abff0264e50a0f78673c328d8195f668e33234abc8`；13 文件；`version=0.16.9`；artifact 内 `dist/index.mjs` `88ad1b5f…`、`dist/client.js` `a179e783…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc（主/client）**exit=0**；`DSH_HOME=/tmp/t26/local-diag DSH_MEMORY_DB=/tmp/t26/local-smoke/memory.db npm run test:all` → **exit=0**（smoke/render-xss/迁移 5 项/profile-injection/profile-scope-ignore/rule-proposals/profile-recalc/profile-overrides/profile-inject-markdown/**llm-route**、noise-gate 5/5、profile-aggregate 全 PASS）；preflight → **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.9**；安装 `dist/index.mjs` sha256 `88ad1b5f…`（=artifact）/`client.js` `a179e783…`；`cordis.patch.yml` 注入行=**3**；`llmTimeoutMs=60000`；DSH web 3079→401；`apply/enter {"version":"0.16.9"}` 14:49:59 |
| 测试机 llm 路由 | `cordis.patch.yml` **line 600/601：llmProvider="workbuddy"、llmModel="hy4flash-free"**（用户已有 manual 路由）；`diag 14:50 llm/probe route={workbuddy,hy4flash-free}`；`meta.llm_manual_route` 当前为空（patch 保存发生在 0.16.9 部署前，未写 meta；0.16.9 下次保存将同时写 meta）；0.16.9 部署后尚无 settings-saved/新 llm/options（真实 UI 交互待用户） |
| 测试机 providers | diag llm/options（14:33，部署前，数据同源）：`deepseek-official models:0 / deepseek-account models:0 / workbuddy models:5`；`source=manual`、`current={workbuddy,hy4flash-free}` |
| 测试机 DB | 611 行 / active **27** / archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611 行/中文 MATCH=116；备份仍 **2 个**（无新增）；migrate 计数 1/1/1 无新增 |
| 快照 | `VACUUM INTO` 一致快照 `5c0c012d…`（只读副本，主库零写入、未重启） |

## 二、聚焦结果（独立探针 `probe-213.mjs` 40/40 PASS）

### 2.1 #213 六条 AC — ✅ 全 pass

| AC | 实测证据 |
|---|---|
| **1 默认第一个有模型 provider** | 服务端 `getLlmOptions` 返回完整 providers（`deepseek-official models:[]`、`deepseek-account 2`、`workbuddy 2`）、`defaultRoute`、`source=default`；客户端 `firstUsable = find(Array.isArray(p.models) && p.models.length > 0)` 跳过 0 模型；真机 providers 同样含 0 模型、当前 manual workbuddy/hy4flash-free |
| **2 下拉无 0 模型 provider** | 客户端 select 仅渲染 `models.length > 0` 的 provider（静态核对）；真机 0 模型 deepseek-official/deepseek-account 不出现 |
| **3 精确报错** | 0 模型 →「所选 provider（deepseek-official）未配置模型，请选择其他 provider」；坏 model →「provider（workbuddy）未提供模型「nope」，请重新选择」；坏 provider →「所选 provider（no-such）不存在，请重新选择」；缺 model/非法 token →「provider/model 不合法或缺少模型」；旧误导文案「宿主未返回可用 provider/model 列表」已移除 |
| **4 失败不落盘** | 以上失败均 `ok=false/persisted=false`、**不写 meta.llm_manual_route、source 仍 default、patch 文件字节不变**；diag `llm/route-invalid` 记录 `provider-has-no-models`/`model-not-found`/`provider-not-found` |
| **5 合法保存/重启/清除** | 无 patch/settings → `ok=true/persisted=false`、meta `{provider,model}` 写入、立即 `source=manual/custom`、新 `MemoryRemote` 实例（模拟重启）仍 manual；**patch 可用** → `persisted=true`、`cordis.patch.yml` 写入 `llmProvider/llmModel`（并写 meta 兜底）、diag `llm/settings-saved via patch-file`；清除 → patch 中 llm 行移除、meta 删除、回 default、新实例仍 default；校验不误拒（DSH 默认模型不在列表、当前 custom 列表缩水后再次保存均可）；patch 无 dsh-memory entry → 具体 error「未找到 dsh-memory 配置段」且不写 meta/不改 source |
| **6 旧文案/洞察** | 静态 grep 无「宿主未返回可用 provider/model 列表」；洞察页只渲染 `s.actionError`，LLM 路径不写 `actionError`（见 §2.2）；真机 patch 600/601 已有 workbuddy/hy4flash-free、diag 路由一致 |

### 2.2 #214 局部错误 — ✅ 全 pass（客户端静态核对）

- `const [llmError, setLlmError]` 局部状态；错误在**认知 Tab AI 模型卡片内** `role="alert"` 渲染，且位于 `!llmOpen` 折叠判断**之前**（折叠也可见）。
- `loadLlm`/`chooseLlm` 代码块**无 `actionError`**；`loadLlm` 成功 `setLlmError(null)`、`chooseLlm` 成功 `setLlmError(null)`（≥2 处）。
- 保存失败：先 `await loadLlm()` 再写局部错误 `保存 AI 模型设置失败：{reason}`（顺序保证错误不被成功后清空）；state 回退上次值。
- `persisted:false` 局部提示含「已保存到本机配置库…DSH 设置页不会同步」；radio 无可用 provider 写局部错误（不再写全局 actionError）。
- 全局洞察 `InsightsView` 无 `llmError`/LLM 错误渲染路径；全局 `actionError` 仍为其他操作共用（P3，LLM 路径已不写）。
- 真实浏览器点击（错误卡片内可见、失败后成功清除、切洞察不残留）列用户目视；测试机 0.16.9 部署后尚无保存/错误交互，已由隔离探针 + 真实 register 路径核对。

### 2.3 契约 / 回归 — ✅ pass

| 项 | 实测 |
|---|---|
| 契约 | endpoints/descriptors/`GATEWAY_METHODS`=**44**；`setLlmRoute` result 可选 error strict（失败含 error/成功无 error 均解析）；**旧 v0.16.8 descriptor 可解析新失败结果**（额外 error 忽略，向后兼容） |
| DB schema | 真机快照 `main168` vs `main169` **`sqlite_master` 完全一致**（`src/store.ts` 无 diff） |
| 回归 | `npm test`/`test:all`（隔离）exit 0（含 `llm-route PASS`、T76 smoke、profile-* 全过）；#212 探针 **36/36**；AC1~AC11 旧探针 **51/62**（11 项=预期 #212 格式/预算 120-240 旧断言）；AC39 **59/61**（2 项=预期 endpoints 44）；#203 **24/41**（预期旧口径覆盖）；T101 v4 |
| 迁移幂等 | 升级 0.16.9 重启后备份仍 2 个、migrate 计数 1/1/1 无新增；611 行/active27/difficulty NULL/noise7/FTS611 不变 |

### 2.4 真机数据 / 观察（P3，不作 fail）

- 真机 `cordis.patch.yml` line 600/601 已有 `llmProvider: "workbuddy"` / `llmModel: "hy4flash-free"`（用户 manual 路由）；`apply/enter 0.16.9` 14:49:59 后 `llm/probe route={workbuddy,hy4flash-free}`；`diag llm/options`（14:33，部署前同源）显示 0 模型 provider 与 `source=manual`。
- `meta.llm_manual_route` 目前为空：部署前 patch 保存未写 meta；0.16.9 下次保存将同时写 meta（isolated 探针已验证 patch+meta 双写与新实例 manual）。
- 0.16.9 部署后尚无 `llm/settings-saved`/新 `llm/options`：真实 UI 交互（默认选中、下拉、保存/错误展示/清除）待用户真机；本批仅部署 dsh-harness-test，proxy 不在测试范围。
- **P3 记录（不判 fail）**：meta 与 DSH settings 不同步（DSH 页清除/修改可能复活 meta；仅兜底路径 DSH 页看不到）；校验 fail-open（listProviders 空/listModels 抛错跳过）；旧 meta 路由不校验存在性；`v.custom` 指向失效 provider 仍优先；`listModels` 串行；全局 `actionError` 仍为其他操作共用；既有 P3。

## 三、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #213 / #214 验证通过（build#50 / v0.16.9）**：均在 bug steps 追加 `[AI-测试员]` 验证结论，保持 `resolved/fixed(50)`，**未 close**（终态由用户）。
- **已知 P3**：见 §2.4（按任务不作 fail）。

## 四、需用户真机 / 目视

1. **真实浏览器认知 Tab → AI 模型**：打开时默认选中第一个有模型 provider（真机应为 workbuddy，而非 0 模型的 deepseek-official/deepseek-account）；下拉无 0 模型 provider；选 0 模型/非法模型时卡片内 role=alert 精确报错；合法保存后 patch 出现 llmProvider/llmModel 并写 meta，重启/刷新仍 manual；清除回 DSH 默认。
2. **#214 错误生命周期**：失败错误只在 AI 模型卡片内可见（折叠也可见）；失败的旧错误在随后保存成功后清除；切全局洞察不出现/不残留模型错误。
3. **真机保存验证**：0.16.9 已部署；用户点击一次保存后，`cordis.patch.yml` 600/601 更新 + `meta.llm_manual_route` 写入（当前 meta 为空，属部署前保存未写）；`diag` 出现 `llm/settings-saved`/`llm/options source=manual`。
4. **proxy**：本批仅测试机 dsh-harness-test，proxy 未操作（按 lead 说明不在本批范围）。

## 五、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 测试数据隔离：全部探针/独立库在 `/tmp/t26/`（`[TEST]`）；未改 `/app` 真实 AGENTS.md；主库零写入（只读快照/查询）；未在测试机执行重启。
- testtask#26 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
