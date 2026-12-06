---
doc: REPORT-v0.16.5-testtask22-2026-12-06
zentao: testtask#22 / build#46 / bug #210（P1；复测：验证通过，待用户 close）/ story #38
version: v0.16.5（TAG v0.16.5 = commit 0d9ab56；artifact sha256 2d93c638fdec72ee…）
status: executed（#210 验收 6 条 + topic/override 数据层 + 契约/回归/真机数据 pass；0 fail；真实浏览器 UI 列用户目视）
updated: 2026-12-06
owner: AI-测试员
---

# testtask#22 执行报告 — v0.16.5（build#46，#210 画像区三分区/topic/override）[AI-测试员]

> 批次：bug #210（P1）画像区三问题——高可信项重复展示、「已手改项」无标记仍在操作列、override 与画像项 topic 无法对应。修复：三分区（标签行 only strong + pill 展开修改 / 待确认 only weak / 已手动调整 only override）、topic 按 group 默认名回填且旧 cache 写回、override 空 topic 归一与恢复/删除、endpoints 44。审查 `REVIEW-2026-12-06-v0.16.5` approved（无 P0/P1/P2；P3 不阻断）。测试数据隔离；主库零写入（只读快照/查询）。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `0d9ab56`（docs: v0.16.5 复审通过 + 冻结 build#46），`git tag --points-at HEAD` = `v0.16.5`，工作树干净 |
| 变更面 | `client.tsx`（三分区/strong pill 展开/手改区/恢复）、`profile-items.ts`（DEFAULT_TOPIC/validate/sanitize/fallback 回填）、`rpc.ts`（override 暴露/apply/delete/空 topic 归一/旧 cache 写回）、`store.ts`（仅新增 `removeMeta`，无 schema 变更）、`typert-spec.ts`+`endpoints.ts`（getProfile.overrides、deleteProfileOverride，endpoints 43→44）、新 `test/profile-overrides.mjs`；CHANGELOG/BUILDS/package |
| 复审 | `REVIEW-2026-12-06-v0.16.5` **approved**（无 P0/P1/P2；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.5.tgz`，sha256 `2d93c638fdec72ee7d3f458616481534f369337b0819a7b5fd270ed7280db950`；13 文件；`version=0.16.5`；artifact 内 `dist/index.mjs` sha256 `60a68352…`、`dist/client.js` `a5d8fd58…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc（主/client）**exit=0**；`DSH_HOME=/tmp/t22/local-diag DSH_MEMORY_DB=/tmp/t22/local-smoke/memory.db npm run test:all` → **exit=0**（smoke/render-xss/迁移 5 项/profile-injection/profile-scope-ignore/rule-proposals/profile-recalc/**profile-overrides**、noise-gate 5/5、profile-aggregate 全 PASS）；preflight → **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.5**；安装 `dist/index.mjs` sha256 `60a68352…`（=artifact）/`client.js` `a5d8fd58…`；`cordis.patch.yml` 注入行=**3**；`llmTimeoutMs=60000`；DSH web 3079→401；`apply/enter {"version":"0.16.5"}` 14:25:19 |
| 测试机 DB | 611 行 / active **27** / archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611 行/中文 MATCH=116；备份仍 **2 个**（无新增）；migrate 计数 1/1/1 无新增 |
| 测试机 items cache / overrides | `profile_items_cache` user **8 项**、project `/app` **5 项**，**两条缓存 items_json 均无 `"topic":""`**（topic 全非空）；真实 override 2 条：`formatter|`（旧空 topic 键，值 Prettier）、`lang|沟通语言`（custom topic，值 团队沟通用中文） |
| 快照 | `VACUUM INTO` 一致快照 `d5bb276d…`（只读副本，主库零写入、未重启） |

## 二、聚焦结果（独立探针 `probe-210.mjs` 42/42 PASS）

### 2.1 AC1 高可信项只在标签行、不重复 — ✅ pass

- 源码静态：旧 `dsh-memory__slotlist` 分组渲染已移除；标签行只渲染 `confidence === 'strong'` 且未被 override 命中的项；高可信项不再出现在槽位明细（无重复容器）。
- 数据层分区依据：strong/weak/override 三集合互补（探针按 client 同规则复算）。

### 2.2 AC2 手改后「已手动调整」+ 无忽略 + 出现恢复 — ✅ pass

- 已手动调整区：标记「**已手动调整**」+ 命中项 [修改]/[恢复]；**无 [忽略]**（源码片段 1340 字符内无 `ignoreItem|忽略`）。
- `profileEdit` 空 topic → override 键 `style|风格`，画像项立即变为手改值；`profileConfirmSlot(switch)` 空 topic 同样归一。
- 恢复动作调用 `deleteProfileOverride` 并刷新 `loadItems/loadProfile`。

### 2.3 AC3 [恢复] 回 LLM 原值、override 清除 — ✅ pass

- `deleteProfileOverride({group:'style',topic:'风格'})`：删除精确键 **且** 同时清旧空键 `style|` 与默认键；**user items cache 被清除**（探针 `undefined`）；再次读取 style 项回 LLM 原值「简洁」。
- custom `style|沟通风格`、无法对应 `style|数学证明排版` 均可精确删除。

### 2.4 AC4 profile_items_cache items.topic 无空串 — ✅ pass

- `DEFAULT_TOPIC` 7 组映射正确：lang 语言偏好 / pkg_mgr 包管理器 / test_fw 测试框架 / formatter 格式化工具 / style 风格 / avoid 禁忌项 / other 其他。
- LLM 返回空 topic、缺失、1 字、超 12 字 → **按 group 默认名回填**；合法 custom topic（沟通风格）保留；`sanitizeProfileItems` 读路径同样回填。
- fallback 项（6 槽位）topic 全部默认名；**旧 cache 空 topic + digest 匹配 → 读取回填默认名并写回 cache**（`items_json` 无 `"topic":""`，digest 不变）。
- **真机**：user 8 / project 5 条缓存 items_json 均无 `"topic":""`（实测空 topic 计数 0）。

### 2.5 AC5 每条 override 都能在「已手动调整区」展示 — ✅ pass

- `getProfile.overrides` 暴露全部有效 override（含 custom topic 与无法对应项）。
- 旧空 topic 键（`style|`）在隔离库验证：命中默认 topic 风格项并生效；custom topic override 精确命中 custom topic 项。
- **真机** 2 条 override 全部有展示路径：`lang|沟通语言` 命中 lang 项（值=团队沟通用中文）；`formatter|`（旧空键）按默认名匹配 formatter 项，但该 formatter 项被 ignored 过滤（`profile_ignored_v2 formatter`）→ UI「（无法对应画像项）」单列展示（有删除/恢复），符合 AC5「无法对应的 override 单独列出」。
- 未对应 override 单列源码：`（无法对应画像项）` + [删除]/[恢复] 两按钮存在（P3 记录两按钮重复）。

### 2.6 AC6 标签行可展开修改高可信项 — ✅ pass

- pill `onClick → setStrongEdit` 展开行（输入 + 确认/取消）；保存走 `saveItem → profileEdit`；取消清空。
- 标签行只放 strong（含展开入口），weak 项在待确认区操作。

### 2.7 契约 / 兼容 / 回归 — ✅ pass

| 项 | 实测 |
|---|---|
| 契约 | endpoints/descriptors/`GATEWAY_METHODS` = **44**（43+deleteProfileOverride）；`getProfile.overrides` strict codec 通过；`deleteProfileOverride` strict input/result 通过 |
| 旧 schema 兼容 | 旧 v0.16.4 `getProfile` descriptor 可解析 v0.16.5 实际结果（额外 `overrides` 被忽略，不报错） |
| DB schema | 真机快照 `main164` vs `main165` **`sqlite_master` 完全一致**（store 仅新增 `removeMeta`，无迁移） |
| 回归 | `npm test`/`test:all`（隔离）exit 0（含新增 profile-overrides）；#205 项目 items/cache、#207 UI==注入、T101 v4 通过；AC1~AC11 探针 **61/62**（唯一差异=预期 prompt 版本 3→4）；规则 AC39 探针 **59/61**（2 项=预期 endpoints 42→44）；#203 探针 **41/41** |
| 迁移幂等 | 升级 0.16.5 重启后备份仍 2 个、migrate 计数 1/1/1 无新增；611 行/active27/difficulty NULL/noise7/FTS611 不变 |

## 三、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #210 验证通过（build#46 / v0.16.5）**：已在 bug steps 追加 `[AI-测试员]` 验证结论，保持 `resolved/fixed(46)`，**未 close**（终态由用户）。
- **已知 P3（按任务不作 fail）**：saveItem 成功后未清 `strongEdit`；头部 counts 仍取 6 槽位与 LLM items 口径可能不一致；§2.14.6「超 8 项展开/收起」未实现；items 加载无「正在归纳…」占位；无法对应 override 的 [删除]/[恢复] 两按钮重复（原型亦两按钮）；`deleteProfileOverride` 只失效 user cache（项目 cache 可能残留旧 override）；`getProfile` 同步 items 不写回旧 cache topic；外部 `profileEdit` 空 topic 对 custom-topic 项无法对应；#181-6 等既有 P3。
- 附加观察（边界，P3）：旧空键与默认键同时存在时，override 应用顺序可能导致旧键覆盖新键；`deleteProfileOverride` 删除时两者一并清除（恢复结果正确），仅并存时显示值受序影响。

## 四、需用户真机 / 目视

1. **真实浏览器认知 Tab**：三分区展示（标签行 pill / 待确认 / 已手动调整）、pill 点击展开修改、手改区 [恢复]、无法对应 override 单列——数据层与源码静态已证，真实渲染/点击需用户目视（测试机无浏览器驱入口）。
2. **真机数据现状**：user 8 项（topic 全非空）+ project `/app` 5 项（topic 全非空）；override 2 条（`formatter|` 旧空键因 formatter 被 ignored 会以「无法对应」单列展示，`lang|沟通语言` 命中项显示已手动调整）。
3. 真机 llmTimeoutMs=60000 保持不变，刷新路径不受本批影响。

## 五、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 测试数据隔离：全部探针/独立库在 `/tmp/t22/`（`[TEST]`）；未改 `/app` 真实 AGENTS.md；主库零写入（只读快照/查询）；未在测试机执行重启。
- testtask#22 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
