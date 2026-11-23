# TECH: 需求变更技术方案（story #9/#33/#40/#27 + R6 组 #42~#45）

> doc: TECH-R6-requirement-changes | status: draft（待用户确认）
> zentao: story #9/#33/#40/#27/#42/#43/#44/#45 | version: 目标 v0.6.0
> owner: AI-开发者 | updated: 2026-11-23

## 一、4 处功能调整

### 1. story #9（P0）索引摘要注入
**变更**：首轮注入从 top-k 记忆全文 → 索引摘要 + 记忆指针。
**实现**（inject.ts + service.ts）：
- 注入文本改为每条一行：`<kind> #<id>：<text 截断 60 字>`（如 `semantic #12：这个项目用 pnpm`）
- 组装为 untrusted 块（规则 5 不变），预算 4000 → **1200 字符**（索引密度高、不需要全文）
- **指针取详情能力**：新增 `memory_get` 工具（args: id → 返回记忆全文），Agent 按指针取详情；memory_search 保持按需检索
- recall 召回逻辑不变（仍按三因子排序取 topK 作索引条目）
**AC 对照**：注入为索引+指针 ✓；预算明显小于 4000 ✓；按指针可取详情 ✓（memory_get）；召回不强化 ✓

### 2. story #33（P0）三级证据强化
**变更**：强化从"单一用于回答"细化为三级。
**实现**（service.ts + decay.ts）：
- 弱证据（召回/注入）→ 不强化：现有行为已满足（recall 不调 onRecall）✓ 零改动
- 中证据（用于回答）→ **小幅**强化：`reinforceStability` 增幅封顶（s_new ≤ s_old * 1.15），保持 FSRS 曲线但抑制跳变
- 强证据（用户确认）→ **重置衰减**：pin/correct 面板操作时 `last_review_at = now`（FSRS 语义=刚复习过），stability 按 grade 重算；Agent 侧"用户说对"由 Agent 调 memory_pin 传导
- 偏好不衰减：确认 decaySweep 豁免 preference ✓（已有）+ 三级证据不改变此豁免
- reinforcement_count 语义：弱证据不计、中证据 +1、强证据 +1（重置衰减不重复计）
**AC 对照**：仅召回不强化 ✓；用于回答小幅 ✓；用户确认重置 ✓；偏好不衰减 ✓；久未用降权 ✓

### 3. story #27（P0 简单）可重建性判据
**实现**（capture.ts extract.ts）：
- 抽取规则前置过滤：命中"可重建"模式的不入库——行号引用（`第 N 行`/`line N`/`L42`）、纯代码片段（≥60% 代码 token）、纯路径陈述（`文件在 X`）
- 保留：偏好/决策及理由/经验/确定值（现有四类）
- 判据注释可解释（写入抽取日志 diag）
**AC 对照**：四类识别 ✓；可重建不记 ✓；判据可解释 ✓

### 4. story #40（P1）导航表征
**实现**（store.ts + capture.ts + rpc.ts + client.tsx）：
- store 加锚点列：`anchor_file TEXT`（文件路径）、`anchor_topic TEXT`（主题词）——migration 模式追加
- 锚定时机：capture 抽取时提取（文件路径正则 `/[\w./-]+\.(ts|js|md|json|yml)/`；主题 = 高频名词短语）
- 导航查询：`memory_getByAnchor`（args: anchor → 返回该锚点全部记忆）→ 回答"关于这个文件的全部记忆"
- Agent 自主构建：注入索引按锚点分组（同一文件的聚在一起）；人审阅：面板详情显示锚点 + 可编辑
- 保持索引性质：单锚点条目上限（超限提示合并），不膨胀
**AC 对照**：按锚点检索 ✓；Agent 自主构建（capture 自动锚定）✓ 人审阅 ✓；不膨胀（上限）✓；"这个文件的全部记忆" ✓

## 二、R6 离线整合模块（#42~#45，独立开发不进主循环）

### 架构
`src/consolidate.ts`（新模块）+ `consolidate/run` RPC 端点（面板手动触发，离线运行）+ 面板"整合"入口（InsightsView）。
不进主循环：不挂 session/event；仅在显式调用时跑批。

### 各条实现
| story | 实现 | 依赖 |
|---|---|---|
| #42 原文校验 | 对照 transcript：按 source_session 读原文（**依赖：transcript 读取能力**——方案 A：dsh-session snapshotEvents 全量（capture 已验证可行）；方案 B：spool 本地落盘的会话原文） | 中 |
| #43 去重合并 | 复用 findDuplicate 相似度 + 文本 token 相似聚类 → 合并为一条（合并原文链接）→ 其余 tombstone，audit 记录来源链 | 现有 |
| #44 淘汰补缺 | 淘汰：value_score<阈值 && reinforcement≤1 && 非 preference → 归档（与 decaySweep 按时间维度不重复）；补缺：主题词统计 → 有主题无具体记忆的标记（diagnostics 扩展 missingTopics） | 现有 |
| #45 整合可回滚 | 每次整合变更写 audit_log（op='consolidate'，含理由）；整合批次记录（batch id）→ 面板可查看/回滚（复用 rollback） | 现有审计 |

### 工作量
模块骨架 2h + #42 4h + #43 4h + #44 4h + #45 2h = **16h**

## 三、回归测试点（测试员用例更新对照）
| 回归点 | 影响 |
|---|---|
| 存量记忆库（21 条含 17 垃圾） | R6 整合首跑即真实验收 |
| 注入预算 4000 | #9 改索引后预算改 1200，测试用例数值更新 |
| 偏好不衰减 | #33 三级证据不得误伤 preference 豁免 |

## 四、开发顺序与工时
| 批次 | 内容 | 工时 |
|---|---|---|
| 1 | #27 可重建性（P0 简单） | 1h |
| 2 | #9 索引摘要注入 + memory_get 工具（P0） | 3h |
| 3 | #33 三级证据（P0） | 3h |
| 4 | #40 导航表征（P1） | 4h |
| 5 | R6 模块 + #42~#45 | 16h |
| 合计 | | **27h** |

## 五、风险
1. **transcript 读取**（R6.1 关键依赖）：snapshotEvents 全量在长会话有性能风险（审查 #48 同源）——R6 是离线批处理可接受；若不可行降级为"仅对 capture 落盘的 spool 原文校验"
2. **三级证据的"小幅"量化**：1.15 倍封顶是初始值，需真机观察调整
3. **导航锚定精度**：文件路径正则可能漏/误——保留人工编辑入口
