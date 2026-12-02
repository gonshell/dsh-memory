---
doc: RELEASE-REGRESSION-v0.14.33
zentao: build#22 / v0.14.33；testtask#6；bug #103~#127；story #48/#49/#50/#51
version: v0.14.33（发布前回归清单）
status: draft
updated: 2026-11-29
owner: AI-开发者（清单）/ AI-测试员（执行、S3 自提测）
---

# 发布前回归（S3 独立评估）· dsh-memory v0.14.33

## 0. 前提
- 代码冻结：build#22 产物 `artifacts/dsh-memory-0.14.33.tgz` sha256 `87ed7909c3906115`；tag `v0.14.33`（commit `76a82cb`）；之后仅文档提交（`55565a2`/`c4a1cbf`），**产物未变**
- 审查：`REVIEW-2026-11-29-v0.14.33` **approved**（无 P1/P2）
- 本清单目标：发布前 30~60 分钟聚焦回归 + 环境/演示状态确认；**不新建 build**（测试员按 S3 自提测，基于 build#22）

## 1. 环境检查（5 分钟）
| 检查 | 期望 | 证据 |
|---|---|---|
| 插件版本 | `0.14.33` | `node -e "require(process.env.HOME+'/.dsh/profiles/web/node_modules/dsh-memory/package.json').version"` |
| 进程已加载版本 | diag `apply/enter` 末条 = `0.14.33` | `tail ~/.dsh/memory/diag.log` |
| patch 注入 | `grep -c dsh-memory ~/.dsh/profiles/web/cordis.patch.yml` = **3** | 且无重复 typert-gateway |
| LLM 配置 | `llmProfile=true`、`llmConsolidate` 按需；timeout 测试环境可 20000 | `sed -n '/id: dsh-memory/,+12p' cordis.patch.yml` |
| DB 健康 | FTS 可读、total/active 合理 | 调 `getStats` RPC（只读），**禁止并发直写 SQL**（见 CHANGELOG 事故） |
| 备份 | `/tmp/memory.db.pre-release-<ts>`（复制 db+wal+shm，或停容器后复制） | `ls -l /tmp/memory.db.pre-release-*` |

## 2. 回归用例（建议关联/新建 case）
| # | 场景 | 步骤 | 期望 | 参照用例 |
|---|---|---|---|---|
| R1 | R7 首次提示 | 记忆库空且未导入>0、未 dismiss → 打开面板 | 出现「检测到 N 个历史会话」+[导入][以后再说] | case_103 T43 |
| R2 | 以后再说 | 点「以后再说」→ 刷新 | 提示不再出现，工具栏入口仍在 | case_103 T44 |
| R3 | 预览诚实 | 点导入 → 看预览数字 | 预览 candidates 与随后执行 added 一致；filtered/duplicates 真实 | case_103 T45 / case_104 |
| R4 | 导入与进度 | 确认导入 → 观察进度 | 扫描过程界面可响应、进度递增；结束时 written===added | case_103 T47 / case_105 |
| R5 | 入口消失（T49） | 导入完成 | 工具栏入口消失（unimported=0）；status 与 preview 同口径 | case_104 / #127 复验 |
| R6 | 撤销 | 结果卡点「撤销本次导入」 | active 回到导入前；unimported 恢复；可再次导入 | case_103 T48 |
| R7 | 噪声过滤 | 预览/导入含指令残句的会话 | 指令残句不入库；filtered>0 时与预览一致 | case_103 T46 |
| R8 | 锚点编辑 | 抽屉编辑文件/主题 → 保存 | 回显新值、API 可读回；两者独立共存 | case_106/107 |
| R9 | 锚点清除+补全 | 清除双锚点 → 查看整理清单 | 双锚点为 null；锚定补全重新包含该条 | case_108 |
| R10 | 非法输入 | 201 字符文件 / 1 字与 13 字主题 / 无参 | 中文提示拒绝、原锚点未污染 | case_109 |
| R11 | 审计回滚 | 编辑后看按批次查看 → 回滚 | audit `anchor_edit` 有 before/after；回滚恢复原值 | case_110 |
| R12 | 锚点同步 | 编辑后查记忆库「全部锚点」筛选 / 查看该文件全部记忆 | 旧锚点失效、新锚点命中；索引同步 | case_111 |
| R13 | 关键回归 | #116 锚点回显、#117 预览一致、#127 同口径、#95 XSS、diag 0600、无 emoji | 全通过 | 既有回归 |
| R14 | UIUE 目测 | 提示1 两步整理；图表窗口 800→1920px；抽屉九区块/就地 | 与原型一致；图表线宽/字号不变形 | case_56 等 |

