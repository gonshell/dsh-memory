---
doc: TECH-T92-T60-noise-three-layer
zentao: T92/T60；bug #161/#165/#159/#160；story #44
version: v0.14.55（批次 B，设计定稿 → 编码）
status: approved
updated: 2026-12-03
owner: AI-开发者
---

# 技术方案：批次 B —— 噪声三层分离 + 整理报告口径

## 1. 三层语义（DSH-18 §2.14.3）
| 层 | 含义 | 字段 | 处理 |
|---|---|---|---|
| **L1 可入库性** | 能不能成为记忆（指令/疑问/残句） | 无（门禁拦截，`noise_samples` 记样本） | **不入库** |
| **L2 价值状态** | 还有效 / 已被取代 / 过时 | `state='archived'` + `valid_to` | 可查，**不算噪声** |
| **L3 噪声（历史遗留）** | 残留的指令残句 | `noise=1` | 仅历史兼容；不参与注入/画像/整理 |

**关键**：`noise` 不再表示"过时"；过时/被取代一律 `archived + valid_to`。

## 2. 7 种查询口径（§2.14.4⑤）
| 用途 | 条件 | 实现点 |
|---|---|---|
| 注入 | `state='active' AND noise=0 AND valid_to IS NULL` | `service.recall/previewRecall`（现状已满足） |
| 画像归纳输入 | 同上 | T89 `selectProfileItemInput`（已满足） |
| 整理扫描 | 同上 | `consolidate` 的 `active` 集合（现 `activeMemories()` 已过滤 noise；补 `valid_to IS NULL`） |
| 记忆库默认列表 | `state IN ('active','archived') AND noise=0` | `listMemories` 默认 state 过滤 |
| 「已被取代」展示 | `state='archived' AND valid_to IS NOT NULL` | 列表状态列 → 「已归档·已被取代」 |
| 「已归档（手动）」 | `state='archived' AND valid_to IS NULL` | 列表状态列 → 「已归档」 |
| 噪声（历史遗留） | `noise=1`（**不按 state 收窄**，#187） | 仅「噪声」筛选可见，不参与自动流程；即使该行已 tombstone，也只在「噪声」口径出现（默认/已删除口径均隐藏） |

> 组合语义（v0.14.62-P3）：RPC 同时传显式 `state` 与 `includeNoise=true` 时，**显式 state 优先**（只按该 state 过滤，includeNoise 不再叠加 noise=1）；无显式 state 时「仅噪声」= 全部 `noise=1`。客户端「仅噪声」会清空状态筛选，避免「服务端返回 7 行、客户端再按 state 过滤成 0 行」。

## 3. LLM 层2 边界（§2.14.4⑥）
- 保留 `memory-noise` LLM 判定，但**只判「是否向助手下的指令」**；
- 明确禁止判"是否过时"；过时/取代由**整理语义合并**判定：旧条 `state='archived' + valid_to=now + merged_into=新id`，audit `superseded-by:<newId>`；
- 层2 命中 → `noise=1`（真实噪声），不写 archived。

## 4. 并入 L1 门禁补强
| bug | 修复 |
|---|---|
| **#159** | 约定问句含证据词（「团队约定：这个接口怎么使用？」）→ 约定豁免需 body **不含在任意位置的强疑问词**（使用/需要这类证据词不再解锁疑问） |
| **#160** | trusted 祈使表补「看下 / 查一下 / 试下 / 检查下 / 帮我看下」变体；`NOISE_POLITE_OPENER_RE` 与 trusted 表**统一为单一常量**，避免漂移 |

## 5. 迁移（§2.14.4⑦，一次性，启动时执行）
```
前置：备份 memory.db → /tmp/memory.db.pre-batchB-<ts>
步骤 1：noise=1 分类
  a) 文本 <8 字且无实义（残句）            → 保留 noise=1
  b) 含 吗/呢/？/是否/要不要/有没有/该不该/怎样 → noise=0, state='archived', valid_to=created_at
  c) 其余                                   → noise=0, state='archived'（取代关系需人工确认）
步骤 2：c) 类先 dryRun 出清单（写 diag `migrate/b-noise-dryrun`，含 id+前 40 字）
步骤 3：核对 diag `migrate/b-noise`：noise 剩余数、archived 增加数
```
实现：`store.migrateNoiseToArchive({ dryRun })`，幂等（`meta` 记 `migrated_b_noise=1` 防重复执行）。

## 6. T60 整理报告口径
- 噪声识别组说明：**仅"指令/请求残句"**；若勾选归档类，显示「已被取代（归档）」
- 清单分组文案：①原文校验 ②语义合并 ③锚定补全 ④噪声识别（指令残句）⑤待确认
- 按钮不得叫「立即整理（预演）」

## 7. 测试矩阵
| 用例 | 期望 |
|---|---|
| #161：纯疑问（是否/要不要/有没有/该不该/怎样） | 不标 noise |
| #165：yarn 被 pnpm 取代 | 旧条 archived+valid_to，noise=0，audit superseded |
| #159：团队约定：这个怎么使用？ | 不入库（gate 拒绝） |
| #160：看下这个报错 / 查一下配置 | trusted gate 拒绝 |
| 7 口径 | 每项断言 1 条（SQLite 查询结果集） |
| 迁移 dryRun/apply | 分类正确、幂等、核对数字 |
| 回归 | 注入/画像/整理不引入 noise（三不） |

## 8. 回滚
- 迁移前备份；`meta` 标记可手工清除以重跑；archived 可 `restore` 回 active。
