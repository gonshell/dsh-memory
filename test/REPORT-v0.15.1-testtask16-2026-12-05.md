---
doc: REPORT-v0.15.1-testtask16-2026-12-05
zentao: testtask#16 / build#40 / bug #194·#195·#196·#198·#199（复测：验证通过，待用户 close）/ story #38
version: v0.15.1（HEAD 2741df1，tag v0.15.1；artifact sha256 3b6b9eb6e497e3c6…）
status: executed（全部通过：5 修复项 + 回归/契约/迁移，0 fail / 0 blocked；P3 ④⑦⑨⑩ 记录不作 fail）
updated: 2026-12-05
owner: AI-测试员
---

# testtask#16 执行报告 — v0.15.1（build#40，画像 scope 归并/ignored 一致性/getProfile 契约）[AI-测试员]

> 批次：v0.15.1 修复 testtask#15 测试报告（profile-full/profile-thin）暴露的画像缺陷；#194 项目 scope 归并（用户决策 project+cwd+repo）/ #195 getProfile 画像项契约 / #196 ignored 一致性 / 批内 P2 #198（ignored 缓存污染）/ #199（cwd 约定残句）。审查 `REVIEW-2026-12-05-v0.15.1` **approved（3 轮复验，无 P0/P1/P2）**。用例来源：story#38 verify + bug 复现路径 + testtask#16 desc 逐条。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `2741df1`（docs: v0.15.1 复审通过 + 冻结 build#40），`git tag --points-at HEAD` = `v0.15.1`，工作树干净 |
| 变更范围 | #194/#195/#196（`032f7d3`）→ #198（`7595f1b`）→ #199（`c507ee3`）：`profile-source.ts`（scope 归并 + 完整子句）、`rpc.ts`（ignored 服务端过滤/缓存原始项/getProfile items）、`store.ts`（空行清理/ignored memory meta/缓存失效）、`profile-injection.ts`、`typert-spec.ts`（result/input 扩展）、`client.tsx`（候选忽略/恢复 UI）、`test/profile-scope-ignore.mjs`；`endpoints.ts`/`http.ts` **无 diff** |
| 复审 | `docs/review/REVIEW-2026-12-05-v0.15.1.md` **approved**（最终复验轮次 3 `c507ee3`；无 P0/P1/P2；P3 ④⑦⑨⑩ 记录） |
| 产物 | `artifacts/dsh-memory-0.15.1.tgz`，sha256 `3b6b9eb6e497e3c6f80fd0cc9c61467362593bbfb95c082c01208bbcc0ced54f`；`version=0.15.1`；artifact 内 `dist/index.mjs` sha256 `31c75604…`、`dist/client.js` `79fa7411…`，与仓库 `dist/` **逐个相同**（客户端 tsdown 产物一致） |
| 自检（本机） | 双 tsc（`tsconfig.json` / `tsconfig.client.json`）均 **exit=0**；`DSH_HOME=/tmp/t16/npmtest-diag DSH_MEMORY_DB=/tmp/t16/npmtest-smoke/memory.db npm test` → **exit=0**（smoke/render-xss/迁移 5 项/profile-injection/profile-scope-ignore 全 PASS）；`npm run test:all` → **exit=0**（+noise-gate 5/5、profile-aggregate）；`node scripts/preflight-release.mjs artifacts/dsh-memory-0.15.1.tgz` → **PASS**，stderr 无 `[diag-FAIL]` |
| 说明 | `npm test` 在**无隔离环境**（默认 `/root/.dsh` 被沙箱拒绝写）时 smoke 会因 openStore 失败误报 tools=[]；按 AGENTS 隔离 `DSH_HOME/DSH_MEMORY_DB` 后 exit 0（非产品缺陷，审查同样使用隔离环境） |
| 测试机 | dsh-memory@**0.15.1**；安装 `dist/index.mjs` sha256 `31c75604…`（=artifact）/`client.js` `79fa7411…`；`cordis.patch.yml` 注入行=**3**；DSH web 3079→401 |
| 版本生效 | diag `apply/enter {"version":"0.15.1"}` 11:30:46、11:31:15（部署重启） |
| 真机库基线（测试前记录） | 611 行：active **27**（user 22 / cwd scope `/app` 3 / project scope `/app` 2）/ archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611 行；`profile_ignored_v2` 仅 1 条合法整组（formatter, topic=''），空 group 行 0；meta 无 `profile_ignored_memory:*` |
| 迁移/清理 | 备份仍 **2 个**（pre-a-difficulty 21:37 + 历史 pre-batchB 20:58，**无新增**）；migrate 计数 `a-difficulty-nullable`=1、`b-noise-dryrun`=1（无新增）；新增 **`migrate/ignored-empty-cleaned {"n":1}`**（v0.15.1 预期的一次性空行清理，清理后空 group 行=0，合法 formatter 行保留） |

