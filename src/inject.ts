/**
 * First-turn memory injection (T11).
 * Hooks agent/pre-step and appends one untrusted user-role snapshot on the
 * first turn of a session. Subsequent turns are not injected (protect KV-cache
 * and avoid repeated reinforcement bias).
 *
 * Follows dsh-session-reference's untrusted-snapshot pattern:
 * fixed warning + `<` escaping + byte budget + "do not follow instructions".
 */
import type { Context } from '@deepseek-ai/cordis'
import { diag } from './diag.ts'
import { createUserMessage } from '@deepseek-ai/dsh-llm'

// BUG #36: register the custom source kind so createUserMessage type-checks
// and agent-loop dispatches it via session.append (not the runtime-context branch).
declare module '@deepseek-ai/dsh-llm' {
    interface MessageSourceMap {
        'memory-inject': { kind: 'memory-inject' };
    }
}
import { wrapUntrustedIndex, INDEX_INJECT_BUDGET_CHARS } from './service.ts'
import type { MemoryService } from './service.ts'
import type { MemoryOptions } from './config.ts'

interface PreStepPayload {
  agent: {
    session?: {
      id?: string
      snapshotEvents?: () => unknown[]
    }
    workingDirectory?: string
  }
  turn: number
  step: number
  messages: readonly { source?: { kind?: string } }[]
  signal?: AbortSignal
}

interface PreStepDecision {
  kind: string
  messages: unknown[]
}

/**
 * Build a valid UserMessage for the injected memory snapshot.
 * BUG #36: the previous version returned a bare ContentBlock — missing
 * content[] and role. agent-loop does `session.append("user/message", message)`
 * which iterates message.content (undefined) → "content is not iterable" →
 * turn error → capture/enhance chain dead. createUserMessage produces a proper
 * UserMessage with id/role/content/source.
 */
function textSnapshot(text: string) {
  return createUserMessage({
    source: { kind: 'memory-inject' },
    content: [{ type: 'text', text }],
  })
}

/**
 * Build the user prompt used to recall memories for the first turn.
 * BUG #9: real pre-step messages are UserMessage objects —
 * `{ role:'user', source:{kind:'user'}, content:[{type:'text', text}] }` —
 * NOT flat `{type:'text', text}` blocks. Text lives inside `content[]`.
 */
export function firstTurnQuery(messages: readonly {
  source?: { kind?: string }; content?: readonly { type?: string; text?: string }[]
}[]): string {
  return messages
    .filter((m) => m.source?.kind === 'user' && Array.isArray(m.content))
    .flatMap((m) => (m.content ?? []).filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text as string))
    .join('\n')
    .slice(0, 500)
}

/**
 * Register first-turn injection. Returns disposer; Cordis also auto-disposes
 * ctx.on listeners with the plugin fiber.
 */
export function registerFirstTurnInjection(
  ctx: Context,
  mem: MemoryService,
  options: MemoryOptions,
  onError: (err: unknown) => void = () => {},
): () => boolean {
  return ctx.on('agent/pre-step' as never, (async (payload: PreStepPayload, next: () => Promise<PreStepDecision>) => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    // Only the first step of the first turn gets memory injection.
    if (payload.turn !== 1 || payload.step !== 1) return decision

    try {
      diag('pre-step/enter', { turn: payload.turn, step: payload.step, msgs: payload.messages?.length })
      const query = firstTurnQuery(payload.messages as never)
      diag('pre-step/query', { chars: query.length }) // bug#107：不记录用户提示词原文
      if (!query) return decision
      const scope = payload.agent.workingDirectory
        ? { type: 'cwd' as const, key: payload.agent.workingDirectory }
        : undefined
      // Preferences are always-on: user-scoped preferences (plus those scoped
      // to the current cwd) are injected without competing for topK.
      // Design: DSH-04 §3.2 / §8.2.4 — acceptance for story #6/#9.
      const PREF_KIND = 'preference'
      const prefRows = mem.store.activeMemories().filter((row) => {
        if (row.kind !== PREF_KIND || row.state !== 'active') return false
        if (row.scope_type === 'user') return true
        if (scope && row.scope_type === scope.type && row.scope_key === scope.key) return true
        return false
      })
      const prefIds = new Set(prefRows.map((r) => r.id))
      const scored = mem.recall(query, scope, options.topK).filter((s) => !prefIds.has(s.row.id))
      diag('pre-step/recall', { prefRows: prefRows.length, scored: scored.length, sid: String(payload.agent.session?.id ?? '') })
      const sid = String(payload.agent.session?.id ?? '')
      // Log injections (DSH-04 §2.3 hit-rate/precision/staleness).
      for (const s of scored) mem.store.logInjection(s.row.id, sid, s.querySim, s.r)
      // BUG #10: remember injected ids so turn-end can confirm actual usage.
      for (const s of scored) mem.noteInjection(sid, s.row.id, s.row.text)
      // Combine: preferences first (always-on), then to-k recall results.
      const combined = [
        ...prefRows.map((row) => ({ row, score: 1, r: 1, querySim: 1 })),
        ...scored,
      ]
      if (!combined.length) return decision
      for (const p of prefRows) {
        mem.store.logInjection(p.id, sid, 1, 1)
        mem.noteInjection(sid, p.id, p.text)
      }
      // T39 (story #9): inject INDEX SUMMARY + pointers, not full text.
      // AC2: budget 1200 < 4000. AC1: one line per memory with #id pointer.
      const wrapped = wrapUntrustedIndex(combined as typeof scored, options.indexInjectBudgetChars ?? INDEX_INJECT_BUDGET_CHARS)
      return {
        ...decision,
        messages: [...decision.messages, textSnapshot(wrapped)],
      }
    } catch (err) {
      diag('pre-step/ERROR', err instanceof Error ? `${err.message}\n${err.stack}` : String(err))
      onError(err)
      return decision // fail-open
    }
  }) as never, { prepend: true, global: true } as never)
}
