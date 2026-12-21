---
doc: TECH-220-profile-open-perf
zentao: bug #220（story #38；认知 Tab 打开性能）
version: v0.16.15（候选）
status: implemented（TDD 红→绿，待审查）
updated: 2026-12-21
owner: AI-开发者
---

# 技术方案：#220 打开认知 Tab 很慢（缓存命中仍全量扫描/聚合 + 单次打开重复触发）

## 根因（实测/代码）
1. **服务端**：`getProfile()` / `getProfileItems()` / `generateProfileParagraph()` 在判断缓存命中前就执行 `activeMemories()` 全量读 + `aggregateProfile()` 正则聚合 + `selectProfileItemInput()` 排序 + `profileItemsDigest()` sha256；`userDescSource` / `buildSyncProfileItems` / `projectDescSource` 各自重复扫描聚合；`getProfile` 对每个项目还调用 `projectDescSource` 两次。4 项目 + 用户 = 每次打开 5 个主体 × 多次全量扫描。
2. **客户端**：认知 Tab 一次打开触发 4 个 `useEffect`（`loadItems/loadIgnored`、`loadRules`、`loadProfile/loadLlm/loadContext`、`[s.profile]` 触发 `loadProjectItems + generateProfileParagraph(user+projects)`）；`s.profile` 每次 `setState` 都变对象 → 重复拉取项目 items/描述；每项目还额外调 `getIgnoredProfileItems`；Tab 点击又 `loadProfile()`。
3. 结果：一次打开 `profile-items/cache` 出现 11 次、`profile-llm/cache` 多次，间隔 0.3~1s。

## 方案

### A. 数据版本 + 持久化缓存版本（跳过扫描的依据）
- 新增 `data_rev(id=1, profile_rev, memories_rev)` 表 + SQLite 触发器：
  - `memories` INSERT/UPDATE/DELETE → `profile_rev++, memories_rev++`；
  - `profile_ignored_v2` INSERT/DELETE → `profile_rev++`；
  - `meta` 中 `profile_override:%` / `profile_ignored_memory:%` INSERT/UPDATE/DELETE → `profile_rev++`；
  - 写 `profile_items_cache` / `profile_desc_cache` / `profile_view_cache` **不** bump。
- `profile_items_cache` / `profile_desc_cache` 加 `rev TEXT` 列（老库 ALTER 补列；旧缓存 rev NULL 视为 miss 一次后写入）。
- 版本键：items=`${profile_rev}:${PROFILE_ITEMS_PROMPT_VERSION}`；desc=`${profile_rev}:${PROFILE_DESC_PROMPT_VERSION}`。

### B. 服务端缓存命中快路径
- `getProfileItems`：若 `!force && cached.rev === revKey` → 直接解析 items + merge overrides + rank + filter ignored 返回（`diag fast:true`）；不读 memories、不聚合、不排序、不 sha256；仅在 items 空时用 COUNT 算空态。响应新增可选 `ignored`（与 items 同查）。
- `generateProfileParagraph`：若 `!force && cached.rev === descRevKey` → 直接返回缓存文本；不建快照、不校验输入。
- 非快路径：`MemoryRemote` 内新增**画像快照**（按 `profile_rev` 缓存）：`rows/ignoredIds/ignoredSlots/overrides/profile/profileSlots/byWs`；`userView`（items/desc digest/template/other，一次版本内只算一次）；`projectDescSource`/`projectItemsInput` 按 scopeKey 记忆；`getProfile` 的 projects 每个只调一次 `projectDescSource`。
- `getProfile` 增**持久化视图缓存** `meta.profile_view_cache`：键 = `profile_rev | desc rev | items prompt 版本 | 用户 desc 缓存 at/digest/rev | 用户 items 缓存 at/digest/rev | 各工作区项目 desc 缓存 at/digest/rev + name`。命中时直接返回 user/projects/paragraph/items/other/overrides，**不读 memories/不聚合/不排序/不哈希**（workspaces/currentWorkspace 仍按 registry/sessions 实时算，便宜）。视图写入发生在计算后；缓存写入导致键变化自然失效。
- `buildSyncProfileItems`：items 缓存 rev 命中直接读缓存项；否则复用 `userView`。

