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
  created_at: z.number(), updated_at: z.number(), origin: z.string(),
  valid_from: z.number(), valid_to: z.number().nullable(),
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
    updated_at: row.updated_at, origin: row.origin,
    valid_from: row.valid_from, valid_to: row.valid_to,
  }
}

/** The read-only query + test/preview + write methods. Plain class, no decorators. */
export class MemoryRemote {
  static inject = ['memoryStore', 'memoryService']
  /** `service` is optional so pure-query tests can construct with a store only. */
  constructor(private readonly store: MemoryStore, private readonly service?: import('./service.ts').MemoryService) {}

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

  /** T27: diagnostics for the Insights view (never-hit / long-unused / low-value ids). */
  getDiagnostics() {
    return this.store.diagnostics()
  }

  /** Audit history of one memory (T26). */
  getAudit(input: { id: number }) {
    return { items: this.store.auditOf(Number(input.id)), memory: this.store.get(Number(input.id)) ? summarize(this.store.get(Number(input.id))!) : null }
  }

  /** T27: daily hit trend for the Insights view. */
  getHitTrend() {
    return { items: this.store.hitTrend() }
  }

  /** T25: recent memory snippets (source for "pick a line from a recent session"). */
  getRecentSnippets() {
    return { items: this.store.recentSnippets() }
  }

  /** T26/T28: roll back one memory to the state before a given audit entry. */
  rollback(input: { auditId: number; expected_updated_at?: number }) {
    // Find the audit entry across all memories (id is globally unique).
    const audit = this.store.allAudits(1000).find((a) => a.id === Number(input.auditId))
    if (!audit) return { ok: false as const, error: { message: 'audit entry not found' } }
    const current = this.store.get(audit.memory_id)
    if (!current) return { ok: false as const, error: { message: 'memory not found' } }
    if (input.expected_updated_at != null && current.updated_at !== Number(input.expected_updated_at)) {
      return { ok: false as const, error: { message: 'conflict: memory changed since load (optimistic lock)' } }
    }

    // BUG #15: rolling back a `correct` must also invalidate the replacement
    // row created by that correct (else both old+new stay active in FTS).
    if (audit.op === 'correct' && audit.after) {
      try {
        const after = JSON.parse(audit.after) as { id?: number }
        if (after.id && after.id !== audit.memory_id) this.store.forget(after.id, Date.now())
      } catch { /* fail-open on malformed audit */ }
    }

    // BUG #14: rolling back an `add` (no "before" state) means the row should
    // never have existed -> tombstone it.
    if (audit.op === 'add' || !audit.before) {
      const ok = this.store.forget(audit.memory_id, Date.now())
      if (!ok) return { ok: false as const, error: { message: 'rollback add failed' } }
      this.store.logAudit(audit.memory_id, 'rollback', 'manual', current, this.store.get(audit.memory_id), Date.now())
      return { ok: true as const, id: audit.memory_id }
    }

    let snap: Record<string, unknown>
    try { snap = JSON.parse(audit.before) } catch { return { ok: false as const, error: { message: 'invalid audit snapshot' } } }
    const ok = this.store.restoreSnapshot(audit.memory_id, snap as never)
    if (!ok) return { ok: false as const, error: { message: 'rollback failed' } }
    this.store.logAudit(audit.memory_id, 'rollback', 'manual', current, this.store.get(audit.memory_id), Date.now())
    return { ok: true as const, id: audit.memory_id }
  }

