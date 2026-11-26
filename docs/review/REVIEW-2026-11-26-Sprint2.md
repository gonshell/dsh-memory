---
doc: REVIEW-2026-11-26-Sprint2
zentao: story #17 / #19 / #6 / #9；bug #59~#73
version: v0.9.2（HEAD 38fa835）
status: draft
updated: 2026-11-26
owner: AI-审查
---

# Sprint 2 代码审查报告 2026-11-26（[AI-审查]）

- 基线：审查进行中开发者连续提交，最终基线为 **`HEAD = 38fa835`（v0.9.2）**（审查开始时为 1ced6ff/v0.9.1，未提交改动期间已落地为 7c2d53c）；已对 v0.9.2 重新跑双 tsc / build / smoke，全通过
- 结论适用性：v0.9.2 在 v0.9.1 基础上只做 UI 对齐（顶部按钮/Tab 徽标/toast/整理筛选/标记噪声），**未触及本报告 #59/#60/#61/#66/#68/#70/#71/#72 的根因**，故两条基线的结论一致
- 规格唯一依据：Obsidian `dsh/03-设计/DSH-18-画像与噪声规则规格.md`（v3 设计基线，425 行，本次已从 Obsidian REST 拉取全文逐条对照）
- UI 行为基准：`docs/ux/记忆面板-原型V4.html`
- 基线验证：`tsc --noEmit` 主目标 + client 目标均通过；`pnpm build` 通过；`smoke` 通过
- 环境限制：无浏览器，UI 视觉未目测；`/root/.dsh` 不可写（sandbox）；以下结论全部基于代码 + 本机运行时探针

## 一、总体结论

**不通过（存在 P0/P1 级缺陷）——门禁 2 拒绝放行，v0.9.2 不得建 build。**

7 项必查中 **4 项不满足**：

| # | 必查项 | 结论 | 依据 |
|---|---|---|---|
| 1 | 噪声判定入库前生效、§4.1 五条正则全实现 | ✅ 入库前生效 / ⚠️ 正则与 SPEC 不完全等价（#73） | extract.ts:110-115 在 store.add 前过滤；SPEC 5 个必测用例全过；但第3/4条实现偏离 |
| 2 | 噪声三不：不进注入 / 不进画像 / 不进整理 | ✅ 三处代码级保证齐全 | searchByText + activeMemories 均带 `noise=0`；getProfile 再过滤；consolidate 两处取数均过滤 |
| 3 | 画像槽位只允许 6 个 | ✅ | profile.ts SLOTS 恰 6 个：lang/pkg_mgr/test_fw/formatter/style/avoid |
| 4 | 合并字段 merged_into / merged_from，可回滚 | ❌ 字段写入正确、**回滚不完整**；且字段对前端不可见 | #59（字段被 strict codec 剥离）、#60（回滚不清 merged_*、不支持 merge 撤销） |
| 5 | 衰减曲线没被删 | ✅ 保留且增强 | client.tsx:232 DecayCurve + T57 今天R红点/S值/偏好不衰减标注 |
| 6 | UI 不用图标 | ❌ | #64：`📁 {p.name}`、`⚠噪声` |
| 7 | 无空引用导致渲染中断（严格 DOM 模拟验证） | ❌ | #63：仓库无严格 DOM 模拟；原型 V4 中 `getElementById('projMeta')` 引用了不存在的节点（原型第804行，grep `id="projMeta"` = 0） |

另发现 6 项 AC 缺口（#61/#66/#68/#70/#71/#72）与 1 项可观察性缺陷（#69），均已在禅道提单。**#67 系我误判，已按 bydesign 关闭并在评论更正**。

## 二、问题清单（全部已提单）

