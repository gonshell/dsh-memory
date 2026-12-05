---
doc: REPORT-profile-full
zentao: story#38/#39 / case_196~#210 / bug #195/#196/#197
version: v0.15.0
updated: 2026-12-05
owner: AI-测试员
---

# 画像功能完整测试（按 story verify）

## 结论：15 条用例 10 pass / 2 fail / 3 blocked；新提 3 个 bug

| 类别 | 结果 |
|---|---|
| 画像-1 LLM归纳 | ❌ #195 |
| 画像-2 上限8 | ✅ 4≤8（但非动态归纳） |
| 画像-3 空态 | ✅ |
| 画像-4 编辑/忽略/恢复 | ⚠️ 编辑✅ 忽略旧API✅ 新T90❌#196 |
| 画像-5 保鲜 | ✅ evidence/latestAt 更新 |
| 画像-6 注入预算 | ✅ paragraph 47字 ≤600；inject userChars 40~45 |
| 画像-7 降级 | ✅ |
| 画像-8 difficulty/tier | ✅ difficulty=null 未评估 |
| 画像-9 描述段 | ✅ LLM自然措辞 |
| 规则-1~4 | ❌ #197 完全未实现（无端点） |
| 用上-1/2 | ✅ 注入被遵循；当轮指令覆盖画像 |

## 三个新 bug

| Bug | 级别 | 内容 |
|---|---|---|
| **#195** | P1 | story#38 verify 升级到 LLM 归纳 topic/value/group，实现仍是 6 槽位正则——10 主题只出 4 项 |
| **#196** | P1 | T90 忽略失效：ignoreProfileItem 返回 ok 且列表有记录，但 getProfile 画像项不消失（新旧机制混用） |
| **#197** | P1 | story#39「画像→规则」完全未实现：verify 5 条判据齐全，无任何 rule/proposal RPC 端点 |

## "如何抽取出正确画像"——当前答案
实际上**做不到**：#195 决定了画像不是从记忆 LLM 归纳的，而是 6 个正则匹配。构造 10 个主题只出 4 个，其余 6 个（PostgreSQL/Docker/RESTful/JSON日志/Redis/Tailwind）不可见。

## "如何让画像内容被用上"——已验证可用
- 首句 profile/inject 注入画像（userChars 40~45、digest 稳定）
- 模型回答**引用并遵循**画像（Biome 约定）；当轮明确反向指令时**覆盖画像**（用 Prettier）
- 这两条链路正常，是画像产品价值中唯一已跑通的部分

## 关键数据
- 画像 paragraph 47 字（预算 ≤600）
- getProfile.user 4 项、other 5 项
- 新记忆 difficulty=null（T91 未评估落地）
- 画像保鲜：新增证据后 evidence + latestAt 实时更新