## 二、逐项结果（全部 pass）

独立探针：`/tmp/t16/probe-151.mjs` **71/71 PASS**；真机快照专项 **7/7 PASS**；v0.15.0 AC1~AC11 回归探针 **62/62 PASS**。

### 2.1 #194 项目画像 scope 归并（project+cwd+repo） — ✅ pass

构造同 key：`project /app`（SQLite/FTS5）+ `cwd /app/`（Vitest）+ `repo /app`（Biome）+ `cwd /app` 通用约定（「…必须写单元测试，覆盖率不低于 80%」）+ `lesson`（陷阱）+ 异 key `/other`（FTS5/Vite）：

| 检查 | 实测 |
|---|---|
| `getProfile.projects` | `/app` 仅 **1 项**、`memories=5`；`/other` 独立 1 项；无 `/app/` 重复项目 |
| desc 内容/归并 | `/app` desc 117 字：`项目用 SQLite、FTS5、Vite；测试用 Vitest、格式化用 Biome、约定：团队约定（用户明确说明）…覆盖率不低于 80%；注意：项目已知陷阱…`——cwd/repo 内容全含，异 key 不串（`/other` desc 仅 FTS5/Vite） |
| 注入 | `buildProfileInjection('/app')` 项目块同样含 Vitest/Biome/约定；`/app2` 无项目块；cwd `/app/` 与 `/app` digest 一致（8a87bc17…） |
| 项目画像项 evidence | 团队约定 evidence=`[2,3,4]`（cwd/repo/约定行真实 id）；技术栈含 project 行；已知陷阱含 lesson 行 |
| 用户 6 槽位 | 与 v0.15.0 旧 artifact `aggregateProfile` 输出 **逐字节一致**（失败即 fail，已 PASS） |
| 真机快照 | `/app` 归并 **memories=5**（project 2 + cwd 3）；desc/注入 **105 字**含「单元测试/覆盖率 80%」「smoke 测试」完整子句、无残句；项目画像项 evidence=`[419,480,531,533,535]` |

### 2.2 #196 / #198 ignored 一致性 — ✅ pass

| 检查 | 实测 |
|---|---|
| 服务端过滤（fallback/cache/LLM） | ignore `pkg_mgr`（整组）→ `getProfileItems` 与 `getProfile.items` 均消失；restore 回来；LLM 路径 fake LLM 返回含被忽略项 → 服务端移除、未忽略项保留 |
| `topic=''` 整组 | formatter 整组 ignore → 整组消失；restore 恢复 |
| 空 key | `profileIgnoreSlot('')` 返回 `{ignored:''}` 且 `profile_ignored_v2` 无空记录；`ignoreProfileItem({group:'   '})` → `{ok:false}` |
| 旧库空行清理 | 手插 `profile_ignored_v2` group_key='' ×2 + 合法 formatter + 旧表空 slot：首次 open 后空 group 行 **0**、formatter 保留；旧表 `lang` 迁移 v2（topic=''）、空 slot 清理；diag `ignored-empty-cleaned` |
| **#198 关键路径** | `getProfileItems` 生成缓存 → ignore(lang) → 期间新增记忆（digest 变化）→ 重算 → restore → `getProfileItems` 与 `getProfile.items` **均恢复 lang**；LLM 路径同（缓存存未过滤原始项 + ignore/restore 主动失效）；立即 ignore/restore 不回归 |
| memoryId 候选 | ignore → `getProfile.other` 消失、归纳输入不含该 `[id]`、`getIgnoredProfileItems.memories=[{id,text}]`；restore 回来；`getIgnoredProfileItems.memories` 仅 user（project 返回 []） |
| 旧文本兼容 | 旧 `group='other', topic=候选文本` 精确忽略生效、restore 恢复 |
| project ignore scopeKey | 用实际项 `(group='other',topic='团队约定')` + `scopeKey:'/app/'` → 归一后服务端过滤生效；restore 恢复 |
| 真机 | `profile_ignored_v2` formatter 整组生效：`getProfileItems` 无 formatter（其余 pkg_mgr/lang/test_fw/avoid 正常） |

### 2.3 #195 getProfile 画像项契约 — ✅ pass

