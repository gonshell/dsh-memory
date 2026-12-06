---
doc: REPORT-v0.16.2-testtask19-2026-12-06
zentao: testtask#19 / build#43 / bug #204·#205·#206·#207·#208（复测：验证通过，待用户 close）/ T101 / story #38
version: v0.16.2（TAG v0.16.2 = commit 43ffb3f；artifact sha256 3aba1febb9a2ed55…）
status: executed（5 修复项 + T101 服务端/契约 + 回归/迁移 pass；0 fail；真实浏览器 UI / 真实 LLM T101 产出列用户真机）
updated: 2026-12-06
owner: AI-测试员
---

# testtask#19 执行报告 — v0.16.2（build#43，#205 项目画像 / #204 刷新 / T101 prompt）[AI-测试员]

> 批次：按用户指定顺序 **#205 → #204 → T101**，含批内 **#206/#207/#208** 修复。审查 `REVIEW-2026-12-06-v0.16.2` approved（2 轮复验，无 P0/P1；P3 记录项不阻断）。测试数据全部隔离（`/tmp` 独立库），未改 `/app` 真实 AGENTS.md、未写主库。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `43ffb3f`（docs: v0.16.2 复审通过 + 冻结 build#43），`git tag --points-at HEAD` = `v0.16.2`，工作树干净 |
| 变更面 | `profile-items.ts`（T101 prompt v4）、`profile-llm.ts`（memories/memoryCount/digest/allowedText/skip 条件）、`rpc.ts`（items 门槛 >0 / force / recalcProfile / workspaces / desc 输入）、`typert-spec.ts`+`endpoints.ts`（force、recalcProfile、getProfile.workspaces；endpoints 43）、`client.tsx`（workspaces/项目画像项/刷新 force）、`profile-injection.ts`、`profile-source.ts`、新 `test/profile-recalc.mjs`；`src/store.ts`/`src/http.ts` **无 diff**（DB schema 无变化） |
| 复审 | `REVIEW-2026-12-06-v0.16.2` **approved**（2 轮；#206 P1、#207/#208 P2 已批内修复；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.2.tgz`，sha256 `3aba1febb9a2ed55989592af54915208d61a4c2b262cca38a4822a5cb34912bf`；13 文件；`version=0.16.2`；artifact 内 `dist/index.mjs` sha256 `a49fc498…`、`dist/client.js` `638504e7…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc（主/client）**exit=0**；`DSH_HOME=/tmp/t19/local-diag DSH_MEMORY_DB=/tmp/t19/local-smoke/memory.db npm run test:all` → **exit=0**（smoke/render-xss/迁移 5 项/profile-injection/profile-scope-ignore/rule-proposals/**profile-recalc**、noise-gate 5/5、profile-aggregate 全 PASS）；preflight → **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.2**；安装 `dist/index.mjs` sha256 `a49fc498…`（=artifact）/`client.js` `638504e7…`；`cordis.patch.yml` 注入行=**3**；DSH web 3079→401；`apply/enter {"version":"0.16.2"}` 13:11:58 |
| 测试机 DB 基线 | 611 行 / active **27**（user 22 + cwd `/app` 3 + project `/app` 2）/ archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611 行/中文 MATCH=116；备份仍 **2 个**（无新增）；migrate 计数 1/1/1 无新增 |
| 测试机缓存现状 | `profile_items_cache` 仅 user 一条（project 0）——与 lead 预期一致（升级后尚未打开认知 Tab/未触发项目 items RPC）；`desc_cache` 5 条（含 user/project 历史文本） |
| 快照 | `VACUUM INTO` 一致快照 `54e28286…`（只读副本，主库零写入、未重启） |

## 二、聚焦结果（独立探针 `probe-162.mjs` 50/50 PASS）

### 2.1 #205 项目画像生成 — ✅ pass

