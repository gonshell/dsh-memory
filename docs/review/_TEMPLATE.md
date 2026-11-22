---
doc: REVIEW-<YYYY-MM-DD>
zentao: task #<taskIDs> / bug 见下表
version: <version>
status: draft | approved | obsolete
updated: <YYYY-MM-DD>
owner: AI-审查
---

# 代码审查报告 <日期>

- 基线：`HEAD = <sha>`（v<ver>），工作区干净
- 审查范围：<task 号 / 文件清单>
- 依据：story #N、task #M、AGENTS.md 铁律、rc.1 `.d.ts` 逐条对照
- 基线验证：`tsc --noEmit` 双目标 / `build` / `smoke` / 真机契约

## 一、总体结论
**通过 / 有条件通过（仅 P2/P3）/ 不通过（存在 P0/P1）**

## 二、问题清单
| 编号 | 级别 | 问题 | 文件:行号 | 证据 | 对应需求/任务 | 禅道 Bug |
|---|---|---|---|---|---|---|

## 三、逐条证据
（每条：代码片段 + 实测结果 + 期望）

## 四、门禁声明
- 是否允许建 build：**是 / 否**（否：列出阻断项）
