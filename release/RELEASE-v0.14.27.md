---
doc: RELEASE-v0.14.27
zentao: bug #58（已 resolved）、#57/#77/#86/#89/#91/#100（v0.14.26 修复）、testtask #6
version: v0.14.27（release candidate）
status: candidate
updated: 2026-11-29
owner: AI-开发者
---

# Release Candidate · dsh-memory v0.14.27

## 依据
- 构建：build#16 / v0.14.27，产物 `artifacts/dsh-memory-0.14.27.tgz` sha256 `609d23aab196d35b`，tag `v0.14.27`（commit `6d2386a`）；测试机已装 0.14.27 并运行（diag apply/enter=0.14.27）
- 测试：testtask#6 进行中；#58 A+B 双证通过（case_101 + 真机 DB #229：scope_type=project、scope_key=/root/workspace、origin=auto、source_session=session-62c2d132…）
- 审查：v0.14.26 / v0.14.27 复审在途（此前 v0.14.25 已 approved）

## 本版内容
1. **#58 方案A**：`src/scope.ts resolveMemoryScope()` 纯函数 + capture 链路接入 + smoke 13 条断言（6 种 cwd 形态 + 项目/根目录 capture 真链路）；case_101。
   - 产品口径（用户确认）：**存量 scope=user 不迁移**（历史数据无 cwd，无法准确回填；scope 仅归属展示，不影响可用性）；若未来需要历史归属，另开「UI 手动指定 scope」需求，不做批量迁移。
2. **v0.14.26 active bug 修复**（待 testtask#6 逐条回归）：
   - #57 删除/归档/恢复/噪声/修订/纠正后自动重算画像 + toast「画像已更新」
   - #77 项目槽位复用 projectDescSource：tech_stack 多值、known_pit 完整概括（不再 40 字截断）、中文槽位名；项目列表最近 2 个默认展示、>2 可展开全部
   - #89 记忆库「全部锚点」筛选
   - #91 加载/空态/错误文案 + 重试；确认弹窗动作名 + 危险色描边
   - #100 `pnpm test` = smoke && render-xss；新增 `test:all`；SMOKE.md 记录
   - #86 **部分**：抽屉「按批次查看」（审计+逐条回滚）、「锚点」区块（显示 file/topic + 查看该文件全部记忆）；**文件锚点编辑**需产品定稿（见 #86 备注）

## 回归与证据
- 双 tsc / build / smoke / noise-gate 5/5 / profile-aggregate / render-xss 全绿
- #229 project scope 记忆保留供回归，勿清理

## 已知遗留
- #86：锚点**编辑**待产品设计（需新增 setMemoryAnchor RPC + 审计/回滚 + UI）；若产品暂缓，#86 以其余项收口并另开新 bug/task
- 工作流：build#15/#16 先于复审创建（已留痕），后续严格「审查 approved → build create」
- UI 视觉/真机观感（#57 toast、#77 项目折叠、#89 锚点筛选、#91 文案）需人工目测

## 发布动作（用户执行）
- close bug #58 及 #57/#77/#86/#89/#91/#100（testtask#6 回归后）
- 生成禅道正式测试报告 → 关闭 testtask#6 → 创建 ZenTao release（build#16 / v0.14.27）并验收
