/**
 * T86（DSH-18 §2.13）：记忆抽取改用 LLM（替换关键词规则，规则保留为降级路径）。
 *
 * 触发：turn/end(completed)（与 capture 一致）。
 * 输入：本题用户消息 + 助手回复摘要（各截断 1000 字）。
 * 输出校验：JSON 可解析 / memories 数组 ≤3 / text 8~200 字 / kind 枚举 / value 0~1 / reason 非空。
 * 写入前：noiseGate 兜底 → findDuplicate 去重（由调用方完成）。
 * 降级：LLM 超时/校验失败/无 route → extractCandidates()（5 条正则，保留不删）。
 */
import { createLlmCaller, type LlmCaller } from './llm-call.ts'
import { extractCandidates, type Candidate } from './extract.ts'
import { extractFileAnchors, deriveTopicAnchor, type CapturedTurn } from './capture.ts'
import { noiseGate } from './noise.ts'
import { diag } from './diag.ts'

export type ExtractMode = 'llm' | 'regex'
export type ExtractedKind = 'preference' | 'semantic' | 'lesson'
export interface ExtractedMemory { text: string; kind: ExtractedKind; value: number; reason: string }

/** DSH-18 §2.13.2 逐字 Prompt（T87 调优后回写规格，代码保持同步）。 */
export const EXTRACT_SYSTEM = `你负责判断一轮对话里有没有值得长期记住的「认知」，供 AI 助手在未来会话中使用。

【值得记】
- 用户的稳定偏好/习惯（"习惯用 TypeScript 严格模式"）
- 明确的项目决策及理由（"决定用 SQLite，因为零依赖"）
- 可复用的经验/踩过的坑（"FTS5 对版本号查询会报错"）
- 团队约定/规范（"所有接口必须写单元测试，覆盖率不低于 80%"）
- 可反复引用的确定值（技术选型、约定、路径）

【不值得记】
- 一次性请求（"帮我改第 3 行"）
- 问句/试探（"这个能用吗"）
- 过程叙述（"我先试了 A 又试了 B"）
- 工具原始输出、凭据密钥

【判断标准】半年后开新会话，这条信息还有用吗？

【高优先】团队约定/项目规范/硬性要求（含「必须/禁止/一律/不低于」）即使写成陈述句也必须抽取，不要因为「没有决策词」而漏掉。
例：用户说「团队约定：所有接口必须写单元测试，覆盖率不低于 80%」→ 应抽取 kind=semantic。

【输出】只输出 JSON，不要 markdown 代码块：
{"memories":[{"text":"去个人化的事实陈述","kind":"preference|semantic|lesson","value":0.0-1.0,"reason":"为什么值得记"}]}
没有则输出 {"memories":[]}
最多 3 条，宁缺毋滥。
每条 text 必须是完整陈述句（含句末标点），不得截取半句，也不得把工具参数/输出当素材。`

const KINDS: ReadonlySet<string> = new Set(['preference', 'semantic', 'lesson'])

/**
 * #216 / DSH-18 §2.13.2 第 5 条：文本完整性。返回 null=完整，否则返回原因。
 * 规则：不得以闭括号/分隔标点开头；括号必须配对；不得以的/和/或/及/等/（结尾；
 * 必须以完整句尾（。！？）结束（可带尾引号）。
 */
