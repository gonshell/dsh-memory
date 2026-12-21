---
doc: REPORT-v0.16.15-testtask32-2026-12-21
zentao: testtask#32 / build#56 / bug #220（P1）；bug #221（P1，已修复复验）/ story #38
version: v0.16.15（TAG v0.16.15 = commit e77ac10；artifact sha256 9df274e0b268f249…）
status: executed（#220 缓存/零扫描/视图缓存 + #221 desc rev + 失效链/迁移/契约 pass；0 fail；真实浏览器/真机慢模型列用户）
updated: 2026-12-21
owner: AI-测试员
---

# testtask#32 执行报告 — v0.16.15（build#56，#220 认知 Tab 性能 + #221 描述 rev）[AI-测试员]

> 批次：#220 打开认知 Tab 性能（data_rev 触发器 + items/desc rev 列 + `profile_view_cache` 持久化视图缓存 → 缓存命中零扫描/零聚合；进程内画像快照；getProfileItems/generateProfileParagraph/getProfile 全快路径；客户端 ProfileView 单次 init）；#221 用户描述 rev 纳入 items 缓存状态（`descRevKey`）→ LLM/force 重算 items 后描述重算（D2）。审查 `REVIEW-2026-12-21-v0.16.15` 二轮 approved。**仅测试机只读，proxy 未操作**；用户要求减少频次，本轮只做这一次聚焦测试。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `e77ac10`（docs: v0.16.15 复审通过 + 冻结 build#56），`git tag --points-at HEAD` = `v0.16.15`，工作树干净 |
| 复审 | `REVIEW-2026-12-21-v0.16.15` 二轮 **approved**（首轮 #221 已修复复验；无 P0/P1/P2；P3 记录项不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.15.tgz`，sha256 `9df274e0b268f249712ad7470b1e35a6463e3a7054175739c12113c19a72981f`；`version=0.16.15`；artifact 内 `dist/index.mjs` `d78a04b9…`、`dist/client.js` `4e4a7ae9…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc **exit=0**；`npm run test:all`（隔离）**exit=0**（含 **perf-220 PASS**、batch-217-104 PASS、smoke、profile-*、llm-route、workspace-list、extract-216、T76 全 PASS）；preflight **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.15**；安装 dist `d78a04b9…`（=artifact）/client `4e4a7ae9…`；`apply/enter 0.16.15` 14:43:12；`web 3079=401`；`llmTimeoutMs=60000`；patch 未改动（sha `7881702334db9fed…`，652 行） |
| 测试机 DB（只读） | 611 行 / active 27；备份仍 **2 个**、migrate 计数 1/1/1；新表 `data_rev`（**profile_rev=0, memories_rev=0**）、`profile_items_cache`/`profile_desc_cache` 已含 `rev` 列；旧 desc 缓存 5 行 `rev=NULL`；**`profile_view_cache` 尚未生成（0 行）**；部署后 diag **无新 `profile-items/cache`/`profile-llm/cache` 记录** → 测试机部署后尚未打开认知 Tab（快照时点）；最终复查 `profile_view_cache` 已为 1 行（测试收尾前用户/开发者已打开过 Tab，测试本身未写主机库）；快照 `/tmp/t32/main1615.db`（sha `3851cd52…`） |

## 二、隔离探针 `probe-220.mjs` 32/32 PASS

### 缓存命中 / 性能 / 单次打开日志
- 预热（30 用户记忆 + 2 项目，fake LLM）后**新 MemoryRemote**：`getProfileItems(user/project)`、`generateProfileParagraph(user/project)` 全部 `source=cache`；`getProfile` 命中视图缓存；**`activeMemories` 扫描 0 次**。
- **30 轮** `getProfile + 2×items + desc` 缓存命中 **35ms**（<1s），仍 0 次扫描；缓存命中不 bump `profile_rev`；写 items/desc/view 缓存不 bump。
- 一次打开日志（新实例 getProfile + user/project items + user/project 描述）：`profile-items/cache fast:true` **user=1 / project=1**；`profile-llm/cache fast:true` **user=1 / project=1**（无重复）；`meta.profile_view_cache` **1 行**持久化。

### 失效 / 正确性
- 新增/归档记忆、ignore/restore、override 设置/删除、`profile_ignored_memory` meta → 均 bump `profile_rev`；非画像 meta（`llm_manual_route`）、写 items/desc 缓存、写 view cache meta → **不 bump**。
- 项目 override：`profileEdit(kind=project, scopeKey)` bump rev → 项目 items 重算含手改（source=manual）。
- 工作区/视图缓存：两次 `getProfile` 一致；registry 改名 → 新实例 name 更新；新增工作区 → workspaces 实时 2；无 registry → `workspaces=[]`、projects 旧口径保留；恢复 registry 正确（视图 key 含项目 desc 状态 + name，workspaces 实时）。

### #221（A→force B 同 rev → D2）
- 预热 items A=`回答直接简洁` + 描述 D1（source=llm）+ getProfile A+D1；LLM items 变 B=`回答详细完整`，`getProfileItems(force)` → source=llm、B，**`profile_rev` 不变**。
- 非 force `generateProfileParagraph` → **D2/llm**（不再返回 D1）；`getProfile` → **items B + 描述 D2**；**新 MemoryRemote 实例** → getProfile B+D2、generateProfileParagraph 缓存命中 D2；稳定后 desc/items/getProfile 均 cache 且 **扫描 0 次**。

