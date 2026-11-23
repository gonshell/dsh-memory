---
doc: REPORT-v0.5.16-testtask1
zentao: testtask #1 / build #2 v0.5.16
version: v0.5.16
status: draft
updated: 2026-11-22
owner: AI-测试员
---

# 测试报告：v0.5.16 testtask#1（第一轮）

## 测试范围
- testtask #1：T30~T37 全部 UI 任务 + bug #32~#48 回归
- 环境：dsh-harness-test，v0.5.16（getVersion 实测=0.5.16，无版本漂移），web 3079 正常
- 方法：RPC 真机会话 + 专项脚本（本地 dist）+ 代码核对

## 自动化/真机验证结果

| 项 | 结果 | 证据 |
|---|---|---|
| T31 getVersion=0.5.16 且与 package.json 一致 | **pass** | getVersion RPC 返回 0.5.16 |
| bug#36 会话级注入闭环 | **pass** | 新会话 session-7a8af23e：injected 62→70，reviews 3→4，usedInAnswer=4，turn completed |
| bug#40 memory_add 工具去重 | **pass** | 同文两次 execute → 两次均 id=1，未新增第二条 |
| bug#46 工具写入审计 | **pass** | audit_log 新增 add/origin=manual |
| bug#47 单 token 不强化 | **pass** | confirmUsedInAnswer('顺带提到 Kubernetes') → 0 条强化 |
| bug#37 archived 恢复 | **pass** | archive→state=archived，restore→true→state=active |
| bug#44 创建归因 session_id | **pass** | logReview 写入 session_id=session-abc，reviewsOf 读回一致 |
| bug#45 转义统一 | **pass** | wrapUntrusted 中 `<script>` → `\u003cscript>`，无原始脚本标签 |

## 真实使用场景测试（第二轮，纠正"短路"问题）
**问题纠正**：第一轮我用 `defs['memory_add'].execute()` 直接调工具（短路了 Agent 决策链），也用 RPC 直接建会话。按用户要求改用**真实会话让 Agent 自主调用工具**。
- headless 路径调查：`dsh headless` 的 profile **未加载 dsh-memory**，且**缺 LLM API key**（web 用 workbuddy 登录态，headless 无法复用）→ 环境不支持 headless 真实对话（事实，非偷懒）。
- 采用 web 环境 `session/prompt` 发**自然语言**，由 Agent 自主决策调用工具（已验证可行）：
  - **#40 工具去重（真实场景）**：会话请 Agent 调用 memory_add 存"决定统一使用 Vitest…"→ 产生 #23；再发相同内容 → **未产生第二条精确重复** ✅
  - **#46 工具审计（真实场景）**：#23 的 audit = `add / origin=manual` ✅
  - **bug#36 会话级注入（真实场景）**：injected 62→70、reviews 3→4、turn completed ✅
- 结论：真实 Agent 决策链下，#36/#40/#46 均通过（与第一轮直调结果一致，补上了场景覆盖）。

## UI 检查（能自证的已自证，纯视觉待人工）
1. **已从部署 bundle 解码并逐项核对文案/结构（22/22 OK）**：T31 版本未知/footer；T32 折线图标题+实线虚线图例+polygon+ResizeObserver；T33 三组语义+空态；T34 返回全局洞察+归档；T35 已固定为长期/当前有效/已失效/跨会话/中文 origin；T36 创建归因/还没被用过/稳定性变化；T37 衰减曲线/距上次复习天数/记住的概率/实际命中图例。控件计数：polygon×1、ResizeObserver×1、details(折叠)×1。
2. **仍需人工目测**（无浏览器 DOM/截图）：颜色/间距/hover 悬浮实际效果、折线图观感、跳转按钮点击流程。清单见 `test/UI-VISUAL-CHECKLIST.md`。

## 结论
- **8 项自动化/真机验证全部 pass**
- UI 视觉部分未执行（能力限制，非产品缺陷），已整理清单供人工执行
- testtask 状态：进行中（不标 done，等 UI 目测结果）
- **任务/需求/bug 的终态由用户确认执行**