### C. 客户端单次初始化（去重）
- `ProfileView` mount 合并为**一个** init 流程：`loadProfile()` 一次 → 并行 `loadItems/loadIgnored/loadLlm/loadContext` → 并行 `loadProjectItems(projects)` + `loadAllDescriptions(profile)`。
- 删除 `[s.profile]` 触发的重复效应；删除认知 Tab 点击时的重复 `loadProfile()`（mount 负责）。
- `loadProjectItems` 使用 `getProfileItems` 返回的 `ignored`，每项目省 1 次 `getIgnoredProfileItems` RPC。
- 修改/忽略/恢复/刷新后显式刷新描述（`loadUserDesc/loadProjectDescs`），不依赖 profile 对象变化。
- `loadProfile(force)` 返回 profile 供 init/refresh 复用（避免再读 state）。

## 正确性/失效
- 记忆新增/修改/归档/删除、忽略/恢复画像项、手改 override（含项目 override）→ `profile_rev` 变化 → 快路径/视图缓存/快照全部失效，重新计算。
- LLM 写 items/desc 缓存 → 缓存 at/digest/rev 变化 → `profile_view_cache` 键变化失效；items 写回后主动清 `snap.userView` 防同版本内 fallback 项残留（#211 回归）。
- 测试直接改 DB（触发器覆盖）/直接 setProfileDesc（at/digest 变化）→ 视图失效。
- 无 workspaceRegistry / 工作区增删改名 → 视图键含 wsList（path/name/项目 desc 缓存状态）→ 重新计算；projects 仍按 #215 规则过滤。
- `force=true` 始终跳过快路径；recalc 后写入新 rev。

## 测试
新增 `test/perf-220.mjs`：
- 版本触发：add/archive/ignore/override bump；写缓存/非画像 meta 不 bump。
- 预热后断掉 `store.activeMemories`（stub 计数）：新 `MemoryRemote` 的 `getProfileItems(user/project)`、`generateProfileParagraph(user/project)`、`getProfile` 全部缓存命中且扫描次数 **0**；`profile-*` 不 bump 版本。
- 30 轮缓存命中（getProfile+2 items+desc）耗时 < 1s（实测远低于），仍 0 扫描。
- 新增记忆 → 版本变化 → 重新计算（不返回过期视图）。
- 客户端静态：旧三合一/`[s.profile]` 效应移除；Tab 点击不 loadProfile；`loadProfile()` 只 init 一次；项目 ignored 随 getProfileItems；描述统一 `loadAllDescriptions`。
- 契约：getProfileItems 可选 `ignored` strict。
- 既有 test:all 全绿。

## 批次
v0.16.15 单批：TDD→双 tsc/build/test:all/preflight→一次聚焦审查→build#56→testtask#32；仅部署测试机，proxy 等用户指示。

## 复审修复：#221（P1）items 变化后描述返回旧缓存

- 根因：用户描述输入=画像项（LLM items），但 `profileRevKey('desc')` 只含 `profile_rev:PROFILE_DESC_PROMPT_VERSION`；`getProfileItems(force)` 写 items 缓存不 bump profile_rev → `generateProfileParagraph`/`getProfile` 的 desc 快路径仍命中旧 desc rev，返回「新 items + 旧描述」。
- 修复：新增 `descRevKey(kind, scopeKey)`：
  - user：`${profile_rev}:${DESC_PROMPT_VERSION}|${itemsCache.at}~${itemsCache.digest}~${itemsCache.rev}`（纳入用户 items 缓存状态）；
  - project：输入 labels/pits/memories，不依赖 items 缓存，沿用 `profileRevKey('desc')`。
  - `generateProfileParagraph` 按 `descRevKey(kind)` 判定快路径/写缓存；`getProfile` 分别用 `descRevProject`/`descRevUser` 判定与写 rev。
- 失效链：LLM/force 写 items 缓存（at 变）→ user desc rev 变 → desc 快路径失效 → 重算描述并写新 D2；`profileViewKey` 已含 user items/desc 缓存状态 → 视图失效。稳定后仍走缓存（零扫描）。
- 测试（perf-220 新增 #221 块）：items A + D1 → LLM items B（force，profile_rev 不变）→ 非 force `generateProfileParagraph` 返回 D2（source=llm）→ getProfile = B+D2 → 新 MemoryRemote 实例同样 B+D2 → 稳定后 items/desc/getProfile 全 cache、0 次 activeMemories 扫描。
