---
doc: TECH-212-profile-inject-markdown
zentao: bug #212（story #38；DSH-18 §2.14.6「注入格式改为 Markdown 列表」）
version: v0.16.8（候选）
status: implemented（TDD 红→绿，待审查）
updated: 2026-12-14
owner: AI-开发者
---

# 技术方案：#212 画像注入 Markdown 列表 + 预算 600

## 背景
#210 后注入仍使用描述段整段（`【用户画像】` + 分号串），无结构、不可逐条引用、截断可能断句。本批只改注入内层格式与预算；外层 untrusted 包装不动。

## 实现

- `InjectedProfileBlock` 增 `items / markdown / bodyChars`；`text` 兼容字段=Markdown 内层。
- 用户块：画像项 = items cache（LLM 原始项）+ 手改合并 + ignored 过滤（与 #211 同源）；按预算选整条。
- 项目块：画像项优先项目 items cache（与 getProfileItems 同 digest），否则 labels/pits 降级；按当前 scope 注入；ignored 过滤。
- 行格式：`- <topic>：<value>`；weak 行末加 `（待确认）`；手改项正常入列、不标 `[手改]`。
- 标题：`## 用户画像` / `## 项目画像 · <name>`；`wrapUntrustedProfile` 组装，header/footer/`<profile>`/警告/`escapeUnsafeText` 全部保留。
- 预算：`userProfileBudgetChars`/`projectProfileBudgetChars` 默认与 clamp 上限 600（20~600）；`PROFILE_TOTAL_BUDGET_CHARS=600`，user 优先、project 用剩余；每块/合计按**转义后整行**长度计；超预算**整条移除**，不切半句。
- diag `profile/inject`：`user`/`project` 字段=Markdown 内层（含 `## 标题` 与 `- 主题：`）；`userChars`/`projectChars`=bodyChars；`totalChars`=合计；digest 用 Markdown+scope。
- 注入不再读描述段文本（#210 的画像项为唯一数据源）；`getProfile().paragraph` 与 UI 描述段仍保留 LLM/模板，用于面板展示。

## AC 映射（bug #212 8 条）

| AC | 落点 | 测试 |
|---|---|---|
| 1 diag user/project Markdown | inject.ts diag + build markdown | profile-inject-markdown（harness diag） |
| 2 标题 ## 用户画像/项目画像 · name | build/wrap | 同上 |
| 3 每条独占一行 | `- topic：value` | 同上（行数=items） |
| 4 预算整条移除无断句 | selectItemsForBudget 整行 | 同上 12 长手改项；每行完整以「。」收尾 |
| 5 预算 600 生效 | config default/clamp、combined 600 | 同上；profile-injection AC5 更新 |
| 6 外层包装不变 | wrapUntrustedProfile header/footer/escape | 同上 |
| 7 手改项出现 | merge manual items | 同上 |
| 8 weak 行末（待确认） | itemLine | 同上；profile-injection #212 块 |

## 预算语义
DSH-18 §2.14.6 表：user 600 / project 600，单轮总上限 索引 1200 + 画像 600 = 1800。实现为**画像合计 600**：user 优先，project 使用剩余（各自不超过配置 600）；索引 1200 不变。若产品要 user+project 各 600（总 2400），只需调整 `PROFILE_TOTAL_BUDGET_CHARS`。

## 已知取舍 / P3
- 注入格式从描述段改为画像项后，不再与 `getProfile().paragraph` 逐字一致（#207 的「UI 与注入同一文本」按 #210/#212 新规格更新为同源画像项）；UI 描述段仍存。
- 无 LLM/仅描述段的历史项：项目回退 labels/pits；用户回退 6 槽位项 + 手改；均按 items 输出。
- 一条 item 本身超过剩余预算 → 整条跳过并停止后续（保持顺序/优先级）；不会截断 value。
- 旧 `buildProfileInjection` 的 `text` 语义变为 Markdown（调用方仅 wrap/diag；已更新）。
- P3：#203 口径（weak 待确认）沿用用户最新重订；既有 #210 P3 不变。

## 批次
v0.16.8 单批：TDD→双 tsc/build/test:all/preflight→审查→build#49→testtask#25；proxy 部署沿用 `llmTimeoutMs=60000`。
