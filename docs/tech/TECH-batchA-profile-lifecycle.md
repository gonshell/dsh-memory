---
doc: TECH-batchA-profile-lifecycle
zentao: bug #162/#163/#164；批次 A
version: v0.14.54（设计稿，待用户确认后编码）
status: draft
updated: 2026-12-03
owner: AI-开发者
---

# 技术方案：批次 A（画像与生命周期）—— bug #162/#163/#164

## 1. AC 映射
| bug | AC（来自 handoff + story verify） |
|---|---|
| #163 | 用户画像能体现数据库选型/团队约定类新认知；项目技术栈不再只认 8 个白名单技术 |
| #164 | difficulty 不再恒 5（未评估显示可识别）；tier 随 value_score 变化；衰减受难度影响 |
| #162 | 画像编辑不再产生 `[object Object] 使用 undefined` 垃圾记忆 |

## 2. 不变式
- I1 画像 = 记忆聚合，新增/修改记忆必须能在画像上体现变化（#163 的核心）。
- I2 生命周期三要素（difficulty / tier / decay）**同源**：value_score、kind、difficulty 一致驱动。
- I3 画像修正必须来自**合法槽位 + 非空字符串**；非法输入不写库（软失败，UI 提示）。
- I4 旧数据可解释：无 difficulty 的旧记忆显示「未评估」，不凭空回填伪造值。

## 3. 决策表
### 3.1 #163 画像覆盖（用户 + 项目）
| 输入类型 | 归属 | 动作 |
|---|---|---|
| 命中固定槽位（lang/pkg_mgr/test_fw/formatter/style/avoid） | 用户画像槽位 | 现有逻辑（不变） |
| 命中新增**动态主题槽位**（见 3.2） | 用户画像槽位 | 聚合成 value/evidence/confidence |
| 未命中任何槽位但 value_score ≥0.6 的 preference/lesson/semantic | 用户画像「其他重要认知」 | 已有（#142B，保留） |
| 项目记忆含技术名词（动态抽取，非白名单） | 项目 tech_stack | 抽取首现大写/版本化技术名，按频次排序 |

**3.2 新增槽位（最小、可解释）**：
| slot_key | 名称 | 抽取方式 | 例 |
|---|---|---|---|
| `db` | 数据库/存储 | 常见库名 +「数据库/存储/主库」上下文 | PostgreSQL、SQLite、Redis、MongoDB |
| `convention` | 团队规范 | 团队约定/项目规范/硬性要求句（复用 #141 规则） | 覆盖率≥80%、必须写单测 |
| `arch` | 架构约定 | 架构/部署/服务/网关/入口等约定句 | 单体、微服务、网关统一入口 |

规则：新槽位**只做加法**，不改原有 6 槽位判定；每个槽位必须可解释（evidence 列表）。
项目 tech_stack：白名单 8 个保留，**追加动态抽取**（大写技术名 / x.y 版本 / 常见框架后缀），每项目最多 8 项按频次。

### 3.3 #164 生命周期
| 场景 | difficulty | tier | decay |
|---|---|---|---|
| LLM 抽取（有 reason/value） | `1 + round(9*(1-value))` 初值，clamp 1~10 | value≥0.8→初始 ltm；0.5~0.8→mtm；<0.5→stm | R(t) 用 difficulty 修正：`effectiveS = S * (1 + (5-difficulty)/20)` |
| 规则降级抽取（无 LLM value） | 5（系统评估） | 按 kind（现行为）+ value_score 修正 | 同上 |
| 复习/命中强化 | `updateDifficulty(d, grade)`（已有） | `decideTier` 纳入 value_score：value≥0.8 可升 mtm→ltm（仍需 2 会话或 pin） | — |
| 旧数据（difficulty=5 且无任何评估标记） | **不显示具体难度**，UI 显示「未评估」 | 不变，按现有规则 | 不变 |

**最小实现**：`difficulty` 增加来源字段语义——用 `difficulty = 5` + 新增列 `difficulty_source TEXT`（'llm' | 'rule' | 'review' | NULL）区分「未评估」；UI 在 NULL/未评估时显示「未评估」。

### 3.4 #162 画像编辑校验
| 输入 | 动作 |
|---|---|
| slotKey ∈ {lang,pkg_mgr,test_fw,formatter,style,avoid,db,convention,arch} | 允许 |
| slotKey 非白名单（含 `[object Object]`、`undefined`、空） | 拒绝，返回中文错误，不写库 |
| value 非字符串 / 空 / 「undefined」/「[object Object]」 | 拒绝，不写库 |
| 合法 | 写 preference 记忆（现有格式） |

## 4. 测试矩阵
- #163：新增「决定采用 PostgreSQL 主库」→ 画像 db 槽位出现；「团队约定：覆盖率≥80%」→ convention 槽位；项目 tech_stack 出现 PostgreSQL；旧 6 槽位回归不变。
- #164：value 0.9 抽取 → difficulty 初值 ≤2、tier=ltm/stm 符合表；value 0.3 → difficulty ≥7；旧记忆 UI「未评估」；tier 回归矩阵。
- #162：`profileEdit('[object Object]','undefined')` 拒绝；`slotKey='pkg_mgr'`/`value='npm'` 成功；`[object Object]` 文本不出现。
- 生成式：槽位 × 值类型 × 空值/对象字符串矩阵。

## 5. 回滚与迁移
- 迁移：`ALTER TABLE memories ADD COLUMN difficulty_source TEXT`（NULL=未评估）；不回填旧值。
- 回滚：新槽位可通过 `profile_ignored` 忽略；lifecycle 变更仅影响新写入/下次重算，可回滚到旧算法（配置开关 `lifecycleV2` 默认 true）。

## 6. 批次范围
- 仅批次 A（#162/#163/#164）；#161/#165 在批次 B；#135/#159/#160 下一迭代。
- 出 build 前需：自检（tsc/build/test/preflight + 矩阵）→ 审查 → 冻结 → 一个 build → 一张测试单。
