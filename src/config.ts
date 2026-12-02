/**
 * Configuration for dsh-memory (T14).
 * Defaults mirror DSH-04 §5.4 and zenTao story #12.
 *
 * T76（DSH-18 §2.11.2）：llmProvider/llmModel 用 schemastery .volatile() 声明，
 * 这样 ctx.settings.update('dsh-memory', …) 才能写入用户配置（普通字段写不进去）。
 */
import z from '@deepseek-ai/schemastery'

/** Loader Config schema（Cordis 通过插件导出的 Config 做校验/设置表单）。 */
export const Config = z.object({
  enabled: z.boolean(),
  topK: z.number(),
  injectBudgetChars: z.number(),
  indexInjectBudgetChars: z.number(),
  forgetThreshold: z.number(),
  promoteAfter: z.number(),
  midHalfLifeDays: z.number(),
  decaySweep: z.boolean(),
  capture: z.boolean(),
  valueThreshold: z.number(),
  decaySweepIntervalMs: z.number(),
  inject: z.boolean(),
  llmProfile: z.boolean(),
  llmConsolidate: z.boolean().volatile(),
  llmProvider: z.string().volatile(),
  llmModel: z.string().volatile(),
  llmTimeoutMs: z.number(),
  /** T86/T88（DSH-18 §2.13）：记忆抽取方式——llm（默认，失败降级）| regex（仅规则）。 */
  extractMode: z.union([z.const('llm'), z.const('regex')]).default('llm'),
})

/** 读取 volatile 布尔字段（T76/#109）。 */
export function readVolatileBoolean(v: unknown): boolean | undefined {
  if (v == null) return undefined
  if (typeof v === 'boolean') return v
  if (typeof v === 'object' && typeof (v as { get?: () => unknown }).get === 'function') {
    const got = (v as { get: () => unknown }).get()
    return typeof got === 'boolean' ? got : undefined
  }
  return undefined
}

/** 读取 volatile 配置字段的当前值（volatile 字段在 apply 时是引用对象）。 */
export function readVolatileString(v: unknown): string | undefined {
  if (v == null) return undefined
  if (typeof v === 'string') return v.trim() || undefined
  if (typeof v === 'object' && typeof (v as { get?: () => unknown }).get === 'function') {
    const got = (v as { get: () => unknown }).get()
    return typeof got === 'string' && got.trim() ? got.trim() : undefined
  }
  return undefined
}
/**
 * Configuration for dsh-memory (T14).
 * Defaults mirror DSH-04 §5.4 and zenTao story #12.
 */
/** volatile 字段（T76）在运行期可能是引用对象；resolveConfig 会解包。 */
export type VolatileLike<T> = T | { get: () => T }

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
  /** T72（DSH-18 §2.4）: 描述段 LLM 生成开关（默认 true；失败静默退回模板）。 */
  llmProfile?: boolean
  /** T73~T75/T62：整理能力 LLM 开关（默认关；自动整理不静默产生模型调用，bug#106）。 */
  llmConsolidate?: VolatileLike<boolean>
  /** 可选：覆盖默认模型路由（缺省取 agentDefaultModel 当前选择）。 */
  llmProvider?: VolatileLike<string>
  llmModel?: VolatileLike<string>
  /** LLM 描述段超时（默认 5000ms，SPEC §2.4.2）。 */
  llmTimeoutMs?: number
  /** T86/T88：llm=LLM 抽取（失败降级 regex）；regex=仅规则。 */
  extractMode?: 'llm' | 'regex'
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
  llmProfile: boolean
  llmConsolidate: boolean
  llmProvider?: string
  llmModel?: string
  llmTimeoutMs: number
  extractMode: 'llm' | 'regex'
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
  llmProfile: true,
  llmConsolidate: false,
  llmTimeoutMs: 5000,
  extractMode: 'llm',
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
    llmProfile: config.llmProfile ?? DEFAULT_OPTIONS.llmProfile,
    llmConsolidate: readVolatileBoolean(config.llmConsolidate) ?? DEFAULT_OPTIONS.llmConsolidate,
    llmProvider: readVolatileString(config.llmProvider),
    llmModel: readVolatileString(config.llmModel),
    llmTimeoutMs: config.llmTimeoutMs ?? DEFAULT_OPTIONS.llmTimeoutMs,
    extractMode: config.extractMode ?? DEFAULT_OPTIONS.extractMode,
  }
}
