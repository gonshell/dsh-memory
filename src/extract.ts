/**
 * Rule-based extractor (T3) + value scoring (T4).
 * Zero LLM, zero egress by default (AGENTS.md rule 8; DSH-04 §F2).
 * Turns a captured turn into 0..n candidate memories.
 */
import type { CapturedTurn } from './capture.ts'
import type { MemoryKind } from './store.ts'

export interface Candidate {
  text: string
  kind: MemoryKind
  valueScore: number
}

/** Decision / preference / lesson / correction patterns (DSH-04 §F2.1). */
const RULES: { kind: MemoryKind; re: RegExp; weight: number }[] = [
  { kind: 'preference', re: /(?:以后|总是|请|不要再|每次都|从现在起|记住)[^\n。！？]{2,80}/g, weight: 0.7 },
  { kind: 'lesson', re: /(?:上次|之前|以前)[^\n。！？]{0,60}(?:所以|因此|导致|这次)[^\n。！？]{2,80}/g, weight: 0.75 },
  { kind: 'lesson', re: /(?:不要|别再|避免)[^\n。！？]{2,80}(?:因为|由于)[^\n。！？]{2,80}/g, weight: 0.7 },
  { kind: 'semantic', re: /(?:决定|选择|改用|采用|确定用)[^\n。！？]{2,100}/g, weight: 0.85 },
  { kind: 'episodic', re: /(?:修正|纠正|更正|其实是|搞错了)[^\n。！？]{2,100}/g, weight: 0.65 },
]

/** Value threshold: below this, drop (T4). */
export const DEFAULT_VALUE_THRESHOLD = 0.3

/**
 * Extract memory candidates from human text using rules.
 * Assistant text is used only as a weak signal (user prompts carry intent).
 */
export function extractCandidates(turn: CapturedTurn, threshold = DEFAULT_VALUE_THRESHOLD): Candidate[] {
  const found: Candidate[] = []

  for (const rule of RULES) {
    for (const match of turn.human.matchAll(rule.re)) {
      const raw = match[0].trim()
      if (raw.length < 4) continue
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
  return found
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