| 检查 | 实测 |
|---|---|
| 项目 items 门槛 >0 | 构造 2 条无白名单 token 的项目记忆（`/workspace`：camelCase 约定 + 错误日志约定）→ `getProfileItems(project)` **source=llm、items 非空、evidence 指向真实项目记忆**、`profile_items_cache(kind=project)` 写入（digest 与结果一致）；LLM 输入含两条记忆 `[id]` |
| 0 条项目 | `getProfileItems(project '/no-such-project')` → items=0 且 **LLM 调用次数不变**（不调模型） |
| labels 空但有记忆 | `generateProfileParagraph(project, force)` → **source=llm**（不再抛 `no profile labels: skip llm`）；LLM 输入含「**项目记忆摘录**」；diag 无该项目的 skip llm |
| workspaces | `getProfile.workspaces` = 记忆项目（`/workspace` memories=2）∪ sessions cwd（`/no-memory-ws` memories=0）∪ `~/.dsh/workspace/*`（wsA/wsB memories=0）；`currentWorkspace`=最近 sessions cwd；排序记忆数优先 |
| 双项目 cache | 隔离库构造 `/projA`、`/projB` 两个有记忆项目分别调用 → `profile_items_cache(kind=project)` = **2 行**（/projA、/projB） |
| 真机快照 | `workspaces` 含 `/app`（memories=5）；对快照调用 `getProfileItems(project '/app')` 后写入 project items cache（regex-fallback，因 fake ctx 无 LLM）——真实打开认知 Tab/调用 RPC 即写 |

### 2.2 #204 刷新强制重算 — ✅ pass

- 普通路径首次 `getProfileItems(user)` → source=llm 并写缓存；`recalcProfile()` → **`{ok:true,count:2,targets:2,failed:0}`**（targets=user+/app），force 实际调用 LLM（调用数增加）、写回缓存；随后普通读取 `source='cache'`；diag 出现 **`profile-items/recalc`**。
- `getProfileItems({force:true})` **跳过缓存**实际重算（调用数增加）。
- **失败路径**（LLM 抛错）：`recalcProfile()` → `{ok:false,failed≥1}`；**旧缓存 digest/items_json 不变**；普通读取仍 `source='cache'` 返回旧项（不丢上次结果）。
- UI 静态：按钮「计算中…」、成功「已重算（…）项」、失败「重算失败，已保留上次结果」文案存在；`refreshProfile` 已在 `loadProfile(true)` 后 `await loadItems()`（#208），并保留 `loadProjectItems`。

### 2.3 T101 prompt — ✅ pass（服务端/契约；真实模型效果待用户）

- `PROFILE_ITEMS_PROMPT_VERSION=**4**`；`PROFILE_ITEMS_SYSTEM` 含 DSH-18 §2.14.4 ①-b 关键句（「提炼优于归纳，归纳优于精简」「请认真区别内容」「一次性请求/问句试探/过程叙述/工具原始输出/临时指令」）、含「尽量填满」且**无「宁缺毋滥」**、含反例「帮我改第3行」。
- **旧 v3 digest 缓存失效**：手写旧 digest 缓存 → `getProfileItems` 重算并写 v4 新 digest。
- 构造 58 条记忆（50 稳定约定 + 8 干扰：一次性请求/问句/过程叙述/工具输出/临时指令，value 0.95 确保进入 50 条输入窗口）→ **prompt 含全部干扰文本**、fake LLM 返回 7 项时流水线原样返回 6~8 项（`source=llm`）。
- ⚠️ **真实 LLM 下 58 条 → 6~8 项的实际产出与抽样质量需用户真机会话**（本环境仅 fake LLM；不冒充）。

### 2.4 #206 / #207 / #208 — ✅ pass

- **#206**：`getProfile` strict descriptor parse 实际结果后 `workspaces`（4 项）与 `currentWorkspace` **均保留**（不被剥离）；旧 v0.16.1 schema 可解析新结果（额外字段不报错）。
- **#207**：`generateProfileParagraph(force)` 后
  - user：`getProfile().paragraph` == `buildUserProfileText` == **注入 user 文本**（同一 LLM 文本，实测 `日常更倾向用中文交流，依赖管理使用 pnpm。`）；
  - project：`getProfile.projects[].desc` == `buildProjectProfileText` == **注入 project 文本**（实测 `项目采用 SQLite 存储；提醒：FTS5 查询版本号时需先转义。`）；
  - 项目 LLM 输入含「项目记忆摘录」（memories/memoryCount 进 digest/input）。
