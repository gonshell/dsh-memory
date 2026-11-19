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
import { wrapUntrusted } from './service.ts'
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

function textSnapshot(text: string): { type: 'text'; text: string; source: { kind: string } } {
  return { type: 'text', text, source: { kind: 'user' } }
}

/** Build the user prompt used to recall memories for the first turn. */
export function firstTurnQuery(messages: readonly { type?: string; text?: string; source?: { kind?: string } }[]): string {
  return messages
    .filter((m) => m.source?.kind === 'user' && m.type === 'text' && typeof m.text === 'string')
    .map((m) => m.text as string)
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
      const query = firstTurnQuery(payload.messages as never)
      if (!query) return decision
      const scope = payload.agent.workingDirectory
        ? { type: 'cwd' as const, key: payload.agent.workingDirectory }
        : undefined
      const scored = mem.recall(query, scope, options.topK)
      if (!scored.length) return decision
      // Metrics: log each injected memory with its relevance/retrievability at
      // injection time (DSH-04 §2.3 hit-rate/precision/staleness).
      const sid = String(payload.agent.session?.id ?? '')
      for (const s of scored) {
        mem.store.logInjection(s.row.id, sid, s.querySim, s.r)
      }
      const wrapped = wrapUntrusted(scored, options.injectBudgetChars)
      return {
        ...decision,
        messages: [...decision.messages, textSnapshot(wrapped)],
      }
    } catch (err) {
      onError(err)
      return decision // fail-open
    }
  }) as never, { prepend: true } as never)
}
