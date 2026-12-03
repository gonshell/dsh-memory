---
doc: TECH-T89-T90-T91-profile-llm
zentao: T89/T90/T91/T49；bug #162/#163/#164；story #38
version: 批次 A（设计定稿，待编码）
status: approved
updated: 2026-12-03
owner: AI-开发者
---

# 技术方案：批次 A —— 画像 LLM 归纳 + UI + difficulty

## 0. 决议依据与冲突处理
- 依据：Obsidian DSH-18 **§2.14 全章**、`docs/req/RESOLUTION-2026-12-03-profile-noise.md`
- **冲突与处理**：§2.14.1 正文写「用户 ≤12 / 项目 ≤15」，§2.14.5 决议 1 改为「统一 8/8」。**按 8/8 实现**（最新决议优先），并在本文件记录；建议产品随后同步 §2.14.1 正文。
- 预算：`profileBudgetChars = 600`；超预算先压缩 value 文本，再按排序减条数；上限**含分组标题**后的项数硬上限 8。

## 1. T89 画像 LLM 归纳

### 1.1 调用
| 项 | 值 |
|---|---|
| purpose | `memory-profile-items`（新增第 7 个 LLM 使用点，需在 §2.11 表登记） |
| 输入 | `state='active' AND noise=0 AND valid_to IS NULL`；每条截断 200 字；最多 **50 条**（超量按 value_score 降序） |
| 输出 | `{"items":[{"topic","value","group","evidence_ids":[int],"confidence"}]}` |
| maxTokens / 超时 | 400 / **6s**（AbortController） |
| 降级 | 任意失败 → **6 槽位正则聚合**（现 `aggregateProfile` 结果作为 items，group=槽位名，topic=''） |
| 缓存 | `profile_items_cache(source_digest, kind, scope_key, items_json, at)`；digest = 输入记忆 id+updated_at 排序哈希 + prompt 版本号 + 上限 8 |

### 1.2 校验（单项丢弃，不整批失败）
1. `topic` 2~12 字（trim 后）；`value` 1~60 字
2. `evidence_ids` ≥1 且**全部** ∈ 本次输入集合（否则整项丢，防编造）
3. `group` ∉ 枚举 → 强制 `other`
4. 同 `(group, topic)` 合并：evidence 取并集、confidence 取高
5. confidence 计算：evidence≥2 且跨会话 → strong，否则 weak（不信任 LLM 自报）

### 1.3 分组枚举
`lang / pkg_mgr / test_fw / formatter / style / avoid / other`

### 1.4 排序与截断（上限 8/8）
`confidence(strong优先) → evidence 数降序 → updated_at 降序`，取前 8；
超 `profileBudgetChars` 时先压缩 value（≤60→≤30 字），仍超则减条数（下限 1）。

### 1.5 空态
- 记忆 <3 条：`还没有形成画像（记忆满 3 条后开始归纳）`
- 有记忆但无项：`暂无画像项`（保留 6 分组标题 + 「未归类」提示）
- evidence 全失效：该项下次重算消失

### 1.6 输出结构
```ts
interface ProfileItem { topic: string; value: string; group: 'lang'|'pkg_mgr'|'test_fw'|'formatter'|'style'|'avoid'|'other'; evidence_ids: number[]; confidence: 'strong'|'weak'; updated_at: number }
interface ProfileItems { kind: 'user'|'project'; scopeKey?: string; items: ProfileItem[]; source: 'llm'|'regex-fallback'; digest: string }
```
`getProfile` 增加 `items` 字段（不删除旧 `user` 槽位字段，兼容前端与 #142B `other` 区块）。

## 2. T90 画像 UI

### 2.1 展示
- 每项一行：「主题 · 值 · 置信度 · 证据N条 · [修改][忽略]」，无图标纯文字
- `other` 组与 6 槽位**同卡片分隔线**（separator 行），不独立卡片
- 超 8 项就地展开（`[还有 N 项 ▸]`）
- 详情抽屉「基本信息」加一行：`难度 未评估`（灰色，不显示 5）

