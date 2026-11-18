/**
 * Turn capture (T1) — subscribe to session/event, enqueue completed turns.
 *
 * AGENTS.md rule 4: session/event is a SYNC hook — only enqueue here; no
 * extraction/model calls/blocking IO inside the listener. A setImmediate
 * consumer drains the queue asynchronously.
 *
 * Sensitive content is filtered before enqueue (AGENTS.md rule 8):
 * `<private>` blocks and KEY|PASSWORD|SECRET|TOKEN patterns are dropped.
 */
import type { Context } from '@deepseek-ai/cordis'

export interface CapturedTurn {
  sessionId: string
  turn: number
  /** Human prompt text of the turn. */
  human: string
  /** Assistant visible text of the turn. */
  assistant: string
  capturedAt: number
}

export type ExtractFn = (turn: CapturedTurn) => void | Promise<void>

/** Patterns that must never enter memory. */
const SECRET_RE = /(?:KEY|PASSWORD|SECRET|TOKEN)\s*[:=]\s*\S+/i
const PRIVATE_RE = /<private>[\s\S]*?<\/private>/gi

/** Strip sensitive content from a text block. Returns null if nothing safe remains. */
export function sanitizeText(input: string): string | null {
  let text = input.replace(PRIVATE_RE, '')
  text = text.replace(SECRET_RE, '[redacted]')
  text = text.trim()
  return text.length ? text : null
}

/** Extract plain text from ContentBlock-like array (text blocks only). */
export function blocksToText(blocks: readonly TextBlockLike[] | undefined): string {
  if (!blocks) return ''
  return blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text as string)
    .join('\n')
}

interface TextBlockLike {
  type: string
  text?: string
}

interface MessageLike {
  content?: readonly TextBlockLike[]
  source?: { kind?: string }
}

interface SessionEventLike {
  type: string
  data?: {
    kind?: string
    turn?: number
    content?: readonly TextBlockLike[]
    source?: { kind?: string }
    message?: MessageLike
  }
}

interface SessionLike {
  id?: string | number
  snapshotEvents?: () => readonly SessionEventLike[]
}

/**
 * Register the capture listener. Returns a disposer (Cordis also auto-disposes
 * ctx.on listeners with the plugin fiber).
 */
export function registerCapture(
  ctx: Context,
  extract: ExtractFn,
  onError: (err: unknown) => void = () => {},
): () => boolean {
  const queue: CapturedTurn[] = []
  let draining = false

  const drain = () => {
    if (draining) return
    draining = true
    // Yield off the sync event path; process one turn per tick to avoid stalls.
    setImmediate(() => {
      const turn = queue.shift()
      draining = false
      if (!turn) return
      try {
        void Promise.resolve(extract(turn)).catch(onError)
      } catch (err) {
        onError(err)
      }
      if (queue.length) drain()
    })
  }

  return ctx.on('session/event', ((session: SessionLike, event: SessionEventLike) => {
    if (event.type !== 'turn/end') return
    const data = event.data
    if (!data || (data as { kind?: string }).kind !== 'completed') return

    let human = ''
    let assistant = ''
    try {
      const events = session.snapshotEvents?.() ?? []
      for (const e of events) {
        if (e.type === 'user/message') {
          // Only genuine human prompts (source kind 'user'); ignore injected context.
          if (e.data?.source?.kind !== 'user') continue
          const text = sanitizeText(blocksToText(e.data?.content))
          if (text) human += (human ? '\n' : '') + text
        } else if (e.type === 'assistant/message') {
          const text = sanitizeText(blocksToText(e.data?.message?.content))
          if (text) assistant += (assistant ? '\n' : '') + text
        }
      }
    } catch (err) {
      onError(err)
      return
    }
    if (!human && !assistant) return

    queue.push({
      sessionId: String(session.id ?? ''),
      turn: Number(data.turn ?? 0),
      human,
      assistant,
      capturedAt: Date.now(),
    })
    drain()
  }) as never)
}
