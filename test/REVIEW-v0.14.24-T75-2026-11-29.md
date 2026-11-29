---
doc: REVIEW-v0.14.24-T75
version: v0.14.24 (build#13)
status: approved
updated: 2026-11-29
owner: AI-代码审查
---

# [AI-审查] v0.14.24 复审：T75 一行门控 + prompt

## 复审范围
commit 13658c3（T75 偏好误杀修复）：src/consolidate.ts 一行门控 + src/llm-prompts.ts prompt 规则。

## 审查结论：通过，无新问题

| 项 | 实现 | 审查意见 |
|---|---|---|
| 一行门控 | `src/consolidate.ts:197  if (m.kind === 'preference') continue` | ✅ 正确：偏好类记忆永不进入噪声层2 LLM 判定，避免「回答风格保持简洁」被误杀；位于 `calls >= NOISE_LLM_CAP` 之后，跳过项不计 LLM 配额，合理 |
| prompt 规则 | `src/llm-prompts.ts:31` 新增「偏好/约定陈述即使含动词也不是指令」，举例回答风格保持简洁/统一使用 pnpm/不要再用 Jest | ✅ 与门控一致，形成代码+prompt 双重保障；输出格式 `{"isInstruction":true\|false,"reason":...}` 未变，兼容 validateNoise |

## 未发现
- 无边界绕过（preference 之外的 kind 仍正常判定）
- 无配额/审计异常
- 无文案/格式回归

## 说明
本复审基于静态代码；行为验证由测试员 case_89/91/94（v0.14.24）覆盖。