export function memoryTextCompleteness(text: string): string | null {
  const t = (text ?? '').trim()
  if (!t) return 'empty'
  if (/^[）)\]}，、；;,]/.test(t)) return 'starts-with-closing-punctuation'
  const pairs: [string, string][] = [['（', '）'], ['(', ')'], ['[', ']'], ['{', '}']]
  const count = (ch: string) => [...t].filter((c) => c === ch).length
  for (const [open, close] of pairs) {
    if (count(open) !== count(close)) return 'unbalanced-brackets'
  }
  if (/[的和或及等（(]$/.test(t)) return 'ends-with-fragment'
  const ending = t.replace(/[\s"'”’」』]+$/u, '')
  if (!/[。！？]$/.test(ending)) return 'missing-sentence-ending'
  return null
}

export function isCompleteMemoryText(text: string): boolean {
  return memoryTextCompleteness(text) === null
}

/**
 * 成本控制：用户消息 <10 字（"继续"/"好"）、该轮无用户文本、或纯工具轮（助手无可见文本）
 * → 不调用 LLM（#129 审查：assistant='' 的纯工具轮不得触发抽取）。
 */
export function shouldExtractWithLlm(turn: Pick<CapturedTurn, 'human' | 'assistant'>): boolean {
  if (!(turn.assistant ?? '').trim()) return false
  return [...(turn.human ?? '').trim()].length >= 10
}

/** 输入截断：用户消息 + 助手回复各 ≤1000 字。 */
export function buildExtractInput(human: string, assistant: string): string {
  const cut = (s: string) => [...(s ?? '')].slice(0, 1000).join('')
  return `用户消息：\n${cut(human)}\n\n助手回复摘要：\n${cut(assistant)}`
}

/** §2.13.2 输出校验；不合格返回 null（调用方降级正则）。 */
export function validateExtraction(obj: Record<string, unknown>): ExtractedMemory[] | null {
  const list = obj.memories
  if (!Array.isArray(list)) return null
  if (list.length > 3) return null
  const out: ExtractedMemory[] = []
  for (let i = 0; i < list.length; i++) {
    const item = list[i]
    if (!item || typeof item !== 'object') return null
    const m = item as Record<string, unknown>
    const text = typeof m.text === 'string' ? m.text.trim() : ''
    const len = [...text].length
    if (len < 8 || len > 200) return null
    const kind = typeof m.kind === 'string' ? m.kind : ''
    if (!KINDS.has(kind)) return null
    const value = typeof m.value === 'number' ? m.value : NaN
    if (!Number.isFinite(value) || value < 0 || value > 1) return null
    const reason = typeof m.reason === 'string' ? m.reason.trim() : ''
    if (!reason) return null
    // #216：第 5 条完整性——失败项丢弃，不影响同批其它项（不整批失败）
    const bad = memoryTextCompleteness(text)
    if (bad) {
      diag('extract/drop-incomplete', { index: i, reason: bad, kind, length: len })
      continue
    }
    out.push({ text, kind: kind as ExtractedKind, value, reason })
  }
  return out
}

/** LLM 结果 → Candidate（noiseGate 兜底；anchor 走与规则版一致的提取）。 */
export function toCandidates(memories: ExtractedMemory[]): Candidate[] {
  const out: Candidate[] = []
  for (const m of memories) {
    if (!noiseGate(m.text, { skipRequestVerb: true }).ok) continue
    out.push({
      text: m.text,
      kind: m.kind,
      valueScore: m.value,
      anchorFile: extractFileAnchors(m.text)[0] ?? null,
      anchorTopic: deriveTopicAnchor(m.text),
    })
  }
  return out
}

/**
 * T86 编排：LLM 成功（含合法空数组）→ 用 LLM 结果；失败/无 route → 正则降级。
 * 返回 source 便于 diag（只记来源与计数，不记原文本）。
 */
export async function extractTurnMemories(
  turn: CapturedTurn,
  opts: { mode: ExtractMode; caller?: LlmCaller | null; threshold: number },
): Promise<{ source: 'llm' | 'llm+rule-supplement' | 'regex' | 'regex-fallback' | 'skipped'; candidates: Candidate[] }> {
  if (opts.mode !== 'llm' || !opts.caller) {
    return { source: 'regex', candidates: extractCandidates(turn, opts.threshold) }
  }
  if (!shouldExtractWithLlm(turn)) return { source: 'skipped', candidates: [] }
  const memories = await opts.caller.json(
    { purpose: 'memory-extract', system: EXTRACT_SYSTEM, input: buildExtractInput(turn.human, turn.assistant), maxTokens: 300, temperature: 0.2 },
    (obj) => validateExtraction(obj),
  )
  if (memories == null) {
    // LLM 超时/校验失败/无 route → 退回 5 条正则（不删除规则）
    return { source: 'regex-fallback', candidates: extractCandidates(turn, opts.threshold) }
  }
  // #141（产品已确认）：LLM 成功返回空数组时，用**高精度句首约定规则**补提（仅此一种合并，避免「替换变叠加」）
  if (memories.length === 0) {
    const supplements = extractCandidates(turn, opts.threshold)
      .filter((c) => /^(?:团队约定|项目规范|项目约定|编码规范|代码规范|开发规范|规范要求|硬性要求|强制要求)[:：]/.test(c.text.trim()))
    if (supplements.length) {
      diag('extract/supplement', { count: supplements.length })
      return { source: 'llm+rule-supplement', candidates: supplements }
    }
  }
  return { source: 'llm', candidates: toCandidates(memories) }
}

/** 供 index.ts 创建抽取 caller（8s 超时，§2.13.4）。 */
export function createExtractCaller(ctx: unknown, opts: { enabled: boolean; provider?: string; model?: string }): LlmCaller | null {
  return createLlmCaller(ctx, { enabled: opts.enabled, provider: opts.provider, model: opts.model, timeoutMs: 8000 })
}
