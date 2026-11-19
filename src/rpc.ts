/**
 * Read-only visualization RPC (T17).
 * Registers `ctx.remote.memory.*` via Typert Gateway using a hand-written
 * host spec (avoids the generator version mismatch between rc.1 runtime and
 * rc.3 source). All methods are read-only and fail-open.
 *
 * Wire methods: listMemories / getMemory / getHitHistory / getStats.
 */
import type { Context } from '@deepseek-ai/cordis'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import { z } from 'zod'
import type { MemoryStore, MemoryRow } from './store.ts'

const memorySchema = z.object({
  id: z.number(), text: z.string(), kind: z.string(), tier: z.string(),
  scope_type: z.string(), scope_key: z.string(),
  source_session: z.string().nullable(), source_event_seq: z.number().nullable(),
  stability: z.number(), difficulty: z.number(), value_score: z.number(),
  state: z.string(), reinforcement_count: z.number(), lapse_count: z.number(),
  created_at: z.number(), valid_from: z.number(), valid_to: z.number().nullable(),
})

/** Wrap a lazily-built zod schema into a Typert strict codec spec. */
function codec(create: () => z.ZodType, symbol: string) {
  return { mode: 'strict' as const, typeSymbol: symbol, create }
}

function summarize(row: MemoryRow) {
  return {
    id: row.id, text: row.text, kind: row.kind, tier: row.tier,
    scope_type: row.scope_type, scope_key: row.scope_key,
    source_session: row.source_session, source_event_seq: row.source_event_seq,
    stability: row.stability, value_score: row.value_score, state: row.state,
    reinforcement_count: row.reinforcement_count, lapse_count: row.lapse_count,
    difficulty: row.difficulty, created_at: row.created_at, last_review_at: row.last_review_at,
    valid_from: row.valid_from, valid_to: row.valid_to,
  }
}

/** The four read-only business methods. Plain class, no decorators. */
export class MemoryRemote {
  static inject = ['memoryStore']
  constructor(private readonly store: MemoryStore) {}

  listMemories(input: { kind?: string; tier?: string; state?: string; query?: string; page?: number; pageSize?: number } = {}) {
    const { items, total, page, pageSize } = this.store.listMemories(input)
    return { items: items.map(summarize), total, page, pageSize }
  }

  getMemory(input: { id: number }) {
    const row = this.store.get(Number(input.id))
    if (!row) return { found: false, memory: null }
    // Source snippet: the de-personalized stored text itself (already sanitized
    // at capture). We do not re-read raw session logs here (read-only, zero IO
    // beyond the memory DB, and no sensitive raw text exposure).
    return {
      found: true,
      memory: summarize(row),
      detail: {
        difficulty: row.difficulty, lapse_count: row.lapse_count,
        last_review_at: row.last_review_at, valid_from: row.valid_from,
        valid_to: row.valid_to, hit_sessions: row.hit_sessions,
        source_snippet: row.text.slice(0, 500),
      },
    }
  }

  getHitHistory(input: { id: number }) {
    return { items: this.store.reviewsOf(Number(input.id)) }
  }

  getStats() {
    return { ...this.store.stats(), ...this.store.injectionMetrics() }
  }
}

const listInput = () => z.object({
  kind: z.string().optional(), tier: z.string().optional(), state: z.string().optional(),
  query: z.string().optional(), page: z.number().optional(), pageSize: z.number().optional(),
})
const idInput = () => z.object({ id: z.number() })

/** Hand-written Typert host spec; bytes are compatible with rc.1 protocol. */
export function createMemoryRemoteInfo() {
  return createTypertRemoteInfo({
    package: 'dsh-memory',
    methods: {
      'memory/listMemories': {
        service: 'memoryRemote', description: 'List stored memories (read-only).',
        implementation: 'listMemories', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', description: 'Filter and pagination', wire: 'input', source: 'json',
          codec: codec(listInput, 'dsh-memory/types#MemoryListInput'),
          strictCodec: codec(() => listInput().strict(), 'dsh-memory/types#MemoryListInputStrict') }],
        result: {
          mode: 'strict', typeSymbol: 'dsh-memory/types#MemoryListResult',
          create: () => z.object({
            items: z.array(memorySchema), total: z.number(), page: z.number(), pageSize: z.number(),
          }),
          description: 'Paginated memory summaries',
        },
      },
      'memory/getMemory': {
        service: 'memoryRemote', description: 'Get one memory with source detail (read-only).',
        implementation: 'getMemory', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(idInput, 'dsh-memory/types#MemoryIdInput'),
          strictCodec: codec(() => idInput().strict(), 'dsh-memory/types#MemoryIdInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#MemoryDetailResult', create: () => z.object({
          found: z.boolean(), memory: memorySchema.nullable(),
          detail: z.object({
            difficulty: z.number(), lapse_count: z.number(), last_review_at: z.number(),
            valid_from: z.number(), valid_to: z.number().nullable(), hit_sessions: z.string(),
            source_snippet: z.string(),
          }).nullable(),
        }) },
      },
      'memory/getHitHistory': {
        service: 'memoryRemote', description: 'Get hit/review history of one memory (read-only).',
        implementation: 'getHitHistory', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(idInput, 'dsh-memory/types#MemoryIdInput'),
          strictCodec: codec(() => idInput().strict(), 'dsh-memory/types#MemoryIdInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#MemoryHitHistory', create: () => z.object({ items: z.array(z.object({
          id: z.number(), memory_id: z.number(), at: z.number(),
          grade: z.number().nullable(), used_in_answer: z.number(), score_snapshot: z.string().nullable(),
        })) }) },
      },
      'memory/getStats': {
        service: 'memoryRemote', description: 'Global memory hit statistics (read-only).',
        implementation: 'getStats', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#MemoryStats', create: () => z.object({
          total: z.number(), active: z.number(), archived: z.number(), tombstone: z.number(),
          totalReviews: z.number(), usedInAnswer: z.number(), byTier: z.record(z.string(), z.number()),
          injected: z.number(), used: z.number(), hitRate: z.number(), precision: z.number(), stalenessRate: z.number(),
        }) },
      },
    },
  }, z)
}

/**
 * Register the read-only remote namespace. Returns a disposer if the context
 * supports provide; callers may ignore it (Cordis unloads services with fiber).
 */
export function registerMemoryRemote(ctx: Context, store: MemoryStore): () => void {
  const remote = new MemoryRemote(store)
  const info = createMemoryRemoteInfo()
  Object.defineProperty(remote, 'name', { value: 'memoryRemote', configurable: true })
  ;(remote as unknown as { info: unknown }).info = info

  // 1) Provide the service so Gateway invocation can `ctx.get('memoryRemote')`.
  const disposeService = ctx.provide('memoryRemote', remote as never)

  // 2) Explicitly register descriptors with the Typert registry so the Gateway
  // can discover `memory/*` endpoints. This is the generated-contribution path
  // (source-mode discovery needs decorator metadata, which we avoid).
  const typert = (ctx as unknown as {
    typert?: { remotes?: { register(c: { package: string; descriptors: unknown }): () => void } }
  }).typert
  let disposeRegistry: (() => void) | undefined
  try {
    disposeRegistry = typert?.remotes?.register?.({
      package: info.package,
      descriptors: info.descriptors,
    })
  } catch { /* fail-open: registry may not be mounted in all profiles */ }

  return () => {
    disposeRegistry?.()
    disposeService()
  }
}
