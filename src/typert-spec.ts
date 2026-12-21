/**
 * Typert host-face spec (T17) — shared by the plugin entry (rpc.ts) and the
 * standalone `./typert` artifact (typert-host.ts) that dsh-typert-loader
 * registers in the HOST realm (gateway visibility; bugs #9/#32/#33 chain).
 */
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import { z } from 'zod'
import type { MemoryRow } from './store.ts'

const memorySchema = z.object({
  id: z.number(), text: z.string(), kind: z.string(), tier: z.string(),
  scope_type: z.string(), scope_key: z.string(),
  source_session: z.string().nullable(), source_event_seq: z.number().nullable(),
  stability: z.number(), difficulty: z.number().nullable(), value_score: z.number(),
  state: z.string(), reinforcement_count: z.number(), lapse_count: z.number(),
  created_at: z.number(), updated_at: z.number(), origin: z.string(),
  valid_from: z.number(), valid_to: z.number().nullable(),
  // BUG #59: expose noise/merge provenance to the panel (strict codec strips
  // undeclared keys — the merge UI and noise filters depend on them).
  noise: z.number(), merged_from: z.string().nullable(), merged_into: z.number().nullable(),
  // BUG #116 (story#51): expose anchors to the panel (strict codec strips undeclared keys —
  // the drawer inline editor and「全部锚点」filter depend on them).
  anchor_file: z.string().nullable(), anchor_topic: z.string().nullable(),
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
    difficulty: row.difficulty ?? null, created_at: row.created_at, last_review_at: row.last_review_at,
    updated_at: row.updated_at, origin: row.origin,
    valid_from: row.valid_from, valid_to: row.valid_to,
    // BUG #74: schema declares these as required — summarize must output them
    // (strict codec strips undeclared AND rejects missing → listMemories died).
    noise: row.noise, merged_from: row.merged_from, merged_into: row.merged_into,
    // BUG #116: anchors must be surfaced (strict codec strips undeclared keys).
    anchor_file: row.anchor_file, anchor_topic: row.anchor_topic,
  }
}

/** The read-only query + test/preview + write methods. Plain class, no decorators. */

