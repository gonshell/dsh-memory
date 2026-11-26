---
doc: REVIEW-2026-11-26-Sprint2-recheck2
zentao: story #17 / #19 / #6 / #9；bug #74~#81（复审二轮）、#59~#73（首轮）
version: v0.10.1（HEAD 293fdfd）
status: approved
updated: 2026-11-26
owner: AI-审查
---

# Sprint 2 复审报告（第二轮，v0.10.1）[AI-审查]

- 基线：`HEAD = 293fdfd`（v0.10.1），工作区干净；修复提交 e1670d5
- 上位报告：[REVIEW-2026-11-26-Sprint2.md](REVIEW-2026-11-26-Sprint2.md)（首轮，不通过）、[REVIEW-2026-11-26-Sprint2-recheck.md](REVIEW-2026-11-26-Sprint2-recheck.md)（第一轮复审，不通过）
- 基线验证：双 tsc 通过 / build 通过 / smoke 通过；9 组运行时探针全 PASS

## 一、总体结论

**有条件通过（仅剩 P2/P3）——门禁 2 放行 v0.10.1 进入构建。**

第二轮复审修复有效，阻断项 **#74 已解除**：

```
PASS  #74 listMemories codec     items=4
PASS  #74 三字段存在              ["noise","merged_from","merged_into"]
PASS  #65 仅噪声 / 已合并          n=1 / n=2
PASS  #76 GATEWAY=descriptors    gw=19 desc=19
PASS  #76 NOARG=零参              8 个无参端点含 getConsolidationConfig
PASS  #61 矛盾→weak              {"v":"yarn","c":"weak"}
PASS  getProfile codec           projects=1 samples=1
PASS: 9 / 9
```

并且**门禁本身被证明有效**：我临时删掉 `summarize()` 的三个字段重新 build，smoke 立即变红（`expected number, received undefined`）；恢复后转绿。说明 #78 的契约断言确实守住了 #74 这一类回归。

## 二、第一轮遗留项的关闭情况

| bug | 第一轮状态 | 本轮 |
|---|---|---|
| #74 listMemories codec 回归 | 阻断 | ✅ 已修（summarize 补三字段），smoke 契约守卫生效 |
| #75 列表 ⚠噪声 | 未修完 | ✅ 表格行改"（噪声）"；⚠️ 提示文案仍带 ⚠ → **#81**（P3） |
| #76 config 端点未进客户端路由 | 未修完 | ✅ 改为 `src/endpoints.ts` 单一事实源，GATEWAY/NOARG 均从它派生；smoke 断言 GATEWAY===descriptors、NOARG===零参端点 |
| #77 项目画像降级 | 未修 | ⏳ 未在本轮修复范围（known_pit 截断、无折叠/展开全部），继续跟踪 |
| #79 noiseSamples 未渲染 | 未修 | ✅ ProfileView 增加"噪声样本（人工标记，供规则调优）"列表 |
| #72 刷新与提示 | 未修 | ✅ 用户画像区加"刷新"按钮；⚠️ "画像已更新 N 项"的自动提示仍缺（写操作后不自动重算），列为观察项 |
| #63 严格 DOM 模拟 | 未修 | ⏳ 继续跟踪（无阻塞） |
| #73 噪声正则"之类"误拦 | 部分 | ⏳ 仍存在（`"之类的东西"` 正常短语被当未闭合引号），P3 继续跟踪 |

## 三、本轮新发现

| bug | 级别 | 问题 |
|---|---|---|
| **#80** | P2 | `tsconfig.client.json` 出现**重复键 `noEmit`**（新增行与已有行重复，实测 count=2），合并残留，缩进也不一致。当前不影响编译，但属配置隐患 |
| #81 | P3 | `client.tsx:538` 提示文案仍含 `⚠`；`✓ 注入` 徽章按用户"不要用图标"口径需要确认 |

## 四、门禁声明

- **是否允许建 build：是**（v0.10.1）。依据为本报告（status: approved），非历史审查。
- 放行条件：**#80 随下一批次修掉**（不改语义、仅清理重复键）；#81 同批。
- 未阻塞但需继续跟踪：#63（严格 DOM 模拟）、#72（画像自动重算提示）、#73（正则边界）、#77（项目画像增强）。
- 我不执行 close bug / task / 建 build；终态由用户确认。

## 五、给测试员的提测建议

自提测（S2 验收补测）建议重点覆盖本轮修复的链路：
1. 记忆库列表在真机可加载，三列标记（已合并到 #N / 合并产物 / 噪声）可见；
2. "仅噪声/已合并/隐藏噪声"筛选各返回正确条数；
3. 认知 Tab 刷新按钮、噪声样本列表、定时整理开关可回显；
4. 对合并条目做回滚后，被合并条恢复 active、不再显示"已合并"。
