---
doc: RELEASE-v0.14.33
zentao: epic #47 / story #48/#49/#50/#51；bug #103~#127；testtask #6
version: v0.14.33（release candidate）
status: candidate
updated: 2026-11-29
owner: AI-开发者
---

# Release Candidate · dsh-memory v0.14.33

## 依据
- 审查：REVIEW-2026-11-29-v0.14.32 **approved**；**v0.14.33 复审在途**（仅 #127 + finally）
- 测试（testtask#6 累计，均通过）：#117~#127 全通过；R7 T43~T51 全通过（T49 已成立）；story#51 锚点 case_106~111 15 断言 0 fail
- 构建：build#22 / v0.14.33；产物 `artifacts/dsh-memory-0.14.33.tgz` sha256 `87ed7909c3906115`；tag `v0.14.33`（`76a82cb`）；测试机已装 **0.14.33** 并验证

## 本批内容（自上轮 approved v0.14.25 后）
1. active bug 修复：#57/#77/#86/#89/#91/#100
2. #58 项目 scope 自动化覆盖（resolveMemoryScope + capture 断言 + case_101）
3. story#51/T83~T85 锚点可编辑（setMemoryAnchor、行内编辑、审计/回滚、已知陷阱槽位）
4. R7 历史回填（T78~T82）：平台 sessionPersistence 优先 + zstd 多帧兜底；预览/导入/进度/撤销；noiseGate/去重/记账；接入 #116/#117~#127 修复
5. bug #116~#127 修复：锚点字段透出、预览诚实、多帧 zstd、导入性能与批量事务、迁移、状态同口径等
6. 端点 24→30

## 验证
- 双 tsc / build / `pnpm test`（smoke+render-xss）/ noise-gate 5/5 / profile-aggregate / render-xss 全绿
- 审查独立探针：状态查询 8ms（原 3.7s）、6000 候选导入 1,015ms（原 29.8s）、迁移保留、T47 进度可观测
- 真机：R7 T43~T51、锚点 case_106~111、#117~#127 复验均通过；撤销后 active 46→46

## 已知遗留（非阻塞）
- UI 未展示写入阶段 `written` 进度（写入 ~1s）；多帧 zstd sanity 增强建议；build 先审后建流程债
- 环境：测试机需 `docker restart dsh-harness-test` 后运行 v0.14.33

## 发布动作（用户执行）
- v0.14.33 复审通过后：close bug #103~#127、close 任务 T77~T85、close story #48/#49/#50/#51、关闭 testtask#6、创建 release（build#22 / v0.14.33）并验收
