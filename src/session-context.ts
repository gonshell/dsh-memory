/**
 * T103（DSH-18 §2.16）：会话级上下文——每轮 turn/end 后 LLM 提取 {focus, progress}，
 * 覆盖写 session_context（单会话 1 行）；不进画像 digest / 不进 memories。
 */
import type { LlmCaller } from './llm-call.ts'
import { diag } from './diag.ts'
import type { CapturedTurn } from './capture.ts'

export const SESSION_CONTEXT_MAX_CHARS = 120
export const SESSION_CONTEXT_INPUT_CHARS = 800

/** DSH-18 §2.16.3 Prompt（逐字）。 */
export const SESSION_CONTEXT_SYSTEM = `你负责从「一轮对话」里提取当前上下文，供 AI 在下一轮快速知道「在聊什么、做到哪了」。

【输出】只输出 JSON：
{"focus":"当前关注（1~3 条，用；分隔，≤120 字）","progress":"进展与下一步（1~2 条，≤120 字）"}
没有可提取的则 {"focus":"","progress":""}。

【规则】
1. focus：这一轮在讨论/排查/学习什么（主题、技术、问题）
2. progress：做到哪一步、下一步是什么
3. 只写当前会话的事实，不写长期偏好（那是画像的事）
4. 不要包含工具调用细节、代码片段`

export interface SessionContextValue { focus: string; progress: string }

const cut = (s: string, n: number) => [...(s ?? '')].slice(0, n).join('')

/** 输入截断 800 字（各）。 */
export function buildSessionContextInput(human: string, assistant: string): string {
  return `用户消息：\n${cut(human, SESSION_CONTEXT_INPUT_CHARS)}\n\n助手回复：\n${cut(assistant, SESSION_CONTEXT_INPUT_CHARS)}`
}

/** 输出校验：focus/progress 字符串，各 ≤120 字（超出截断）；非法结构返回 null。 */
export function validateSessionContext(obj: Record<string, unknown>): SessionContextValue | null {
  const focusRaw = obj.focus
  const progressRaw = obj.progress
  if (typeof focusRaw !== 'string' && typeof progressRaw !== 'string') return null
  const norm = (v: unknown) => cut(String(typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim(), SESSION_CONTEXT_MAX_CHARS)
  return { focus: norm(focusRaw), progress: norm(progressRaw) }
}

/** 成本控制：有用户消息且 ≥10 字、有助手文本才调用（与抽取一致）。 */
export function shouldExtractSessionContext(turn: Pick<CapturedTurn, 'human' | 'assistant'>): boolean {
  if (!(turn.assistant ?? '').trim()) return false
  return [...(turn.human ?? '').trim()].length >= 10
}

/** 调用 LLM 提取当前上下文；失败/跳过返回 null（调用方保留上次值）。 */
export async function extractSessionContext(
  turn: Pick<CapturedTurn, 'human' | 'assistant'>,
  caller: LlmCaller | null | undefined,
): Promise<SessionContextValue | null> {
  if (!caller) return null
  if (!shouldExtractSessionContext(turn)) { diag('context/skip', { reason: 'short-or-no-assistant' }); return null }
  const res = await caller.json(
    {
      purpose: 'memory-context',
      system: SESSION_CONTEXT_SYSTEM,
      input: buildSessionContextInput(turn.human, turn.assistant),
      maxTokens: 150,
      temperature: 0.3,
    },
    (obj) => validateSessionContext(obj),
  )
  if (!res) { diag('context/error', { reason: 'llm-failed-or-invalid' }); return null }
  return res
}
