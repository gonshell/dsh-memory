/**
 * Rule-based extractor (T3) + value scoring (T4).
 * Zero LLM, zero egress by default (AGENTS.md rule 8; DSH-04 §F2).
 * Turns a captured turn into 0..n candidate memories.
 */
import { extractFileAnchors, deriveTopicAnchor } from './capture.ts'
import type { CapturedTurn } from './capture.ts'
import { noiseGate } from './noise.ts'
import type { MemoryKind } from './store.ts'

export interface Candidate {
  text: string
  kind: MemoryKind
  valueScore: number
  /** T41 (story #40): navigation anchor captured at extraction time. */
  anchorFile?: string | null
  anchorTopic?: string | null
}

/** Decision / preference / lesson / correction patterns (DSH-04 §F2.1). */
const RULES: { kind: MemoryKind; re: RegExp; weight: number }[] = [
  // T87/#141：团队约定/项目规范/硬性要求（即使不含「决定/以后」，也是高价值认知）
  { kind: 'semantic', re: /^(?:团队约定|项目规范|项目约定|编码规范|代码规范|开发规范|规范要求|硬性要求|强制要求)[:：][^\n。！？]{2,100}/gm, weight: 0.85 },
  { kind: 'preference', re: /(?:以后|总是|请|不要再|每次都|从现在起|记住)[^\n。！？]{2,80}/g, weight: 0.7 },
  { kind: 'lesson', re: /(?:上次|之前|以前)[^\n。！？]{0,60}(?:所以|因此|导致|这次)[^\n。！？]{2,80}/g, weight: 0.75 },
  { kind: 'lesson', re: /(?:不要|别再|避免)[^\n。！？]{2,80}(?:因为|由于)[^\n。！？]{2,80}/g, weight: 0.7 },
  { kind: 'semantic', re: /(?:决定|选择|改用|采用|确定用)[^\n。！？]{2,100}/g, weight: 0.85 },
  { kind: 'episodic', re: /(?:修正|纠正|更正|其实是|搞错了)[^\n。！？]{2,100}/g, weight: 0.65 },
]

/** Value threshold: below this, drop (T4). */
export const DEFAULT_VALUE_THRESHOLD = 0.3

// ===== T38 (story #27 AC2): reconstructability filter =====
// Content that can be re-read from the source material must NOT be stored —
// memory is only for what exists in the mind, not what is written down.
// Each pattern maps to an explanation kept for diag (AC3: 判据可解释).

/** Line-number references: "第 42 行"、"line 42"、"L42"、"file.ts:42"。 */
const RECON_LINE_RE = /(?:第\s*\d+\s*行|line\s*\d+\b|\bL\d+\b|\w+\.\w{1,4}:\d+)/i
/** Code-ish content: braces/semicolons/operators ratio over words. */
function looksLikeCodeSnippet(text: string): boolean {
  const codeChars = (text.match(/[{}();=<>]|=>|\b(?:const|let|var|function|return|if|for|while|import|export)\b/g) ?? []).length
  const words = (text.match(/[\p{L}\p{N}_]+/gu) ?? []).length
  return words >= 3 && codeChars / words >= 0.5
}
/** Pure path statements: "文件在 X"、"路径是 X"、bare absolute paths. */
const RECON_PATH_RE = /(?:文件|路径|目录)(?:在|是|位于)\s*[\w./~-]+[\/]?/
const BARE_PATH_RE = /^\s*(?:~|\.?\.?\/)[\w./~-]+\s*$/

/**
 * T38: return an explanation when the candidate is reconstructable from
 * source material (should not be stored), or null when it is memorable.
 * AC3: the judgement is explainable — the matched pattern is returned.
 */
export function reconstructabilityReason(text: string): string | null {
  if (RECON_LINE_RE.test(text)) return '含行号引用（可从源文件直接读到）'
  if (looksLikeCodeSnippet(text)) return '纯代码片段（可从代码库读到）'
  if (RECON_PATH_RE.test(text)) return '纯路径陈述（可从文件系统读到）'
  if (BARE_PATH_RE.test(text)) return '裸路径（可从文件系统读到）'
  return null
}

/** Apply the reconstructability filter to a candidate list (in place). */
function filterReconstructable(candidates: Candidate[], onExplain?: (text: string, reason: string) => void): Candidate[] {
  return candidates.filter((c) => {
    const reason = reconstructabilityReason(c.text)
    if (reason) {
      onExplain?.(c.text, reason)
      return false
    }
    return true
  })
}

/**
 * Extract memory candidates from human text using rules.
 * Assistant text is used only as a weak signal (user prompts carry intent).
 */
export function extractCandidates(turn: CapturedTurn, threshold = DEFAULT_VALUE_THRESHOLD, counters?: { filtered?: number }): Candidate[] {
  const found: Candidate[] = []

  for (const rule of RULES) {
    for (const match of turn.human.matchAll(rule.re)) {
      const raw = match[0].trim()
      if (raw.length < 4) continue
      if (!noiseGate(raw).ok) { if (counters) counters.filtered = (counters.filtered ?? 0) + 1; continue }
      const key = normalize(raw)

      // Drop near-duplicates: exact match, or one is a substring of the other.
      // Overlapping rules (e.g. preference + decision on one sentence) must not
      // create two memories for the same fact.
      const duplicate = found.some((f) => {
        const nk = normalize(f.text)
        return nk === key || nk.includes(key) || key.includes(nk)
      })
      if (duplicate) continue

      const score = scoreValue({
        kind: rule.kind,
        length: raw.length,
        explicitSignal: true,
        inHuman: true,
      })
      if (score < threshold) continue
      found.push({ text: raw, kind: rule.kind, valueScore: round(score) })
    }
  }
  // T38 (story #27 AC2): reconstructable content never enters memory.
  let result = filterReconstructable(found, (text, reason) => {
    console.error(`[dsh-memory] 重建性过滤: "${text.slice(0, 40)}" — ${reason}`)
  })
  // T46 (SPEC §4.1): noise gate BEFORE write (约束① 入库前拦截).
  result = result.filter((c) => {
    const gate = noiseGate(c.text)
    if (!gate.ok) console.error(`[dsh-memory] 噪声拦截(${gate.rule}): "${c.text.slice(0, 40)}" — ${gate.reason}`)
    return gate.ok
  })
  // T41 (story #40): attach navigation anchors (file > topic priority).
  const files = extractFileAnchors(turn.human)
  const topic = deriveTopicAnchor(turn.human)
  for (const c of result) {
    c.anchorFile = files[0] ?? null
    c.anchorTopic = topic
  }
  return result
}

/** Value score = type weight + explicitness + recency-ish length factor (T4). */
export function scoreValue(input: {
  kind: MemoryKind
  length: number
  explicitSignal: boolean
  inHuman: boolean
}): number {
  const kindWeight: Record<MemoryKind, number> = {
    semantic: 0.85,
    lesson: 0.8,
    preference: 0.75,
    episodic: 0.6,
    procedural: 0.6,
    summary: 0.5,
  }
  let score = kindWeight[input.kind]
  if (input.explicitSignal) score += 0.1
  if (input.inHuman) score += 0.15
  // Very short or very long snippets are less valuable.
  if (input.length < 8) score -= 0.2
  if (input.length > 200) score -= 0.15
  return clamp(score, 0, 1)
}

function normalize(text: string): string {
  return text.replace(/\s+/g, '').toLowerCase()
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}
