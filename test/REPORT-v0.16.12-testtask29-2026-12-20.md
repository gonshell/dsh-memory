---
doc: REPORT-v0.16.12-testtask29-2026-12-20
zentao: testtask#29 / build#53 / bug #215（工作区唯一来源；复测：验证通过，待用户 close）/ story #38
version: v0.16.12（TAG v0.16.12 = commit 1028875；artifact sha256 7afedb7a4a50fa78…）
status: executed（#215 唯一来源/路径归一化/currentWorkspace/真实数据 + 回归/契约 pass；0 fail；真实浏览器 UI 与 proxy 8 工作区列用户）
updated: 2026-12-20
owner: AI-测试员
---

# testtask#29 执行报告 — v0.16.12（build#53，#215 工作区唯一来源=DSH Workspace 实体）[AI-测试员]

> 批次：**#215 工作区列表唯一来源**——`getProfile.workspaces` 只来自 `ctx.get('workspaceRegistry').list()`（path/title，保持 DSH 顺序，空工作区 memories=0 保留，总数=实体数）；scope_key 仅用于归属记忆；临时 cwd/未归类不产生伪工作区/项目卡；`normalizeWorkspaceKey` 绝对路径去尾斜杠→resolve→realpathSync（symlink 合并）；`currentWorkspace` 仅最新会话 cwd 匹配 Workspace，否则 null；无 registry → workspaces=[]/current=null 不反推（projects 旧口径仅 API 兼容）；前端未改。审查 `REVIEW-2026-12-20-v0.16.12` approved。**仅测试机 dsh-harness-test，proxy 未操作；按 lead 要求本轮只做这一次聚焦测试。**

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `1028875`（docs: v0.16.12 复审通过 + 冻结 build#53），`git tag --points-at HEAD` = `v0.16.12`，工作树干净 |
| 变更面 | `rpc.ts`（`dshWorkspaceList`；workspaces/currentWorkspace/projects 唯一来源与归属；去除 sessions cwd/`~/.dsh/workspace` 反推）、`profile-source.ts`（`normalizeWorkspaceKey` 绝对路径 resolve+realpathSync 回退词法）、`test/workspace-list.mjs`（新）、`test/profile-recalc.mjs`（fake registry）；`src/store.ts` **无 diff**（DB schema 不变） |
| 复审 | `REVIEW-2026-12-20-v0.16.12` **approved**（无 P0/P1/P2；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.12.tgz`，sha256 `7afedb7a4a50fa78e2fc888e40c1768f2cef27ad18d1c165dbb08b00f632e653`；13 文件；`version=0.16.12`；artifact 内 `dist/index.mjs` `1bd728d0…`、`dist/client.js` `025cc7ac…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc **exit=0**；`npm run test:all`（隔离）**exit=0**（含 **workspace-list PASS**、profile-recalc fake registry、T76/llm-route/#214/#213/#212/#211/#210/#207/#204/#205/#194/T101 套件、smoke、profile-* 全 PASS）；preflight **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.12**；安装 dist `1bd728d0…`（=artifact）/client `025cc7ac…`；patch 注入行=3；`llmTimeoutMs=60000`；`apply/enter 0.16.12` 13:15:42/13:16:28；`web 3079=401`；`profile.bundles` 含 dsh-memory；patch 未改动（sha `f1f5fd88…`，634 行，含人工 insert 条目） |
| 测试机 DB | 611 行 / active **27**（user 22、project `/app` 2、cwd `/app` 3）/ archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611；备份仍 **2 个**；migrate 计数 1/1/1 无新增；`meta.llm_manual_route={workbuddy,hy4flash-free}` |
| 真机 Workspace 存储 | `~/.dsh/storages/workspace.json`（sha `72f787ea…`）：`tables.workspaces` 仅 **1 个实体** `/root/workspace`（title=`workspace`，sessionIds 3；createdAt 2026-11-21，updatedAt 2026-12-05）；无其它 Workspace |
| 快照/数据 | DB 快照 `/tmp/t29/main1612.db`（sha256 `f5d9848bddd26a00…`；611 行/active 27）；`workspace.json` 副本 `/tmp/t29/workspace.json` |

