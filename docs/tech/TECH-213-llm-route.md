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
