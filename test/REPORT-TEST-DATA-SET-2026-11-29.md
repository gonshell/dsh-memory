---
doc: REPORT-TEST-DATA-SET
zentao: testcase #89/#91/#94
version: v0.14.24
status: final
updated: 2026-11-29
owner: AI-测试员
---

# 测试数据集构建与复验报告

## 构建成果（test/seed/）
- TEST-DATA-SET-DESIGN.md：场景矩阵（画像6槽位/项目画像/噪声/合并/锚定/原文校验/自动整理/边界，约126条）
- seed-feature.mjs：L1功能集 58 条（本地已验证生成）
- seed-scenario.mjs：L2场景集 93 条（本地已验证生成）
- link-active-session.mjs：创建活跃会话并回填 __ACTIVE__ 样本
- reset-and-seed.sh：一键重置+生成

## 数据集落地
- L1/L2 数据库已在测试环境生成并导入 web 默认库：L1 58 条、L2 93 条全部导入成功
- 活跃会话 session-323d2cb3 已创建并回填 4 条原文校验样本
- 项目样本 seed-project / seed-web 各含技术栈/约定/lesson 已知陷阱

## 复验结果
| 用例 | 结果 | 证据 |
|---|---|---|
| B6 原文校验 | **pass** | consolidate 预演 flagged=1：id135「token 重叠率 9%（<15%），疑似漂移」，活跃会话样本生效；diag memory-verify 有 llm/ok |
| C3 项目画像 | **pass** | getProfile projects=3；seed-project/seed-web 描述段含已知陷阱（FTS5版本号查询 / zod版本冲突） |
| B4 自动整理 | blocked（环境） | 45 条阈值样本已构造导入，diag 历史有 auto-consolidate（merged34/merged2）证明可用；RPC 会话 turn/end 回调不稳定触发新记录，需真实 GUI 会话复验 |

## 结论
- 系统化数据集解决了 2/3 个 blocked（原文校验、项目画像）；剩余 1 个（自动整理）属 harness 会话回调触发机制，需 GUI 复验
- 数据集可重复生成（seed 脚本），不再依赖累积垃圾库
- 未 resolve/close 任何 bug；终态由用户执行
