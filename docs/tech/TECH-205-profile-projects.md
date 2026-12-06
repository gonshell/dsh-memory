---
doc: TECH-205-profile-projects
zentao: bug #205 / #204 / task T101（story #38）
version: v0.16.2（候选）
status: implemented（TDD 红→绿完成，待审查）
updated: 2026-12-06
owner: AI-开发者
---

# 技术方案：项目画像生成 + 刷新强制重算 + 画像项 prompt 重写（v0.16.2）

> 用户指定顺序：① #205 项目画像生成 → ② #204 刷新 force → ③ T101 prompt 替换；三步不修完不单独验收。
> 基线 v0.16.1；TDD `test/profile-recalc.mjs` 先红后绿。

## 1. #205 项目画像完全未生成

根因（代码核实）：
1. `getProfileItems` 只在 `inputRows.length >= 3` 时调用 LLM；有 1~2 条记忆的项目永远 fallback/无归纳。改为 **inputRows.length > 0** 就归纳（0 条才跳过）。
2. `generateProfileDesc` 在 `labels.length==0 && pits.length==0` 时抛 `no profile labels: skip llm`，而项目 68 条记忆未必命中白名单 token → 项目描述 LLM 被跳过。改为 **仅项目记忆数=0 才跳过**；有记忆时把记忆条数传入，LLM 输入补充项目记忆摘录（labels 为空也可归纳）。
3. 客户端只 `getProfileItems({kind:'user'})`，从未请求项目画像项 → `profile_items_cache.kind='project'` 恒 0。客户端对每个有记忆项目按 scopeKey 拉取项目画像项并渲染。
4. `getProfile.projects` 只返回有记忆的项目；新增 `workspaces` 列表（记忆 scope keys ∪ sessions header cwd），客户端按 workspaces 渲染：有记忆→画像卡片+项目画像项；无记忆→「暂无记忆」空态；标题显示「工作区总数 / 有记忆数」。

## 2. #204 刷新按钮空操作

- 客户端 `loadProfile(force=false)`：`force=true` 调新 RPC `recalcProfile`（跳过 items 缓存、强制 LLM 重算 user+全部有记忆 project，写回新 digest），成功后 toast「已重算（N 项）」，失败（LLM 不可用/校验失败）toast「重算失败，已保留上次结果」，并保留旧缓存。
- 刷新按钮：重算期间 disabled + 文案「计算中…」；成功后重新加载画像/项目项/描述。
- 服务端 `getProfileItems` 增 `force?: boolean`：force 时跳过缓存直接 LLM；失败不覆盖旧缓存（旧项原样返回，source=cache）；成功写新 digest。`recalcProfile` 汇总各目标，diag `profile-items/recalc`。
- 自动路径（非 force）保持 digest 增量。

## 3. T101 prompt 替换

按 DSH-18 §2.14.4 ①-b 全文替换 `PROFILE_ITEMS_SYSTEM`（核心原则/规则 7 收紧/新增 8、9/结尾尽量填满），`PROFILE_ITEMS_PROMPT_VERSION 3→4` 使旧缓存失效（digest 已含 v）。预期 58 条记忆 → 6~8 项；抽查不得含「帮我改第3行」类非画像内容。

## 4. 契约/落点

- `src/profile-items.ts`：prompt 全文、PROMPT_VERSION=4；`profileItemsDigest` 已含 v。
- `src/rpc.ts`：getProfileItems `force`；LLM 门槛 >0；失败保旧缓存；新增 `recalcProfile`；getProfile 返回 `workspaces`；generateProfileDesc 传 memoryCount（profile-llm input 增可选项，仅 0 条跳过）。
- `src/typert-spec.ts`/`endpoints.ts`：getProfileItems 输入 force；新增 recalcProfile（无参）；getProfile 结果 workspaces。
- `src/client.tsx`：项目画像项加载/渲染、workspaces 卡片/空态、刷新 force/计算中/toast；项目描述 LLM 重算后刷新。
- `src/profile-llm.ts`：skip 条件改为 memoryCount>0 不跳过；项目输入加记忆摘录（labels 空时仍可归纳）。
- 测试：`test/profile-recalc.mjs`（先红后绿）：项目 items（1~2 条也 LLM、cache 写 project）、workspaces 含空工作区、force 重算成功写 digest、force 失败保旧结果、prompt 版本/关键句、客户端「计算中…」、strict codec/端点 43。
- 回归：profile-injection / profile-scope-ignore / rule-proposals / smoke / test:all；DB 无 schema 变化；单批审查→build#43→testtask#19。
