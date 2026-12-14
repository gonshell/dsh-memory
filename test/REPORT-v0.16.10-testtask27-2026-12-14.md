---
doc: REPORT-v0.16.10-testtask27-2026-12-14
zentao: testtask#27 / build#51 / bug #213（bundle 保存路径；复测：验证通过，待用户 close）/ story #38
version: v0.16.10（TAG v0.16.10 = commit a19e3b0；artifact sha256 9c6d8f5228c63297…）
status: executed（真实测试机 bundle 场景 + 隔离探针 21/21 + 契约/回归 pass；0 fail；真实浏览器 UI 列用户目视）
updated: 2026-12-14
owner: AI-测试员
---

# testtask#27 执行报告 — v0.16.10（build#51，#213 bundle 保存路径）[AI-测试员]

> 批次：**#213 bundle 保存路径补充**——保存顺序：已有 dsh-memory entry → 定向 patch 编辑；否则 `settings.update`；仍失败 → **创建 profile patch 顶层 dsh-memory 覆盖条目**（重述 `configEditor.configuration()` 生效 config + llmProvider/llmModel）；仍失败 → meta 兜底；全失败 → 恢复原值 + `{ok:false,error:'保存失败：…'}`。UI 全失败显示「保存失败：<原因>」、persisted:false 文案、#214 局部错误保持。审查 `REVIEW-2026-12-14-v0.16.10` approved（P3 不阻断）。**按 lead 明确指示完成测试机真实 bundle 场景（含备份/移除 entry/重启/保存/重启/恢复），最终已恢复测试前状态。** 仅测试机 dsh-harness-test，proxy 未操作。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `a19e3b0`（docs: v0.16.10 复审通过 + 冻结 build#51），`git tag --points-at HEAD` = `v0.16.10`，工作树干净 |
| 变更面 | `patch-edit.ts`（`createDshMemoryEntryPatchText`）、`rpc.ts`（保存顺序：已有 entry 定向编辑 → settings → 创建 profile patch 覆盖条目 → meta → 全失败恢复+error）、`client.tsx`（「保存失败：」前缀/persisted:false 文案）、`test/llm-route.mjs`、`test/smoke.mjs`；`src/store.ts` **无 diff**（DB schema 不变） |
| 复审 | `REVIEW-2026-12-14-v0.16.10` **approved**（无 P0/P1/P2；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.10.tgz`，sha256 `9c6d8f5228c63297f67e28ae9dd2b05d06155580970155d771d59e11ea1b3b30`；13 文件；`version=0.16.10`；artifact 内 `dist/index.mjs` `60423f57…`、`dist/client.js` `e4702f73…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc **exit=0**；`npm run test:all`（隔离）**exit=0**（smoke/T76、llm-route、profile-*、profile-inject-markdown 全 PASS）；preflight **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.10**；安装 dist `60423f57…`（=artifact）/client `e4702f73…`；patch 注入行=3；`llmTimeoutMs=60000`；`apply/enter 0.16.10` 15:09:04 起；`web 3079=401`；`package.json profile.bundles` 含 `dsh-memory` |
| 测试机 DB | 测试前后均 611 行 / active **27** / archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611；备份仍 **2 个**；migrate 计数 1/1/1 无新增；`meta.llm_manual_route` 测试前/后均空；快照 `/tmp/t27/main1610.db`（`8602cad8…`） |
| 快照/备份 | patch 备份 `cordis.patch.yml.bak-bundle-test`（sha256 `1ea44c06…`，609 行）；DB 快照 `/tmp/t27-pre-bundle.db`（测试机 /tmp）；产品自动备份 `.bak-2026-12-14T15-12-52`（patch-create）、`.bak-2026-12-14T15-13-46`（定向编辑）保留 |

## 二、真实 bundle 场景（dsh-harness-test，按 lead 指示执行并已恢复）— ✅ pass

> 测试机 `profile.bundles` 含 dsh-memory，但 profile patch 仍有人工恢复的 dsh-memory insert 条目（597 行起）。操作前后均备份；重启方式：`kill $(pgrep -f "^node /usr/local/bin/dsh web")` → `cd /app && setsid dsh web --port 3079 > /app/.dsh-web.log 2>&1 < /dev/null &`（与开发者部署方式一致）；每步以 web 401 + diag 验证。

