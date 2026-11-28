---
doc: TECH-T72-profile-llm
zentao: task T72（关联 story #38）；bug #95~#99 回归基线
version: v0.14.7
status: draft
updated: 2026-11-28
owner: AI-开发者
---

# T72 技术方案：画像描述段改由 LLM 生成 + 模板兜底

## 目标（用户 2026-11-28 变更通知）
- 「认知」Tab 的用户画像/项目画像「描述段 · 注入给模型」文字改由 LLM 生成。
- **只改这段文字**：6 槽位聚合算法、标签行、证据数、待确定交互、UI 结构全部不动。

## 规格依据
- Obsidian `dsh/03-设计/DSH-18-画像与噪声规则规格.md` §2.4.2~§2.4.7（两套提示词逐字、输入/输出、超时、校验、缓存）。
- 长度校验按用户通知：用户 20~120 字、项目 20~150 字（提示词目标 40~80 / 40~100 仍写入 System）。

## 实现
| 层 | 文件 | 内容 |
|---|---|---|
| 提示词/输入模板 | `src/profile-llm.ts` | `USER_DESC_SYSTEM`/`PROJECT_DESC_SYSTEM`（§2.4.3/§2.4.4 逐字）、`buildUserInput`/`buildProjectInput`、`profileDigest`（sha256 标签指纹）、`validateProfileParagraph`、`generateProfileDesc`（5s AbortController 超时 + BlockAssembler 流收集） |
| 调用 | `src/rpc.ts` `generateProfileParagraph` | 惰性调用：digest 命中缓存直接返回；否则 `ctx.llm.stream({provider, model, system, messages, temperature:0.3, maxTokens:200, purpose:'memory-profile', signal})`；任何异常（无服务/无路由/超时/输出不合格）→ 返回模板，`source='template'`，**不报错** |
| 模型路由 | `src/rpc.ts` `resolveLlmRoute` | 插件配置 `llmProvider/llmModel` 优先，否则 `ctx.get('agentDefaultModel').currentSelection()` |
| 缓存 | `src/store.ts` `profile_desc_cache(kind,scope_key,digest,text,at)` + `get/setProfileDesc` | digest = 标签值/证据数/可信度/陷阱排序哈希；digest 未变不重复调 LLM |
| RPC | `src/typert-spec.ts` + `src/endpoints.ts` | 第 21 个 descriptor `generateProfileParagraph`（input kind/scopeKey，result paragraph/source enum）；`getProfile.projects[]` 增加 `desc` |
| UI | `src/client.tsx` `ProfileView` | 首屏用 getProfile 的缓存/模板；`s.profile` 就绪后惰性请求 `generateProfileParagraph`（user + 每个 project），成功替换文字；失败静默保留模板；**无任何「由模型生成/生成失败」文案**。项目卡补原型 V4 `.desc` 描述段（用户通知前提是「项目画像也有描述段」；复用既有 `.dsh-memory__desc` 样式，无新样式） |
| 配置 | `src/config.ts` | `llmProfile`(默认 true)/`llmProvider`/`llmModel`/`llmTimeoutMs`(默认 5000) |

## 校验规则（§2.4.6 + 用户通知）
1. 长度：用户 20~120、项目 20~150（按字符计）。
2. 防编造：输出中出现的已知工具名（pnpm/vitest/sqlite/…）必须出现在输入标签/陷阱文本中，否则判失败。
3. 待确认：存在 weak 槽位时输出必须含「待确认」。
4. 已知陷阱（T35）：项目画像有陷阱项时，输出必须命中陷阱原文的一个特征词。

## 降级链路
```
LLM 不可用 / 无默认模型 / 5s 超时 / finish=error|aborted / 校验失败
  → 模板兜底（renderProfileParagraph / renderProjectParagraph）
  → UI 仍显示描述段，不报错、不提示失败
```

## 缓存与时机
- 打开「认知」Tab 惰性触发（ProfileView effect，一次 mount 一次；失败不缓存以便下次重试）。
- digest 未变 → 命中缓存（source='cache'），不重复调用模型。

## 回归
- tsc(server+client) 0 error；build OK；smoke（新增 prompt/digest/校验/兜底/缓存/端点契约断言，21 descriptors）；noise-gate 5/5；profile-aggregate PASS；render-xss PASS。
- 未验证：真机 LLM 端到端（依赖宿主 provider 配置）与视觉观感（无浏览器）。
