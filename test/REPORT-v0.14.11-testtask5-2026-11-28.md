---
doc: REPORT-v0.14.11-testtask5
zentao: testtask #5 / testcase #67~#79 / bug #101/#102
version: v0.14.11 (build#9)
status: draft
updated: 2026-11-28
owner: AI-测试员
---

# testtask#5 执行报告（v0.14.11）

## 环境核对
- 本地/环境均 v0.14.11；部署产物 MD5 与本地一致（index.mjs ef498e1b…、client.js a90aa997…）
- testtask#5 已推进为 doing；build#9、commit 505cfb1/08eef15
- 注：环境产物已是 v0.14.11 且 sha 与 build#9 一致，无需 docker restart 即可测

## 执行结果（13 条用例 case_67~#79，结果已回填禅道）
| 段 | 结果 |
|---|---|
| A1/A6/T72 自然中文、无「由模型生成」 | pass（真机 paragraph 正常） |
| A4 LLM 不可用静默模板 | pass（不报错） |
| A2 weak「（待确认）」/ A3 项目陷阱 / A5 二次缓存 | **blocked**：环境未配置 llmProfile，LLM 未启用，generateProfileParagraph 恒 source=template；需启用 LLM 环境复验（非产品 bug） |
| B7~B10 图表自适应（Bug#101） | pass（代码层：viewBox 动态=容器宽、字号10/线宽1.6 不缩放、衰减曲线同样；800→1920 与 150% 缩放清晰度需浏览器目测） |
| C11~C13 回归 | pass（整理两步/勾选/撤销、能力开关/锚点、就地抽屉/XSS 静态断言） |

## Bug 状态
- bug #101（resolved）：验证结论已回填备注，静态通过，视觉需目测
- bug #102（resolved）：验证结论已回填，LLM 相关三项因环境 block，待启用 LLM 复验
- **未 resolve/close 任何 bug**；终态由用户执行

## 局限
- 无浏览器 DOM/截图：B 段实际渲染清晰度、缩放观感需人工目测
- LLM 未启用：T72 的 LLM 路径（weak 标记/项目陷阱/缓存）未覆盖率
