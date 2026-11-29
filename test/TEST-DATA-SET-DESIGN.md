---
doc: TEST-DATA-SET-DESIGN
version: v0.14.24+
status: draft
updated: 2026-11-29
owner: AI-测试员
---

# 测试数据集设计（画像/噪声/合并/锚定/整理）

## 0. 现状反思：为什么必须重建数据集
当前测试库 132 条是"长期累积的随机数据"：merged=94（重复整理污染）、project=3、anchor_file=3、source_session=22 且多不可读。它导致：
- 3 项 blocked（自动整理/原文校验/项目画像）无法用稳定数据复现；
- 每次测试结果受历史数据影响，不可复现；
- 无法做"样本足够/不足"的定量判断。

**结论**：必须建立**独立、可重置、可复现**的测试数据集（seed script），每次测试从已知基线开始。

## 1. 数据集分层
| 层 | 用途 | 库 | 重建方式 |
|---|---|---|---|
| L0 冒烟集 | 每次 build 后快速验证 | `DSH_MEMORY_DB=/tmp/dsh-test-smoke` | seed-smoke.mjs（10 条） |
| L1 功能集 | 画像/噪声/合并/锚定单场景 | `/tmp/dsh-test-feature` | seed-feature.mjs（约 60 条） |
| L2 场景集 | 端到端组合（整理/自动/注入） | `/tmp/dsh-test-scenario` | seed-scenario.mjs（约 100 条） |
| L3 存量集 | 模拟用户长期积累 | `/tmp/dsh-test-legacy` | seed-legacy.mjs（约 200 条，含噪声/重复/漂移） |

## 2. 样本规格（按场景）

### A. 用户画像（6 槽位，story #38）
每个槽位需要 4 类样本：
1. **strong 单值**：某槽位 ≥2 个不同会话证据（如"用 pnpm"在 2 个 session 出现）→ confidence=strong
2. **weak 单证据**：仅 1 条证据 → confidence=weak，描述段须带「（待确认）」
3. **冲突值**：同槽位两个值各 ≥2 会话（如 pnpm vs yarn）→ weak + conflicts
4. **ignored**：忽略后的槽位不参与聚合

每槽位样本数：lang 4 / pkg_mgr 6 / test_fw 5 / formatter 5 / style 4 / avoid 5 = **29 条**。

### B. 项目画像（story #38 + T63）
需要 project scope 记忆（cwd 落在项目目录），每项目：
- tech_stack：≥2 条（SQLite/Node/Vitest 等）
- known_pit：≥1 条 kind=lesson（如"FTS5 版本号查询需转义"）
- 团队约定：≥1 条
- 项目描述 20~150 字、保留已知陷阱
样本：**2 个项目 × 4 条 = 8 条**（含 scope_type='project'、scope_key=项目路径）。

### C. 噪声样本（story #27 + T75 + bug 修复）
覆盖句法层1 + 语义层2 + 防误杀：
| 类型 | 例子 | 期望 |
|---|---|---|
| 祈使开头 | 请复述我们关于包的决定 | 层1拦截，不入库 |
| 请求动词 | 帮我检查这个配置 | 层1拦截 |
| 疑问句 | 包管理器用什么？ | 层1拦截 |
| 未闭合引号 | "决定用 pnpm, 和引号残句 | 层1拦截 |
| 陈述偏好（不得误杀） | 以后都用 pnpm 管理包 | 入库，preference |
| preference 含动词（T75 防误杀） | 回答风格保持简洁 | 入库，preference，语义层2跳过 |
| 指令残句已入库（层2） | 请复述这条决定，说出 pnpm | noise=1 标记 |
样本：**12 条**。

### D. 语义合并（story #43/T74）
| 类型 | 样本 | 期望 |
|---|---|---|
| 完全同义 | "决定用 pnpm" / "决定统一使用 pnpm" | Jaccard≥0.3 → LLM判同义 → 合并，merged_from 留痕 |
| 近义改写 | "用 Biome 格式化" / "前端格式化统一用 Biome" | 合并 |
| 不同事实（不得合并） | "用 pnpm" / "用 Vitest" | 不合并 |
| 已合并可回滚 | 合并后 audit 有 before/after | rollback 恢复 |
样本：**6 组 × 2 = 12 条** + 2 条反例。

### E. 锚定补全（story #40/T62）
| 类型 | 样本 | 期望 |
|---|---|---|
| 文件路径锚点 | "src/inject.ts 实现首轮注入" | anchor_file=src/inject.ts |
| 符号锚点 | "openStore() 打开数据库" | anchor_symbol 或 anchor_file |
| 主题锚点 | "FTS5 中文分词需要按字预分词" | anchor_topic=中文分词 |
| 无锚点 | "今天天气不错" | 不强制生成锚点 |
样本：**8 条**（含 2 条无锚点反例）。

### F. 原文校验（story #42/T73）
前提：**当前活跃会话**（sessions 服务可读）。
| 类型 | 样本 | 期望 |
|---|---|---|
| 一致 | transcript 说"用 pnpm"，记忆"用 pnpm" | 不 flagged |
| 说错 | transcript 说"用 pnpm"，记忆"用 npm" | flagged（说错） |
| 漂移 | transcript 说"仅前端用 Biome"，记忆"所有代码都用 Biome" | flagged（过度概括） |
| 多会话来源 | 带 source_session 指向活跃会话 | 可读取 transcript |
样本：**4 组**（需与真实会话配套生成）。

### G. 自动整理（bug#97/T62）
- autoAnchor 调低至 45（已做）
- 构造 ≥45 条新记忆让 total-anchor≥45
- 真实 GUI 会话 turn/end 触发
样本：**45 条新记忆 + 1 个真实会话**。

### H. 降级/边界
- LLM 超时 → 模板兜底（可设 llmTimeoutMs=1 模拟）
- 隐私/凭据不入记忆（TOKEN=、<private>）
- 0600 权限
样本：**6 条**。

## 3. 数据集总量估算
| 层 | 条数 |
|---|---|
| A 用户画像 | 29 |
| B 项目画像 | 8 |
| C 噪声 | 12 |
| D 合并 | 14 |
| E 锚定 | 8 |
| F 原文校验 | 4（+活跃会话） |
| G 自动整理 | 45 |
| H 降级边界 | 6 |
| **合计** | **约 126 条（去重后）** |

## 4. 构建方式
- 用 `seed-*.mjs` 脚本，通过 `mutateMemory add` / `profileEdit` / 真实会话 RPC 写入独立 DB
- 每条样本带 `id`/`scenario`/`expect` 注释（脚本内注释），便于追溯
- 脚本入口：`test/seed/reset-and-seed.sh <level>`，一键重置+注入+校验
- 真机环境用 `DSH_MEMORY_DB` 指向独立库，不污染默认生产库

## 5. 验收标准
- 每个场景的用例能从数据集中取到确定样本
- 3 个 blocked 项用 L2/L3 集 + 真实会话复验
- 数据集可重复生成（同 seed 结果一致）
