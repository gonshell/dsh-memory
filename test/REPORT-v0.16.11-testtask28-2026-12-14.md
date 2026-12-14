---
doc: REPORT-v0.16.11-testtask28-2026-12-14
zentao: testtask#28 / build#52 / bug #213（三写入统一 + 只读失败；复测：验证通过，待用户 close）/ story #38
version: v0.16.11（TAG v0.16.11 = commit d13a23c；artifact sha256 faaf2456e24ccc00…）
status: executed（真实测试机 bundle 场景 + 只读/不可写真实 FS 模拟 + 隔离探针 17/17 + 契约/回归 pass；0 fail；真实浏览器 UI 列用户目视）
updated: 2026-12-14
owner: AI-测试员
---

# testtask#28 执行报告 — v0.16.11（build#52，#213 三写入统一/只读失败）[AI-测试员]

> 批次：**#213 三写入统一/只读失败**——`setLlmRoute`/`setLlmConsolidate`/`setExtractMode` 在 profile patch 无 dsh-memory entry 时统一创建覆盖条目（重述 `configEditor.configuration()` 生效 config + 本次字段；块状 YAML/原子写/保留原 patch）；已有 entry 定向编辑只改目标字段；**只读/不可写 patch** → 三方法 `{ok:false,error:'保存失败：无法写入 cordis.patch.yml（请检查文件权限或磁盘）'}`、不写 meta、保留旧 route/runtime；仅无 patch 目标时 meta/runtime 兜底（persisted:false）；移除「请检查插件安装」；consolidate/extract 结果可选 error strict + UI 显示具体原因；diag `via=patch-file-created`/`patch-file`。审查 `REVIEW-2026-12-14-v0.16.11` approved。**按 lead 明确指示完成测试机真实 bundle 场景与只读验证，最终已恢复测试前状态**；仅测试机 dsh-harness-test，proxy 未操作。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `d13a23c`（docs: v0.16.11 复审通过 + 冻结 build#52），`git tag --points-at HEAD` = `v0.16.11`，工作树干净 |
| 变更面 | `rpc.ts`（`createDshMemoryPatchEntry` 统一 helper；setLlmRoute/setLlmConsolidate/setExtractMode 三写入统一创建/定向编辑/只读失败；diag via）、`client.tsx`（consolidate/extract 显示服务端具体 error、persisted:false 提示）、`typert-spec.ts`（consolidate/extract result 可选 error）、`test/llm-route.mjs`；`src/store.ts` **无 diff**（DB schema 不变） |
| 复审 | `REVIEW-2026-12-14-v0.16.11` **approved**（无 P0/P1/P2；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.11.tgz`，sha256 `faaf2456e24ccc00e51ca937c3edfd84d3430d589a1823b183975a5cf8345a6b`；13 文件；`version=0.16.11`；artifact 内 `dist/index.mjs` `7ba39d9d…`、`dist/client.js` `025cc7ac…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc **exit=0**；`npm run test:all`（隔离）**exit=0**（smoke/T76、llm-route 三写入/只读用例、profile-*、profile-inject-markdown 全 PASS）；preflight **PASS**，stderr 无 `[diag-FAIL]`；源码无「请检查插件安装」 |
| 测试机 | dsh-memory@**0.16.11**；安装 dist `7ba39d9d…`（=artifact）/client `025cc7ac…`；patch 注入行=3；`llmTimeoutMs=60000`；`apply/enter 0.16.11` 15:31:46 起；`web 3079=401`；`profile.bundles` 含 dsh-memory |
| 测试机预状态 | `cordis.patch.yml` 609 行（dsh-memory insert 条目 594-609 行）、sha256 `1ea44c06…`；`meta.llm_manual_route={workbuddy,hy4flash-free}`；DB 611 行/active 27/备份 2/migrate 1/1 |
| 备份/快照 | patch 备份 `cordis.patch.yml.bak-bundle-test2`（sha256 `1ea44c06…`，609 行）；DB 快照 `/tmp/t28-pre-bundle.db`（含 meta）；最终快照 `/tmp/t28/main1611.db`（`cb2e674f…`） |

## 二、真实 bundle 场景（dsh-harness-test，按 lead 指示执行并已完整恢复）— ✅ pass

> 操作：备份 patch + DB 快照 → 移除 patch 中 dsh-memory insert 条目（仅该 entry）→ 清 meta（使成干净 bundle 状态）→ 重启 → 保存模型/开 LLM 整理/切抽取 → 重启 → 已有条目定向编辑/清除 → 重启 → 恢复备份 patch + meta → 重启。重启方式：`kill $(pgrep -f "^node /usr/local/bin/dsh web")` → `cd /app && setsid dsh web --port 3079 > /app/.dsh-web.log 2>&1 < /dev/null &`；每步以 web 401 + diag 验证。