  /**
   * T25: read-only recall rehearsal. Returns ranked candidates with the
   * querySim × R × value factor breakdown, topK flag, and highlight tokens.
   * MUST NOT call logInjection / onRecall — 100% side-effect free.
   */
  previewRecall(input: { query: string; topK?: number } = { query: '' }) {
    const query = String(input.query ?? '')
    const topK = Math.max(1, Math.min(50, Number(input.topK ?? 4)))
    // BUG #18: widen the recall/candidate window (was 50/20, hiding relevant
    // memories in larger stores). Service recall caps at the given topK.
    const all = this.service
      ? this.service.recall(query, undefined, 200)
      : []
    const now = Date.now()
    const tokens = (query.match(/[\p{L}\p{N}_]+/gu) ?? []).filter(Boolean)
    const results = all.map((s, i) => ({
      id: s.row.id,
      text: s.row.text,
      score: Math.round(s.score * 1000) / 1000,
      querySim: Math.round(s.querySim * 1000) / 1000,
      retrievability: Math.round(s.r * 1000) / 1000,
      valueScore: s.row.value_score,
      tier: s.row.tier,
      inTopK: i < topK,
      highlights: tokens.filter((t) => s.row.text.includes(t)),
    }))
    const top = results.filter((r) => r.inTopK)
    return {
      query, topK,
      results: top,
      candidates: results.filter((r) => !r.inTopK).slice(0, 100),
      // What the compositional scoring would inject (topK), for candidate-vs-actual comparison.
      wouldInject: top.map((r) => r.id),
    }
  }

  /**
   * T26: single write entry. Applies the op to the store, writes an audit
   * record, and honours optimistic locking via expected_updated_at.
   * Origin isolation: rewrite marks human_edited; auto capture never overwrites.
   */
  mutateMemory(input: {
    op: 'add' | 'correct' | 'pin' | 'archive' | 'restore' | 'forget' | 'rewrite'
    id?: number; text?: string; kind?: string; value_score?: number
    expected_updated_at?: number; origin?: string
  }) {
    const op = String(input.op ?? '')
    const now = Date.now()
    const origin: import('./store.ts').MemoryOrigin =
      input.origin === 'manual' || input.origin === 'human_edited' ? input.origin : 'manual'
    const fail = (message: string) => ({ ok: false as const, error: { message } })

    // Optimistic lock: reject if the row changed since the client loaded it.
    if (input.id != null && input.expected_updated_at != null) {
      const version = this.store.versionOf(Number(input.id))
      if (version !== Number(input.expected_updated_at)) return fail('conflict: memory changed since load (optimistic lock)')
    }

    switch (op) {
      case 'add': {
        if (!input.text || !String(input.text).trim()) return fail('add requires non-empty text')
        const id = this.store.add({
          text: String(input.text), kind: (input.kind as import('./store.ts').MemoryKind) ?? 'semantic',
          value_score: input.value_score, origin,
        }, now)
        this.store.logAudit(id, 'add', origin, null, { id, text: input.text }, now)
        return { ok: true as const, id, op }
      }
      case 'rewrite': {
        if (input.id == null || !input.text) return fail('rewrite requires id and text')
        const before = this.store.get(Number(input.id))
        if (!before) return fail('not found')
        const ok = this.store.rewriteText(Number(input.id), String(input.text), now)
        if (!ok) return fail('rewrite failed (not active?)')
        // Full-row snapshots so any write can be rolled back (story #17 verify).
        this.store.logAudit(Number(input.id), 'rewrite', 'human_edited', before, this.store.get(Number(input.id)), now)
        return { ok: true as const, id: Number(input.id), op }
      }
      case 'correct': {
        if (input.id == null || !input.text) return fail('correct requires id and text')
        const before = this.store.get(Number(input.id))
        const id = this.store.correct(Number(input.id), String(input.text), now)
        if (id == null) return fail('correct failed')
        this.store.logAudit(Number(input.id), 'correct', origin, before, { id, text: input.text }, now)
        return { ok: true as const, id, op }
      }
      case 'pin': case 'archive': case 'restore': case 'forget': {
        if (input.id == null) return fail(`${op} requires id`)
        const before = this.store.get(Number(input.id))
        if (!before) return fail('not found')
        const method = { pin: 'pin', archive: 'archive', restore: 'restore', forget: 'forget' }[op] as 'pin' | 'archive' | 'restore' | 'forget'
        const ok = this.store[method](Number(input.id), now)
        if (!ok) return fail(`${op} failed (invalid state transition?)`)
        this.store.logAudit(Number(input.id), op, origin, before, this.store.get(Number(input.id)), now)
        return { ok: true as const, id: Number(input.id), op }
      }
      default:
        return fail(`unknown op: ${op}`)
    }
  }
}

