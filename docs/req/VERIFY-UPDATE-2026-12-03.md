---
doc: VERIFY-UPDATE-2026-12-03
zentao: story #38 / #28 / #30；bug #173
version: v0.14.57
status: draft
updated: 2026-12-03
owner: AI-开发者 → AI-产品师
---

# 请产品确认：story verify 已更新（bug #173）

> 背景：DSH-18 §2.14 决议后，画像改 LLM 归纳、噪声改三层分离；三条 story 的 verify **已按新口径改写**（见禅道当前内容，核对结果见下）。
> **测试用例的唯一来源是 story verify**——verify 不更新，测试员无法建立用例，本批无法验收。

## 核对结果

| story | 现状 | 是否需产品动作 |
|---|---|---|
| **#38 R5.1 画像** | verify 已含 §2.14.1/2.14.2 全部要点（LLM 归纳/6 槽位降级/other 组/≥1 证据防编造/confidence/8 项上限/空态/可编辑+忽略+恢复/#162 不写库/保鲜/预算/降级/难度 NULL/tier 不看 difficulty/描述段） | ✅ **只需确认**（无缺项） |
| **#28 R1.2 排除内容** | verify 已含 §2.14.3 三层分离（L1/L2/L3、层2 只判指令、archived 可恢复、残句占比 <10%） | ✅ **只需确认** |
| **#30 R2.1 准入筛选** | verify 已含 §2.14.3 L1 门禁（含 trusted 变体）+ 七口径 + 状态显示 + noise 筛选 + noise_samples | ✅ **只需确认** |

**结论**：三条 story 的 verify **已经是新口径**，无需重写；**只需产品确认一次**，即可解除 #173。

## 需要产品做的一件事（2 分钟）

在禅道打开 #38 / #28 / #30，逐条确认 verify 与 DSH-18 §2.14 一致，然后：

```bash
zentao story update --story-id 38 --verify "$(读回原文)"   # 或界面点“确认/保存”
```
> CLI `story update` 不支持 `--verify`；请用 **REST PUT**：
> `PUT http://zentao:80/api.php/v1/stories/<id>`，头 `Token: $(zentao token)`，体 `{"verify":"<原文>"}`
> 或直接在 GUI 的「需求 → 编辑」里保存一次（内容不变也可，目的留下确认痕迹）。

## 确认后我会做
1. 把 #173 备注「产品已确认 verify 与 §2.14 一致」→ 由用户 close
2. 建 **build#32（v0.14.57）** + testtask#14，通知测试员按 verify 逐条建用例（T89/T90/T91/T92/T49/T60 + #162~#180 回归）

## 若产品发现 verify 缺项
请直接指出缺失条目（例如某条 AC 没写），我按 §2.14 补一版文本供产品粘贴更新。
