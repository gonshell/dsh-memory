/**
 * T46 (SPEC §4.1): layer-1 noise gate — ZERO-dependency syntactic gate applied
 * BEFORE the write (入库前拦截，约束①). Hit any rule → discard, never stored.
 * Explanations are returned for diag (可解释).
 *
 * Layer 2 (LLM semantic) and layer 3 (user feedback) live in the consolidation
 * module; this file is the gate that must never let a request/instruction
 * fragment reach the store.
 */

/** SPEC §4.1 rule 1: imperative opener. */
const NOISE_IMPERATIVE_RE = /^(请|帮我|麻烦|务必|记得|帮忙)/
// SPEC §4.1 rule 3 (BUG #73: 吗/呢 限定句尾；规则文本与 SPEC 逐字对齐).
const NOISE_QUESTION_RE = /[?？]\s*$|(?:吗|呢)[?？]?\s*$|如何|怎么|什么|为什么/
/** Decision/preference intent words override the question/request rules. */
const INTENT_RE = /(决定|以后|总是|统一|从现在起|偏好|不要再用)/
// SPEC §4.1 rule 4 (BUG #73: 原实现过宽——限制到 SPEC 举出的残句特征).
const NOISE_DANGLE_RE = /"[^"]*$|之类"/
/** T75/#136：委婉/口语化请求（疑问式请求、软性祈使）——层2 规则兜底，防 LLM 漏判。 */
const NOISE_POLITE_RE = /(能|可以|能否|可否|麻烦|帮忙|帮我|你看|您看|看一下|看看|查一下|检查|确认下|确认一下|核对|排查|试一下|复述|说出|有没有问题|对不对|怎么回事)/

/** SPEC §4.1 rule 2 的动词表（逐字）。 */
const NOISE_REQUEST_RE = /(复述|说出|明确(?:说|复述)|检查|测试|调用|保存|原样|能否|可否)/

export interface NoiseGateResult {
  /** true = pass (store it); false = noise (discard BEFORE write). */
  ok: boolean
  /** Human-readable reason (AC3 判据可解释). */
  reason?: string
  rule?: 'imperative' | 'request-verb' | 'question' | 'dangling-quote'
}

/**
 * T75/#136：层2 规则兜底——判断文本是否像「向助手发起的指令/请求」（含委婉句式）。
 * 偏好/约定句（INTENT_RE）豁免；用于 LLM 漏判时强制标记噪声。
 */
export function looksLikeInstruction(text: string): boolean {
  if (INTENT_RE.test(text)) return false
  return NOISE_IMPERATIVE_RE.test(text) || NOISE_REQUEST_RE.test(text) || NOISE_QUESTION_RE.test(text) || NOISE_POLITE_RE.test(text)
}

/** T46: gate one candidate text. Pure function, no IO. */
export function noiseGate(text: string): NoiseGateResult {
  if (NOISE_IMPERATIVE_RE.test(text)) return { ok: false, reason: '祈使开头（请求/指令句式）', rule: 'imperative' }
  // 意图豁免：决策/偏好句里的同名词（"测试框架"）不触发请求动词/疑问句规则。
  if (!INTENT_RE.test(text)) {
    if (NOISE_REQUEST_RE.test(text)) return { ok: false, reason: '含请求动词（复述/检查/调用等）', rule: 'request-verb' }
    if (NOISE_QUESTION_RE.test(text)) return { ok: false, reason: '疑问句（不含决定/偏好意图）', rule: 'question' }
  }
  if (NOISE_DANGLE_RE.test(text)) return { ok: false, reason: '残句（未闭合引号特征）', rule: 'dangling-quote' }
  return { ok: true }
}
