---
doc: REPORT-v0.16.6-testtask23-2026-12-06
zentao: testtask#23 / build#47 / bug #210（重订 9 条 AC；复测：验证通过，待用户 close）/ story #38
version: v0.16.6（TAG v0.16.6 = commit 0b263cc；artifact sha256 8d5e78a2d34dfa63…）
status: executed（#210 重订 9 条 AC + 数据层 + 契约/回归/真机数据 pass；0 fail；真实浏览器 UI 列用户目视）
updated: 2026-12-06
owner: AI-测试员
---

# testtask#23 执行报告 — v0.16.6（build#47，#210 重订：手改并入画像合并模型）[AI-测试员]

> 批次：bug #210 重订（9 条 AC）——取消「已手动调整」独立分区，手改项经 `mergeManualOverrides` **并入画像项列表**（替换或新建 manual 项，source=manual），参与注入/排序/上限；cache 只存 LLM 原始项，LLM 重归纳不覆盖手改；上限 8 时手改永远保留。审查 `REVIEW-2026-12-06-v0.16.6` approved（无 P0/P1/P2；P3 不阻断）。测试数据隔离；主库零写入（只读快照/查询）。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `0b263cc`（docs: v0.16.6 复审通过 + 冻结 build#47），`git tag --points-at HEAD` = `v0.16.6`，工作树干净 |
| 变更面 | `profile-items.ts`（mergeManualOverrides / rankAndCap manual 保护 / ProfileItem.source）、`profile-injection.ts`（用户注入追加手改项）、`rpc.ts`（cache 只存 raw、读取合并、project 不合并 user override）、`client.tsx`（单一列表/[手改]/无恢复）、`typert-spec.ts`（item.source optional strict）、test/profile-overrides 重写；`src/store.ts` **无 diff**（DB schema 不变） |
| 复审 | `REVIEW-2026-12-06-v0.16.6` **approved**（无 P0/P1/P2；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.6.tgz`，sha256 `8d5e78a2d34dfa63bc75a55129e54dbe34a4dbc29861dfb5e6807cea2909e4d2`；13 文件；`version=0.16.6`；artifact 内 `dist/index.mjs` sha256 `83827e99…`、`dist/client.js` `1ed34b6b…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc（主/client）**exit=0**；`DSH_HOME=/tmp/t23/local-diag DSH_MEMORY_DB=/tmp/t23/local-smoke/memory.db npm run test:all` → **exit=0**（smoke/render-xss/迁移 5 项/profile-injection/profile-scope-ignore/rule-proposals/profile-recalc/**profile-overrides**、noise-gate 5/5、profile-aggregate 全 PASS）；preflight → **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.6**；安装 `dist/index.mjs` sha256 `83827e99…`（=artifact）/`client.js` `1ed34b6b…`；`cordis.patch.yml` 注入行=**3**；`llmTimeoutMs=60000`；DSH web 3079→401；`apply/enter {"version":"0.16.6"}` 14:45:40 |
| 测试机 DB | 611 行 / active **27** / archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611 行/中文 MATCH=116；备份仍 **2 个**（无新增）；migrate 计数 1/1/1 无新增 |
| 测试机 items cache / overrides | `profile_items_cache` user **8 项（raw，无 `source=manual`、无手改值）**、project `/app` **5 项**，topic 全非空；真实 override **4 条**：`other|技术选型`、`other|工程约定`、`lang|沟通语言`、`formatter|`（旧空 topic 键） |
| 快照 | `VACUUM INTO` 一致快照 `caad44d4…`（只读副本，主库零写入、未重启） |

## 二、聚焦结果（独立探针 `probe-210b.mjs` 42/42 PASS）

### 2.1 #210 重订 9 条 AC — ✅ 全 pass

| AC | 实测证据 |
|---|---|
| **1 无「已手动调整」独立分区、手改与 LLM 同列表** | UI 静态无「已手动调整」/无 `deleteOverride`/无 `deleteProfileOverride` 调用；items 同一 `all` 列表（strong 标签行 + weak 列表）；手改项经 merge 并入，不再独立区 |
| **2 手改项带 [手改]、原位** | `mergeManualOverrides` 替换项 `source='manual'`、`confidence='strong'`；strong pill 显示 `[手改]`，原位在标签行可点击展开 |
| **3 手改项参与注入** | `buildUserProfileText` 拼接手改项（实测注入 `自定义主题：手改新主题值；可能偏好中文回答；用 手改pnpm值，不要用 npm；…`），≤120 且 `buildProfileInjection.user` 同文本；真机 4 条 override 中 技术选型/工程约定 手改值出现在注入（见 §2.4 P3 边界） |
| **4 超 8 项手改不被截断** | `rankAndCapProfileItems`：10 LLM+2 manual → **8（2 manual+6 LLM）**；10 manual+10 LLM → **10 manual 全保留（LLM 全让位）**；实际 `getProfileItems` 10 LLM+3 manual → 8（3 manual+5 LLM） |
| **5 LLM 重归纳不覆盖手改** | cache 只存 LLM raw（8 项、无 `source=manual`、无手改值）；force 重归纳（LLM 值变）后 包管理器/风格/自定义主题 手改值**保持不变**；普通读取仍合并手改 |
| **6 无 [恢复]，点 [修改] 可再编辑** | UI 无 override 恢复入口/无 deleteOverride；strong pill 点击 `setStrongEdit` 展开输入 + 确认/取消，保存走 profileEdit |
| **7 新主题自动建项、不飘外面** | `style|数学证明排版` → 新建 manual 项（topic 保留、evidence=[]、strong），全部 override 均进入 items，无「无法对应」残留 |
| **8 高可信不在槽位明细重复** | 旧 `dsh-memory__slotlist` 容器已移除；标签行 only strong（含 manual），列表 only weak（[待确认]/[忽略]） |
| **9 画像项 topic 无空** | cache 项 `source=llm` 且 topic 非空；真机 user 8 / project 5 topic 全非空；合并项 topic 非空 |

### 2.2 数据层 — ✅ pass

- **merge 替换/新建**：精确 `(group,topic)` 替换原值；旧空 topic 键 `pkg_mgr|` 命中默认 topic 项（包管理器）；新主题 `style|数学证明排版` 新建 manual 项（evidence=[]、strong）；合并后无「无法对应 override」。
- **cache raw**：正常/force 路径 cache 只写 LLM base（source=llm、不含手改值），读取时 merge；force 重归纳后 cache 仍 raw。
- **上限保护**：见 AC4（manual 永远保留，预算不足只压/丢 LLM）。
- **project 隔离**：project `getProfileItems` 不合并 user override（实测 project items 全 `source≠manual`、无 user 手改值）。
- **注入**：`buildProfileInjection.user` 与 `buildUserProfileText` 同文本；手改新主题/替换值可见；`getProfile.paragraph` 也体现手改（applySlotOverrides）。

### 2.3 契约 / 兼容 / 回归 — ✅ pass

| 项 | 实测 |
|---|---|
| 契约 | endpoints/descriptors/`GATEWAY_METHODS`=**44**；`getProfileItems`/`getProfile` item.source optional strict（manual/llm 解析通过）；`deleteProfileOverride` 保留（UI 不调用） |
| 旧 schema 兼容 | 旧 v0.16.5 `getProfileItems` descriptor 可解析 v0.16.6 实际结果（额外 `source` 被忽略，不报错） |
| DB schema | 真机快照 `main165` vs `main166` **`sqlite_master` 完全一致**（`src/store.ts` 无 diff） |
| 回归 | `npm test`/`test:all`（隔离）exit 0（含 profile-overrides 重写）；#204 recalc / #205 items / #207 UI==注入 / #208 refresh / T101 v4 通过；AC1~AC11 探针 **61/62**（唯一差异=预期 prompt 版本 3→4）；规则 AC39 探针 **59/61**（2 项=预期 endpoints 42→44）；#203 探针 **40/41**（唯一差异=**预期**：v0.16.6 手改项追加注入 → 注入文本 ≠ 槽位描述段，属本批设计；注记相关断言仍通过） |
| 迁移幂等 | 升级 0.16.6 重启后备份仍 2 个、migrate 计数 1/1/1 无新增；611 行/active27/difficulty NULL/noise7/FTS611 不变 |

### 2.4 真机数据 / 观察（P3 边界，不判 fail）

- 真机 cache user 8（raw，无 manual/无 source）+ project `/app` 5，topic 全非空；4 条 override 中 **3 条可见项命中**（`other|技术选型`、`other|工程约定`、`lang|沟通语言` → 手改 `source=manual`）；`formatter|` 旧空键按默认名匹配 formatter 项，但该 formatter 项被 `profile_ignored_v2` 忽略过滤 → 不进入可见列表（既有忽略语义）。
- **注入 P3 边界**：真机 4 条长手改值合计超 120 预算，`buildUserProfileText` 按「manual 优先」拼接 → 注入可见 技术选型/工程约定 手改值（116 字），**lang「团队沟通用中文」因「已含值去重 + 预算丢弃描述段」未出现**——属已知 P3（manual 优先预算不足先丢描述段），按任务不作 fail；手改值本身在画像项列表/描述段可见。
- #203 探针「UI 描述段 == 注入文本」在真机因手改注入追加而不再恒等，属 v0.16.6 设计变更（注入 = 描述段 + 手改 extras），非回归。

## 三、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #210 验证通过（build#47 / v0.16.6，重订 9 条 AC）**：已在 bug steps 追加 `[AI-测试员]` 验证结论，保持 `resolved/fixed(47)`，**未 close**（终态由用户）。
- **已知 P3（按任务不作 fail）**：新 topic 与槽位同 group 时 value 可见但 topic 标签可能缺失/槽位描述被覆盖；无 slots 时 manual 注入早退；manual 优先预算不足先丢描述段；strongEdit 保存后未清；头部 counts 取 slots、列表取 items 口径；超 8 项展开/收起未实现；getProfile 同步 items 未 rank/不写回；旧 v0.16.5 cache 可能含 override 值；deleteProfileOverride 不清 project cache；items 加载无占位；#181-6 等。

## 四、需用户真机 / 目视

1. **真实浏览器认知 Tab**：标签行 strong（含 [手改]，点击展开修改）、弱项列表（[待确认]/[忽略]）、无「已手动调整」区、无 [恢复]；手改保存后立即出现在标签行/列表并参与注入——数据层与源码静态已证，真实渲染/点击需用户目视。
2. **真机数据现状**：cache user 8（raw）+ project `/app` 5；4 条 override 并入画像（3 条可见 + formatter 因 ignored 隐藏）；刷新/recalc 后手改保持。
3. **注入预算边界**：真机 4 条长手改值在 120 预算下仅 2 条出现（P3）；如需全部可见可缩短手改值/调注入预算（产品决策）。

## 五、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 测试数据隔离：全部探针/独立库在 `/tmp/t23/`（`[TEST]`）；未改 `/app` 真实 AGENTS.md；主库零写入（只读快照/查询）；未在测试机执行重启。
- testtask#23 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
