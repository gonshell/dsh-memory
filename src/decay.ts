/**
 * Forgetting-curve math (T8, T9, T10) — FSRS-6 cold-start style.
 * Source: DSH-04 §4.3 / §6.4, zenTao story #8.
 * Pure functions: no IO, no state, safe to unit test.
 */

/** DECAY exponent; FACTOR chosen so R(S, S) = 0.9. */
export const DECAY = 0.5
export const FACTOR = Math.pow(0.9, -1 / DECAY) - 1 // ≈ 0.2346

/**
 * Retrievability R(t, S) = (1 + FACTOR * t / S)^(-DECAY).
 * t = days since last review, S = stability (days). Monotonically decreasing in t.
 */
export function retrievability(tDays: number, stability: number): number {
  if (stability <= 0) return 0
  const t = Math.max(0, tDays)
  return Math.pow(1 + FACTOR * (t / stability), -DECAY)
}

/** Days since a timestamp (ms) relative to `now` (ms). */
export function daysSince(timestamp: number, now = Date.now()): number {
  return Math.max(0, (now - timestamp) / 86_400_000)
}

/** Half-life in days: solve R(t, S) = 0.5. */
export function halfLife(stability: number): number {
  return (stability / FACTOR) * (Math.pow(0.5, -1 / DECAY) - 1)
}

/**
 * Successful review (grade >= 2): grow stability. R lower at recall -> larger growth.
 * Only call when the memory was actually used in the answer (anti-bias, story #8).
 */
/** T40 (story #33 中证据):增幅封顶 —— 用于回答是"小幅"强化，防跳变。 */
export const REINFORCE_CAP = 1.15

export function reinforceStability(stability: number, difficulty: number, r: number, grade: number): number {
  if (grade < 2) return stability
  const hard = grade === 2 ? 0.6 : 1   // m2 = w15 (hard 折减)
  const easy = grade === 4 ? 1.2 : 1   // m4 = w16 (easy 加成)
  const inc = 1 + Math.exp(0.8 * (11 - difficulty)) * (Math.pow(Math.max(r, 1e-6), -0.5) - 1) * 0.2 * hard * easy
  // T40 中证据封顶：新稳定性不超过旧值的 1.15 倍（小幅强化）。
  return Math.max(stability, Math.min(stability * REINFORCE_CAP, stability * inc))
}

/** Update difficulty toward the grade signal, clamped to [1, 10]. */
export function updateDifficulty(difficulty: number, grade: number): number {
  return clamp(difficulty - 0.3 * (grade - 3), 1, 10)
}

/** Failure (grade = 1): shrink stability, floored at a small positive value. */
export function lapseStability(stability: number, difficulty: number, r: number): number {
  const failed = Math.min(stability, Math.pow(stability + 1, 0.8) * Math.pow(difficulty, -0.5) * Math.exp(0.5 * (1 - r)))
  return Math.max(0.1, failed)
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
