---
doc: REPORT-Sprint2-2026-11-25
zentao: testcase #37~#55 / execution #5 / bug #55~#57
version: v0.7.1
status: draft
updated: 2026-11-25
owner: AI-测试员
---

# Sprint2 测试报告（NOISE/PROF/INTEG/DETAIL，19 条用例）

## 环境
- dsh-harness-test v0.7.1（web 正常），禅道用例 case_37~#55 挂需求 #35~#46、迭代 #5
- 依据：Obsidian `dsh/03-设计/DSH-18-画像与噪声规则规格.md` §4.1、§7 T11~T17（唯一权威，2026-11-25 起本地副本已删除）；docs/ux/记忆面板-原型V4.html

## 重点验证结果

| 重点项 | 结果 | 证据 |
|---|---|---|
| ① 噪声不入库（5 用例） | ✅ 5/5 | noiseGate 纯函数：祈使/疑问/工具指令 ok=false；偏好/决定 ok=true；真机会话新输入"请复述…"产生记忆 0 条 |
| ② 噪声不参与注入 | ❌ **bug #55** | noise=1 的 active 记忆仍被 recall 命中（searchByText 缺 noise=0）；真机 injections 近 30 条中 8 条噪声文本 |
| ③ 删除记忆后画像重算并提示 | ❌ **bug #57** | getProfile 实时聚合 ✓（合并 #18→#14 后 evidence 自动少 18）；但前端无重算/提示逻辑（client.tsx 无相关代码） |
| ④ 整理报告五组齐全 | ❌ **bug #56** | consolidate 仅返回 {flagged,merged,archived,skipped}；锚定补全/噪声识别/待确认三组完全缺失；10/16 记忆被 skip |
| ⑤ 详情衰减曲线存在 | ✅ | client.tsx:209/321 DecayCurve 存在（T57 实现） |
| ⑥ 存量 31 条整理回归 | ❌ 同 bug #56 | 明显噪声 5 条（id 4/11/24/30/31），noise=1 计数 0，整理未识别存量噪声 |

## 其他用例覆盖
- 画像 6 槽位（PROF-1~6）：getProfile 用户画像 4 槽位有值、paragraph 正确、conflicts 记录；项目画像空（scope=project 数据链路已建但无数据）
- 噪声不参与画像（NOISE-5）：getProfile 代码 `activeMemories().filter(m=>!m.noise)` ✓
- 合并可追溯（INTEG-5）：consolidate merged=[{keptId:14,mergedIds:[18]}] ✓；报告展示不足（bug #56）

## 结论
- 通过：噪声门禁（新输入）、画像实时聚合、衰减曲线、噪声不参与画像
- 阻塞缺陷：bug #55（sev1，噪声仍进注入）、#56（sev2，报告五组缺三组+存量不识别）、#57（sev2，前端无重算提示）
- 所有 bug 均 active，**未关闭**，终态由用户执行
- 正式禅道报告由用户在 GUI 从测试单生成
