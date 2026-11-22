# T30~T37 UI 任务测试报告（v0.5.13）

> 环境：dsh-harness-test（SSH root@dsh-harness-test，web 3079，dsh-memory@0.5.13，bundle 2026-11-22 08:39）。
> 方法：① 逐条读禅道任务 desc 得出验收点；② 读源码逐项核对实现；③ 真机 RPC 调用验证数据接口；④ 真机会话验证命中链路（bug#36 修复后）。
> 纪律：仅测试与提交证据，任务 finish/close、bug close 一律由用户执行。

## 逐任务结论

| 任务 | 验收点（desc 摘要） | 实测 | 结论 |
|---|---|---|---|
| T30 版本号Node半 | getVersion RPC 返回真实版本、修漂移 | RPC getVersion → {version:"0.5.13"}，PLUGIN_VERSION 单一来源（require package.json），无硬编码漂移 | ✅ 通过 |
| T31 版本号浏览器半 | footer 显示版本、品牌左版本右 | client.tsx:601-622 加载 getVersion 写入 state，footer 左"dsh-memory · 记忆面板"右版本号/失败"版本未知"；bundle 含标记 | ✅ 通过（代码层） |
| T32 命中趋势折线图 | 纯SVG折线+面积、clamp高、720宽居中、ResizeObserver标签密度、hover tooltip、空态 | client.tsx:455-503 polyline+polygon(area)+ResizeObserver+step 密度+hover hint；高度 JS clamp(120,22vh,220) 等价；无图表库 | ✅ 通过（代码层） |
| T33 诊断语义+表格 | 三组改名+含义+建议、#id→表格行、空态、getDiagnostics返回摘要 | client.tsx:508-512 三组语义文案；getDiagnostics 真机返回 {id,text,kind,updatedAt} 对象数组（无需N+1）；neverHit=7、longUnused=0、lowValue=0（空态可显示） | ✅ 通过 |
| T34 就地归档/固定 | 行内归档/固定复用mutateMemory、行消失+toast、查看详情→跳转+返回、批量归档确认 | client.tsx:515-534/580-595 实现就地操作与本地行移除、fromInsights 返回、批量确认；mutateMemory 端点真机 OK；写操作审计已验证 | ✅ 通过（代码层+RPC） |
| T35 详情六字段人话 | 来源会话显示标题+时间+id前8+第N条+[查看原文]；有效期语义；被使用/跨会话拆分；难度折叠；origin中文 | 有效期✓、被使用/跨会话✓、高级折叠✓、origin中文✓；**来源会话缺标题+时间，[查看原文]降级为纯文字，source_event_seq 恒 null** | ❌ 未达标 → bug #38 |
| T36 命中历史人话 | 时间+会话+结果(用于回答/仅召回/创建)+稳定性变化；无grade裸数字；空态 | 稳定性变化✓（score_snapshot "3.0d→4.0d"）、无grade裸数字✓、空态✓；**缺"会话"与"创建"结果类型**（reviews 表无 sessionId/创建标记） | ❌ 未达标 → bug #39 |
| T37 曲线标注 | 标题"衰减曲线"、横轴"距上次复习天数"+中文刻度、纵轴"记住概率"+100/50/0+淡网格、图例、图下说明 | client.tsx:220-249 标题✓、轴标题✓、刻度100/50/0✓、网格线(顶+中)✓、图例(实线/橙点)✓、图下说明✓；不改算法✓ | ✅ 通过（代码层） |

## 关键真机数据佐证
- getVersion：{"version":"0.5.13"} ✓
- 端点全通：getStats / getDiagnostics / listMemories / previewRecall / getMemory / getHitHistory / getAudit / getHitTrend / getRecentSnippets / getVersion / mutateMemory（10+）
- 命中链路（bug#36 修复后真机验证）：新会话首句"我们之前决定用什么包管理器？请复述…"→ getStats totalReviews=2、usedInAnswer=2、used=2、hitRate=0.041；命中记录 mem#6 score_snapshot="3.0d→4.0d"
- getDiagnostics：neverHit=7 条摘要对象，longUnused/lowValue=0（空态）
- 测试前基线总记忆 10 条（ltm4/mtm6/archived1），测试后 11 条

## 发现的问题
- bug #38（sev3/pri2）：T35 来源会话/事件缺标题+时间、查看原文降级、事件序号恒 null
- bug #39（sev3/pri2）：T36 命中历史缺"会话"与"创建"结果类型

## 局限说明
- 无浏览器 DOM/screenshot 能力：T31/T32/T34/T35/T37 的**视觉渲染与交互**（折线图观感、tooltip hover、折叠展开、跳转按钮、字体图标）只能做代码层核对，需人工在 UI 目测确认。
- 我未对任何禅道 task 执行 start/finish/close；T30~T37 当前禅道状态为 doing，是否完成由用户确认。
