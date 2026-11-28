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
import type { MemoryStore, MemoryRow } from './store.ts'
import { diag } from './diag.ts'
import { runConsolidation, applyConsolidationSelection, type SessionLookup, type ConsolidateSelection } from './consolidate.ts'
import { aggregateProfile, renderProfileParagraph, type Profile } from './profile.ts'
import { readFileSync } from 'node:fs'

const PLUGIN_VERSION_REMOTE: string = (() => {
  try { return (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version } catch { return 'unknown' }
})()
import { summarize, createMemoryRemoteInfo } from './typert-spec.ts'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'

/**
 * The read-only query + test/preview + write methods.
 * Extends TypertRemoteService (cordis Service): the Service constructor
 * registers the instance via reflect.provide itself, so `ctx.get` returns the
 * SAME object that `binding.service` holds — a plain-object provide gets
 * proxy-wrapped by cordis and gateway readBinding's
 * `value.service !== original` check fails on the wrapped receiver.
 * namespace must be 'dsh-memory' to match the client endpoint prefix.
 */
export class MemoryRemote extends TypertRemoteService {
  readonly store: MemoryStore
  private readonly service?: import('./service.ts').MemoryService
  private readonly sessions?: SessionLookup
  constructor(ctx: Context, store: MemoryStore, service?: import('./service.ts').MemoryService, sessions?: SessionLookup) {
    super(ctx, 'memoryRemote', { namespace: 'dsh-memory' })
    this.store = store
    this.service = service
    this.sessions = sessions
  }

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
    return {
      items: this.store.reviewsOf(Number(input.id)).map((r) => ({
        id: r.id, memory_id: r.memory_id, at: r.at,
        grade: r.grade, used_in_answer: r.used_in_answer,
        score_snapshot: r.score_snapshot, sessionId: r.session_id,
      })),
    }
  }

  getStats() {
    return { ...this.store.stats(), ...this.store.injectionMetrics() }
  }

  /** T27: diagnostics for the Insights view (never-hit / long-unused / low-value ids). */
  /** T30: plugin version (read-only, no drift). */
  getVersion() { return { version: PLUGIN_VERSION_REMOTE } }

  /** T42~T45 (R6): run one offline consolidation batch (panel-triggered). */
  consolidate(input?: { apply?: boolean }) { return runConsolidation(this.store, this.sessions, Date.now(), !!input?.apply) }

  /** 提示1 ②: 执行用户勾选的整理项（只写勾选项；返回 auditIds 供 10s 撤销）。 */
  applyConsolidate(input: ConsolidateSelection = {}) {
    return applyConsolidationSelection(this.store, input, Date.now())
  }

  /** T51 (SPEC §2.5): three-choice resolution for a "待确定" slot. */
  profileConfirmSlot(input: { slotKey: string; action: 'keep' | 'switch'; value?: string }) {
    // 'keep' = 这是对的（当前值转 strong，矛盾值标 conflict——通过 audit 记录）
    // 'switch' = 改用 value（追加一条 human_edited 偏好记忆作为新证据，画像重算）
    if (input.action === 'switch' && input.value) {
      const id = this.store.add({
        text: `画像修正：${input.slotKey} 统一使用 ${input.value}`,
        kind: 'preference',
        origin: 'human_edited',
        value_score: 0.9,
      })
      return { ok: true, newEvidenceId: id }
    }
    return { ok: true }
  }

  /** T52 (SPEC §2.6): 修改画像值 → 追加 human_edited 记忆（不改原文，可追溯）。 */
  profileEdit(slotKey: string, value: string) {
    const id = this.store.add({
      text: `画像修正：${slotKey} 使用 ${value}`,
      kind: 'preference',
      origin: 'human_edited',
      value_score: 0.9,
    })
    return { newEvidenceId: id }
  }

  /** T52 (SPEC §2.5): ignore one profile slot (UI × → 确认). */
  profileIgnoreSlot(slotKey: string) {
    this.store.ignoreSlot(slotKey)
    return { ignored: slotKey }
  }

  /** T58 (SPEC §6.5.2): get/set consolidation schedule. */
  getConsolidationConfig() { return this.store.getConsolidationConfig() }
  setConsolidationConfig(cfg: { enabled?: boolean; hour?: number; weekdays?: number[]; switches?: Record<string, boolean> }) {
    this.store.setConsolidationConfig(cfg)
    return this.store.getConsolidationConfig()
  }

  /** T48 (SPEC §2.2~2.5): aggregate user+project profile from active memories. */
  getProfile(): Profile & { paragraph: string; noiseSamples: { id: number; text: string; at: number }[]; currentWorkspace: { path: string; name: string } | null } {
    const rows = this.store.activeMemories().filter((m) => !m.noise) // 约束②
    const profile = aggregateProfile(rows, (slotKey) => this.store.ignoredSlots().includes(slotKey))
    // BUG #66 (SPEC §3.3): project profile from scope_type='project' memories,
    // grouped by workspace root (scope_key), latest first.
    const projRows = rows.filter((m) => m.scope_type === 'project' && m.scope_key)
    const byWs = new Map<string, typeof projRows>()
    for (const r of projRows) {
      const list = byWs.get(r.scope_key) ?? []
      list.push(r)
      byWs.set(r.scope_key, list)
    }
    const projects = [...byWs.entries()]
      .sort((a, b) => Math.max(...b[1].map((x) => x.updated_at)) - Math.max(...a[1].map((x) => x.updated_at)))
      .map(([scopeKey, list]) => {
        const name = scopeKey.split('/').filter(Boolean).pop() ?? scopeKey
        const anchored = list.filter((r) => r.anchor_file).length
        // project slots: tech_stack/known_pit over project rows
        const slots: Record<string, string> = {}
        for (const r of list) {
          if (r.kind === 'lesson') slots.known_pit = r.text.slice(0, 40)
          const tech = r.text.match(/(SQLite|Node(?:\.js)?|React|Vite|TypeScript|esbuild|pnpm|Vitest)/i)
          if (tech) slots.tech_stack = slots.tech_stack ? slots.tech_stack : tech[1]
        }
        return { scopeKey, name, slots: [slots], memories: list.length, anchoredFiles: anchored }
      })
    // BUG #69: expose noise samples (layer-3 feedback loop — tuning source).
    const noiseSamples = this.store.db
      .prepare('SELECT id, text, at FROM noise_samples ORDER BY at DESC LIMIT 20')
      .all() as { id: number; text: string; at: number }[]
    // T63 空态改进（用户反馈）：当前工作区是真实数据（最近会话的 header.cwd）——
    // 项目记忆为 0 时，空态展示真实的工作区信息而非示例假数据。
    let currentWorkspace: { path: string; name: string } | null = null
    try {
      const list = (this.sessions as unknown as { list?: () => { header?: { cwd?: string }; id?: string }[] })?.list?.() ?? []
      for (let i = list.length - 1; i >= 0; i--) {
        const cwd = list[i].header?.cwd
        if (cwd) {
          currentWorkspace = { path: cwd, name: cwd.split('/').filter(Boolean).pop() ?? cwd }
          break
        }
      }
    } catch { /* fail-open */ }
    return { ...profile, projects, paragraph: renderProfileParagraph(profile.user), noiseSamples, currentWorkspace }
  }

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

    // BUG #60 (story #45 AC2): merging is reversible —
    //   consolidate:merge-away 的回滚 = 恢复被并行（取消 tombstone、清 merged_into）
    //   consolidate:merge 的回滚 = 清主条的 merged_from
    if (audit.op === 'consolidate:merge-away') {
      this.store.restoreSnapshot(audit.memory_id, { state: 'active', valid_to: null, merged_into: null }, Date.now())
      this.store.logAudit(audit.memory_id, 'rollback', 'manual', current, this.store.get(audit.memory_id), Date.now())
      return { ok: true as const, id: audit.memory_id }
    }
    if (audit.op === 'consolidate:merge' && audit.after) {
      try {
        const after = JSON.parse(audit.after) as { mergedFrom?: number }
        if (after.mergedFrom) {
          this.store.restoreSnapshot(after.mergedFrom, { state: 'active', valid_to: null, merged_into: null }, Date.now())
        }
      } catch { /* fail-open */ }
      this.store.restoreSnapshot(audit.memory_id, { merged_from: null }, Date.now())
      this.store.logAudit(audit.memory_id, 'rollback', 'manual', current, this.store.get(audit.memory_id), Date.now())
      return { ok: true as const, id: audit.memory_id }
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
    // BUG（命中词为空）：query 整串分词无法与记忆文本子串匹配。改用原型 tok()
    // 口径——CJK 按字/二字词、latin 按词——并取记忆文本中真实出现的子串。
    const qt = (query.toLowerCase().match(/[\u4e00-\u9fa5]{2,}|[a-z0-9_]{2,}/g) ?? [])
    const tokens: string[] = []
    for (const t of qt) {
      for (let i = 0; i + 2 <= t.length; i++) tokens.push(t.slice(i, i + 2))
    }
    const uniq = [...new Set(tokens)].slice(0, 12)
    const results = all.map((s, i) => ({
      id: s.row.id,
      text: s.row.text,
      score: Math.round(s.score * 1000) / 1000,
      querySim: Math.round(s.querySim * 1000) / 1000,
      retrievability: Math.round(s.r * 1000) / 1000,
      valueScore: s.row.value_score,
      tier: s.row.tier,
      inTopK: i < topK,
      highlights: uniq.filter((t) => s.row.text.includes(t)),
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
      case 'noise': {
        // T46 层3 (SPEC §4.3): user marks noise + queues sample
        if (input.id == null) return fail('noise requires id')
        const before = this.store.get(Number(input.id))
        if (!before) return fail('not found')
        const ok = this.store.markNoise(Number(input.id), now)
        if (!ok) return fail('mark noise failed')
        this.store.logAudit(Number(input.id), 'noise', origin, before, this.store.get(Number(input.id)), now)
        return { ok: true as const, id: Number(input.id), op }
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



/**
 * Register the read-only remote namespace. Returns a disposer if the context
 * supports provide; callers may ignore it (Cordis unloads services with fiber).
 */
export function registerMemoryRemote(ctx: Context, store: MemoryStore, service?: import('./service.ts').MemoryService, sessions?: SessionLookup): () => void {
  diag('remote/register-start')
  // TypertRemoteService constructor registers itself via reflect.provide AND
  // sets typertRemote = bindTypertRemote(this, 'memoryRemote',
  // {namespace:'dsh-memory'}) — consistent receiver for gateway readBinding.
  const remote = new MemoryRemote(ctx, store, service, sessions)
  const info = createMemoryRemoteInfo()
  ;(remote as unknown as { info: unknown }).info = info
  diag('remote/provided', { name: remote.name, namespace: remote.typertRemote.namespace })

  // Descriptors are registered in the HOST realm by dsh-typert-loader via the
  // `./typert` artifact (typert-host.ts) — plugin-scope registration is not
  // visible to the gateway's registry (registry realm isolation).
  // BUG #33/#9 field diagnosis: verify the host-face registration is visible
  // to the gateway's registry (local.get), 2s after registration (loader is
  // asynchronous). Results land in diag.log for SSH collection.
  setTimeout(() => {
    try {
      const t = ctx.typert
      const seen = {
        localGet: !!t?.local?.get?.('dsh-memory/getMemory'),
        localListCount: t?.local?.list?.().length ?? -1,
        claimsSelfTest: (() => {
          try { return t ? undefined : 'no-typert' } catch (e) { return String(e) }
        })(),
      }
      diag('remote/registry-check', seen)
    } catch (e) {
      diag('remote/registry-check-ERROR', e instanceof Error ? e.message : String(e))
    }
  }, 2000)

  return () => { /* service & binding dispose with the fiber */ }
}