| 步骤 | 实测 |
|---|---|
| ① 备份 | `.bak-bundle-test2` sha256 `1ea44c06…`、609 行；DB 快照 meta=`{workbuddy,hy4flash-free}` |
| ② 移除 entry + 清 meta + 重启 | patch **592 行**、YAML 3 条目、无 dsh-memory；重启后 web 401；`apply/enter 0.16.11`（15:33:06）；`apply/config` 为 bundle 默认（`llmTimeoutMs:5000`、`llmConsolidate:false`、`extractMode:llm`、无路由）；`llm/probe route={workbuddy,hy4flash}`（默认）；`remote/registry-check localGet:true` → **由 bundle 加载** |
| ③ 三写入统一（安装版 dist 调用真实 patch + 真实 memory.db；ctx 的 configEditor/llm/agentDefaultModel 为 fake，configuration() 按真实 API shape 返回 bundle 生效 config） | `setLlmRoute(deepseek-account/deepseek-chat)` → `ok=true/persisted=true`、diag `llm/settings-saved via=patch-file-created`；patch 追加注释 + 顶层 `- id: dsh-memory` + `name: "dsh-memory"` + 块状 config（**23 个生效 config 键 + llmProvider/llmModel = 25 键**），原 3 条目保留，YAML 4 条目，dsh-memory **1**；meta 写入；`setLlmConsolidate(true)` → `ok=true/persisted=true`、diag `via=patch-file`、条目仍 1、config 保留；`setExtractMode('regex')` → `ok=true/persisted=true`、diag `via=patch-file`、条目仍 1、config 保留（`extractMode: regex`、`llmConsolidate: true`、`llmProvider/llmModel` 共存） |
| ④ 重启后三值生效 | web 401；`apply/enter 0.16.11`（15:33:36）；`apply/config` 同时含 **llmProvider=deepseek-account、llmModel=deepseek-chat、llmConsolidate=true、extractMode=regex、llmTimeoutMs=5000、topK=4** 等；`llm/probe route={deepseek-account,deepseek-chat}`；entry 1；meta 保留 → **重启后 route/consolidate/extract 均生效** |
| ⑤ 已有条目定向编辑 / 清除 | `setLlmRoute(workbuddy/hy4flash-free)` → `via=patch-file`、entry 1、其它条目字节一致、`llmConsolidate:true`/`extractMode: regex` 保留、meta 更新；**清除** → `{ok:true,persisted:true}`、entry 仍 1、无 llmProvider/llmModel、`llmConsolidate:true` 与 `extractMode: regex` 保留、其它条目一致、meta 删除、`source=default current={workbuddy,hy4flash}`；重启 → `apply/config` 无路由、`llmConsolidate:true`/`extractMode:regex` 保留、`llm/probe route={workbuddy,hy4flash}`（default） |
| ⑥ 恢复备份 patch + meta 并重启 | patch 恢复 sha256 **`1ea44c06…`**、609 行、原 insert 条目；meta 从 pre-bundle 快照恢复 `{workbuddy,hy4flash-free}`；重启 → web 401；`apply/enter 0.16.11`（15:35:15）；`apply/config` 恢复 `llmConsolidate:true、llmProvider:workbuddy、llmModel:hy4flash-free、llmTimeoutMs:60000、extractMode:llm`；`llm/probe route={workbuddy,hy4flash-free}`；DB 611/active27/备份2/migrate 1/1 不变。**最终=测试前状态**（保留 `.bak-bundle-test2` 与产品自动备份 `.bak-2026-12-14T15-33-52`/`15-34-19`；临时 `/tmp/t28host`、`/tmp/t28-ro` 已删） |

## 三、只读 / 不可写 patch — ✅ pass（真实 FS 模拟 + 隔离探针）

- **真实 profile patch 只读**：`chattr +i` 在容器内不可行（`Operation not permitted`）→ 记录为环境限制；改以**安装版 dist + 真实文件系统「目录作为 patch 目标」**（`/tmp/t28-ro/cordis.patch.yml` 为目录 + 临时 DB 带旧 meta `{workbuddy,hy4flash-free}`）执行同一代码路径：
  - `setLlmRoute` / `setLlmConsolidate` / `setExtractMode` 三方法均 **`{ok:false,persisted:false,error:{message:'保存失败：无法写入 cordis.patch.yml（请检查文件权限或磁盘）'}}`**；
  - 旧 meta 保留、source/current 保持旧 manual（workbuddy/hy4flash-free）、runtime consolidate/extract 不变（before/after 一致）、无新 meta；
  - diag `llm/settings-failed`、`llm/consolidate-failed`、`extract/mode-failed`。
- **隔离探针 `probe-1611.mjs` 17/17 PASS**：
  - 空 profile：`extract` 先创建条目 → `consolidate`/`route` 复用同一条目（entry 1、字段齐全）；重述生效 config（enabled/topK/llmTimeoutMs/llmProfile/customField 保留）；diag `via=patch-file-created`（创建）/`patch-file`（后续）。
  - 已有条目 + 其它 patch 条目：三方法定向编辑只改目标字段，other 条目/customField/topK 保留，entry 1。
  - 只读目录目标：三方法失败 + 精确文案 + 旧 meta/source/runtime 保持（同 §三）。
  - 无 patch 目标（无 configEditor）：三方法 `ok=true/persisted=false`，meta/runtime 兜底生效（仅此时）。
  - 清除：无 entry → 仅清 meta/persisted=false/不创建/patch 不变/回 default；已有 entry → entry 1、无 llm 字段、consolidate/extract/topK 等其它 config 保留、回 default。
  - 全失败（meta 也失败，无 patch）→ `ok=false` +「保存失败：…」+ 旧 meta/source 保持。
  - 客户端静态：无「请检查插件安装」；consolidate/extract 显示服务端具体 error；persisted:false 明确提示；#214 局部错误保持。

