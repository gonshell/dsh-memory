---
doc: REVIEW-2026-11-26-Sprint2-recheck3
zentao: story #17 / #19 / #6 / #9；bug #80 / #81（复审二轮放行条件）、#74~#81 / #59~#73（历史）
version: v0.10.2（HEAD fca09cc）
status: approved
updated: 2026-11-26
owner: AI-审查
---

# Sprint 2 复审报告（第三轮，v0.10.2）[AI-审查]

- 基线：`HEAD = fca09cc`（v0.10.2），工作区干净；修复提交 35d62a6
- 上位报告：[REVIEW-2026-11-26-Sprint2-recheck2.md](REVIEW-2026-11-26-Sprint2-recheck2.md)（第二轮，有条件通过）
- 基线验证：双 tsc / build / smoke 全通过；**12 组运行时探针全 PASS**（含上轮 9 项回归 + 本轮 2 项放行条件 + 噪声 5 用例）

## 一、总体结论

**通过（无阻断项）——门禁 2 放行 v0.10.2 进入构建。**

本轮放行条件 #80 / #81 已闭合，且上一轮放行的 7 项回归全部保持：

```
PASS  #74 listMemories codec     items=4
PASS  #74 三字段                  noise/merged_from/merged_into
PASS  #65 仅噪声/已合并
PASS  #76 GATEWAY=descriptors    gw=19
PASS  #76 NOARG=零参
PASS  getProfile codec           projects=1 samples=1
PASS  #61 矛盾→weak
PASS  #80 无重复 noEmit           count=1
PASS  #80 JSON 可解析             ok
PASS  #81 client 无 ⚠             count=0
PASS  #81 噪声文案用「噪声」
PASS  #73 SPEC 五用例
PASS: 12 / 12
```

#60（合并回滚）单独验证：合并组数 1，回滚后 `awayState:"active"`、`awayMergedInto:null` → PASS。

## 二、本轮修复核对

| bug | 修复内容 | 复审结论 |
|---|---|---|
| #80 | `tsconfig.client.json` 删除重复 `noEmit`（实测 count=1）、缩进统一、JSON 可解析 | ✅ |
| #81 | `client.tsx` 提示文案 `⚠噪声` → `「噪声」`；实测 client.tsx 中 ⚠ 出现次数 0 | ✅ |

## 三、一处需要说明的配置变更（本次不判缺陷，记录在案）

本轮 #80 修重复键时，`tsconfig.client.json` **同时删掉了 `lib: ["ES2022","DOM"]` 与 `types: ["react","react-dom"]`**（diff 可见）。这**不是清理重复键的必要动作**，属于顺带改动。我实测确认**当前不影响类型检查安全**：

- 探针：在 client.tsx 临时加入 `React.MouseEvent` / `HTMLElement` / `ResizeObserver` / `window.innerWidth` / `setTimeout` 的用法 → `tsc -p tsconfig.client.json` **0 error**（说明 DOM 与 React 类型仍可见，因 `@types/react` 自带 DOM 引用）；
- 反向验证：临时写入 `export const __bad: number = 'str'` → 正确报 `TS2322`，说明检查确实在生效；
- 探针改动已全部还原，工作区干净。

**建议（不阻塞）**：把 `lib`/`types` 加回，显式声明客户端环境，避免依赖 `@types/react` 的隐式 DOM 引用这一层耦合。可作为 P3 观察项，下次改 tsconfig 时一并处理。

## 四、仍未关闭的跟踪项（均不阻塞构建）

| bug | 级别 | 内容 | 建议 |
|---|---|---|---|
| #63 | P3 | 严格 DOM 模拟回归测试缺失（原型 `projMeta` 空引用教训） | 下批次补 test/dom-sim |
| #72（部分） | P3 | 画像"删除记忆后自动重算并提示 N 项"仍缺 | 下批次 |
| #73（部分） | P3 | `"之类的东西"` 正常短语仍被判未闭合引号 | 下批次调正则 |
| #77 | P3 | 项目画像 known_pit 用 slice(0,40)、无折叠/展开全部 | 下批次 |
| — | P3 | `tsconfig.client.json` 建议恢复显式 lib/types（见 §三） | 观察项，未提单 |

## 五、门禁声明

- **是否允许建 build：是**（v0.10.2）。依据为本报告（status: approved）。
- 无阻断项；上述跟踪项不构成放行条件。
- 我不执行 close bug / task / story / 建 build / 打 tag；终态由用户确认。

## 六、给测试员的提测建议（与二轮一致，可直接复用）

自提测（S2 验收补测）：
1. 记忆库列表真机可加载，三处标记（已合并到 #N / 合并产物 / 噪声）可见；
2. "仅噪声/已合并/隐藏噪声"筛选条数正确；
3. 认知 Tab 刷新按钮、噪声样本列表、定时整理开关可回显；
4. 合并回滚后被合并条恢复 active 且不再显示"已合并"。
