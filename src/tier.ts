/**
 * S/M/L tier promotion rules (T7).
 * Source: DSH-04 §3.3, zenTao task #7.
 * Pure functions: no IO, easy to test.
 */
import type { MemoryKind, MemoryTier } from './store.ts'

export const MTM_THRESHOLD_DAYS = 7
export const LTM_THRESHOLD_DAYS = 60
export const PROMOTE_REINFORCEMENTS = 3
export const PROMOTE_SESSIONS = 2

export interface TierInput {
  kind: MemoryKind
  tier: MemoryTier
  stability: number
  reinforcementCount: number
  hitSessions: number
  pinned: boolean
  /** BUG #20: configurable thresholds (defaults match the constants). */
  promoteAfter?: number
  midHalfLifeDays?: number
  /** T91/#167（§2.14.2）：价值分纳入升迁——高价值记忆可提前升层。 */
  valueScore?: number
}

/**
 * Decide the tier after a reinforcement/hit.
 * - preference: always LTM (no decay) unless demoted by explicit user action.
 * - M->L: reinforcement >= 3 AND across >= 2 distinct sessions, OR pinned,
 *         OR stability >= 60 days.
 * - otherwise tier follows stability thresholds (STM < 7 <= MTM < 60 <= LTM).
 */
export function decideTier(input: TierInput): MemoryTier {
  if (input.pinned) return 'ltm'
  if (input.kind === 'preference') return 'ltm'
  if (
    input.reinforcementCount >= (input.promoteAfter ?? PROMOTE_REINFORCEMENTS) &&
    input.hitSessions >= PROMOTE_SESSIONS
  ) return 'ltm'

  // Promotion is monotonic upward: never demote an existing tier just because
  // stability is still low (a freshly written mtm memory has small S by design).
  const rank: Record<MemoryTier, number> = { stm: 0, mtm: 1, ltm: 2 }
  let result: MemoryTier = input.tier
  // T91/#167：value_score ≥0.8 且已被使用过（hitSessions≥1）→ 可升一档（stm→mtm→ltm 不越级）
  const v = input.valueScore ?? 0
  if (v >= 0.8 && input.hitSessions >= 1 && result === 'stm') result = 'mtm'
  if (input.stability >= LTM_THRESHOLD_DAYS) result = 'ltm'
  else if (input.stability >= (input.midHalfLifeDays ?? MTM_THRESHOLD_DAYS) && result === 'stm') result = 'mtm'
  return rank[result] > rank[input.tier] ? result : input.tier
}

/** Initial tier on write: preferences go straight to LTM; others start MTM. */
export function initialTier(kind: MemoryKind): MemoryTier {
  return kind === 'preference' ? 'ltm' : 'mtm'
}