- **#208**：`refreshProfile` 静态确认 `await loadProfile(true)` 后 **`await loadItems()`**，再 `loadProjectItems`（刷新后用户画像项列表更新）。

### 2.5 契约 / DB / 迁移 / 回归

| 项 | 实测 |
|---|---|
| 契约 | endpoints/descriptors/`GATEWAY_METHODS` = **43**；`getProfile` strict result codec 保留 workspaces/currentWorkspace；`recalcProfile` strict result；`getProfileItems` 接受 `force` 输入 |
| DB schema | 真机快照 `main161` vs `main162` **`sqlite_master` 完全一致**（本批无 schema 变化；`src/store.ts`/`http.ts` 无 diff） |
| 回归 | `npm test`/`test:all`（隔离）exit 0（含全部既有套件+profile-recalc）；AC1~AC11 探针 **61/62**（唯一差异=预期 `PROMPT_ITEMS_PROMPT_VERSION` 3→4）；规则 AC39-1~7 探针 **59/61**（2 项=预期 endpoints 42→43）；#203 聚焦探针 **41/41** |
| 迁移幂等 | 升级 0.16.2 重启后备份仍 2 个、migrate 计数 1/1/1 无新增；611 行/active27/difficulty NULL/noise7/FTS611 不变 |

## 三、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #204 / #205 / #206 / #207 / #208 验证通过（build#43 / v0.16.2）**：均在 bug steps 追加 `[AI-测试员]` 验证结论，保持开发者 `resolved/fixed(43)`，**未 close**（终态由用户）。
- **已知 P3（按任务不作 fail，下批/测试注明）**：
  - 项目 LLM desc 120~150 字时注入默认 120 预算回退模板（UI 展示更长）；
  - labels 空但有记忆的项目 `buildProjectProfileText` 仍 return null（注入无该项目块，L1 边界待产品确认）；
  - workspaces 排序非严格最近使用（记忆数→更新时间→path）；
  - `~/.dsh/workspace` 扫描用 homedir 非 DSH_HOME（多环境可能列宿主真实工作区）；
  - 多工作区串行 LLM（认知页可能长时间加载）；recalc count 为 items 数量（非目标数）；
  - refresh 与 `[s.profile]` effect 重复 `loadProjectItems`（LLM 重复调用）；
  - #208 真实浏览器列表刷新的 UI 效果需用户目视。

## 四、需用户真机 / 目视

1. **真实浏览器认知 Tab**：项目画像区「共 N 个工作区 · M 个有记忆」、有记忆卡片（描述段+画像项）、无记忆卡片「暂无记忆」、刷新按钮「计算中…」/toast/列表更新（数据层/静态已证，UI 渲染需用户目视）。
2. **真实 LLM T101**：58 条记忆下实际产出项数（目标 6~8，记录实际值）与抽样质量（不含一次性请求/问句/过程叙述/工具输出/临时指令）——需真机会话。
3. **真机 project items cache 情况说明**：测试机当前 `profile_items_cache(kind='project')=0`（预期，升级后尚未打开认知 Tab）。**注意真机数据当前仅 `/app` 一个有记忆项目**（active 27 中仅 /app 为 project/cwd scope），因此打开认知 Tab 后 project cache 实际只会写入 1 条（≥2 需多项目数据；隔离库已用双项目验证逻辑支持 ≥2，非产品缺陷）。真实 UI 打开后请复核。
4. 已知 P3 边界不作 fail。

## 五、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 测试数据隔离：全部探针/独立库在 `/tmp/t19/`（`[TEST]`）；未改 `/app` 真实 AGENTS.md；主库零写入（只读快照/查询）；未在测试机执行重启。
- testtask#19 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