| 步骤 | 实测 |
|---|---|
| ① 备份 | `cordis.patch.yml.bak-bundle-test` sha256 `1ea44c06…`、609 行；DB 快照 `meta=[]` |
| ② 移除 patch 中 dsh-memory insert 条目（仅该 entry） | 删除 594-609 行（bundle patch 注释 + `- insert:` + dsh-memory entry）；patch **592 行**；`js-yaml` 校验 **3 条目**（ui-settings-general / dsh-connect-workbuddy / agent-default-model）；dsh-memory entry 次数 **0**；`package.json` bundles 仍含 dsh-memory |
| ③ 重启确认 bundle 加载 | web **401**；diag **`apply/enter 0.16.10`**（15:10:45/15:10:54）；`apply/config` 为 bundle 默认（`llmTimeoutMs:5000`、`llmConsolidate:false`、**无** llmProvider/llmModel）；`remote/provided` + `remote/registry-check {"localGet":true}` → 插件由 **bundle** 正常加载（无 patch entry） |
| ④ 保存合法模型（真实 patch 文件 + 真实 memory.db，安装版 dist 的 `setLlmRoute`；ctx 的 configEditor/llm/agentDefaultModel 为 fake，configEditor.configuration() 按真实 API shape 返回 bundle 生效 config） | `deepseek-account/deepseek-chat` → **`{ok:true,persisted:true}`**；diag `llm/settings-saved {"via":"patch-create", presetKeys:23}`；patch 追加 `# dsh-memory manual route …` + `- id: dsh-memory` + `name: "dsh-memory"` + 块状 `config:`（**23 个生效 config 键 + llmProvider/llmModel = 25 键**：enabled/topK/injectBudgetChars/indexInjectBudgetChars/forgetThreshold/promoteAfter/midHalfLifeDays/decaySweep/capture/valueThreshold/decaySweepIntervalMs/inject/llmProfile/llmConsolidate/llmTimeoutMs/extractMode/profileInjection/userProfileBudgetChars/projectProfileBudgetChars/rule* 等）；原 3 条目保留；`js-yaml` 校验 **4 条目**（dsh-memory **1** 个）；`meta.llm_manual_route={deepseek-account,deepseek-chat}`；`getLlmOptions source=manual current=deepseek-account/deepseek-chat` |
| ⑤ 重启（验证 patch 覆盖生效/仍 manual） | web 401；diag `apply/enter 0.16.10`；`apply/config` 出现 **llmProvider=deepseek-account / llmModel=deepseek-chat**（其余 config 保留：enabled true、topK 4、llmTimeoutMs 5000、llmConsolidate false…）；`llm/probe route={deepseek-account,deepseek-chat}`；patch dsh-memory 条目 **1**；meta 保留 → **刷新/重启仍 manual** |
| ⑥ 再次保存 / 清除（已有 entry → 定向编辑） | 保存 `workbuddy/hy4flash-free` → `{ok:true,persisted:true}`、diag `via=patch-file`；条目数 **仍 1**、其它条目字节一致、其它 config 保留、meta 更新、source=manual；清除 → `{ok:true,persisted:true}`、`via=patch-file`；条目 **仍 1**、无 llmProvider/llmModel、其它 config 保留、meta 删除、`source=default current={workbuddy,hy4flash}`（默认）；重启后 `apply/config` 无路由字段、`llm/probe route={workbuddy,hy4flash}`（default） |
| ⑦ 恢复备份 patch 并重启 | `cp -p cordis.patch.yml.bak-bundle-test cordis.patch.yml` → sha256 **`1ea44c06…`**、609 行、原 insert 条目恢复（584 行起）、meta 空；重启 → web 401；`apply/enter 0.16.10`（15:15:11）；`apply/config` 恢复 `llmConsolidate:true、llmProvider:workbuddy、llmModel:hy4flash-free、llmTimeoutMs:60000`；`llm/probe route={workbuddy,hy4flash-free}`；DB 611/active27/备份2/migrate 1/1 不变。**测试机最终状态=测试前状态**（patch 已恢复；`.bak-bundle-test` 与产品 `.bak-*` 保留；临时 `/tmp/t27host` 已删） |

- **说明**：真实 bundle 场景中「保存」通过安装版 dist 的 `MemoryRemote.setLlmRoute` 在真实 patch 文件 + 真实 memory.db 上执行（真实 RPC handler 代码路径）；因测试机无浏览器/宿主 RPC 调用入口，`ctx` 的 `configEditor`/`llm`/`agentDefaultModel` 由脚本按真实 API shape 提供（configEditor.configuration() 返回 bundle 生效 config）。**真实 bundle 加载/重启/配置重述/patch 创建与恢复均已由真实 dsh web 进程与真实文件验证**；真实浏览器点击保存仍列用户目视。

## 三、隔离探针 `probe-1610.mjs` 21/21 PASS

