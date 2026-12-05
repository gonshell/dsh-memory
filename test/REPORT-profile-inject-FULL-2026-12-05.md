---
doc: REPORT-profile-inject-FULL
version: v0.15.0
updated: 2026-12-05
owner: AI-测试员
---

# profile/inject 完整重测（全新会话，上游正常）

会话：`session-d85bc0d7-0283-40f2-9b58-93beffadf527`
开始：`2026-12-05T10:51:01Z`
基线 profile/inject：2 条

## 结果：6/6 通过（修正判定后），上游全程正常

| 步骤 | 结果 | 证据 |
|---|---|---|
| 0 上游可用 | ✅ | 4 句 turn/end 全部 `completed`，全程无 429/QUOTA |
| ① 首句 → inject | ✅ | `10:51:01.573Z [profile/inject] {"turn":1,"userChars":42,"projectChars":0,"totalChars":42,"digest":"c55c7b2ba442f6ac","user":"在格式化这件事上，当前使用的是 Prettier…","project":null}` |
| ② 同会话再问 → 不新增 | ✅ | 3→3，digest 未变 |
| ③ 手改画像值 → 新 inject | ✅ | `profileEdit(formatter=Biome)` 后 `10:52:07.862Z [profile/inject] digest=c1315fd6df6a6f9d`，user="格式化用 Biome；…" |
| ④ AC9 当轮反向指令 | ✅ | 对「不要用 Biome，用 Prettier」回答："这次不用 Biome，明确用 Prettier…下载 Prettier 3.4.2 实际格式化"；否定语境中的 Biome 不算沿用 |
| ①/③ digest 变化 | ✅ | c55c7b2b… → c1315fd6… |

## 说明
- diag 记录字段为 `user`/`project` + `chars`/`digest`（不是【用户画像】文本），首句即出现，无需 tail -30。
- 判定 AC9 须区分「不用 Biome」（否定语境）与「推荐 Biome」（肯定语境），不能用裸 `/Biome/`。
- 本轮未发现注入链路缺陷。
