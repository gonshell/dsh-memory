/**
 * T72~T75/T62（DSH-18 §2.11.1）：插件内 LLM 调用的统一入口。
 * - 统一 5 秒超时（AbortController）
 * - purpose 按 §2.11 总表（memory-profile / memory-verify / memory-merge / memory-anchor / memory-noise）
 * - 输出必须是 JSON 对象并过调用方校验；任何失败返回 null，由调用方按规格降级（不抛界面）
 */
import { BlockAssembler, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { diag } from './diag.ts'
import { parseJsonObject } from './llm-guard.ts'

// DSH-18 §2.11 总表的 purpose 声明（与 dsh-session-title-llm 相同的模块合并方式）。
declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    'memory-verify': true
    'memory-merge': true
    'memory-anchor': true
    'memory-noise': true
    'memory-extract': true
    'memory-profile-items': true
    'memory-rule-propose': true
    'memory-context': true
  }
}

export type LlmPurpose = 'memory-profile' | 'memory-verify' | 'memory-merge' | 'memory-anchor' | 'memory-noise' | 'memory-extract' | 'memory-profile-items' | 'memory-rule-propose' | 'memory-context'

type LlmLike = {
  stream?: (options: GenerateOptions) => AsyncIterable<StreamChunk>
  listProviders?: () => { id: string }[]
}

/** Cordis reflect.get 读取服务（豁免 inject 要求；strict 默认 true 只取 active 提供者）。 */
export function ctxGet(ctx: unknown, name: string): unknown {
  const get = (ctx as { get?: (n: string, strict?: boolean) => unknown }).get
  return typeof get === 'function' ? get.call(ctx, name) : undefined
}

export function getLlmService(ctx: unknown): LlmLike | undefined {
  return ctxGet(ctx, 'llm') as LlmLike | undefined
}

export function getDefaultSelection(ctx: unknown): { provider?: string; model?: string } | null {
  try {
    const svc = ctxGet(ctx, 'agentDefaultModel') as { currentSelection?: () => { provider?: string; model?: string } } | undefined
    return svc?.currentSelection?.() ?? null
  } catch { return null }
}

/** T72 真机诊断：启动时写 diag.log（llm 服务/已注册 provider/宿主默认模型/最终路由）。 */
export function probeLlm(ctx: unknown, llmOptions?: { enabled: boolean; provider?: string; model?: string; timeoutMs: number }) {
  const llm = getLlmService(ctx)
  let providers: string[] = []
  try { providers = llm?.listProviders?.().map((p) => p.id) ?? [] } catch { /* fail-open */ }
  const selection = getDefaultSelection(ctx)
  const route = llmOptions?.provider && llmOptions.model
    ? { provider: llmOptions.provider, model: llmOptions.model }
    : selection?.provider && selection.model ? { provider: String(selection.provider), model: String(selection.model) } : null
  const info = {
    llmProfile: llmOptions?.enabled ?? false,
    hasLlm: !!llm,
    providers,
    selection,
    route,
    providerRegistered: route ? providers.includes(route.provider) : null,
  }
  diag('llm/probe', info)
  return info
}

/** 模型流 → 文本（只取 text 块；finish 为 error/aborted 视为失败）。 */
export async function collectStreamText(stream: AsyncIterable<StreamChunk>): Promise<string> {
  const assembler = new BlockAssembler()
  let finished = false
  for await (const chunk of stream) {
    assembler.push(chunk)
    if (chunk.type === 'finish') {
      finished = true
      if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
        throw new Error(`llm finish ${chunk.reason.kind}`)
      }
    }
  }
  if (!finished) throw new Error('llm stream ended without finish')
  return assembler.blocks().filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('').trim()
}

/**
 * #112：整理 LLM 开关的**进程内共享状态**（设置页写入后，自动整理也立即生效，
 * 不必重启；index.ts 与 MemoryRemote 读同一状态）。
 */
export const llmRuntimeState: { consolidateOverride?: boolean; extractModeOverride?: 'llm' | 'regex' } = {}

/** 解析整理 LLM 是否启用：进程内 override > 配置值。 */
export function resolveConsolidateEnabled(configured: boolean | undefined): boolean {
  return llmRuntimeState.consolidateOverride ?? configured === true
}

/** T88/#130：抽取方式运行时 override（面板开关立即生效，patch 持久化）。 */
export function resolveExtractMode(configured: 'llm' | 'regex' | undefined): 'llm' | 'regex' {
  return llmRuntimeState.extractModeOverride ?? configured ?? 'llm'
}

export interface LlmCaller {
  route: { provider: string; model: string }
  /**
   * 调用一次 LLM 并解析 JSON；失败/超时/非 JSON/校验不合格 → null（不抛出）。
   * @param req.purpose  §2.11 总表的 purpose
   * @param req.maxTokens 按用途（校验300/合并200/主题80/噪声60/画像200）
   * @param validate     结构校验 + 防编造；返回 null 视为不合格
   */
  json<T>(req: {
    purpose: LlmPurpose
    system: string
    input: string
    maxTokens: number
    temperature?: number
  }, validate: (obj: Record<string, unknown>, input: string) => T | null): Promise<T | null>
}

/** 插件内统一 LLM 调用器；未启用/无 llm 服务/无路由时返回 null（调用方走规则降级）。 */
export function createLlmCaller(
  ctx: unknown,
  opts: { enabled: boolean; provider?: string; model?: string; timeoutMs?: number },
): LlmCaller | null {
  if (!opts.enabled) return null
  const llm = getLlmService(ctx)
  if (typeof llm?.stream !== 'function') return null
  const sel = getDefaultSelection(ctx)
  const route = opts.provider && opts.model
    ? { provider: opts.provider, model: opts.model }
    : sel?.provider && sel.model ? { provider: String(sel.provider), model: String(sel.model) } : null
  if (!route) return null
  const timeoutMs = opts.timeoutMs ?? 5000
  return {
    route,
    async json(req, validate) {
      const startedAt = Date.now()
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      timer.unref?.()
      try {
        const options: GenerateOptions = {
          provider: route.provider, model: route.model,
          system: req.system,
          messages: [{ role: 'user', content: [{ type: 'text', text: req.input }] }],
          temperature: req.temperature ?? 0.3,
          maxTokens: req.maxTokens,
          purpose: req.purpose, // §2.11 总表
          signal: controller.signal,
        }
        const raw = await collectStreamText((llm.stream as (o: GenerateOptions) => AsyncIterable<StreamChunk>).call(llm, options))
        const obj = parseJsonObject(raw)
        if (!obj) throw new Error('output is not a JSON object')
        const checked = validate(obj, req.input)
        if (checked == null) throw new Error('output failed validation')
        diag('llm/ok', { purpose: req.purpose, ms: Date.now() - startedAt })
        return checked
      } catch (err) {
        diag('llm/error', { purpose: req.purpose, ms: Date.now() - startedAt, message: err instanceof Error ? err.message : String(err) })
        return null
      } finally { clearTimeout(timer) }
    },
  }
}
