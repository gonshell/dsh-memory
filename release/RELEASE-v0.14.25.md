---
doc: RELEASE-v0.14.25
zentao: story #38/#42/#43/#46/#30；bug #103~#115；testtask #6
version: v0.14.25（release candidate）
status: candidate
updated: 2026-11-29
owner: AI-开发者
---

# Release Candidate · dsh-memory v0.14.25

## 审查/测试依据
- 审查：`docs/review/REVIEW-2026-11-29-v0.14.25.md` **status: approved**（无 P0/P1/P2 残留；#115 已修，T75 偏好误杀修复一并验证；8/8 探针 PASS，含「回退即红」守卫验证）
- 测试：`test/REPORT-v0.14.24-FINAL-2026-11-29.md`（**testtask#6 全 20 条判定：17 pass / 3 blocked（环境限制）/ 0 fail**；B4 自动整理回调未触发、B6 历史 session 不可读、C3 会话 cwd=/app 非 workspace，均为环境触发能力限制，非产品缺陷）
- T75 复审：`test/REVIEW-v0.14.24-T75-2026-11-29.md` **approved**（一行门控 + prompt 规则，无新问题）
- 版本差异说明：测试报告基线为 v0.14.24/build#13；当前 release candidate 为 v0.14.25/build#14，delta 仅 #115 空态模板修复（已由 `REVIEW-2026-11-29-v0.14.25` approved）；如需严格同版本记录，可由测试员在 v0.14.25 做一次快速确认
- 构建：build#14（v0.14.25），产物 `artifacts/dsh-memory-0.14.25.tgz` sha256 `32a92ae09b99af3d`；tag `v0.14.25`（commit `f95d270`）

## 本批内容（自上轮 approved 基线 v0.14.11 之后）
1. **T72 画像描述段 LLM**：两套提示词逐字（DSH-18 §2.4.3/2.4.4）、5s 超时、输出校验、source_digest 缓存、失败模板兜底；#113/#114 缓存与模板合规（weak「（待确认）」）。
2. **T73/T74/T75/T62 整理能力 LLM 化**（§2.11 四调用点 memory-verify/merge/anchor/noise）：purpose、5s 超时、JSON 校验+防编造、失败降级、能力开关关闭零调用；预演仅规则层 0 调用（#104）；面板勾选执行写回 mergedText（#105）；T75 偏好不被判噪声（v0.14.24）。
3. **T76 AI 模型设置**：Config volatile + getLlmOptions/setLlmRoute/setLlmConsolidate RPC（24 端点）；认知页「AI 模型」折叠单元（手动 > DSH 默认 > none）；patch 定向写入（白名单/引号/备份/#111 persisted 如实/#112 共享 override 即时生效）。
4. **安全/合规**：diag 0600+轮转+不记录用户提示词（#107）；XSS 根除（#95）；safeJson（#98）；整合开关后端生效（#96）；自动整理增量阈值（#97）。
5. **UIUE**：提示1 两步整理（只读清单→勾选→执行+10s 撤销）；提示2/ Bug#101 图表动态 viewBox（1:1 字线恒定，窗口 800→1920 不变形）；Bug#101 后复验通过；诊断三组/就地抽屉/无 emoji。

## 验证
- 双 tsc / build / smoke（24 descriptors；T72/T73~T75/T62/T76 + #103~#115 断言）/ noise-gate 5/5 / profile-aggregate / render-xss 全绿
- 真机：测试机已装 v0.14.25 并重启；LLM route 实测 workbuddy/hy4flash-free，`profile-llm` 成功缓存；diag 0600 实测
- 审查独立探针 8/8 PASS；「回退即红」验证守卫有效

## 已知限制 / 未验证
- 测试环境 B4（自动整理回调未触发）/B6（历史 session 不可读）/C3（会话 cwd=/app 归 user scope）为**环境触发能力限制**，非产品缺陷；需真实 GUI 会话/workspace 场景复验
- UI 视觉（空态文案展示、weak「（待确认）」真机观感、图表 150% 缩放）需人工目测
- LLM 真实输出稳定性依赖提示词与模型，校验/兜底逻辑已验证
- 测试环境 `llmTimeoutMs=20000`（定位 workbuddy 5s 超时用）；**代码默认仍为规范 5s**

## 发布动作（由用户执行）
- close bug #113/#114/#115（审查确认通过）及此前 resolved 的 #103~#112
- 生成禅道正式测试报告并关闭 testtask#6（B4/B6/C3 按环境限制 blocked 记录）
- 创建 ZenTao release（build#14 / v0.14.25）并验收产品
