/**
 * Native RPC transport for the visualization API (v0.5.6).
 * ALL endpoints are dispatched by the Typert Gateway (dsh-api-gateway owns
 * the /api rpc.interceptor; descriptors registered via the ./typert host-face
 * artifact that dsh-typert-loader loads in the host realm — bugs #32/#33).
 * Client payload shape: { args: { input: {...} } } (gateway remoteRequest).
 * Exact Fetch routes were removed: non-empty payloads on exact routes hang on
 * the proxy (bugs #5/#7), and the gateway is the platform's main dispatch
 * path (pluginManager etc. all use it).
 */
import type { Context } from '@deepseek-ai/cordis'
import type { MemoryRemote } from './rpc.ts'

const PREFIX = 'dsh-memory'
export const GATEWAY_ENDPOINTS = [
  'listMemories', 'getMemory', 'getHitHistory', 'getStats',
  'previewRecall', 'mutateMemory', 'getDiagnostics', 'getAudit',
  'getHitTrend', 'getRecentSnippets', 'rollback',
] as const

type Endpoint = (typeof GATEWAY_ENDPOINTS)[number]

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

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
 * The gateway dispatches via the descriptors registered by typert-loader in
 * the host realm (typert-host.ts) — no plugin-side route/interceptor
 * registration is needed (and registering an /api interceptor is FORBIDDEN:
 * the gateway owns it; a second one fails the plugin fiber — bug #32).
 * This function exists for symmetry/fail-open and returns a no-op disposer.
 */
export function registerHttpRoutes(ctx: Context, remote: MemoryRemote): () => void {
  void ctx
  void remote
  return () => {}
}

export const HTTP_ENDPOINTS = [...GATEWAY_ENDPOINTS]
