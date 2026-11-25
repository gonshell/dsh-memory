/**
 * Configuration for dsh-memory (T14).
 * Defaults mirror DSH-04 §5.4 and zenTao story #12.
 */
export interface MemoryConfig {
  enabled?: boolean
  topK?: number
  injectBudgetChars?: number
  /** T39: index-mode injection budget (default 1200 — index replaces full text). */
  indexInjectBudgetChars?: number
  forgetThreshold?: number
  promoteAfter?: number
  midHalfLifeDays?: number
  decaySweep?: boolean
  capture?: boolean
  valueThreshold?: number
  decaySweepIntervalMs?: number
  inject?: boolean
}

export interface MemoryOptions {
  enabled: boolean
  topK: number
  injectBudgetChars: number
  /** T39: index-mode injection budget (default 1200 — index replaces full text). */
  indexInjectBudgetChars: number
  forgetThreshold: number
  promoteAfter: number
  midHalfLifeDays: number
  decaySweep: boolean
  capture: boolean
  valueThreshold: number
  decaySweepIntervalMs: number
  inject: boolean
}

export const DEFAULT_OPTIONS: MemoryOptions = {
  enabled: true,
  topK: 4,
  injectBudgetChars: 4000,
  indexInjectBudgetChars: 1200,
  forgetThreshold: 0.2,
  promoteAfter: 3,
  midHalfLifeDays: 3,
  decaySweep: true,
  capture: true,
  valueThreshold: 0.3,
  decaySweepIntervalMs: 86_400_000, // daily
  inject: true,
}

export function resolveConfig(config: MemoryConfig = {}): MemoryOptions {
  return {
    enabled: config.enabled ?? DEFAULT_OPTIONS.enabled,
    topK: config.topK ?? DEFAULT_OPTIONS.topK,
    injectBudgetChars: config.injectBudgetChars ?? DEFAULT_OPTIONS.injectBudgetChars,
    indexInjectBudgetChars: config.indexInjectBudgetChars ?? DEFAULT_OPTIONS.indexInjectBudgetChars,
    forgetThreshold: config.forgetThreshold ?? DEFAULT_OPTIONS.forgetThreshold,
    promoteAfter: config.promoteAfter ?? DEFAULT_OPTIONS.promoteAfter,
    midHalfLifeDays: config.midHalfLifeDays ?? DEFAULT_OPTIONS.midHalfLifeDays,
    decaySweep: config.decaySweep ?? DEFAULT_OPTIONS.decaySweep,
    capture: config.capture ?? DEFAULT_OPTIONS.capture,
    valueThreshold: config.valueThreshold ?? DEFAULT_OPTIONS.valueThreshold,
    decaySweepIntervalMs: config.decaySweepIntervalMs ?? DEFAULT_OPTIONS.decaySweepIntervalMs,
    inject: config.inject ?? DEFAULT_OPTIONS.inject,
  }
}
