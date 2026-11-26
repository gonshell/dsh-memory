---
doc: REVIEW-2026-11-26-Sprint2-recheck
zentao: story #17 / #19 / #6 / #9；bug #74~#79（复审新发现）、#59~#73（首轮）
version: v0.10.0（HEAD 7163aad）
status: draft
updated: 2026-11-26
owner: AI-审查
---

# Sprint 2 复审报告（v0.10.0）[AI-审查]

- 基线：`HEAD = 7163aad`（v0.10.0），工作区干净；修复提交为 49a4c7b
- 对照：首轮 [REVIEW-2026-11-26-Sprint2.md](REVIEW-2026-11-26-Sprint2.md) 的 14 条问题（#59~#73）
- 基线验证：双 tsc 通过 / build 通过 / smoke 通过 —— **注意 smoke 通过不代表契约正确**（见 #78）
- 方法：逐条读修复 diff + 本机运行时探针（构造 MemoryRemote、调 descriptor 的 strict codec、跑 consolidation、跑 noiseGate 边界）

## 一、总体结论

**仍不通过（存在 P1 级缺陷）——门禁 2 继续拒绝放行 v0.10.0。**

原因：**#59 的修复引入了一个更严重的回归**。descriptor 声明 `noise/merged_from/merged_into` 为**必填**，但 `summarize()` 仍未输出这三个字段 → `listMemories` 的 strict result codec 直接抛 `invalid_type`。修复前是"字段缺失、UI 看不到标记"，修复后变成 **整条 listMemories 端点失败、记忆库列表完全不可用**。实测：

```
summarize 实际输出字段含 noise/merged? false
strict codec 校验：FAIL → {"code":"invalid_type","path":["items",0,"noise"],"message":"Invalid input: expected number, received undefined"}
```

## 二、首轮 14 条的复审结果

| 原 bug | 修复情况 | 复审结论 |
|---|---|---|
| #59 字段剥离 | 改 typert-spec schema（+4 处 `memorySchema.extend`） | ❌ **修复无效并造成回归** → 新 **#74**（P1） |
| #60 合并不可回滚 | rpc.ts 增 `consolidate:merge-away` / `consolidate:merge` 两个回滚分支；store restoreSnapshot 白名单加 merged_*/noise/anchor | ✅ 实测 `{rollbackOk:true, state:"active", merged_into:null}` |
| #61 待确定判定 | `strong = top.sessionCount >= 2 && !topConflict` | ✅ 实测两值各 2 会话 → `confidence:"weak"`, conflicts=["pnpm"]` |
| #62 失效图例 | DecayCurve 对非 active 条目换文案"该记忆已失效…仅供回溯" | ✅ |
| #63 严格 DOM 模拟 | 未动 | ❌ 仍缺（未修，沿用） |
| #64 去 emoji | 项目卡片 📁 已移除 | ⚠️ **未修完**：列表 scope 列仍 `⚠噪声` → **#75** |
| #65 筛选恒空 | 随 #59 一起改 | ❌ 受 #74 牵连，端点已不可用 |
| #66 项目画像 | getProfile 增 projects 分组 | ⚠️ **降级实现**：仅有 tech_stack 单值、known_pit 用 `slice(0,40)`、无折叠/展开全部 → **#77** |
| #68 前端端点 | GATEWAY_ENDPOINTS 补 3 个 profile 端点 | ⚠️ **未修完**：漏 getConsolidationConfig/setConsolidationConfig → 定时整理配置区仍不可用 → **#76** |
| #69 noiseSamples | 后端返回 ✅（codec 校验 PASS） | ⚠️ UI 未渲染 → **#79** |
| #70 config descriptor | typert-spec 补 get/setConsolidationConfig | ✅ 后端就绪（前端路由见 #76） |
| #71 详情"相关"区块 | client.tsx 加 相关 区块（所属画像/合并关系/锚点） | ✅ |
| #72 刷新与提示 | **未修**（仍无刷新按钮、无"画像已更新 N 项"） | ❌ 并入 **#76** |
| #73 噪声正则 | 改了 QUESTION/DANGLE 两条 | ⚠️ 部分：`("之类的东西" 仍被误拦（正常引号框起的短语触发"未闭合引号"）→ 并入 #75 之后的独立观察，未单独提单 |

## 三、复审新发现（已提单）

| bug | 级别 | 问题 |
|---|---|---|
| **#74** | P1 | #59 修复未生效：schema 必填但 summarize 不输出 → listMemories strict codec 抛错，记忆库列表全挂 |
| #75 | P2 | #64 未修完：列表仍输出 "⚠噪声" |
| #76 | P2 | #68 未修完：config 端点未进客户端路由表，定时整理配置区不可用；#72 的刷新/提示仍缺 |
| #77 | P3 | 项目画像降级：known_pit 截断、无折叠/展开全部 |
| #78 | P2 | smoke 门禁盲区：不校验 `result.create().parse()`，导致 #74 这种契约错误 CI 全绿 |
| #79 | P3 | noiseSamples 后端有了但 UI 没展示 |

## 四、门禁声明

- 是否允许建 build：**否**。阻断项 **#74**（P1）。
- #74 修好后，若 #76 一并修掉（前端路由漏端点会导致真机 UI 挂起），可进入"有条件通过"。
- 终态（close bug / 建 build）由用户执行。

## 五、给开发者的最短修复路径

1. **#74**：`summarize()` 补 `noise: row.noise, merged_from: row.merged_from, merged_into: row.merged_into`（一行三字段）；同时 **#78** 在 smoke 里加 `result.create().parse(remote.listMemories(...))`，让同类错误下次能红。
2. **#76**：把 `GATEWAY_ENDPOINTS` 改成从 `typert-spec` 的 descriptor 名单派生（消除手工漏项根因），并把 `getConsolidationConfig` 加进 `NO_ARG_ENDPOINTS`。
3. **#75**：`⚠噪声` → `噪声`。
4. 次轮（#77/#79/#72 刷新与提示/#63 DOM 模拟）可放到下一批次。
