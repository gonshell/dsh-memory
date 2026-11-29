---
doc: REPORT-v0.14.31-testtask6-RECHECK
zentao: testtask#6 / build#20 / case_104 / bug #117-#123
version: v0.14.31
status: draft
updated: 2026-11-29
owner: AI-测试员
---

# testtask#6 六项复验报告（v0.14.31 / build#20）

## 结论：5 项通过 + 1 项未修完（#122 已重新激活）

| # | 复验项 | 对应 bug | 结果 | 关键证据 |
|---|---|---|---|---|
| 1 | T45 预览===执行 | #117 | ✅ pass | preview `{candidates:15,filtered:18,duplicates:15}` = run `{added:15,filtered:18,duplicates:15}` |
| 2 | filtered 真实 | #120 | ✅ pass | 平台路径 filtered=18（一致）；兜底路径 filtered=1 |
| 3 | 导入不卡界面 | #119 | ✅ pass | 5699ms 期间并发 10 次请求全响应（296~764ms）；观测到 `progress.running=true` |
| 4 | zstd 兜底多帧 | #118 | ✅ pass | 3 帧构造文件：source=zstd、unimported=1、candidates=1、added=1（非静默 0） |
| 5 | 项目「已知陷阱」 | #123 | ✅ pass | slots 含「已知陷阱」：seed-web(zod 版本冲突)、seed-project(FTS5 版本号查询) |
| 6 | 错误重试 | #122 | ❌ **fail** | LibraryView(722)→loadList ✓；**InsightsView(1302)→loadList ✗ 应 loadInsights** |

## 重点说明

### 1. T45 预览诚实（#117 已修）
修复前后对比：
- 修复前：preview candidates=15 → run added=6（偏差 60%）
- 修复后：preview candidates=15 → run added=15（**完全一致**），duplicates 也从 3/12 差异变为 15/15 一致

### 2. filtered 真实（#120 已修）
修复前结构性恒 0；现在能真实反映 noiseGate 拦截：
- 平台路径：30 会话 → filtered=18（18 条噪声候选被拦，未入库）
- 兜底路径：独立构造含「请复述上面这句话，帮我检查一下」的会话 → filtered=1

### 3. 导入不卡界面（#119 已修）
导入期间并发探测：
```
621ms  running=true  scanned=0/30   ← 进度真实可观测
764ms  running=false scanned=30/30
359ms~549ms  其余 8 次均正常响应
```
对比修复前 bug 描述「6000 候选 141 秒且 10ms 定时器 0 次触发」。

### 4. zstd 兜底多帧（#118 已修）
本地构造 3 帧 zstd（header+2 事件）会话文件，无平台服务：
- `source='zstd'`（走兜底路径）
- `unimported=1`（多帧完整解压后可识别）
- `candidates=1, filtered=1, added=1`（不再静默 0）

### 5. 项目「已知陷阱」（#123 已修）
`getProfile.projects[].slots` 实际数据：
- seed-web: `{"技术栈":"React、Vite","已知陷阱":"构建时 zod 版本冲突会导致类型报错"}`
- seed-project: `{"技术栈":"FTS5、SQLite、Node.js、Vite","团队约定":"测试用 Vitest","已知陷阱":"测试样例项目：FTS5 对版本号查询会报语法错误，需先转义"}`

### 6. 错误重试（#122 只修一半 → 已重新激活）
- `LibraryView`（client.tsx:722）→ `loadList()` ✓ 已修
- `InsightsView`（client.tsx:1302，函数定义 1277）→ `loadList()` ✗ **应为 loadInsights()**
- #122 原文明确写「InsightsView 错误 → loadInsights()」，故重新激活

## 环境
- 部署 sha 与本地一致（962cb48d…），v0.14.31
- 测试后已撤销导入：active 46→46，unimported 恢复
- 本地构建/ smoke 均 exit=0

## 纪律
- #117/#118/#119/#120/#123 验证结论已回填（建议关闭，由用户执行）
- #122 已重新激活（未修完）
- 未 close 任何 bug；未建 build
