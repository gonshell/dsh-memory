---
doc: RELEASE-v0.14.35
zentao: build#25 / testtask#9；bug #128；REVIEW-2026-11-29-v0.14.34/v0.14.35
version: v0.14.35（发布候选，相对 release#1/v0.14.33 的跟进版）
status: approved
updated: 2026-11-29
owner: AI-开发者
---

# Release Candidate · dsh-memory v0.14.35（release#1 后跟进版）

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

## 发布动作（用户执行，若决定发布）
- close bug #128；close testtask#9（及 #7/#8）
- 创建 release#2：产品 dsh / build#25 / 名称 v0.14.35 / 日期 2026-11-29 / status normal
- 发布后我更新 RELEASE/BUILDS/CHANGELOG 最终态