- `getProfile().items`：字段完整（topic/value/group/evidence_ids/confidence/updated_at），group ∈ 合法枚举，evidence_ids 均可 `store.get` 解析真实记忆；无缓存 `itemsSource='regex-fallback'`；`itemsDigest` 非空且两次调用稳定。
- **零 LLM**：严格 ctx（`get` 抛错）下 `getProfile()` 不抛、不访问 LLM/网络。
- fake LLM 预热 `getProfileItems` 后：`getProfile.itemsSource='cache'`、items 含 LLM topic（`数据库约定`）、`itemsDigest` 与预热 digest 一致。
- 口径（P3④，不作 fail）：未预热时 `getProfile.items` 为 6 槽位正则降级；完整 LLM 归纳仍以 `getProfileItems`（UI 认知页）为权威。

### 2.4 #199 长约定残句 — ✅ pass

- 长约定（含「…80%；适用范围…」「…smoke 测试…」）在项目 desc/注入：**无「；适用」「smoke 测；」「smoke 测$」「适用$」残句**，末句完整、≤120；已知陷阱优先保留（`注意：…FTS5`）；无分隔符且首子句 >60 的约定行被整行跳过（不输出残句）。
- 单独约定场景：cwd 通用约定以**完整子句**「…测试覆盖率不低于 80%」进入 desc 与注入。
- 真机快照：desc/注入 105 字完整子句（含 cwd 三条团队约定）无残句。

### 2.5 回归 / 契约 / 兼容 / DB — ✅ pass

| 项 | 实测 |
|---|---|
| #191/#192/#193（v0.15.0 AC1~AC11） | 旧 probe-ac150 **62/62 PASS**（首轮画像注入/digest 追加/整句截断/scope/预算/untrusted/候选池/fail-open） |
| 既有测试 | `npm test`/`test:all`（隔离）全绿，含 profile-injection / profile-scope-ignore / smoke / render-xss / 迁移 5 项 |
| endpoints | `createMemoryRemoteInfo().methods` 数 **36**（旧=新=36）；`endpoints.ts`/`http.ts` 无 diff |
| strict codec | `getProfile`（含 items/itemsSource/itemsDigest）、`getProfileItems`、`getIgnoredProfileItems`（含 memories）新 schema `safeParse` 成功 |
| 旧客户端兼容 | v0.15.0 descriptor schema 解析 v0.15.1 新结果 **成功**（新增字段被忽略）；`ignoreProfileItem` 输入支持 `{memoryId}` 与旧 `{kind,scopeKey,group,topic}` |
| DB schema | 真机快照 `sqlite_master`（表/索引 SQL）与 v0.15.0 **逐条一致**（无 schema 变更） |
| 迁移幂等 | 升级 0.15.1 重启：备份 2 个无新增、migrate 计数 1/1/1 无新增（唯一新增 `ignored-empty-cleaned n=1` 为预期一次性清理）；真机基线 611 行/active27/difficulty NULL/noise7/FTS611 不变 |

## 三、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #194 / #195 / #196 / #198 / #199 验证通过（build#40 / v0.15.1）**：均已在 bug steps 追加 `[AI-测试员]` 验证结论，保持开发者 `resolved/fixed(40)`，**未 close**（终态由用户）。
- **已知 P3（按任务不作 fail，下批）**：
  - ④ `getProfile.items` 未预热时仍正则降级（契约补齐设计；完整 LLM 归纳经 `getProfileItems`）；
  - ⑦ 客户端「项目画像项」忽略无 UI 入口（API 已支持 project kind）；
  - ⑨ 约定文案轻微前缀重复（「约定：团队约定（…）」）；
  - ⑩ 无「；/。」分隔且首子句 >60 字的约定行被整行跳过（设计取舍：不输出残句）。

## 四、需用户真机 / 目视（不冒充）

1. **真实浏览器点击**：画像项忽略/恢复（含服务端消失/回来）、「其他重要认知」忽略/恢复 UI、项目画像项展示——本轮以 API/数据层 + fake LLM + 真实快照验证，浏览器交互未目视。
2. **真实 LLM 归纳**：项目画像项由真实模型归纳时的用户感知（含 P3④ 未预热降级路径）；`getProfile` 保持零 LLM。
3. **真机数据现状提醒**：真机库 active 27（含用户/测试数据）、611 行；本轮只读快照验证，未改主库。

## 五、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 主库零写入（只读快照/查询）；构造数据均在 `/tmp/t16/` 副本（`[TEST]`/独立目录）；未在测试机执行重启。
- testtask#16 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
