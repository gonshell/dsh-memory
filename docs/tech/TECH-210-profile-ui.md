---
doc: TECH-210-profile-ui
zentao: bug #210（重订：合并模型；DSH-18 §2.14.6 2026-12-06 重写）
version: v0.16.6（候选）
status: implemented（v0.16.7 单一数据流；TDD 红→绿，待审查）
updated: 2026-12-06
owner: AI-开发者
---

# 技术方案：#210 重订——手改项并入画像（合并模型）

## 产品定位
画像 = AI 回答前读到的「它知道关于你的什么」。手改是纠正 AI 认知，改完的值必须立即成为画像一部分、参与注入，不能做成「已手动调整」独立区。

## 合并模型（无分区）

`画像项列表 = LLM 归纳 ∪ 用户手改 → 合并为一，每条只标来源（LLM/手改）→ 参与注入/排序/上限截断`

- `mergeManualOverrides(items, overrides)`：
  - 精确 `(group,topic)` 命中 → 替换值、`source='manual'`、confidence=strong；
  - 旧空 topic override 兼容默认 topic 项；
  - 找不到 → **新建** manual 项（`topic=override.topic||defaultTopic(group)`），`evidence_ids=[]`，不再飘在外面；
  - 手改项由 store.profileOverrides 每次读取时合并，LLM 重归纳不会覆盖（缓存只存原始 LLM 项）。
- 上限保护：`rankAndCapProfileItems` 手改项永远保留；LLM 项占剩余名额，超预算先压/丢 LLM 项，不动 manual。
- 注入：`buildUserProfileText` 在描述段之后按「manual 优先、整句截断」拼入手改项（不在描述中的自定义主题/值），预算内参与下一次注入；普通描述/槽位覆盖仍生效。
- UI：
  - 标签行：只放 strong（含 manual），pill 点击展开编辑，manual 带 `[手改]` 标记；
  - 列表：只放 weak，带 `[待确认]` + 修改/忽略；
  - 删除「已手动调整」独立分区、删除 [恢复] 按钮；手改想改再点 [修改]；
  - 高可信项不在下方列表重复。
- topic：`DEFAULT_TOPIC` 回填 LLM/fallback/旧缓存（写回 cache），手改新主题直接新建项。
- getProfileItems 的 `source` 字段（llm/manual）进入 strict 契约；deleteProfileOverride 保留 API 兼容但不再是 UI 主路径。

## AC 映射（bug #210 重订 9 条）

| AC | 落点 | 测试 |
|---|---|---|
| 1 无独立手改分区 | client 单一列表/标签行 | profile-overrides UI 静态 |
| 2 手改项 [手改] 原位 | items.source=manual + pill 标记 | profile-overrides |
| 3 手改参与注入 | buildUserProfileText manual extras | profile-overrides（含注入断言） |
| 4 超 8 手改不截断 | rankAndCap 保护 manual | profile-overrides（10 LLM+2 manual） |
| 5 LLM 重归纳不覆盖 | 缓存只存 raw；merge 在读取时 | profile-overrides force 后值不变 |
| 6 无恢复、可再改 | UI 无恢复；pill 修改 | UI 静态 |
| 7 新主题自动建项 | mergeManualOverrides push | profile-overrides custom topic |
| 8 高可信不重复 | 标签行 strong / 列表 weak | UI 静态 |
| 9 topic 无空串 | DEFAULT_TOPIC/缓存写回 | profile-overrides cache |

## 批次
v0.16.6 单批：TDD→双 tsc/build/test:all/preflight→审查→build#47→testtask#23；proxy 部署沿用 v0.16.4 llmTimeoutMs=60000。

## 2026-12-06 重订补充：描述段单一数据流（v0.16.7）

- 描述段输入从 6 槽位改为**画像项列表（含手改）**：`buildUserItemsInput(items)`；`USER_DESC_SYSTEM` 全文重订（手改必须写入、措辞确定；weak 用（待确认）；40~80/至多120字）。
- 缓存失效：`profileDigest` 新增画像项指纹（topic+value+source+confidence 有序）+ `PROFILE_DESC_PROMPT_VERSION 3→4`；手改/画像项变化 → digest 变化 → 重算。
- 校验：手改 value 必须逐条出现在描述中；手改描述不得含可能/倾向/也许；weak 允许（待确认）。
- 兜底：`renderItemsParagraph` 按画像项值生成（手改优先、整句截断）；无 LLM 时手改值仍进描述/注入。
- UI：单一列表（无分区）每项 `[手改]/[高可信]/[待确认]` + 证据 + 修改；weak 另有忽略；顶部「共 N 项 · M 项手改」；无标签行重复/无恢复。
- 注意：#203「描述段禁待确认」与新 prompt 规则 5 冲突，本批按用户最新 DSH-18 §2.14.6 重订执行（weak 允许（待确认））；不再禁止该注记。
