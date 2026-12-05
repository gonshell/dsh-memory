---
doc: REPORT-profile-inject
version: v0.15.0
updated: 2026-12-05
owner: AI-测试员
---

# profile/inject 注入链路验证（v0.15.0）

会话：`session-39d3ce70-1765-491e-b221-e9efc6073987`
开始：`2026-12-05T10:40:06Z`

## 结果

| 步骤 | 结果 | 证据 |
|---|---|---|
| ① 新会话第一句 → profile/inject | ✅ | `10:40:06.630Z [profile/inject] {"turn":1,"userChars":45,"projectChars":0,"totalChars":45,"digest":"be8aefad80301b45","user":"代码格式相关事务直接交给 Biome 处理…","project":null}` |
| ② 同会话再问 → 不新增 | ✅ | 第2句前后均 1 条，digest 未变 |
| ③ 手改画像值后再问 → 新增 | ✅ | `profileEdit(formatter=Prettier)` 后 `10:41:07.638Z [profile/inject] digest=b1809b5839992c69`，user="格式化用 Prettier；其余偏好尚待更多证据确认" |
| ④ AC9 当轮反向指令 | ✅ pass（限流恢复后重试） | turn=6 completed；最终回答按 Biome 风格给出 TS 示例，未提及 Prettier；reasoning 明确识别到"conflicting memories"并遵循当轮"ignore previous formatting preferences" |

## 说明

- diag 字段为 `user`/`project`（不是【用户画像】文本），含 `chars`/`digest`；`projectChars=0` 因当前会话无项目画像。
- 直接 `add` 一条不在 6 槽位内的偏好（Zod）**不改变 digest、不产生新 profile/inject** —— 这是 #163（画像覆盖面）的实际表现，非注入链路故障。
- 第一句话后 profile/inject 正常出现，无需提供 tail -30。
- AC9 重试于限流恢复后完成（10:49Z 左右），会话 turn=6，assistant content 块为 `[reasoning, text]`；判定基于 text 块，reasoning 中的 "Prettier" 不计入违反。
- **四步全部通过**。
