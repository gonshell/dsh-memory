---
doc: TECH-T76-llm-settings
zentao: T76（6h，关联 #38）；验收 T38/T39/T40
version: v0.14.14
status: draft
updated: 2026-11-29
owner: AI-开发者
---

# T76 AI 模型设置（认知 Tab 折叠单元 + RPC）技术方案

## 目标（DSH-18 §2.11.2）
记忆插件的 LLM 调用模型来源**两级**，不跟随会话：
1. **手动指定**：插件配置 `llmProvider + llmModel`（两者都有才生效）
2. **DSH 全局默认**：`ctx.agentDefaultModel.currentSelection()`
3. 二者皆无 → route=null → 所有 LLM 调用跳过、走降级

## 实现
| 项 | 内容 |
|---|---|
| Config schema | `src/config.ts` 新增 schemastery `Config`（`index.ts` 导出给 loader）；`llmProvider/llmModel` 用 `.volatile()` 声明（否则 `settings.update` 写不进去）；`readVolatileString()` 运行期解包 |
| 选项读取 | `MemoryRemote` 第 5 参由静态对象改为 **getter** `() => LlmOptions`（volatile 配置可在运行期变化）；`currentLlm()` 每次调用读取 |
| `getLlmOptions()` | 返回 `{current, source:manual/default/none, defaultRoute, providers:[{id,models}], custom}`；providers 来自 `llm.listProviders()` + `llm.listModels(provider)`（**不硬编码**） |
| `setLlmRoute({provider,model}\|null)` | `null`=清除（patch 空串）→ 恢复 DSH 默认；实现 `ctx.get('settings').update('dsh-memory', patch)`；写后调用 `probeLlm()` 使 diag `llm/probe route` 同步（T40）；宿主无 settings 时返回 `{ok:false}` 不抛错 |
| 端点 | 第 22/23 个 descriptor（getLlmOptions 无参 / setLlmRoute 带参），endpoints.ts 单一来源 |
| UI | `ProfileView` 底部「AI 模型」折叠卡（默认收起）：收起态显示 `来源标签 + provider / model + 更改 ▸`；展开态 radio「使用 DSH 默认模型 / 手动指定」+ 两个下拉（providers/models 均来自 RPC）+ 影响范围（画像描述段 · 原文校验 · 语义合并 · 锚定补全 · 噪声识别）；无 emoji、无新增说明文案 |

## 验收映射
- **T38**：认知 Tab 底部折叠单元存在，收起显示当前模型、展开可切换来源。
- **T39**：下拉数据来自 `llm.listProviders()/listModels()`（RPC 透传），代码无硬编码模型名。
- **T40**：切换后 `settings.update` 写入用户配置；`probeLlm` 重新写 diag，route 同步变化。

## 回归
- smoke：23 descriptors 契约；`getLlmOptions` 结果 strict codec；手动指定优先级/source=none/无 settings 时 `ok=false`；UI 静态守卫（折叠文案/影响范围/RPC 不硬编码）。
- 双 tsc / build / noise-gate 5/5 / profile-aggregate / render-xss 全绿。
- 真机：需 docker restart 后验证（settings 写入是否落到 profile 配置、面板折叠交互）。


## 真机事故与修正（2026-11-29）
1. `settings.update('dsh-memory', …)` 被宿主拒绝：`Configuration for "dsh-memory" is overridden by a home patch or command-line overlay`（插件是 `- insert:` patch 注入）。
2. 改用 `configEditor.edit(ctx.fiber.entry, …)` 后：**写错 entry**——变更被写进下一个 top-level entry（新建了重复 `- id: typert-gateway`），网关 entry 重载 → **dsh web 断开重连**；且 dsh-memory 自身配置仍未写入。
3. 最终实现：不经过 loader reconcile 的 **定向 patch 文本编辑**（`src/patch-edit.ts`）——只改 `- insert:` 内 `- id: dsh-memory` 块自己的 `config:` 下 `llmProvider/llmModel`，原子写回；进程内 `manualRoute` 立即生效，无需重载、不重连；下次启动 Loader 正常读取。
4. 已修复测试机被写坏的 patch（删除误加的重复 typert-gateway entry）。