### 旧库迁移 / 契约 / 客户端
- 旧库（v0.16.14 真机快照副本）`openStore`：自动 ALTER `profile_items_cache`/`profile_desc_cache` 加 `rev` 列；创建 `data_rev` 表 + **8 个触发器**；旧缓存 `rev=NULL`（miss 一次）；`data_rev` 初始 0；新增/override bump；**重开幂等**（触发器仍 8、rev 不重置）；memories 不丢。
- 契约：endpoints/descriptors/GATEWAY=**46**；`getProfileItems` 结果含可选 `ignored` 且 strict 解析通过。
- 客户端静态：旧三合一、`[s.profile]`、Tab 点击 `loadProfile` 均移除；init 单次 `const prof = await loadProfile()` → 并行 items/ignored/llm/context → 并行 projectItems + `loadAllDescriptions(prof)`；项目 ignored 随 items 返回（无项目 `getIgnoredProfileItems` RPC）；修改/忽略/恢复/刷新显式刷新描述。

### 真机快照（只读副本）与首次打开观察
- 真机快照：`workspaces=1`（`/root/workspace`）/`projects=0`；items 缓存 rev `0:5`；预热后视图缓存写入（1 行）；`getProfile`+`getProfileItems` 缓存命中 **0 扫描**；memories 611/active27 不变；写缓存不 bump `profile_rev`；旧 desc 缓存 `rev=NULL`。
- **观察（不作 fail）**：客户端 init 顺序 `getProfile → items`；旧 `rev=NULL` 首次打开时 getProfile 先写视图（items 缓存尚未填充），随后 items 写入改变 view key，**下一次 getProfile 可能重算一次**，之后稳定零扫描。属预热顺序，非阻断；已记录 P3 观察。

## 三、契约 / 回归 / 迁移

| 项 | 实测 |
|---|---|
| 契约 | endpoints=46；`getProfileItems.ignored` 可选 strict；`PROFILE_ITEMS_PROMPT_VERSION=5`、`PROFILE_DESC_PROMPT_VERSION=4` 不变 |
| DB schema | 真机 0.16.15：`data_rev` 表 + items/desc `rev` 列 + `profile_view_cache`（meta）均已就位；旧库 ALTER/建触发器/重开幂等；真机 memories 611/active27 不变、备份 2/migrate 1/1 无变化；快照只读 |
| 套件 | `npm test`/`test:all`（隔离）exit 0：**perf-220 PASS**、batch-217-104、smoke、profile-*、llm-route、workspace-list、extract-216、T76 全过 |
| 旧探针（预期差异） | #215 探针 **32/34**、#216 探针 **52/54**、三写入 **15/17**（均 2 项=旧断言 endpoints 44/prompt v4）；#212 探针 **24/36**（12 项=预期 T102 分组注入格式/256 预算/旧契约断言）；bundle 探针 **18/21**（2 项=预期 diag via 改名 + prompt v4；另 1 项=旧脚本静态切片因 client init effect 上移失效，**已人工核对 #214 仍成立**：loadLlm→confirmSlot 区域无 `actionError`、`setLlmError(null)` 存在、`role=alert` 存在）；AC1~AC11 **49/62**、AC39 **58/61**、#203 **23/41**（均预期旧断言） |
| 迁移幂等 | 真机 611 行/active27/备份 2/migrate 1/1 无变化；本批仅只读快照，未改 patch/DB |

## 四、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #220 / #221 验证/复验通过（build#56 / v0.16.15）**：均已在 bug steps 追加 `[AI-测试员]` 结论，保持 `resolved/fixed(56)`，**未 close**。
- **已知 P3（按任务不作 fail）**：`profile_rev` 过度失效（非画像 memories UPDATE 也 bump）；`getProfileItems` 空态 `countActive`；view key 用 `at` 同毫秒碰撞；`snap.userView` 不跨实例；`profile_view_cache` JSON 体积/分隔符；desc 快路径依赖 rev 不校验输入；project scopeKey 未归一；artifact 与独立 repack 的 `d.mts` 声明差异（JS/runtime 一致）；旧候选 view cache 残留（测试机 0.16.14 无 view cache，无需清）；既有 P3（#217 截断引号、项目 desc digest 不含 items、T103 默认最新 live/手改覆盖/120 行预算、T104 跨会话卡、PROFILE_BUDGET_CHARS 600、T102 project fallback 等）不变。

## 五、需用户真机 / 目视

1. **测试机真实浏览器打开认知 Tab**：快照时点 `profile_view_cache` 0 行、diag 无新 `profile-items/cache`/`profile-llm/cache`；收尾复查 view 缓存已 1 行（已打开过）。请用户打开一次，核对耗时 1s 内、日志无重复（`fast:true` 各 1 次/主体）、items 变化后描述更新；再次打开/重启后稳定命中（隔离探针已覆盖零扫描 35ms/30 轮与单次日志）。
2. **#221 真机真实 LLM**：items A→刷新（force）→描述 D2（非旧 D1）/getProfile B+D2/重启稳定，需真实慢模型 + 浏览器确认（隔离 fake LLM 已覆盖同 rev/新实例/零扫描）。
3. **proxy**：未操作，待用户指示部署后验证。
4. 已知 P3 不作 fail。

## 六、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 仅操作测试机 dsh-harness-test 的只读快照/查询，未改 patch/DB/`/app` AGENTS.md；proxy 未触碰。
- 测试数据隔离：全部探针/独立库在 `/tmp/t32/`（`[TEST]`）；正式测试报告/终态由用户执行。
- testtask#32 状态保持 `doing`，desc 追加本轮执行记录。
