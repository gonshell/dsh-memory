---
doc: RELEASE-v0.14.53
zentao: 批次 R1.4/画像/噪声；bug #136~#160；build#31；testtask#13
version: v0.14.53（冻结版，待测试）
status: candidate
updated: 2026-12-03
owner: AI-开发者
---

# Release Candidate · dsh-memory v0.14.53（批次冻结版）

## 依据
- 审查：REVIEW-2026-12-03-v0.14.53 **approved**（无 P1/P2；仅 #159/#160 P3 转下一迭代）
- 测试：testtask#13（build#31）待执行
- 构建：build#31 / v0.14.53；sha256 `5d9a4bef3eb7a827`；tag `v0.14.53`（commit `9de874e`）

## 本批内容（R1.4 抽取 + 画像/噪声修复）
- T86/T87/T88：LLM 抽取（memory-extract，8s/300tok，校验/降级/成本控制/串行队列/约定补提/extractMode/旧记忆清理）
- 画像：#142A 缓存污染修复（digest prompt 版本 + 模板相似度 + prompt 禁复述）、#142B「其他重要认知」区块
- 噪声/约定：#136~#158 收敛为**决策表**（docs/tech/TECH-memory-linguistic-decision-table.md）：位置 + 强疑问词 + 陈述证据 + trusted LLM 路径
- 运维：#144 噪声判定游标覆盖、#145 来源追溯、#146/#150/#152 preflight 发布检查
- 端点 30→32；preflight PASS

## 已知 P3（下一迭代，不阻断）
- #159：约定问句含证据词（这个接口怎么使用？）可能入库
- #160：trusted 祈使口语变体（看下这个报错）可能放行
- #135：story#52 verify 编号需产品更新（非代码）

## 发布动作（用户执行）
- 测试通过后：close #136~#158 已 resolved、#157/#158；#159/#160 视测试确认；创建 release（build#31 / v0.14.53）。