### 2.2 手改 / 忽略
| 项 | 规则 |
|---|---|
| 手改 | 行内编辑值 → 立即生效；**不写 memories**（修复 #162） |
| 忽略 | 粒度 `(scope_type, scope_key, group_key, topic)`；证据变化仍保持忽略，topic 变才重新出现 |
| 恢复 | 底部「已忽略 N 项 [恢复]」，点开逐项恢复 |
| 迁移 | `profile_ignored(slot_key PK, at)` → `(scope_type, scope_key, group_key, topic, at)` 复合 PK；旧行 → `scope='user', scope_key='', group_key=slot_key, topic=''` |

### 2.2.1 RPC 调用形状与 human_edited 升级（#189，v0.14.65）
- **调用形状**：Typert 网关按 descriptor `parameters[0]` 传入**单个 input 对象**（`{slotKey,value,topic}`）。
  `MemoryRemote.profileEdit` / `profileIgnoreSlot` 必须同时兼容「对象（网关）」与「位置参数（内部/旧测试）」；
  旧实现只写位置参数，网关真实调用时 `slotKey` 收到整个对象 → 被 #162 校验判「主题无效」→ 手改/确认/旧忽略在 UI 全部失败。
- **置信度语义**（DSH-18 证据链）：`strong = 用户 pin/human_edited 或确认`；`weak = 单条自动抽取`。
  因此手改/确认后该项按 **human_edited → strong** 展示（不再显示「待确认」），并**不写 memories**。
- **一致性**：手改 override 同时应用到 6 槽位与描述段（用户画像）／项目降级槽位（项目画像），
  描述段不再对已手改槽位标「（待确认）」；override 键仍为 `profile_override:<group>|<topic>`。
- **测试要求**：smoke 必须覆盖「网关形状」调用（对象参数），仅位置参数测试会漏掉此类契约错位。

### 2.3 #162 校验（画像修正不写库）
| 输入 | 动作 |
|---|---|
| slotKey/topic ∉ 枚举（含 `[object Object]`、`undefined`、空） | 拒绝，中文错误，不写库 |
| value 非字符串/空/`undefined`/`[object Object]`/长度>60 | 拒绝，不写库 |
| 合法 | 只更新画像项缓存与忽略表（**不产生 memories 行**） |

## 3. T91 difficulty NULL
- 迁移：`UPDATE memories SET difficulty = NULL WHERE difficulty = 5`；schema `difficulty REAL DEFAULT NULL`
- 写入路径（store.add/addMany/extract/index）**不再赋 5**，写 NULL
- 面板：`未评估`（灰字）；记忆库筛选项不变
- 衰减 `retrievability` 只用 stability（已核实），NULL 安全
- tier：不看 difficulty（现状保持），只看 value_score + 使用信号
- **不做自动评估**（决议 2）

## 4. T49 单测（改写）
1. 分组枚举确定性：同输入两次 → 每项 `group` 一致（允许 topic/value 文本波动）
2. 降级路径可用：LLM 不可用 → `source='regex-fallback'`，items 非空且结构完整
3. 上限截断：构造 12 项输入 → 输出 ≤8，且按 confidence→evidence→新鲜度
4. 校验：topic 越界/value 越界/编造 evidence/非法 group→other 各一条
5. #162：非法输入不写库；忽略/恢复持久

## 5. 迁移与回滚
- 新表：`profile_items_cache`；`profile_ignored` 结构迁移
- 回滚：配置 `profileItemsLlm=false` → 直接走 6 槽位降级路径；difficulty 迁移不可逆（备份 DB）
- 备份：迁移前复制 `memory.db` 到 `/tmp/memory.db.pre-batchA-<ts>`

## 6. 批次范围与门禁
- 仅 A（T89/T90/T91/T49）；B（T92/T60）独立批次
- 出 build 前：双端 tsc → build → test/test:all → preflight → 契约 strict codec → 对抗矩阵 → 审查 approved → 冻结 → build → 测试单
