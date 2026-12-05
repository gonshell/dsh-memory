---
doc: TECH-v0.15.1-profile-scope-ignore
zentao: bug #194（cwd/repo 画像归属）、#196（ignored 服务端/空 key/候选忽略）、#195（getProfile 画像项契约）；story #38
version: v0.15.1（候选）
status: implemented（TDD 红→绿完成，待审查）
updated: 2026-12-05
owner: AI-开发者
---

# 技术方案：画像 scope 归并 + ignored 一致性 + getProfile 画像项契约（v0.15.1）

> 用户 2026-12-05 决策：项目画像按 scope_key 归并 `project+cwd+repo`；本批按 SDD/TDD 做；全改。
> 批次：一批 = 一次审查 = 一个 build = 一张测试单；本批只含 #194/#195/#196（R5.2 story#39 另批 v0.16.0）。
> 基线：`v0.15.0`（commit `a2ce1af`）；测试先红后绿（`test/profile-scope-ignore.mjs`）。

## 1. AC/缺陷映射

| 来源 | 问题 | 方案 | 测试 |
|---|---|---|---|
| #194 | 项目画像只取 `scope_type='project'`，同 `scope_key` 的 `cwd/repo` 团队约定不进项目画像/项目画像项/注入；`getProfile.projects` 也不出现 | 新增共享 `PROFILE_PROJECT_SCOPES=['project','cwd','repo']` + `projectRowsForKey(rows,key)`（`normalizeWorkspaceKey` 归并）；`getProfile.projects` 分组、`projectDescSource`、`getProfileItems(project)`、`buildProjectProfileText` 统一使用 | 构造同 key 的 project/cwd/repo 行 → 一个项目、三方内容都出现；异 key 排除 |
| #196 | `getProfileItems` 服务端不过滤 ignored（只客户端过滤）；旧 `profileIgnoreSlot('')` 写空 group/topic；「其他重要认知」原始候选无忽略路径 | ①`getProfileItems` 返回前按 `ignoredTopics` 服务端过滤（`topic===''` 整组、否则精确）；②`profileIgnoreSlot` 拒绝空 key；openStore 清理 `profile_ignored_v2` 空 group 行；③新增「候选忽略」：`ignoreProfileItem/restoreProfileItem` 增可选 `memoryId`（meta `profile_ignored_memory:<id>`），`getProfile.other` 与归纳输入排除；`getIgnoredProfileItems` 增加 `memories:[{id,text}]`；客户端「其他重要认知」行加「忽略」、已忽略区可恢复；兼容旧的 `group='other',topic=候选文本` 精确匹配过滤 | ignore→服务端消失→restore 回来；空 key 不写/清理；候选按 id 忽略后 other/归纳都消失，恢复回来；旧文本 topic 兼容 |
| #195 | 测试用例用 `getProfile` 查 topic/value/group/evidence_ids/confidence，但实现把这些字段放在 `getProfileItems`；`getProfile.user` 是 verify 要求的 6 槽位兼容层 | 保留 `getProfileItems` 为 LLM 归纳权威；`getProfile` **扩展**返回同步 `items`/`itemsSource`/`itemsDigest`：命中 items 缓存 → LLM 项（source=cache），否则同步 6 槽位降级项（source=regex-fallback），字段齐全（topic 可为空）；`getProfileItems` 仍是完整 LLM 归纳入口（UI 认知页调用） | `getProfile().items` 字段齐全、有值；fake LLM 预热缓存后 source=cache 且含 LLM topic；无缓存时 source=regex-fallback |

非目标：不改 6 槽位聚合算法；不改 story#39（另批）；不改记忆索引预算；不引入新 LLM 调用到 `getProfile`（同步契约不变）。

## 2. 不变式

