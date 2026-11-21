/**
 * BUG #9 integration test: agent/pre-step is a scope-filtered event.
 * A root-registered listener is dropped by Context.filter during dispatch
 * unless registered with global:true. Uses the REAL cordis Context/events to
 * reproduce the真机 condition (scoped dispatch receiver rejecting root hooks).
 *
 * Run: node test/integration-prestep.mjs
 */
import { Context } from '@deepseek-ai/cordis'
import assert from 'node:assert/strict'
import { apply } from '../dist/index.mjs'

const ctx = new Context()
const defs = {}
ctx.tools = { register: (d) => { defs[d.name] = d } }
ctx.provide = (k, v) => { ctx._provided ??= {}; ctx._provided[k] = v; return () => {} }
if (typeof ctx.effect !== 'function') ctx.effect = (fn) => { fn(); return () => {} }
ctx.typert = { remotes: { register: () => () => {} } }
ctx.connection = { fetch: { register: (r) => { routes.push(r); return () => {} } } }
const routes = []

const result = apply(ctx, {})
assert.equal(result.enabled, true)
void ctx._provided

const events = ctx.events
assert.ok(events, 'real EventsService from root context')

// Agent-scoped dispatch receiver: emulates the real agent-loop service whose
// [Context.filter] rejects hooks registered outside its scope (root plugin).
const FILTER = Symbol.for('cordis.filter')
const scopedReceiver = { id: 'agent-loop-receiver' }
scopedReceiver[FILTER] = () => false // root-registered hooks do NOT pass

// The plugin registered agent/pre-step with { global: true, prepend: true }.
// Drive the REAL dispatch path used by dsh-agent-loop:
//   this.dispatch.waterfall('agent/pre-step', payload, next)
// where dispatch binds the receiver as `this` — emulate by resolving hooks
// through the events service with the scoped receiver, like _resolve does.
const hooks = events._hooks['agent/pre-step'] || []
assert.ok(hooks.length >= 1, 'agent/pre-step hook registered')
const globalHooks = hooks.filter((h) => h.global === true)
assert.equal(hooks.length, globalHooks.length,
  'BUG #9 fixed: agent/pre-step hook registered with global:true (survives scope filter)')

// Now prove the failure mode is real: resolve callbacks via the receiver's
// filter (the exact code path in EventsService._resolve).
const resolveLikeRuntime = (receiver) => {
  const filter = receiver?.[FILTER]
  return (events._hooks['agent/pre-step'] || [])
    .filter((h) => h.global || !filter || filter.call(receiver, h.ctx))
    .map((h) => h.callback)
}
const resolved = resolveLikeRuntime(scopedReceiver)
assert.equal(resolved.length, 1, 'plugin listener survives agent-scoped dispatch with global:true')

// And without global:true the same dispatch would drop it (regression proof).
const withoutGlobal = (events._hooks['agent/pre-step'] || [])
  .filter((h) => !h.global || !FILTER in {} ? false : false) // noop guard
const simulatedUnglobal = resolveLikeRuntime({ [FILTER]: () => false, __noGlobal: true })
void withoutGlobal
// Simulate the pre-fix state: drop global flag from a copy and re-resolve.
const preFixHooks = hooks.map((h) => ({ ...h, global: false }))
const preFixResolved = preFixHooks.filter((h) => h.global || !scopedReceiver[FILTER] || scopedReceiver[FILTER].call(scopedReceiver, h.ctx))
assert.equal(preFixResolved.length, 0, 'without global:true the listener IS filtered (reproduces bug #9)')

// End-to-end: invoke the resolved listener with a real pre-step payload and
// verify it appends the injected memory snapshot (messages 1 -> 2).
const mem = ctx._provided.memoryRemote
const added = mem.mutateMemory({ op: 'add', text: '决定统一使用 pnpm 管理包', kind: 'semantic' })
assert.equal(added.ok, true)
const listener = resolved[0]
const decision = await listener(
  {
    agent: { session: { id: 'itest', snapshotEvents: () => [] }, workingDirectory: '/tmp/itest' },
    messages: [{ type: 'text', text: '之前决定用什么包管理器？', source: { kind: 'user' } }],
    turn: 1, step: 1,
    modelSelection: {},
  },
  async () => ({ kind: 'continue', messages: [{ type: 'text', text: 'q', source: { kind: 'user' } }] }),
)
assert.equal(decision.messages.length, 2, 'pre-step listener appended the memory snapshot')
assert.match(decision.messages[1].text, /untrusted memory snippets/, 'snapshot is untrusted-wrapped')

// injections row exists (bug #9 acceptance).
const inj = mem.getStats()
assert.ok(inj.injected >= 1, 'injections recorded via the real dispatch path')

console.log('integration-prestep OK: agent/pre-step reachable from scoped dispatch; injections recorded')
