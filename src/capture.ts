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

/** T41 (story #40): navigation anchor extracted from the turn context. */
export interface NavigationAnchor {
  file?: string | null
  topic?: string | null
}

/** Extract file anchors (paths with extensions) from text. */
export function extractFileAnchors(text: string): string[] {
  return [...new Set((text.match(/[\w./~-]+\.(?:ts|tsx|js|mjs|py|md|json|ya?ml|yml|css|html|sql|sh)\b/g) ?? []).map((p) => p.replace(/^\.\//, '')))].slice(0, 3)
}

/** Derive a topic anchor: the most frequent non-stopword noun-ish token. */
const STOPWORDS = new Set(['决定', '统一', '使用', '以后', '总是', '不要', '问题', '需要', '我们', '这个', '那个', '还有', '并且', '因为', '所以'])
export function deriveTopicAnchor(text: string): string | null {
  const tokens = (text.match(/[\p{L}\p{N}_]{2,}/gu) ?? []).filter((t) => !STOPWORDS.has(t) && t.length >= 2)
  if (!tokens.length) return null
  return tokens.sort((a, b) => b.length - a.length)[0]
}

export interface CapturedTurn {
  sessionId: string
  turn: number
  /** T63: workspace root of the session (SPEC §3.1)；null → user scope. */
  cwd?: string
  /** Human prompt text of the turn. */
  human: string
  /** Assistant visible text of the turn. */
  assistant: string
  capturedAt: number
}

export type ExtractFn = (turn: CapturedTurn) => void | Promise<void>
/** BUG #10: called at turn end with the session id and assistant text, so the
 * service can confirm which injected memories were actually used in the answer. */
export type TurnEndFn = (sessionId: string, assistantText: string) => void

/** Patterns that must never enter memory (BUG #17: expanded credential formats). */
const SECRET_RE = /(?:KEY|PASSWORD|SECRET|TOKEN|PWD|PASSWD)\s*[:=]\s*\S+/gi
// Common API-key / token prefixes (OpenAI sk-, GitHub ghp_/gho_/ghu_/ghs_/ghr_,
// AWS AKIA..., Slack xox..., generic Bearer tokens).
const CREDENTIAL_RE = /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|Bearer\s+[A-Za-z0-9._~+/=-]{16,})/g
const PRIVATE_RE = /<private>[\s\S]*?<\/private>/gi

/** Strip sensitive content from a text block. Returns null if nothing safe remains. */
export function sanitizeText(input: string): string | null {
  let text = input.replace(PRIVATE_RE, '')
  text = text.replace(SECRET_RE, '[redacted]')
  text = text.replace(CREDENTIAL_RE, '[redacted]')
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
  seq?: number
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
  /** T63 (SPEC §3.1): session header carries the validated workspace cwd. */
  header?: { cwd?: string }
  /** BUG #48: rc.1 marks the zero-arg overload @deprecated — use ranged reads. */
  snapshotEvents?: (fromSeq?: number, toSeqExclusive?: number) => readonly SessionEventLike[]
}

/**
 * Register the capture listener. Returns a disposer (Cordis also auto-disposes
 * ctx.on listeners with the plugin fiber).
 */
export function registerCapture(
  ctx: Context,
  extract: ExtractFn,
  onError: (err: unknown) => void = () => {},
  onTurnEnd?: TurnEndFn,
): () => boolean {
  const queue: CapturedTurn[] = []
  let draining = false
  // BUG #11: per-session cursor — only read events newer than the last turn end,
  // so resume/long sessions never re-capture historical user messages.
  const lastSeq = new Map<string, number>()

  const drain = () => {
    if (draining) return
    draining = true
    // Yield off the sync event path; process one turn per tick to avoid stalls.
    setImmediate(() => {
      const turn = queue.shift()
      draining = false
      if (!turn) return
      try {
        // BUG #10: confirm which injected memories were actually used, then extract.
        if (onTurnEnd) onTurnEnd(turn.sessionId, turn.assistant)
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
    if (!data) return
    // BUG #31/#8: rc.1 puts the reason under data.reason.kind, not data.kind.
    // Accept both shapes (real + legacy) so capture works on rc.1 and tests.
    const reason = (data as { reason?: { kind?: string }; kind?: string }).reason ?? data
    if (reason?.kind !== 'completed') return

    const sid = String(session.id ?? '')
    const cursor = lastSeq.get(sid) ?? 0
    let human = ''
    let assistant = ''
    try {
      // BUG #48: ranged read (fromSeq=cursor) instead of full-log enumeration
      // inside the synchronous hook — 20 万事件会话上从 161ms 降到 O(本轮)。
      // 仍保留 seq 过滤作为 runtime 未传 fromSeq 语义时的兜底。
      const events = session.snapshotEvents?.(cursor) ?? []
      const fresh = events.filter((e) => e.seq == null || e.seq > cursor)
      for (const e of fresh) {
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
      // Advance cursor to this turn's end seq (or max observed seq).
      if (event.seq != null) lastSeq.set(sid, event.seq)
      else {
        const maxSeq = fresh.reduce((m, e) => Math.max(m, e.seq ?? 0), 0)
        if (maxSeq > cursor) lastSeq.set(sid, maxSeq)
      }
    } catch (err) {
      onError(err)
      return
    }
    if (!human && !assistant) return

    queue.push({
      sessionId: sid,
      turn: Number(data.turn ?? 0),
      // T63 (SPEC §3.1): workspace cwd from the session header.
      cwd: session.header?.cwd,
      human,
      assistant,
      capturedAt: Date.now(),
    })
    drain()
  }) as never, { global: true } as never)
}
