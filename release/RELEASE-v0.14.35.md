---
doc: RELEASE-v0.14.35
zentao: build#25 / testtask#9；bug #128；REVIEW-2026-11-29-v0.14.34/v0.14.35；release #2
version: v0.14.35（已发布 release#2，相对 release#1/v0.14.33 的跟进版）
status: approved
updated: 2026-11-29
owner: AI-开发者
---

# Release · dsh-memory v0.14.35（release#1 后跟进版）

## 发布记录
- ZenTao **release#2 · v0.14.35**：build#25，releasedDate `2026-11-29 17:49:22`，status normal（release#1 = v0.14.33 / build#22 / 2026-11-29 14:58:03）

## 依据
- 审查：REVIEW-2026-11-29-v0.14.34 **approved**（4 项遗留落地）、REVIEW-2026-11-29-v0.14.35 **approved**（#128 修复）
- 测试：testtask#9 **5/5 全通过**（status 口径、轮询缓存、多帧 zstd #128、写入进度 UI、R7 冒烟+锚点）
- 构建：build#25 / v0.14.35；sha256 `af0b3b7657bf1f5d`；tag `v0.14.35`（`7566b94`）；测试机运行 0.14.35

## 相对 release#1（v0.14.33）的增量
1. v0.14.34：status 改 `open+read(0,1)`（read 失败不计入）；getImportStatus header 缓存（running 5s/idle 1.5s，avg 8ms）；多帧 zstd 部分失败 diag；UI「正在写入…N 条」
2. v0.14.35：#128 多帧 sanity 补漏（空帧 failed、全坏帧抛错、真实 94 帧文件不误伤）

## 验证
- 双 tsc / build / smoke / noise-gate 5/5 / profile-aggregate / render-xss 全绿
- testtask#9：unimported(29)===preview.sessions(29)、导入后 0、6 次轮询 5~19ms、#128 5/5 断言、R7/锚点冒烟
- 真实最大会话文件 94 帧完整解压（failed=0，len 446153）

## 发布记录（禅道 release#2）
- **release#2** 已创建：product 1（dsh）/ build#25（v0.14.35）/ system 0 / 计划发布 2026-11-29 / status=normal / releasedDate 2026-11-29 17:49:22
- desc：`dsh-memory v0.14.35（release#1 后跟进版）：REVIEW-v0.14.34/v0.14.35 approved；testtask#9 5/5 pass；build#25 sha256 af0b3b7657bf1f5d；tag v0.14.35 commit 7566b94。修复 #124/#126/#127/#128。`
- 关联：`bugs`、`leftBugs` 初始为空——本 release 未 linkBug；质量数据以 bug / testtask 对象为准（禅道 22.7 的 release 关联 Bug 仅 GUI 动作 `release/linkBug`，REST v1/CLI 未暴露该字段）

## 发布动作（用户执行）
- ✅ 创建 release#2（产品 dsh / build#25 / 名称 v0.14.35 / 日期 2026-11-29 / status normal）——已于 2026-11-29 17:49:22 完成
- 仍待用户执行：close bug #128；close testtask#9（及 #7/#8）；close 任务 T66~T85、story #48/#49/#50/#51；验收产品
- 可选：GUI 中 release#2 → Bug 页签「关联Bug」补入 #124/#126/#127/#128（API/CLI 无此能力）