/**
 * Gateway source-mode discovery (bug #32 incident follow-up):
 * dsh-api-gateway owns the /api rpc.interceptor and resolves endpoints via
 * `resolveSrcDescriptor`, which scans every provided service for
 *   1) a `typertRemote` binding (namespace match), and
 *   2) remote-method markers on the prototype (the same metadata the
 *      `@Remote()` decorator writes — written by hand here, no decorators).
 * Payload convention: `{ args: { input: {...} } }` (args keys = implementation
 * parameter names, decoded by the src-json codec).
 */
const REMOTE_METHOD_DESCRIPTOR = '@deepseek-ai/dsh-typert-protocol/remote-methods'
const GATEWAY_METHODS = [
  'getMemory', 'getHitHistory', 'getAudit', 'previewRecall', 'mutateMemory', 'rollback',
] as const

Object.defineProperty(MemoryRemote.prototype, REMOTE_METHOD_DESCRIPTOR, {
  value: {
    version: 1,
    methods: GATEWAY_METHODS.map((method) => ({
      method,
      exportName: method,
      invocation: { kind: 'direct' },
    })),
  },
  enumerable: false,
})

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
      'dsh-memory/listMemories': {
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
      'dsh-memory/getMemory': {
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
      'dsh-memory/getHitHistory': {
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
      'dsh-memory/getStats': {
        service: 'memoryRemote', description: 'Global memory hit statistics (read-only).',
        implementation: 'getStats', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#MemoryStats', create: () => z.object({
          total: z.number(), active: z.number(), archived: z.number(), tombstone: z.number(),
          totalReviews: z.number(), usedInAnswer: z.number(), byTier: z.record(z.string(), z.number()),
          injected: z.number(), used: z.number(), hitRate: z.number(), precision: z.number(), stalenessRate: z.number(),
        }) },
      },
      // ---- story #17 / T25-T28 endpoints (gateway-dispatched, {args} payload) ----
      'dsh-memory/previewRecall': {
        service: 'memoryRemote', description: 'Read-only recall rehearsal with factor breakdown; never mutates state.',
        implementation: 'previewRecall', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ query: z.string(), topK: z.number().optional() }), 'dsh-memory/types#PreviewInput'),
          strictCodec: codec(() => z.object({ query: z.string(), topK: z.number().optional() }).strict(), 'dsh-memory/types#PreviewInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#PreviewResult', create: () => z.object({
          query: z.string(), topK: z.number(),
          results: z.array(z.object({
            id: z.number(), text: z.string(), score: z.number(), querySim: z.number(),
            retrievability: z.number(), valueScore: z.number(), tier: z.string(),
            inTopK: z.boolean(), highlights: z.array(z.string()),
          })), candidates: z.array(z.record(z.string(), z.any())), wouldInject: z.array(z.number()),
        }) },
      },
      'dsh-memory/mutateMemory': {
        service: 'memoryRemote', description: 'Single write entry (add/correct/pin/archive/restore/forget/rewrite) with audit + optimistic lock.',
        implementation: 'mutateMemory', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({
            op: z.string(), id: z.number().optional(), text: z.string().optional(), kind: z.string().optional(),
            value_score: z.number().optional(), expected_updated_at: z.number().optional(), origin: z.string().optional(),
          }), 'dsh-memory/types#MutateInput'),
          strictCodec: codec(() => z.object({
            op: z.string(), id: z.number().optional(), text: z.string().optional(), kind: z.string().optional(),
            value_score: z.number().optional(), expected_updated_at: z.number().optional(), origin: z.string().optional(),
          }).strict(), 'dsh-memory/types#MutateInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#MutateResult', create: () => z.union([
          z.object({ ok: z.literal(true), id: z.number(), op: z.string() }),
          z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
        ]) },
      },
      'dsh-memory/getDiagnostics': {
        service: 'memoryRemote', description: 'Diagnostics: never-hit / long-unused / low-value memory ids.',
        implementation: 'getDiagnostics', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#Diagnostics', create: () => z.object({
          neverHit: z.array(z.number()), longUnused: z.array(z.number()), lowValue: z.array(z.number()),
        }) },
      },
      'dsh-memory/getAudit': {
        service: 'memoryRemote', description: 'Audit history of one memory.',
        implementation: 'getAudit', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(idInput, 'dsh-memory/types#MemoryIdInput'),
          strictCodec: codec(() => idInput().strict(), 'dsh-memory/types#MemoryIdInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#AuditResult', create: () => z.object({
          items: z.array(z.object({
            id: z.number(), memory_id: z.number(), op: z.string(), origin: z.string(),
            before: z.string().nullable(), after: z.string().nullable(), at: z.number(),
          })), memory: memorySchema.nullable(),
        }) },
      },
      'dsh-memory/getHitTrend': {
        service: 'memoryRemote', description: 'Daily hit trend (last 14 days) from the reviews log.',
        implementation: 'getHitTrend', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#HitTrend', create: () => z.object({
          items: z.array(z.object({ day: z.string(), used: z.number(), total: z.number() })),
        }) },
      },
      'dsh-memory/getRecentSnippets': {
        service: 'memoryRemote', description: 'Recent active memory snippets (test-mode helper).',
        implementation: 'getRecentSnippets', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#RecentSnippets', create: () => z.object({
          items: z.array(z.object({ id: z.number(), text: z.string(), source_session: z.string().nullable() })),
        }) },
      },
      'dsh-memory/rollback': {
        service: 'memoryRemote', description: 'Roll back one memory to the state before an audit entry.',
        implementation: 'rollback', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ auditId: z.number(), expected_updated_at: z.number().optional() }), 'dsh-memory/types#RollbackInput'),
          strictCodec: codec(() => z.object({ auditId: z.number(), expected_updated_at: z.number().optional() }).strict(), 'dsh-memory/types#RollbackInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#RollbackResult', create: () => z.union([
          z.object({ ok: z.literal(true), id: z.number() }),
          z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
        ]) },
      },
    },
  }, z)
}