## 四、P3 复核（不作 fail，按要求记录）

- **P3-2（旧 P3-1）**：已有 entry 清除时 `removeMeta` 抛错被忽略 → 返回 `ok=true/persisted=true`、patch 路由字段已移除但旧 meta 保留；新实例 base 无路由 → meta 兜底**复活旧 manual**（已复现）。
- **P3-1（本批复审）**：只读 patch 目标 + `settings.update` 可用时，`setLlmRoute` 仍返回 `ok=true/persisted=true`（走 settings 替代层），meta 写入、source=manual；属替代层边界（真实 DSH settings 同样走 profile patch 会失败）。
- **P3-6**：consolidate/extract 失败走全局 `actionError`（ConsolidationSection 显示），成功后不清旧 `actionError`（静态核对：成功分支仅 `setLlmCfg`/toast）；route 仍走局部 `llmError`（#214）。
- 其余 P3（configuration() 取不到回退 `{}`、settings 部分写、create trimEnd/异常 YAML、meta 与 DSH settings 不同步、校验 fail-open、旧 meta 不校验、失效 custom 优先、listModels 串行、无 entry 清除先试 settings、persisted:false 清除文案等）按审查记录。

## 五、契约 / 回归 / 迁移

| 项 | 实测 |
|---|---|
| 契约 | endpoints/descriptors/`GATEWAY_METHODS`=**44**；`setLlmRoute`/`setLlmConsolidate`/`setExtractMode` 结果可选 `error` strict（失败/成功均解析）；旧 schema 兼容 |
| DB schema | 真机快照 `main1610` vs `main1611` **`sqlite_master` 完全一致**（`src/store.ts` 无 diff） |
| 回归 | `npm test`/`test:all`（隔离）exit 0（T76 smoke、llm-route 三写入/只读/全失败用例、#214/#212/#211/#210/#207/#204/#205/T101 套件全过）；#212 探针 **36/36**；v0.16.10 探针 **20/21**（1 项=预期 diag via 改名 `patch-create`→`patch-file-created`）；v0.16.9 探针 **38/40**（2 项=预期本批行为变化：无 entry 改为创建条目、客户端失败文案改「保存失败：」前缀）；AC1~AC11 **51/62**、AC39 **59/61**、#203 **24/41**（均预期旧断言） |
| 迁移幂等 | 升级/重启后备份仍 2 个、migrate 计数 1/1/1 无新增；611 行/active27/difficulty NULL/noise7/FTS611 不变 |

## 六、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #213 验证通过（build#52 / v0.16.11）**：已在 bug steps 追加 `[AI-测试员]` 验证结论（真实 bundle 三写入/只读/恢复 + 隔离探针 + P3 复核），保持 `resolved/fixed(52)`，**未 close**（终态由用户）。
- **已知 P3**：见 §四（按任务不作 fail）。

## 七、需用户真机 / 目视

1. **真实浏览器（测试机）**：认知 Tab AI 模型保存/清除/重启仍 manual；LLM 整理/抽取切换的失败提示（consolidate/extract 走全局 actionError，在整理/洞察区域显示）；只读/磁盘错误时「保存失败：无法写入 cordis.patch.yml（请检查文件权限或磁盘）」。
2. **测试机最终状态**：已恢复测试前 patch（sha `1ea44c06…`，含人工 insert 条目、llmProvider=workbuddy、llmModel=hy4flash-free、llmTimeoutMs=60000、llmConsolidate=true）与 meta `{workbuddy,hy4flash-free}`；web 401、`apply/enter 0.16.11`；保留 `.bak-bundle-test2` 与产品 `.bak-2026-12-14T15-33-52`/`15-34-19` 备份。
3. **只读真机场景**：容器内 `chattr +i` 不可行，真实 profile patch 只读未直接模拟（以真实 FS 目录目标 + 隔离探针覆盖同一代码路径）；如产品需验证真实只读文件/磁盘满场景，请在宿主/部署环境补测（P3 环境限制）。
4. **proxy**：本批仅测试机，proxy 未操作（按 lead 说明）。

## 八、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 真实 bundle 场景按要求先备份（patch + DB 快照）并最终完整恢复测试前 patch 与 meta；仅操作 dsh-harness-test，proxy 未触碰。
- 测试数据隔离：隔离探针在 `/tmp/t28/`（`[TEST]`）；未改 `/app` 真实 AGENTS.md；真实场景中 meta 已恢复原值；无记忆行变更（611/active27 不变）。
- testtask#28 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