## 3. 发布演示状态准备（可选，需谨慎）
- 目标：发布演示时 R7 提示条可复现（unimported>0、dismissed=false），且记忆库有可展示内容
- 允许：通过 UI/RPC 操作（如「以后再说」后需要恢复提示：reset `onboarding_import_dismissed`——**仅在容器停止后**用 SQL，或让用户用测试数据重新构造）
- 禁止：web 进程运行时用外部 SQL 并发直写主库（此前导致 FTS5 shadow 损坏）；如需改库先停写/停容器并备份
- 测试后恢复：撤销导入、active/unimported 回到记录值；记录最终 `getImportStatus` 与 `getStats`

## 4. 判定与失败处理
- 全部通过 → 填写下方测试单结果 → 判定「发布回归通过（S3）」
- 任一 fail → 提 bug（附 diag/DB 证据）+ 通知开发；修复走 v0.14.34 → 复审 → build#23 → 重新发布回归（不复用本单）
- 不允许在本轮修代码/重建 build（测试员纪律）

## 5. 建议测试单 desc（测试员 S3 自提测，基于已有 build#22）
```
[AI-测试员][自提测-S3] v0.14.33 发布前回归（build#22）
触发原因：用户要求发布前做一次发布回归；依据 REVIEW-2026-11-29-v0.14.33（approved）+ testtask#6 累计通过 + RELEASE-v0.14.33。
范围：R1~R14（R7 核心闭环、锚点编辑/回滚/同步、#116/#117/#127/#95/diag/UIUE）。
环境：dsh-harness-test 0.14.33（build#22），patch 3 行，DB 已备份 /tmp/memory.db.pre-release-*。
纪律：不新建 build；失败提 bug；结论只记 pass/fail/blocked，不 close 任何对象。
```

## 6. 通过后用户动作
1. close bug #103~#127（resolved）→ 2. close 任务 T66~T85 → 3. close story #48/#49/#50/#51 → 4. 关闭 testtask#6/#4 → 5. 创建 release（build#22 / v0.14.33）

---

## 附录：发布前数据隔离检查（由 bug #146 补充，2026-12-02）

> 目的：确保测试/演示假数据绝不进入生产。插件包本身干净，风险在"拷贝 ~/.dsh 目录"这类部署方式。

```bash
# ① 插件包不得含 db/seed/测试数据
TGZ=$(ls -t artifacts/*.tgz | head -1)
tar tzf "$TGZ" | grep -E "\.db$|seed|测试样例" && echo "❌ 包内含测试数据" || echo "✅ 包内干净"

# ② 配置不得写死数据路径
grep -E "dbPath|DSH_MEMORY_DB" cordis.patch.yml && echo "❌ 写死路径" || echo "✅ 无写死路径"

# ③ 全新安装必须空库
rm -rf /tmp/fresh-check
DSH_MEMORY_DB=/tmp/fresh-check/memory.db node -e "…apply… 查 memories=0/profile_desc_cache=0/meta=0" || echo "❌ 新装非空"

# ④ 测试库不得残留假数据（active 状态）
#    SELECT COUNT(*) FROM memories WHERE state='active' AND (
#      scope_key LIKE '%seed%' OR text LIKE '%测试样例%' OR text LIKE '%自动整理触发样本%');
#    期望 = 0

# ⑤ 部署方式确认
#    ✅ 安装插件包（npm/tgz）；❌ 拷贝整个 ~/.dsh 目录
```

**2026-12-02 实测结果**：①②③ 全部通过；④ 清理前 35 条 → 清理后 0 条。