- **bundle 创建覆盖条目**：无 entry + settings 失败 → `ok=true/persisted=true`；patch 追加 `- id: dsh-memory` + name + 块状 config（8 关键键 + llmProvider/llmModel）；原 patch/other 条目保留；meta 写入；diag `patch-create`；dsh-memory 条目=1。
- **再次保存/清除**：走已有 entry 定向编辑，条目仍 1、其它 config 保留、diag `via=patch-file`；清除后无 llm 字段、其它 config 保留、meta 删除、回 default、新实例 default。
- **settings 路径优先**：无 entry + `settings.update` 可用 → `persisted=true`、settings 被调用、**不创建 patch 条目**、patch 原字节不变；meta 仍写入。
- **无 entry 清除**：`ok=true/persisted=false`、只清 meta、不创建条目、patch 字节不变、回 default。
- **已有 entry 升级路径**：定向编辑、不重复、other/config 保留。
- **全失败（meta 写也失败）**：`ok=false` + error「保存失败：无法写入 cordis.patch.yml / settings / memory.db（请检查配置写入权限）」；旧 meta 保持、source/current 恢复旧值（deepseek-account/deepseek-chat）；diag `settings-failed`。
- **客户端静态**：全失败「保存失败：<原因>」（已有前缀不重复）、保留原值；persisted:false「保存失败：未能写入 cordis.patch.yml；已保存到本机配置库（重启后插件仍使用该模型，但 DSH 设置页不会同步）」；#214 局部 `llmError`/role=alert/LLM 路径无 `actionError`/成功清空保持。

## 四、P3-1 复核（不作 fail，按要求记录）

- **清除时 patch 成功但 meta 清理失败被忽略**：用 Proxy 使 `removeMeta` 抛错，已有 entry 清除（patch 定向移除路由成功）→ 返回 **`{ok:true,persisted:true}`**，patch 已无 llm 字段，但旧 `meta.llm_manual_route` 保留；新实例（base 无路由）`getLlmOptions` → **source=manual、current=旧值**（重启可复活旧 manual）。与审查 P3-1 一致，本批不判 fail，建议下批修复（清除路径检查 meta 结果或在 profile entry 存在时抑制 meta 兜底）。

## 五、契约 / 回归 / 迁移

| 项 | 实测 |
|---|---|
| 契约 | endpoints/descriptors/`GATEWAY_METHODS`=**44**；setLlmRoute result 可选 error strict；旧 v0.16.8/0.16.9 schema 兼容 |
| DB schema | 真机快照 `main169` vs `main1610` **`sqlite_master` 完全一致**（`src/store.ts` 无 diff） |
| 回归 | `npm test`/`test:all`（隔离）exit 0（T76 smoke、llm-route 新 bundle/全失败用例、#214/#212/#211/#210/#207/#204/#205/T101 套件全过）；#212 探针 **36/36**；AC1~AC11 旧探针 **51/62**（11 项=预期 #212 格式/预算旧断言）；AC39 **59/61**（2 项=预期 endpoints 44）；#203 **24/41**（预期旧口径覆盖）；v0.16.9 `probe-213` **38/40**（2 项=预期本批行为变化：无 entry 改为创建条目、客户端失败文案改「保存失败：」前缀） |
| 迁移幂等 | 升级/重启后备份仍 2 个、migrate 计数 1/1/1 无新增；611 行/active27/difficulty NULL/noise7/FTS611 不变 |

## 六、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #213 验证通过（build#51 / v0.16.10）**：已在 bug steps 追加 `[AI-测试员]` 验证结论（真实 bundle 场景 + 隔离探针 + P3-1 复现），保持 `resolved/fixed(51)`，**未 close**（终态由用户）。
- **已知 P3（按任务不作 fail）**：P3-1 清除 meta 清理失败被忽略（已复现，见 §四）；`configuration()` 取不到 dsh-memory 时回退 `{}` 可能丢其它字段（真实场景已确认 bundle 生效 config 可被 restate：23 键全写入）；settings 部分写后抛错可能重复条目；create patch trimEnd/异常 YAML 边角；无 entry 清除先试 settings 的语义差异/persisted:false 文案；meta 与 DSH settings 不同步；校验 fail-open；旧 meta 不校验存在；失效 custom 优先；listModels 串行；既有 P3。

## 七、需用户真机 / 目视

1. **真实浏览器（测试机）**：认知 Tab → AI 模型 → 保存合法模型：确认无报错、patch 出现/更新 dsh-memory 条目、重启后仍 manual、清除后回默认；失败时「保存失败：<原因>」在卡片内显示（#214 局部错误）。
2. **bundle 安装说明**：测试机已恢复为「patch 内人工 insert 条目」状态（等同测试前）；真实 bundle 无 entry 场景本次已实测通过（创建覆盖条目 + 重启仍 manual + 清除后 default），若后续常规 bundle 安装无该人工 insert，可直接按本次验证路径使用。`cordis.patch.yml.bak-bundle-test` 与产品 `.bak-*` 备份保留在 `~/.dsh/profiles/web/`。
3. **proxy**：本批仅测试机，proxy 未操作（按 lead 说明）。

## 八、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 真实 bundle 场景按要求先备份（patch + DB 快照）并最终完整恢复测试前 patch；测试机仅操作 dsh-harness-test，proxy 未触碰。
- 测试数据隔离：隔离探针在 `/tmp/t27/`（`[TEST]`）；未改 `/app` 真实 AGENTS.md；主库仅在真实场景中写/清 `meta.llm_manual_route` 并已恢复为空；无记忆行变更（611/active27 不变）。
- testtask#27 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