const listInput = () => z.object({
  kind: z.string().optional(), tier: z.string().optional(), state: z.string().optional(),
  query: z.string().optional(), page: z.number().optional(), pageSize: z.number().optional(),
  includeNoise: z.boolean().optional(), // #178：噪声筛选可见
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
            items: z.array(memorySchema.extend({
              noise: z.number(), merged_from: z.string().nullable(), merged_into: z.number().nullable(),
            })), total: z.number(), page: z.number(), pageSize: z.number(),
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
            difficulty: z.number().nullable(), lapse_count: z.number(), last_review_at: z.number(),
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
          sessionId: z.string().nullable(),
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
            op: z.enum(['add', 'rewrite', 'correct', 'pin', 'archive', 'restore', 'forget', 'noise', 'setDifficulty']), id: z.number().optional(), text: z.string().optional(), kind: z.string().optional(),
            value_score: z.number().optional(), difficulty: z.number().nullable().optional(), expected_updated_at: z.number().optional(), origin: z.string().optional(),
          }), 'dsh-memory/types#MutateInput'),
          strictCodec: codec(() => z.object({
            op: z.enum(['add', 'rewrite', 'correct', 'pin', 'archive', 'restore', 'forget', 'noise', 'setDifficulty']), id: z.number().optional(), text: z.string().optional(), kind: z.string().optional(),
            value_score: z.number().optional(), difficulty: z.number().nullable().optional(), expected_updated_at: z.number().optional(), origin: z.string().optional(),
          }).strict(), 'dsh-memory/types#MutateInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#MutateResult', create: () => z.union([
          z.object({ ok: z.literal(true), id: z.number(), op: z.string() }),
          z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
        ]) },
      },
      'dsh-memory/getDiagnostics': {
        service: 'memoryRemote', description: 'Diagnostics: never-hit / long-unused / low-value entries with summaries.',
        implementation: 'getDiagnostics', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#Diagnostics', create: () => z.object({
          neverHit: z.array(z.object({ id: z.number(), text: z.string(), kind: z.string(), updatedAt: z.number() })),
          longUnused: z.array(z.object({ id: z.number(), text: z.string(), kind: z.string(), updatedAt: z.number() })),
          lowValue: z.array(z.object({ id: z.number(), text: z.string(), kind: z.string(), updatedAt: z.number() })),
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
      'dsh-memory/getProfile': {
        service: 'memoryRemote', description: 'User/project profile aggregation (6 fixed slots).',
        implementation: 'getProfile', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#Profile', create: () => z.object({
          user: z.array(z.object({
            slot_key: z.string(), name: z.string(), value: z.string(),
            evidence: z.array(z.number()), sessionCount: z.number(), latestAt: z.number(),
            confidence: z.enum(['strong', 'weak']), conflicts: z.array(z.string()),
          })),
          projects: z.array(z.object({ scopeKey: z.string(), name: z.string(),
            slots: z.array(z.record(z.string(), z.any())), memories: z.number(), anchoredFiles: z.number(),
            desc: z.string().optional() })),
          paragraph: z.string(),
          currentWorkspace: z.object({ path: z.string(), name: z.string() }).nullable(),
          overrides: z.array(z.object({ group: z.string(), topic: z.string(), value: z.string(), at: z.number() })),
          workspaces: z.array(z.object({ path: z.string(), name: z.string(), memories: z.number(), latestAt: z.number() })),
          other: z.array(z.object({ id: z.number(), text: z.string(), kind: z.string(), value_score: z.number(), updated_at: z.number() })),
          // #195：同步画像项视图（缓存 LLM 项 or 6 槽位降级；零 LLM）
          items: z.array(z.object({
            topic: z.string(), value: z.string(),
            group: z.enum(['lang', 'pkg_mgr', 'test_fw', 'formatter', 'style', 'avoid', 'other', 'tech_stack', 'known_pit', 'tone', 'deliverable', 'workflow', 'tooling', 'build', 'standard', 'arch', 'convention', 'pitfall']),
            evidence_ids: z.array(z.number()), confidence: z.enum(['strong', 'weak']), updated_at: z.number(), source: z.enum(['llm', 'manual']).optional(),
          })),
          itemsSource: z.enum(['cache', 'regex-fallback', 'none']),
          itemsDigest: z.string(),
        }) },
      },
      'dsh-memory/generateProfileParagraph': {
        service: 'memoryRemote', description: 'T72 (DSH-18 §2.4): lazy LLM-generated profile paragraph with source_digest cache and silent template fallback (never errors).',
        implementation: 'generateProfileParagraph', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ kind: z.enum(['user', 'project']).optional(), scopeKey: z.string().optional(), force: z.boolean().optional() }), 'dsh-memory/types#GenerateProfileDescInput'),
          strictCodec: codec(() => z.object({ kind: z.enum(['user', 'project']).optional(), scopeKey: z.string().optional(), force: z.boolean().optional() }).strict(), 'dsh-memory/types#GenerateProfileDescInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#GenerateProfileDescResult', create: () => z.object({
          paragraph: z.string(), source: z.enum(['llm', 'cache', 'template']),
        }) },
      },
      'dsh-memory/getProfileItems': {
        service: 'memoryRemote', description: 'T89 (DSH-18 §2.14): LLM-induced profile items (group/topic/value/evidence), regex fallback.',
        implementation: 'getProfileItems', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ kind: z.string().optional(), scopeKey: z.string().optional(), force: z.boolean().optional() }), 'dsh-memory/types#GetProfileItemsInput'),
          strictCodec: codec(() => z.object({ kind: z.string().optional(), scopeKey: z.string().optional(), force: z.boolean().optional() }).strict(), 'dsh-memory/types#GetProfileItemsInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ProfileItemsResult', create: () => z.object({
          kind: z.string(), scopeKey: z.string(),
          items: z.array(z.object({
            topic: z.string(), value: z.string(),
            group: z.enum(['lang', 'pkg_mgr', 'test_fw', 'formatter', 'style', 'avoid', 'other', 'tech_stack', 'known_pit', 'tone', 'deliverable', 'workflow', 'tooling', 'build', 'standard', 'arch', 'convention', 'pitfall']),
            evidence_ids: z.array(z.number()), confidence: z.enum(['strong', 'weak']), updated_at: z.number(), source: z.enum(['llm', 'manual']).optional(),
          })),
          source: z.enum(['llm', 'cache', 'regex-fallback']), digest: z.string(),
          emptyState: z.string().nullable(), promptVersion: z.number(),
          ignored: z.array(z.object({ group_key: z.string(), topic: z.string() })).optional(),
        }) },
      },
      'dsh-memory/recalcProfile': {
        service: 'memoryRemote', description: '#204: force-recalculate profile items for user + all projects with memories (skip cache; keep old on failure).',
        implementation: 'recalcProfile', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ProfileRecalcResult', create: () => z.object({
          ok: z.boolean(), count: z.number(), targets: z.number(), failed: z.number(), message: z.string().optional(),
        }) },
      },
      'dsh-memory/getIgnoredProfileItems': {
        service: 'memoryRemote', description: 'T90: list ignored profile items (for restore).',
        implementation: 'getIgnoredProfileItems', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ kind: z.string().optional(), scopeKey: z.string().optional() }), 'dsh-memory/types#GetIgnoredInput'),
          strictCodec: codec(() => z.object({ kind: z.string().optional(), scopeKey: z.string().optional() }).strict(), 'dsh-memory/types#GetIgnoredInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#IgnoredItemsResult', create: () => z.object({
          items: z.array(z.object({ group_key: z.string(), topic: z.string() })),
          // #196：按 memoryId 忽略的 L2 候选（供恢复）
          memories: z.array(z.object({ id: z.number(), text: z.string() })),
        }) },
      },
      'dsh-memory/ignoreProfileItem': {
        service: 'memoryRemote', description: 'T90: ignore a profile item by (group, topic).',
        implementation: 'ignoreProfileItem', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ kind: z.string().optional(), scopeKey: z.string().optional(), group: z.string().optional(), topic: z.string().optional(), memoryId: z.number().optional() }), 'dsh-memory/types#ProfileItemKeyInput'),
          strictCodec: codec(() => z.object({ kind: z.string().optional(), scopeKey: z.string().optional(), group: z.string().optional(), topic: z.string().optional(), memoryId: z.number().optional() }).strict(), 'dsh-memory/types#ProfileItemKeyInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ProfileItemOpResult', create: () => z.union([
          z.object({ ok: z.literal(true) }),
          z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
        ]) },
      },
      'dsh-memory/restoreProfileItem': {
        service: 'memoryRemote', description: 'T90: restore an ignored profile item.',
        implementation: 'restoreProfileItem', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ kind: z.string().optional(), scopeKey: z.string().optional(), group: z.string().optional(), topic: z.string().optional(), memoryId: z.number().optional() }), 'dsh-memory/types#ProfileItemKeyInput2'),
          strictCodec: codec(() => z.object({ kind: z.string().optional(), scopeKey: z.string().optional(), group: z.string().optional(), topic: z.string().optional(), memoryId: z.number().optional() }).strict(), 'dsh-memory/types#ProfileItemKeyInput2Strict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ProfileItemOpResult2', create: () => z.object({ ok: z.boolean() }) },
      },
      // T97~T99（story#39 R5.2）：规则提议 / 采纳 / 回滚 / denylist
      'dsh-memory/getRuleProposals': {
        service: 'memoryRemote', description: 'T97 (story#39): rule proposals from repeated cross-session memories (deterministic gate + validated LLM phrasing with template fallback).',
        implementation: 'getRuleProposals', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ projectRoot: z.string().optional() }), 'dsh-memory/types#RuleProposalsInput'),
          strictCodec: codec(() => z.object({ projectRoot: z.string().optional() }).strict(), 'dsh-memory/types#RuleProposalsInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#RuleProposalsResult', create: () => z.object({
          proposals: z.array(z.object({
            id: z.number(), target_file: z.string(), anchor_section: z.string(), op: z.string(), diff: z.string(),
            reason: z.string(), evidence: z.array(z.number()), evidence_count: z.number(), session_count: z.number(),
            rule_line: z.string(), rule_hash: z.string(), source: z.string(), status: z.string(),
            batch_id: z.string(), created_at: z.number(),
          })),
          adopted: z.array(z.object({
            id: z.number(), target_file: z.string(), anchor_section: z.string(), op: z.string(), diff: z.string(),
            reason: z.string(), evidence: z.array(z.number()), evidence_count: z.number(), session_count: z.number(),
            rule_line: z.string(), rule_hash: z.string(), source: z.string(), status: z.string(),
            batch_id: z.string(), created_at: z.number(),
          })),
        }) },
      },
      'dsh-memory/adoptRuleProposal': {
        service: 'memoryRemote', description: 'T98 (story#39): adopt a rule proposal — write ONLY inside dsh-memory marker section + audit(rule_adopt, batch_id); no marker => NO_MARKER (never auto-create).',
        implementation: 'adoptRuleProposal', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ id: z.number() }), 'dsh-memory/types#RuleAdoptInput'),
          strictCodec: codec(() => z.object({ id: z.number() }).strict(), 'dsh-memory/types#RuleAdoptInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#RuleAdoptResult', create: () => z.object({
          ok: z.boolean(), code: z.string().optional(), message: z.string().optional(),
          batchId: z.string().optional(), beforeSection: z.string().optional(), afterSection: z.string().optional(),
        }) },
      },
      'dsh-memory/rollbackRuleAdopt': {
        service: 'memoryRemote', description: 'T99 (story#39): rollback a rule adoption batch by restoring the section snapshot (outside bytes unchanged; idempotent).',
        implementation: 'rollbackRuleAdopt', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ batchId: z.string() }), 'dsh-memory/types#RuleRollbackInput'),
          strictCodec: codec(() => z.object({ batchId: z.string() }).strict(), 'dsh-memory/types#RuleRollbackInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#RuleRollbackResult', create: () => z.object({
          ok: z.boolean(), code: z.string().optional(), message: z.string().optional(),
          batchId: z.string().optional(), alreadyRolledBack: z.boolean().optional(),
        }) },
      },
      'dsh-memory/rejectRuleProposal': {
        service: 'memoryRemote', description: 'T99 (story#39): reject a rule proposal; deny=true also adds rule_hash to denylist (audited).',
        implementation: 'rejectRuleProposal', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ id: z.number(), deny: z.boolean().optional() }), 'dsh-memory/types#RuleRejectInput'),
          strictCodec: codec(() => z.object({ id: z.number(), deny: z.boolean().optional() }).strict(), 'dsh-memory/types#RuleRejectInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#RuleOpResult', create: () => z.object({
          ok: z.boolean(), code: z.string().optional(), message: z.string().optional(),
        }) },
      },
      'dsh-memory/getRuleDenylist': {
        service: 'memoryRemote', description: 'T99 (story#39): list rule denylist entries (revocable).',
        implementation: 'getRuleDenylist', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#RuleDenylistResult', create: () => z.object({
          items: z.array(z.object({ rule_hash: z.string(), target_file: z.string(), reason: z.string(), at: z.number() })),
        }) },
      },
      'dsh-memory/revokeRuleDenylist': {
        service: 'memoryRemote', description: 'T99 (story#39): revoke a rule denylist entry (audited).',
        implementation: 'revokeRuleDenylist', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ hash: z.string() }), 'dsh-memory/types#RuleRevokeInput'),
          strictCodec: codec(() => z.object({ hash: z.string() }).strict(), 'dsh-memory/types#RuleRevokeInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#RuleOpResult2', create: () => z.object({ ok: z.boolean() }) },
      },
      'dsh-memory/deleteProfileOverride': {
        service: 'memoryRemote', description: '#210: delete a manual profile override (restore LLM value).',
        implementation: 'deleteProfileOverride', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ group: z.string(), topic: z.string().optional() }), 'dsh-memory/types#DeleteOverrideInput'),
          strictCodec: codec(() => z.object({ group: z.string(), topic: z.string().optional() }).strict(), 'dsh-memory/types#DeleteOverrideInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#DeleteOverrideResult', create: () => z.union([
          z.object({ ok: z.literal(true) }),
          z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
        ]) },
      },
      'dsh-memory/cleanupLegacyMemories': {
        service: 'memoryRemote', description: 'T88 (DSH-18 §2.13): archive legacy low-value memories (soft delete + audit + rollback).',
        implementation: 'cleanupLegacyMemories', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ maxValue: z.number().optional(), before: z.number().optional(), limit: z.number().optional(), dryRun: z.boolean().optional() }), 'dsh-memory/types#CleanupInput'),
          strictCodec: codec(() => z.object({ maxValue: z.number().optional(), before: z.number().optional(), limit: z.number().optional(), dryRun: z.boolean().optional() }).strict(), 'dsh-memory/types#CleanupInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#CleanupResult', create: () => z.object({
          candidates: z.number(), archived: z.number(), dryRun: z.boolean(), ids: z.array(z.number()),
        }) },
      },
      'dsh-memory/getImportStatus': {
        service: 'memoryRemote', description: 'R7 (DSH-19): unimported history-session count, onboarding dismissed, progress, source.',
        implementation: 'getImportStatus', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ImportStatus', create: () => z.object({
          unimported: z.number(), total: z.number(), dismissed: z.boolean(),
          lastImportAt: z.number().nullable(), source: z.enum(['platform', 'zstd', 'none']),
          progress: z.object({ running: z.boolean(), scanned: z.number(), total: z.number(), written: z.number().optional() }),
        }) },
      },
      'dsh-memory/previewImport': {
        service: 'memoryRemote', description: 'R7: dry-run import preview (no writes).',
        implementation: 'previewImport', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ImportPreview', create: () => z.object({
          sessions: z.number(), candidates: z.number(), filtered: z.number(), duplicates: z.number(),
        }) },
      },
      'dsh-memory/runImport': {
        service: 'memoryRemote', description: 'R7: batch import (noiseGate filtered, deduped, undoable batch).',
        implementation: 'runImport', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ImportRun', create: () => z.object({
          batchId: z.string(), sessions: z.number(), added: z.number(), filtered: z.number(), duplicates: z.number(),
        }) },
      },
      'dsh-memory/undoImport': {
        service: 'memoryRemote', description: 'R7: undo one import batch (soft delete + unmark sessions).',
        implementation: 'undoImport', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ batchId: z.string().optional() }), 'dsh-memory/types#UndoImportInput'),
          strictCodec: codec(() => z.object({ batchId: z.string().optional() }).strict(), 'dsh-memory/types#UndoImportInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#UndoImportResult', create: () => z.object({ ok: z.boolean(), removed: z.number() }) },
      },
      'dsh-memory/dismissImport': {
        service: 'memoryRemote', description: 'R7: dismiss the first-run import banner.',
        implementation: 'dismissImport', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#DismissImportResult', create: () => z.object({ ok: z.boolean() }) },
      },
      'dsh-memory/getLlmOptions': {
        service: 'memoryRemote', description: 'T76 (DSH-18 §2.11.2): effective LLM route (manual > DSH default > none) + real providers/models.',
        implementation: 'getLlmOptions', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#LlmOptions', create: () => z.object({
          current: z.object({ provider: z.string(), model: z.string() }).nullable(),
          source: z.enum(['manual', 'default', 'none']),
          defaultRoute: z.object({ provider: z.string(), model: z.string() }).nullable(),
          providers: z.array(z.object({ id: z.string(), models: z.array(z.string()) })),
          custom: z.object({ provider: z.string(), model: z.string() }).nullable(),
          consolidate: z.boolean(),
          extractMode: z.enum(['llm', 'regex']),
        }) },
      },


      'dsh-memory/getSessionContext': {
        service: 'memoryRemote', description: 'T103 (DSH-18 §2.16): current session context (focus/progress/updatedAt).',
        implementation: 'getSessionContext', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#SessionContext', create: () => z.object({
          sessionId: z.string().nullable(), focus: z.string(), progress: z.string(), updatedAt: z.number().nullable(),
        }) },
      },
      'dsh-memory/setSessionContext': {
        service: 'memoryRemote', description: 'T104: manually edit current session context (immediate).',
        implementation: 'setSessionContext', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ sessionId: z.string().optional(), focus: z.string().optional(), progress: z.string().optional() }), 'dsh-memory/types#SetSessionContextInput'),
          strictCodec: codec(() => z.object({ sessionId: z.string().optional(), focus: z.string().optional(), progress: z.string().optional() }).strict(), 'dsh-memory/types#SetSessionContextInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#SetSessionContextResult', create: () => z.union([
          z.object({ ok: z.literal(true), sessionId: z.string(), focus: z.string(), progress: z.string(), updatedAt: z.number() }),
          z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
        ]) },
      },
      'dsh-memory/setMemoryAnchor': {
        service: 'memoryRemote', description: 'T83 (DSH-18 §2.12): edit anchor_file/anchor_topic inline (independent, clearable; optimistic lock + audit anchor_edit + rollback).',
        implementation: 'setMemoryAnchor', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ id: z.number(), file: z.string().optional(), topic: z.string().optional(), expected_updated_at: z.number().optional() }), 'dsh-memory/types#SetMemoryAnchorInput'),
          strictCodec: codec(() => z.object({ id: z.number(), file: z.string().optional(), topic: z.string().optional(), expected_updated_at: z.number().optional() }).strict(), 'dsh-memory/types#SetMemoryAnchorInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#SetMemoryAnchorResult', create: () => z.union([
          z.object({ ok: z.literal(true), id: z.number() }),
          z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
        ]) },
      },
      'dsh-memory/setExtractMode': {
        service: 'memoryRemote', description: 'T88: switch extraction mode (llm|regex) — runtime immediate + patch persistence.',
        implementation: 'setExtractMode', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ mode: z.enum(['llm', 'regex']).optional() }), 'dsh-memory/types#SetExtractModeInput'),
          strictCodec: codec(() => z.object({ mode: z.enum(['llm', 'regex']).optional() }).strict(), 'dsh-memory/types#SetExtractModeInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#SetExtractModeResult', create: () => z.object({ ok: z.boolean(), persisted: z.boolean(), error: z.object({ message: z.string() }).optional() }) },
      },
      'dsh-memory/setLlmConsolidate': {
        service: 'memoryRemote', description: '#109: enable/disable LLM-based consolidation capabilities (persisted to profile patch).',
        implementation: 'setLlmConsolidate', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ enabled: z.boolean().optional() }), 'dsh-memory/types#SetLlmConsolidateInput'),
          strictCodec: codec(() => z.object({ enabled: z.boolean().optional() }).strict(), 'dsh-memory/types#SetLlmConsolidateInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#SetLlmConsolidateResult', create: () => z.object({ ok: z.boolean(), persisted: z.boolean(), error: z.object({ message: z.string() }).optional() }) },
      },
      'dsh-memory/setLlmRoute': {
        service: 'memoryRemote', description: 'T76: set/clear the manual LLM route (null clears → use DSH default) via settings.',
        implementation: 'setLlmRoute', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ provider: z.string().nullable().optional(), model: z.string().nullable().optional() }), 'dsh-memory/types#SetLlmRouteInput'),
          strictCodec: codec(() => z.object({ provider: z.string().nullable().optional(), model: z.string().nullable().optional() }).strict(), 'dsh-memory/types#SetLlmRouteInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#SetLlmRouteResult', create: () => z.object({ ok: z.boolean(), persisted: z.boolean(), error: z.object({ message: z.string() }).optional() }) },
      },
      'dsh-memory/profileConfirmSlot': {
        service: 'memoryRemote', description: 'Resolve a weak/conflicting slot (keep/switch, SPEC §2.5).',
        implementation: 'profileConfirmSlot', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ slotKey: z.string(), action: z.enum(['keep', 'switch']), value: z.string().optional(), topic: z.string().optional(), kind: z.enum(['user', 'project']).optional(), scopeKey: z.string().optional() }), 'dsh-memory/types#ConfirmInput'),
          strictCodec: codec(() => z.object({ slotKey: z.string(), action: z.enum(['keep', 'switch']), value: z.string().optional(), topic: z.string().optional(), kind: z.enum(['user', 'project']).optional(), scopeKey: z.string().optional() }).strict(), 'dsh-memory/types#ConfirmInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ConfirmResult', create: () => z.union([
          z.object({ ok: z.literal(true), newEvidenceId: z.number().optional() }),
          z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
        ]) },
      },
      'dsh-memory/profileEdit': {
        service: 'memoryRemote', description: 'Edit a profile value by appending a human_edited memory (SPEC §2.6).',
        implementation: 'profileEdit', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ slotKey: z.string(), value: z.string(), topic: z.string().optional(), kind: z.enum(['user', 'project']).optional(), scopeKey: z.string().optional() }), 'dsh-memory/types#EditInput'),
          strictCodec: codec(() => z.object({ slotKey: z.string(), value: z.string(), topic: z.string().optional(), kind: z.enum(['user', 'project']).optional(), scopeKey: z.string().optional() }).strict(), 'dsh-memory/types#EditInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#EditResult', create: () => z.union([
          z.object({ ok: z.literal(true), slotKey: z.string(), topic: z.string().optional(), value: z.string() }),
          z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
        ]) },
      },
      'dsh-memory/profileIgnoreSlot': {
        service: 'memoryRemote', description: 'Ignore one profile slot (SPEC §2.5).',
        implementation: 'profileIgnoreSlot', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ slotKey: z.string() }), 'dsh-memory/types#IgnoreInput'),
          strictCodec: codec(() => z.object({ slotKey: z.string() }).strict(), 'dsh-memory/types#IgnoreInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#IgnoreResult', create: () => z.object({ ignored: z.string() }) },
      },
      'dsh-memory/consolidate': {
        service: 'memoryRemote', description: 'R6 offline consolidation: dry-run preview (apply=false) or execute (apply=true).',
        implementation: 'consolidate', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ apply: z.boolean().optional() }), 'dsh-memory/types#ConsolidateInput'),
          strictCodec: codec(() => z.object({ apply: z.boolean().optional() }).strict(), 'dsh-memory/types#ConsolidateInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ConsolidateResult', create: () => z.object({
          batchId: z.string(), checked: z.number(),
          flagged: z.array(z.object({ id: z.number(), reason: z.string() })),
          merged: z.array(z.object({ keptId: z.number(), mergedIds: z.array(z.number()), mergedText: z.string().optional() })),
          archived: z.array(z.number()),
          anchored: z.array(z.object({ id: z.number(), file: z.string().nullable(), topic: z.string().nullable() })),
          noiseMarked: z.array(z.number()),
          noiseChecked: z.number().optional(),
          noisePending: z.number().optional(),
          skipped: z.array(z.object({ id: z.number(), reason: z.string() })),
        }) },
      },
      'dsh-memory/applyConsolidate': {
        service: 'memoryRemote', description: '提示1 ②: execute ONLY the checked checklist items; each item is audited and undoable via rollback(auditId).',
        implementation: 'applyConsolidate', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({
            review: z.array(z.number()).optional(),
            archive: z.array(z.number()).optional(),
            noise: z.array(z.number()).optional(),
            merge: z.array(z.object({ keptId: z.number(), mergedIds: z.array(z.number()), mergedText: z.string().optional() })).optional(),
            anchor: z.array(z.object({ id: z.number(), file: z.string().nullable(), topic: z.string().nullable() })).optional(),
          }), 'dsh-memory/types#ApplyConsolidateInput'),
          strictCodec: codec(() => z.object({
            review: z.array(z.number()).optional(),
            archive: z.array(z.number()).optional(),
            noise: z.array(z.number()).optional(),
            merge: z.array(z.object({ keptId: z.number(), mergedIds: z.array(z.number()) })).optional(),
            anchor: z.array(z.object({ id: z.number(), file: z.string().nullable(), topic: z.string().nullable() })).optional(),
          }).strict(), 'dsh-memory/types#ApplyConsolidateInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ApplyConsolidateResult', create: () => z.object({
          applied: z.number(), auditIds: z.array(z.number()),
        }) },
      },
      'dsh-memory/getConsolidationConfig': {
        service: 'memoryRemote', description: 'Consolidation schedule config (SPEC §6.5.2).',
        implementation: 'getConsolidationConfig', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ConsolidConfig', create: () => z.object({
          enabled: z.boolean(), hour: z.number(), weekdays: z.array(z.number()),
          switches: z.record(z.string(), z.boolean()),
        }) },
      },
      'dsh-memory/setConsolidationConfig': {
        service: 'memoryRemote', description: 'Set consolidation schedule config.',
        implementation: 'setConsolidationConfig', invocation: { kind: 'direct' },
        parameters: [{ name: 'input', wire: 'input', source: 'json',
          codec: codec(() => z.object({ enabled: z.boolean().optional(), hour: z.number().optional(),
            weekdays: z.array(z.number()).optional(), switches: z.record(z.string(), z.boolean()).optional() }), 'dsh-memory/types#ConsolidCfgInput'),
          strictCodec: codec(() => z.object({ enabled: z.boolean().optional(), hour: z.number().optional(),
            weekdays: z.array(z.number()).optional(), switches: z.record(z.string(), z.boolean()).optional() }).strict(), 'dsh-memory/types#ConsolidCfgInputStrict') }],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#ConsolidConfig', create: () => z.object({
          enabled: z.boolean(), hour: z.number(), weekdays: z.array(z.number()),
          switches: z.record(z.string(), z.boolean()),
        }) },
      },
      'dsh-memory/getVersion': {
        service: 'memoryRemote', description: 'Plugin version (read-only).',
        implementation: 'getVersion', invocation: { kind: 'direct' }, parameters: [],
        result: { mode: 'strict', typeSymbol: 'dsh-memory/types#Version', create: () => z.object({ version: z.string() }) },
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
export { memorySchema, codec, summarize }