/**
 * Register the read-only remote namespace. Returns a disposer if the context
 * supports provide; callers may ignore it (Cordis unloads services with fiber).
 */
export function registerMemoryRemote(ctx: Context, store: MemoryStore, service?: import('./service.ts').MemoryService): () => void {
  const remote = new MemoryRemote(store, service)
  const info = createMemoryRemoteInfo()
  Object.defineProperty(remote, 'name', { value: 'memoryRemote', configurable: true })
  ;(remote as unknown as { info: unknown }).info = info

  // Gateway source-mode discovery binding: the gateway scans provided services
  // for `typertRemote` + prototype method markers (see the block above).
  Object.defineProperty(remote, 'typertRemote', {
    value: { service: remote, serviceKey: 'memoryRemote', namespace: 'memory' },
    enumerable: false,
  })

  // 1) Provide the service so Gateway invocation can `ctx.get('memoryRemote')`.
  const disposeService = ctx.provide('memoryRemote', remote as never)

  // 2) Register descriptors with the Typert registry so the Gateway can
  // discover and DISPATCH `memory/*` endpoints:
  //  - `typert.local.register` (host face): gateway `claimsEndpoint` checks
  //    `typert.local.get(endpoint)` FIRST — this is what makes parameterised
  //    endpoints reachable (bugs #32/#33; remotes.register alone is the client
  //    face and is NOT consulted by claimsEndpoint).
  //  - `typert.remotes.register` (client face): kept for browser consumers.
  const typert = (ctx as unknown as {
    typert?: {
      local?: { register(c: { package: string; face: string; schemas: readonly unknown[]; invocations: readonly unknown[] }): () => void }
      remotes?: { register(c: { package: string; descriptors: unknown }): () => void }
    }
  }).typert
  let disposeRegistry: (() => void) | undefined
  try {
    disposeRegistry = typert?.local?.register?.({
      package: info.package,
      face: 'host',
      schemas: [],
      invocations: info.descriptors,
    })
  } catch (err) {
    console.error('[dsh-memory] typert.local.register failed:', err instanceof Error ? err.message : err)
  }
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
