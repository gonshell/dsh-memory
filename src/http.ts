/**
 * Native RPC transport for the visualization API.
 *
 * Two transports, chosen by真机 evidence (bugs #5/#7 and the 2026-11-21 proxy
 * observations):
 * - EMPTY-payload endpoints (listMemories/getStats/...) use exact Fetch routes
 *   (`ctx.connection.fetch.register`) — verified working on the proxy since
 *   v0.2.2. Keep them there.
 * - PARAMETERISED endpoints (getMemory/previewRecall/mutateMemory/...) hang on
 *   the proxy when invoked through exact Fetch routes with a non-empty JSON
 *   payload (observed for getMemory/listMemories-with-params across v0.3.1~
 *   v0.4.3). They now go through `ctx.connection.rpc.intercept('/api', ...)`,
 *   the official shared-channel interceptor (same mechanism as the native
 *   workspace router): Connection decodes the envelope and hands the handler a
 *   parsed payload, and the handler returns the { ok, value } result directly.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { MemoryRemote } from './rpc.ts'

const PREFIX = 'dsh-memory'

/** Endpoints served through exact Fetch routes (empty-payload, proxy-verified). */
export const FETCH_ENDPOINTS = ['listMemories', 'getStats', 'getDiagnostics', 'getHitTrend', 'getRecentSnippets'] as const
/** Endpoints served through the shared-channel RPC interceptor (parameterised). */
export const INTERCEPT_ENDPOINTS = ['getMemory', 'getHitHistory', 'getAudit', 'previewRecall', 'mutateMemory', 'rollback'] as const

type Endpoint = typeof FETCH_ENDPOINTS[number] | typeof INTERCEPT_ENDPOINTS[number]

/** Minimal structural types of ctx.connection (rc.1). */
interface FetchRoute {
  path: string
  methods: readonly string[]
  requestBody: 'buffered' | 'stream'
  fetch: (request: Request) => Promise<Response>
}
interface ConnectionLike {
  fetch?: { register(route: FetchRoute): () => Promise<void> | void }
  rpc?: { intercept?(channel: '/api', matches: (endpoint: string) => boolean, handler: (endpoint: string, payload: unknown, signal: AbortSignal) => Promise<{ ok: boolean; value?: unknown; error?: { message: string } }>): () => Promise<void> | void }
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

/** Shared dispatch: endpoint -> MemoryRemote business method. */
function makeDispatch(remote: MemoryRemote) {
  return async (endpoint: Endpoint, payload: unknown): Promise<unknown> => {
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
}

/**
 * Register both transports. Returns a disposer that unregisters everything.
 * `ctx.connection` may be absent in some compositions -> fail-open (no routes).
 */
export function registerHttpRoutes(ctx: Context, remote: MemoryRemote): () => void {
  const connection: ConnectionLike | undefined = (ctx as unknown as { connection?: ConnectionLike }).connection
  const disposers: (() => Promise<void> | void)[] = []
  const dispatch = makeDispatch(remote)

  // 1) Exact Fetch routes for empty-payload endpoints (proxy-verified path).
  const fetchReg = connection?.fetch?.register
  const fetchSelf = connection?.fetch
  if (typeof fetchReg === 'function' && fetchSelf) {
    for (const endpoint of FETCH_ENDPOINTS) {
      disposers.push(fetchReg.call(fetchSelf, {
        path: `/api/${PREFIX}/${endpoint}`,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: managementFetch(endpoint, dispatch),
      }))
    }
  }

  // 2) Shared-channel interceptor for parameterised endpoints (Connection
  //    decodes the envelope itself; non-empty payloads never hit the Fetch
  //    exact-route path that hangs on the proxy).
  const intercept = connection?.rpc?.intercept
  const rpcSelf = connection?.rpc
  if (typeof intercept === 'function' && rpcSelf) {
    const matches = (endpoint: string) =>
      INTERCEPT_ENDPOINTS.some((ep) => endpoint === `${PREFIX}/${ep}`)
    disposers.push(intercept.call(rpcSelf, '/api', matches, async (endpoint: string, payload: unknown, _signal: AbortSignal) => {
      const ep = endpoint.slice(PREFIX.length + 1) as Endpoint
      return await dispatch(ep, payload) as { ok: boolean; value?: unknown; error?: { message: string } }
    }))
  }

  return () => { for (const d of disposers) { try { void d() } catch { /* fail-open */ } } }
}

export const HTTP_ENDPOINTS = [...FETCH_ENDPOINTS, ...INTERCEPT_ENDPOINTS]