1. `getProfile()` 保持同步、零 LLM；新增 `items` 只读缓存或同步降级，不触发模型。
2. 项目画像「同 scope_key 的 project/cwd/repo」视为同一项目；`normalizeWorkspaceKey` 去尾 `/`；不同 key 不合并、不串项目。
3. ignored 语义唯一：`(scope_type,scope_key,group,topic)`；服务端与客户端使用同一过滤规则；空 group 永不写入/被清理。
4. 「其他重要认知」候选忽略按 memory id（稳定标识）；旧 `group='other'+topic=文本` 精确匹配兼容，不做模糊匹配。
5. 现有 6 槽位/画像项/注入/测试全部不回归（#191/#192/#193 AC 保持）。

## 3. 落点

- `src/profile-source.ts`：`PROFILE_PROJECT_SCOPES`、`projectRowsForKey(rows,key)`、`normalizeWorkspaceKey`（从 profile-injection 迁入/复用）。
- `src/rpc.ts`：projects 分组/`projectDescSource`/`getProfileItems` project 行过滤改用共享；`getProfile` 增加 items/itemsSource/itemsDigest（同步构建器）；`getProfileItems` 服务端 ignored 过滤；`getProfile.other` 排除 ignored memory id / 兼容文本 topic；`ignoreProfileItem/restoreProfileItem/getIgnoredProfileItems` 增 memoryId 与 memories 列表。
- `src/store.ts`：openStore 清理 `profile_ignored_v2` 空 group + diag；新增 ignored memory meta 读写 helper（或直接 rpc 用 meta）。
- `src/profile-injection.ts`：项目行过滤改用 `projectRowsForKey`。
- `src/typert-spec.ts`：`getProfile` 结果增 `items/itemsSource/itemsDigest`；`ignoreProfileItem`/`restoreProfileItem` 输入增 `memoryId`；`getIgnoredProfileItems` 结果增 `memories`。
- `src/client.tsx`：「其他重要认知」行加「忽略」（memoryId）；已忽略区显示 memories 恢复。
- 测试：新增 `test/profile-scope-ignore.mjs`（先红后绿），纳入 test/test:all。

## 4. 失败态

- 旧 DB 有空 ignored 行：启动清理（fail-open，diag 计数）。
- memoryId 不存在/已删除：ignore 返回 ok 但 `getIgnoredProfileItems.memories` 只在存在时返回文本（get 失败给空文本）。
- `getProfile` 同步 items 构建异常：回退 `items:[]`/source='none'？→ 设计为 try/catch 返回空数组，不抛（fail-open；不影响 user/projects）。
- 候选忽略 meta 损坏：ignore/restore best-effort。

## 5. 测试矩阵（TDD，先写红色）

`test/profile-scope-ignore.mjs`：
1. #194：project+cwd+repo 同 key → `getProfile.projects` 1 个、`memories=3`；desc/项目画像项含 cwd/repo 内容；注入 project 块含；异 key 不出现。
2. #196：ignore 画像项 → `getProfileItems` 服务端消失、restore 回来；`topic=''` 整组过滤；`profileIgnoreSlot('')` 不写；打开旧库清理空行；候选 memoryId ignore → `getProfile.other` 消失、`selectProfileItemInput` 不含、restore 回来；旧 `group='other',topic=文本` 精确兼容。
3. #195：`getProfile().items` 字段完整；无缓存 source=regex-fallback；fake LLM 预热后 source=cache 且含 LLM topic；`itemsDigest` 稳定。
4. 回归：`npm test`/`test:all` 全绿；#191/#192/#193 AC 不回归。

## 6. 批次与回滚

- v0.15.1 单批：TDD 红 → 实现绿 → 双 tsc/build/test:all/preflight → 审查 → build#40 → testtask（新单）→ 测试。
- 无 DB schema 破坏（仅新增 meta/空行清理）；回滚＝回退版本，DB 兼容（多出的 meta 无害）。
- R5.2 story#39 另开 v0.16.0 批次（设计另写 TECH-97-rule-proposals）。
