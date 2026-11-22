---
doc: TECH-<taskID>-<slug>
zentao: task #<taskID> / story #<storyID>
version: <version>
status: draft | approved | obsolete
updated: <YYYY-MM-DD>
owner: AI-开发者
---

# TECH-<taskID> <任务标题>

## 关联需求与验收点
- story #<id>；覆盖 AC<n> …

## 现状与约束
- 相关代码：`src/xxx.ts:行号`
- 外部契约：`.d.ts` 路径与行号（本机 rc.1）
- `[HARNESS-ASSUMPTION]` 对 upstream 的依赖假设（不改源码，仅假设并标注）

## 方案
- 接口/数据/扩展点签名
- 与 AGENTS 铁律 10-13 的一致性说明

## 失败模式与 fail-open
## 测试点（对应 AC）
## 回滚方式