## 二、真实数据验证（测试机，只读）— ✅ pass

- **DSH 工作区数 = 1**：`workspace.json` 仅 `/root/workspace` 一个实体；REGISTRY 唯一来源 → 预期认知 Tab「**共 1 个工作区 · 0 个有记忆**」+ `/root/workspace` 空卡；`/app`（记忆项目/cwd 有 5 条 active）**非 Workspace** → 不出现、不产生项目卡。
- 用真机快照 + 真实 registry 实体（`/root/workspace`, title=`workspace`）执行 `getProfile`：
  - `workspaces` = `[{path:'/root/workspace', name:'workspace', memories:0, latestAt:0}]`（长度 **1**，空工作区保留）；
  - `projects` = **[]**（`/app` 不产生项目卡）；
  - 最新会话 cwd=`/app` → `currentWorkspace=null`；最新会话 cwd=`/root/workspace` → `currentWorkspace={/root/workspace, workspace}`（均按规格验证）；
  - 重复 `getProfile` 数字/顺序稳定。
- **真机会话现状**：`~/.dsh/sessions` 目录最新 mtime 为 `--root-workspace--`（Dec 5 22:23，session-9d4e9a67，与 workspace.json sessionIds 一致；`--app--` 为 19:01）→ 真实 UI 最新会话 cwd 很可能为 `/root/workspace`，`currentWorkspace` 将命中该 Workspace；不改变「共 1 个工作区 · 0 个有记忆」与 `/app` 不出现的结论。
- **DSH Web 工作区数核对**：DSH Web 与本插件读取同一 `~/.dsh/storages/workspace.json`（`tables.workspaces` 1 个实体）→ 当前应为 **1**，与预期一致；真实浏览器视觉渲染需用户目视确认（测试机无浏览器驱入口，未用 RPC/页面抓取；未操作 proxy）。
- 生产/proxy 8 工作区：按 registry 实体数逻辑已验证；**proxy 未操作**，待用户指示部署后验证。

## 三、隔离探针 `probe-215.mjs` 34/34 PASS

| 面 | 实测 |
|---|---|
| 唯一来源/计数 | registry `[wsA, 工作区B, 工作区C]` → workspaces **3**（顺序=DSH 顺序；名称=title；空工作区 B/C `memories=0` 保留）；wsA 记忆用 `wsA`、`wsA/`、`linkA/` 三种写法 → **合并计数=3**；临时 cwd（cwd/repo）与未归类 project 不产生伪工作区；`projects` 仅 wsA（scopeKey=realpath、name=title、memories=3）；重复 `getProfile` 3 次数字/顺序稳定 |
| currentWorkspace | 最新 cwd=`wsA/` → `{wsA, 工作区A}`；最新 cwd=`linkA/` → 归一化命中 wsA；最新 cwd=临时目录（即使更早有 wsA）→ **null**；最新 cwd=wsA（更早临时）→ 命中；无 sessions/sessions.list 抛错 → null 不抛 |
| normalizeWorkspaceKey | 尾斜杠→去尾；symlink→realpath；`/./x/..`→realpath；不存在路径→词法去尾；`/`→`/`；空/undefined→undefined；相对路径保持原样（P3）；均通过 |
| registry 边界 | 保持 DSH 顺序（空 B 在 A 前，即使 A 有记忆）；重复 realpath（wsA+linkA）去重、首 title 保留；空/非法 path 跳过；空 title 回退 basename；**1 条记忆工作区仍独立保留**（AC6 冲突按 AC5/Lead 口径，P3，实测保留） |
| 无 registry / 异常 | 无 registry：workspaces=[]、current=null、**不反推**；projects 旧口径保留（wsA/temp/未归类，仅 API 兼容）；list 抛错/非数组/空列表 → workspaces/projects/current 全空；registry 无 list 函数 → 视为无 registry（projects 旧口径） |
| 前端静态（未改） | 遍历 `prof.workspaces`；头部 `共 ${workspaces.length} 个工作区 · ${withMem} 个有记忆`；空工作区卡（`!p || w.memories===0` → 0 条记忆/暂无记忆）；`projByKey` 按归一化 `w.path` 匹配；无旧 sessions cwd/`~/.dsh/workspace` 反推；无工作区空态 |
| 契约/DB | endpoints/descriptors/GATEWAY=44；DB schema `main1611` vs `main1612` 完全一致；T101 PROMPT_VERSION=4 |

