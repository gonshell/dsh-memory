/**
 * Native RPC transport for the visualization API.
 *
 * Transports, chosen by真机 evidence (bugs #5/#7/#9/#32/#33):
 * - EMPTY-payload endpoints (listMemories/getStats/...) use exact Fetch routes
 *   (`ctx.connection.fetch.register`) — verified working on the proxy since
 *   v0.2.2.
 * - PARAMETERISED endpoints go through the **Typert Gateway** (`dsh-api-gateway`
 *   intercepts /api and dispatches every endpoint claimed by a registered
 *   Typert descriptor). Their Fetch routes were REMOVED in v0.4.5: exact-route
 *   + non-empty payload hangs on the proxy (bugs #5/#7/#32), and the gateway
 *   requires the client payload to be exactly `{ args: {...named} }`.
 * - NEVER register a `/api` rpc.interceptor from a plugin: the gateway already
 *   owns it and `registerInterceptor` throws inside an effect body, which
 *   fails the plugin fiber and takes the whole web down (v0.4.4 incident).
 */
import type { Context } from '@deepseek-ai/cordis'
import type { MemoryRemote } from './rpc.ts'

const PREFIX = 'dsh-memory'

/** Endpoints served through exact Fetch routes (empty-payload, proxy-verified). */
export const FETCH_ENDPOINTS = ['listMemories', 'getStats', 'getDiagnostics', 'getHitTrend', 'getRecentSnippets'] as const
/** Endpoints dispatched by the Typert Gateway (payload = {args:{...}}). */
export const GATEWAY_ENDPOINTS = ['getMemory', 'getHitHistory', 'getAudit', 'previewRecall', 'mutateMemory', 'rollback'] as const

type Endpoint = typeof FETCH_ENDPOINTS[number] | typeof GATEWAY_ENDPOINTS[number]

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

/** Register the Fetch routes for empty-payload endpoints only. */
export function registerHttpRoutes(ctx: Context, remote: MemoryRemote): () => void {
  const connection: ConnectionLike | undefined = (ctx as unknown as { connection?: ConnectionLike }).connection
  const disposers: (() => Promise<void> | void)[] = []
  const dispatch = makeDispatch(remote)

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
  // Parameterised endpoints are dispatched by the Typert Gateway via the
  // descriptors registered in rpc.ts — deliberately NO Fetch route here
  // (non-empty payload on an exact route hangs on the proxy) and NO
  // rpc.intercept (the gateway owns /api; a second interceptor fails the
  // plugin fiber and kills the whole web — v0.4.4 incident).

  return () => { for (const d of disposers) { try { void d() } catch { /* fail-open */ } } }
}

export const HTTP_ENDPOINTS = [...FETCH_ENDPOINTS, ...GATEWAY_ENDPOINTS]
