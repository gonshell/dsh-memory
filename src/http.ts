/**
 * Native RPC transport for the read-only visualization API (T18).
 * Based on the rc.1 pattern used by dsh-ssh-workspaces (DSH-05 research):
 *   Node:      ctx.connection.fetch.register({ path, methods:["POST"], fetch })
 *   Browser:   ctx.connection.rpc.call("/api", "dsh-memory/<endpoint>", payload, signal)
 * No Typert generator / zod needed on this path (T17 Typert spec stays as backup).
 *
 * Only owner peers reach an exact route; the shared handler enforces trust.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { MemoryRemote } from './rpc.ts'

const RPC_CHANNEL = '/api'
const PREFIX = 'dsh-memory'
const ENDPOINTS = [
  'listMemories', 'getMemory', 'getHitHistory', 'getStats',
  'previewRecall', 'mutateMemory', 'getDiagnostics', 'getAudit',
  'getHitTrend', 'getRecentSnippets', 'rollback',
] as const

type Endpoint = (typeof ENDPOINTS)[number]

/** Minimal structural type of ctx.connection.fetch (rc.1 HostConnectionFetch). */
interface FetchRoute {
  path: string
  methods: readonly string[]
  requestBody: 'buffered' | 'stream'
  fetch: (request: Request) => Promise<Response>
}
interface ConnectionLike {
  fetch?: { register(route: FetchRoute): () => Promise<void> | void }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

/** Build a Fetch handler for one endpoint using the dsh RPC envelope. */
export function managementFetch(endpoint: Endpoint, dispatch: (ep: Endpoint, payload: unknown, signal: AbortSignal) => Promise<unknown> | unknown) {
  return async (request: Request): Promise<Response> => {
    const ct = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (ct !== 'application/json') return new Response('Expected application/json', { status: 415 })
    let raw: unknown
    try { raw = await request.json() } catch { return new Response('Invalid JSON', { status: 400 }) }
    if (!isObject(raw)) return new Response('Invalid request', { status: 400 })
    const envelope = raw
    if (
      envelope.type !== 'client-request' ||
      typeof envelope.rpcId !== 'string' || !envelope.rpcId || envelope.rpcId.length > 128 ||
      envelope.method !== `${PREFIX}/${endpoint}`
    ) return new Response('Invalid RPC envelope', { status: 400 })
    try {
      const result = await dispatch(endpoint, envelope.payload, request.signal)
      return Response.json({ type: 'server-response', rpcId: envelope.rpcId, result })
    } catch {
      // fail-open: never throw out of the transport; return a structured error.
      return Response.json({
        type: 'server-response', rpcId: envelope.rpcId,
        result: { ok: false, error: { message: 'memory service unavailable' } },
      })
    }
  }
}

/**
 * Register the four read-only routes. Returns a disposer that unregisters them.
 * `ctx.connection` may be absent in some compositions -> fail-open (no routes).
 */
export function registerHttpRoutes(ctx: Context, remote: MemoryRemote): () => void {
  const connection = (ctx as unknown as { connection?: ConnectionLike }).connection
  const register = connection?.fetch?.register
  if (typeof register !== 'function') return () => {}

  const dispatch = async (endpoint: Endpoint, payload: unknown): Promise<unknown> => {
    const input = isObject(payload) ? payload : {}
    try {
      let value: unknown
      switch (endpoint) {
        case 'listMemories': value = remote.listMemories(input as never); break
        case 'getMemory': value = remote.getMemory(input as never); break
        case 'getHitHistory': value = remote.getHitHistory(input as never); break
        case 'getStats': value = remote.getStats(); break
        case 'previewRecall': value = remote.previewRecall(input as never); break
        case 'mutateMemory': value = remote.mutateMemory(input as never); break
        case 'getDiagnostics': value = remote.getDiagnostics(); break
        case 'getAudit': value = remote.getAudit(input as never); break
        case 'getHitTrend': value = remote.getHitTrend(); break
        case 'getRecentSnippets': value = remote.getRecentSnippets(); break
        case 'rollback': value = remote.rollback(input as never); break
      }
      return { ok: true, value }
    } catch (err) {
      return { ok: false, error: { message: err instanceof Error ? err.message : 'memory error' } }
    }
  }

  const disposers: (() => Promise<void> | void)[] = []
  for (const endpoint of ENDPOINTS) {
    disposers.push(register.call(connection!.fetch, {
      path: `${RPC_CHANNEL}/${PREFIX}/${endpoint}`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: managementFetch(endpoint, dispatch),
    }))
  }
  return () => { for (const d of disposers) { try { void d() } catch { /* fail-open */ } } }
}

export const HTTP_ENDPOINTS = [...ENDPOINTS]