## 四、回归 / 迁移

| 项 | 实测 |
|---|---|
| 套件 | `npm test`/`test:all`（隔离）exit 0：**workspace-list PASS**、profile-recalc（fake registry）、T76 smoke、llm-route、#214/#213/#212/#211/#210/#207/#204/#205/#194/T101、profile-* 全过 |
| 旧探针预期差异 | #212 探针 **36/36**；v0.16.11 三写入探针 **17/17**；v0.16.10 探针 **20/21**（1 项=预期 diag via 改名 `patch-create`→`patch-file-created`）；v0.16.9 探针 **38/40**（2 项=预期：无 entry 创建条目、客户端失败文案前缀）；AC1~AC11 **51/62**、AC39 **59/61**、#203 **24/41**（均预期旧断言） |
| 迁移幂等 | 真机 611 行/active27/备份 2 个/migrate 计数 1/1/1 无变化；本轮只读快照，未改 patch/DB（patch sha `f1f5fd88…` 不变、meta 不变） |

## 五、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #215 验证通过（build#53 / v0.16.12）**：已在 bug steps 追加 `[AI-测试员]` 验证结论，保持 `resolved/fixed(53)`，**未 close**（终态由用户）。
- **已知 P3（按任务不作 fail）**：AC6「≤1 条记忆不独立显示」与 AC5/空工作区保留冲突，按 AC5/Lead 口径保留独立卡（实测 1 条记忆工作区保留）；`currentWorkspace` 仅精确匹配（子目录 cwd→null；sessions 取最后 live 顺序）；相对路径/大小写不归一；realpath 性能/旧 cache key；registry 去重（总数可能<实体数）/非法 path/空 title 回退；保持 DSH 顺序（无最近使用排序）；无 registry projects legacy 且 `recalcProfile` 仍含 temp scope；`list` 抛错/初始化瞬间空列表；proxy 8 工作区待用户指示部署后验证；既有 P3 不变。

## 六、需用户真机 / 目视

1. **真实浏览器认知 Tab（测试机）**：项目画像区应显示「**共 1 个工作区 · 0 个有记忆**」+ `/root/workspace` 空卡（暂无记忆）；`/app` **不出现**、不产生项目卡；重复打开数字稳定；`currentWorkspace` 取决于最新会话 cwd（`/root/workspace` → 命中；`/app` → null，符合规格）。
2. **DSH Web 工作区数**：当前应显示 1 个（`/root/workspace`），与本插件一致（同一 `workspace.json`）；请用户目视核对。
3. **proxy**：生产/proxy 8 工作区待用户指示部署后验证；本轮未操作 proxy。
4. 已知 P3 不作 fail。

## 七、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 仅操作测试机 dsh-harness-test 的只读数据（快照/`workspace.json` 副本），未改 patch/DB/`/app` AGENTS.md；proxy 未触碰。
- 测试数据隔离：全部探针/独立库在 `/tmp/t29/`（`[TEST]`）；正式测试报告/终态由用户执行。
- testtask#29 状态保持 `doing`，desc 追加本轮执行记录。
