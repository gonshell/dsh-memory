/**
 * dsh-memory Typert HOST face artifact (story #17 / bugs #32/#33).
 * dsh-typert-loader imports this `./typert` export in the HOST realm and
 * registers the TYPERT manifest into ctx.typert — the only registration path
 * visible to dsh-api-gateway's endpoint claims (plugin-scope registration is
 * realm-isolated and invisible to the gateway).
 */
import { createMemoryRemoteInfo } from './typert-spec.ts'

const info = createMemoryRemoteInfo()

export const TYPERT = {
  package: info.package,
  face: 'host' as const,
  schemas: [] as { name: string; create: () => unknown }[],
  invocations: info.descriptors,
}
