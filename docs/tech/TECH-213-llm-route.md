---
doc: TECH-213-llm-route
zentao: bug #213（story #38；认知页 AI 模型手动指定）
version: v0.16.9（候选）
status: implemented（含复审 #214 批内修复；待复验）
updated: 2026-12-14
owner: AI-开发者
---

# 技术方案：#213 AI 模型手动指定失败

## 根因
1. `getLlmOptions` 返回的 providers 完整但第一个 `deepseek-official` 有 0 个模型；客户端 `loadLlm` 用 `providers[0]` 初始化 → 落到 defaultRoute/空；下拉框也渲染 0 模型 provider。
2. 用户选 0 模型 provider → `model=''` → 客户端报「宿主未返回可用 provider/model 列表」（误导）并回退；选中可用 provider 时，服务端 `setLlmRoute` 无 provider/model 真实性校验、无具体错误；持久化失败只 `persisted:false`，且无 DB 兜底。
3. 错误状态 `actionError` 全局展示，切到全局洞察仍可见。

## 改动
- **客户端**（`client.tsx`）：
  - `loadLlm` 用 `firstUsable = providers.find(models.length>0)` 初始化手动候选；无可用再退 defaultRoute；已保存 `custom` 优先。
  - provider 下拉只渲染 `models.length>0` 的 provider；模型下拉仍按所选 provider 的 models。
  - 报错精确：无可用 provider →「无法手动指定：宿主没有返回任何已配置模型的 provider…」；选择无模型 provider →「所选 provider（x）未配置模型，请选择其他 provider」；服务端错误原样显示；不再出现「宿主未返回可用 provider/model 列表」。
  - 保存失败回退到上一次已保存的 source，并 `await loadLlm()` 以 UI 对齐真实配置；`persisted:false` 明确提示未写入 cordis.patch.yml（不再静默）。
- **服务端**（`rpc.ts`）：
  - `setLlmRoute` 校验真实 provider/model：provider 不存在 / 无模型 / model 不在列表 → `{ok:false,persisted:false,error:{message}}`（当前默认/已生效路由 model 允许，避免 ensureModel 兜底被误拒）；校验失败不写任何持久化。
  - **DB 兜底**：成功保存（patch/settings/memory-only 任一）写 `meta.llm_manual_route={provider,model}`；清除时删；`currentLlm` 在配置无手动路由时读 meta 兜底 → patch 写入失败/重启后仍 manual。patch 仍是第一持久化路径，元数据仅兜底。
  - 结果契约：`setLlmRoute` 增加可选 `error:{message}`（strict）。
- **全局洞察**：无独立 provider 数据源；统一消除误导错误（不再产生该文案/错误状态只在真实失败时给出），切页不会出现旧错误。

## AC 映射（bug #213 6 条）

| AC | 落点 | 测试 |
|---|---|---|
| 1 默认选第一个有模型 provider | `firstUsable` | llm-route 静态 + getLlmOptions |
| 2 下拉不含 0 模型 provider | 客户端 filter | llm-route 静态 |
| 3 确认保存；patch 出现 llmProvider/llmModel；刷新仍手动 | patch 写入 + meta 兜底 + 客户端 loadLlm | llm-route（无 patch 时 meta/重启）；smoke T76 patch |
| 4 diag llm/options source=manual/custom | setLlmRoute 内存+meta；getLlmOptions | llm-route |
| 5 全局洞察不再出现旧报错 | 文案移除 + 精确错误 | llm-route 静态；全量 smoke |
| 6 选无模型 provider 报错准确 | 客户端 + 服务端校验 | llm-route |

## 失败态/降级
- provider 0 模型：客户端不展示；服务端拒绝并给具体 error。
- provider 不存在/model 不存在：服务端 error；客户端展示服务端 message 并恢复上次值。
- patch 不可写：settings → memory-only → meta 兜底；`persisted` 如实，客户端明确提示。
- 校验服务不可用（listProviders/listModels 抛错）：fail-open 不阻塞历史配置保存；0 模型列表（返回空数组）仍拒绝。

## 测试
新增 `test/llm-route.mjs`：0 模型 provider 拒绝 + 精确文案/不写 meta/不改 source；坏 model/provider 拒绝；合法保存 → manual、meta、模拟重启仍 manual、清除回 default；strict 契约含 error；客户端静态断言（firstUsable/filter/文案移除）。

## 批次
v0.16.9 单批：TDD→双 tsc/build/test:all/preflight→审查→build#50→testtask#26；仅部署 dsh-harness-test；proxy 不在本批操作范围。

## 复审补充：#214 错误状态生命周期（批内修）

- 原因：`ProfileView` 不渲染 `actionError`；LLM 失败写全局 → 认知页看不到、切洞察页才出现；成功不清 → 残留。
- 修复：AI 模型单元新增局部 `llmError` 状态并在卡片内 `role=alert` 渲染；`loadLlm` 失败写局部、成功清空；`chooseLlm` 校验/保存失败写局部（失败路径先 `loadLlm` 恢复再写，避免被清空）；成功后清空；`persisted:false` 同样局部提示。LLM 路径不再写全局 `actionError`，全局洞察不再显示/残留该错误。
- 测试：`llm-route.mjs` 增加静态断言：局部错误渲染、loadLlm/chooseLlm 代码块无 `actionError`、存在 `setLlmError(null)`。