| 编号 | 级别 | 问题 | 证据 | 对应 SPEC AC | 禅道 |
|---|---|---|---|---|---|
| A1 | P1 | 噪声/合并字段对前端不可见：typert strict codec 剥离 noise/merged_into/merged_from，整理筛选恒空 | describe→codec 实测三字段 false | §4.5 §5.3 / T7 | #59 |
| A2 | P1 | 合并不可回滚：rollback 无 merge 分支、restoreSnapshot 白名单不含 merged_* | consolidate.ts:113-118；rpc.ts rollback | §5.2.4 / T8 | #60 |
| A3 | P2 | 待确定判定错：两值各 2 会话仍标 strong、矛盾不触发抽屉 | 实测 `{value:"yarn",confidence:"strong",conflicts:["pnpm"]}` | §2.3.3 / T4 | #61 |
| A4 | P2 | 详情命中历史/曲线对已失效记忆仍暗示"有效命中" | 命中历史全量渲染；曲线图例"命中后抬升" | §6.7 | #62 |
| A5 | P2 | 严格 DOM 模拟缺失；原型 projMeta 空引用 | V4 html:804 | 用户必查项 | #63 |
| A6 | P3 | UI 用 emoji 图标 | client.tsx:676 `📁` | 用户必查项 | #64 |
| A7 | P2 | 列表"仅噪声/已合并"筛选恒空（与 A1 同源的前端侧） | client.tsx:471-478 | §5.3 | #65 |
| A8 | P2 | 项目画像未实现（projects 恒空、PROJECT_SLOTS 未使用、无多项目布局） | profile.ts:91 | §3.3 / T11 | #66 |
| A9 | P2 | 画像编辑/忽略 RPC 路由缺 GATEWAY_ENDPOINTS | client.tsx:31 | §2.6 / T12 | #68 |
| A10 | P3 | noise_samples 只写不读（层3反哺闭环缺失） | store.ts:564 | §4.3 第3步 | #69 |
| A11 | P2 | 定时整理端点无 descriptor，配置区不可用 | typert-spec 无 getConsolidationConfig | §6.5.2 / T14 | #70 |
| A12 | P1 | 详情抽屉缺"相关（所属画像/合并关系）"等区块 | client.tsx DetailDrawer | §6 / T9 T17 | #71 |
| A13 | P2 | 画像手动刷新与"已更新 N 项"提示缺失 | ProfileView 无刷新入口 | §2.6 / T12 T13 | #72 |
| A14 | P2 | 层1正则与 SPEC 文本不等价（吗/呢限定句尾、残句规则过宽） | noise.ts:16,20 | §4.1 第3/4条 / T5 | #73 |

## 三、逐项必查证据（摘要）

### 必查1 — 入库前生效
`extract.ts:110-115`：`result.filter(c => noiseGate(c.text).ok)` 在 `extractCandidates` 返回前执行，`index.ts` 的捕获链再对返回结果 `store.add`。**门在写入前**，不是事后打标。
SPEC §4.1 五个必测用例实测：4 个符合期望；第 2/3 条正规意图句正确放行。规则文本偏差见 #73。

### 必查2 — 噪声三不
- 注入：`store.searchByText` SQL 带 `m.noise = 0`；`store.activeMemories()` 带 `noise = 0`（inject.ts 的偏好直取与 recall 都走这两处）。
- 画像：`rpc.getProfile()` 再 `filter(m => !m.noise)`，`aggregateProfile` 内部再判一次。
- 整理：`consolidate.ts` 取数用 `activeMemories()` 与 `memoriesWithoutAnchor()`，两者 SQL 均带 `noise = 0`。

### 必查4 — 合并字段
写入正确：`consolidate.ts:117-118` `setMergedFrom(keep, [away])` / `setMergedInto(away, keep)`；实测库内 `kept#4 merged_from=[5]`、`away#5 state=tombstone merged_into=4`。
问题两点：① RPC 层不输出（#59）；② 回滚不清（#60）。

### 必查5 — 衰减曲线
`DecayCurve` 仍在且被增强：标题"衰减曲线"、横轴"距上次复习的天数"、纵轴"记住的概率"、100/50/0 刻度、图例、S 值、"今天 R=x%"红点、偏好"不衰减"标注。**未删**。

### 必查7 — 严格 DOM 模拟
我尝试用 react-dom/server + stub DOM 做严格模拟，发现 client 各视图在服务端渲染下 `useSyncExternalStore` 抛 `Cannot read properties of null`——这是 react-dom/server 与 client 侧的 hook 限制，**不能据此判定产品缺陷**，故只作为"验证手段受限"记录。真正的证据在原型：`getElementById('projMeta')` 引用的节点不存在（原型 804 行），且 `projList` 无空值保护。产品侧 React 无 getElementById，但仓库缺回归测试 → #63。

## 四、门禁声明

- 是否允许建 build：**否**。阻断项：A1(#59)、A2(#60)、A12(#71) 为 P1。
- 修复后需重新审查 → 通过/有条件通过（仅 P2/P3）方可进入构建。
- 我不执行 close bug/task；终态由用户确认。

## 五、复核更正记录

- #67：我初审判断"整理流程会锚定补全噪声记忆"，复核 store.ts:626-628 发现查询已带 `noise=0`，**判断有误，已按 bydesign 关闭**并在评论写明代码依据。后来改进项（整理报告列出"噪声跳过 N 条"）保留为观察项。