## 2026-12-14 根因补充：bundle 安装保存路径（#213 补）

### 现象与根因
`diag.log`: `[llm/settings-unsupported] {"reason":"dsh-memory entry not found in patch"}` 多次。
插件以 **bundle** 安装（`profile.bundles` 含 `dsh-memory`，配置由包内 `cordis.patch.yml` 的 `insert` 注入），profile 的 `cordis.patch.yml` 没有 dsh-memory 条目：
- 旧实现 patch 路径发现无 entry 即失败（或 settings.update 找不到目标）→ 只写内存/meta 并返回 `persisted:false`；
- 用户以为保存成功，刷新/重启后丢失；`meta.llm_manual_route` 未建立（旧保存路径不写 meta）。

### 新保存顺序（v0.16.10）
1. profile patch **已有** `dsh-memory` entry → 定向文本编辑（保持原逻辑，不触发 loader 重载）。
2. 否则尝试 `settings.update('dsh-memory', …)`；bundle 场景通常会失败。
3. 仍失败 → **在 profile patch 创建顶层覆盖条目**：
   ```yaml
   - id: dsh-memory
     name: dsh-memory
     config:        # 重述当前生效 config（避免按 id patch 替换丢字段）+ llmProvider/llmModel
       enabled: true
       ...
       llmProvider: "..."
       llmModel: "..."
   ```
   生效 config 从 `configEditor.configuration()` 的 dsh-memory entry 读取（`entry.options.config`，回退 inherited/override）；不引入 YAML 依赖，值用 JSON 标量/流式写法。
4. 仍失败 → 写 `meta.llm_manual_route`；`currentLlm` 在配置无手动路由时读取（**启动时兜底**）。
5. 全部失败 → 恢复旧 `manualRoute`/meta，返回 `{ok:false,error:{message:'保存失败：…'}}`；客户端保留原值并显示「保存失败：<原因>」。
6. `persisted:false`（仅 meta 生效）明确提示「保存失败：未能写入 cordis.patch.yml；已保存到本机配置库（重启后仍使用，但 DSH 设置页不会同步）」——不静默。

### 测试
- `test/llm-route.mjs` 增：bundle 场景（patch 无 entry + settings.update 抛错）→ 创建覆盖条目、保留原 patch 条目、重述 config 字段（enabled/topK/extractMode/llmProfile）与路由、meta 同步、再次保存/清除走已有条目且不重复；全失败（setMeta 抛错）→ ok=false + 「保存失败：…」+ 不改 source + 无 meta。
- `test/smoke.mjs` #111 旧断言更新为「无 entry 时创建条目并 persisted=true」；原 patch 条目/字节保留。

### 规格同步
DSH-18 §2.11.2「保存选择 ctx.settings.update 写回 profile patch」判据已不可测（bundle 安装无 profile entry），已改为保存路径顺序 + 持久化验收（刷新/重启仍 manual）。

## 2026-12-14 补充（v0.16.11）：统一三个写入方法 + 只读失败 + 无「请检查插件安装」

### 统一
- `setLlmRoute`、`setLlmConsolidate`、`setExtractMode` 共用同一保存策略：已有 entry 定向 patch 编辑 → 否则 settings.update → 否则 `createDshMemoryEntryPatchText(editor, path, extra)`（重述 `configEditor.configuration()` 的生效 config + 本次字段，块状 YAML，原子写/备份）→ 仅无 patch 目标时 memory-only。
- diag：`llm/settings-saved { via:"patch-file" | "patch-file-created" }`；consolidate/extract 对应 `llm/consolidate-saved`/`extract/mode-saved` 的 `patch-file-created`。
- `setLlmConsolidate`/`setExtractMode` 结果增加可选 `error:{message}`（strict）；失败时 UI 展示服务端具体错误，不再只给通用「失败」。
- 移除误导文案「请检查插件安装」；条目缺失时静默创建（不提示安装问题），成功后正常「已保存」。

### 只读/不可写 patch
- profile patch 路径存在但读取/写入/创建失败（如只读、磁盘错误）→ **不**再落 meta 静默成功：恢复旧 route/meta，返回 `{ok:false,persisted:false,error:{message:'保存失败：无法写入 cordis.patch.yml（请检查文件权限或磁盘）'}}`；UI 保留原值并显示「保存失败：<原因>」。
- 仅当没有 profile patch 目标（无 `configEditor.documentPath`）且 settings 不可用时才使用 meta 内存兜底（`persisted:false`，明确提示）。
- 验收映射：空 profile 保存模型 → 创建条目；条目含 llmProvider/llmModel + 全部原字段；重启仍 manual；已有条目仅改两字段；只读返回明确错误/原值不变；diag `via=patch-file-created`/`patch-file`。

### 测试
`llm-route` 新增：`setLlmConsolidate`/`setExtractMode` 无 entry 创建（共用条目、保留 config、运行时生效）；不可写 patch（目录）保存模型 → `ok=false` + 保存失败文案 + 无 meta + source 不变；diag `patch-file-created`；strict error 契约。全量 test:all 通过。
