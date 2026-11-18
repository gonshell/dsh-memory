/**
 * Reproducible smoke test for dsh-memory.
 * Run after build:  DSH_MEMORY_DB=/tmp/dsh-memory-smoke/memory.db node test/smoke.mjs
 * No test framework needed; uses plain assertions.
 */
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { apply, name, inject, sanitizeText, blocksToText, extractCandidates, scoreValue } from '../dist/index.mjs'

const DB = process.env.DSH_MEMORY_DB || '/tmp/dsh-memory-smoke/memory.db'
rmSync(DB, { force: true })

assert.equal(name, 'dsh-memory')
assert.deepEqual(inject, ['tools'])

const defs = {}
const listeners = {}
const ctx = {
  tools: { register: (def) => { defs[def.name] = def } },
  on: (name, fn) => { (listeners[name] ??= []).push(fn); return () => true },
}
const result = apply(ctx, {})
assert.equal(result.enabled, true)
assert.deepEqual(Object.keys(defs).sort(), [
  'memory_add', 'memory_correct', 'memory_explain', 'memory_forget', 'memory_pin', 'memory_search',
])
const svc = result.service
const call = (n, a) => defs[n].execute(a, {})

// add
const a = await call('memory_add', { text: '决定使用 SQLite 加 FTS5 存储记忆。', kind: 'semantic', value_score: 0.8 })
assert.equal(a.stored, true)
assert.ok(a.id > 0)

// search (keyword must be present)
const s = await call('memory_search', { query: 'SQLite', topK: 4 })
assert.equal(s.count, 1)
assert.equal(s.results[0].id, a.id)

// explain
const e = await call('memory_explain', { id: a.id, query: 'SQLite' })
assert.match(e.breakdown, /"total"/)

// search with punctuation in query (version number) must not break FTS5 syntax (bug #2)
const v = await call('memory_add', { text: '验证 v0.0.5 修复成功', kind: 'semantic' })
assert.equal((await call('memory_search', { query: 'v0.0.5' })).count, 1)
assert.equal((await call('memory_search', { query: '验证 v0.0.5 修复成功' })).count, 1)

// pin
assert.equal((await call('memory_pin', { id: a.id })).ok, true)
assert.equal(svc.store.get(a.id).tier, 'ltm')

// correct (bi-temporal: old archived, new active)
const c = await call('memory_correct', { id: a.id, text: '决定改用 SQLite 加 FTS5 与 WAL。' })
assert.ok(c.id > a.id)
assert.equal(svc.store.get(a.id).state, 'archived')
assert.match(svc.store.get(c.id).text, /WAL/)

// forget -> not recalled; restore -> recalled
assert.equal((await call('memory_forget', { id: c.id })).ok, true)
assert.equal((await call('memory_search', { query: 'WAL' })).count, 0)
assert.equal(svc.store.restore(c.id), true)
assert.equal((await call('memory_search', { query: 'WAL' })).count, 1)

// anti-bias: reinforce requires used_in_answer
const before = svc.store.get(c.id).reinforcement_count
svc.onRecall(c.id, 3, false)
assert.equal(svc.store.get(c.id).reinforcement_count, before)
svc.onRecall(c.id, 3, true)
assert.equal(svc.store.get(c.id).reinforcement_count, before + 1)

// T1: sensitive content filter
assert.equal(sanitizeText('普通内容 KEY=abc123 这里'), '普通内容 [redacted] 这里')
assert.equal(sanitizeText('前面 <private>密钥 PASSWORD=xyz</private> 后面'), '前面  后面')
assert.equal(sanitizeText('<private>全部私密 TOKEN=abc</private>'), null)
// blocksToText only picks text blocks
assert.equal(blocksToText([{ type: 'text', text: 'A' }, { type: 'reasoning', text: 'B' }, { type: 'text', text: 'C' }]), 'A\nC')

// T3/T4: rule extraction + value scoring
const turn = { sessionId: 's1', turn: 1, capturedAt: Date.now(), human: '决定改用 pnpm 作为包管理器，因为零外部依赖', assistant: '' }
const cands = extractCandidates(turn, 0.3)
assert.ok(cands.length >= 1)
assert.ok(cands.some(c => c.text.includes('决定改用 pnpm') && c.kind === 'semantic'))
assert.ok(cands.every(c => c.valueScore >= 0.3))
// below threshold drops
assert.equal(extractCandidates({ ...turn, human: '今天天气不错' }, 0.3).length, 0)
assert.ok(scoreValue({ kind: 'lesson', length: 20, explicitSignal: true, inHuman: true }) > 0.5)

// T1 end-to-end: drive the session/event listener -> async extract -> store
assert.ok(listeners['session/event']?.length >= 1, 'session/event listener registered')
const captureListener = listeners['session/event'][0]
const fakeSession = {
  id: 'smoke-session',
  snapshotEvents: () => [
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '决定以后都用 bun 安装包，因为快' }] } },
    { type: 'user/message', data: { source: { kind: 'inject' }, content: [{ type: 'text', text: '决定注入的假记忆不应入库' }] } },
    { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '好的' }] } } },
  ],
}
captureListener(fakeSession, { type: 'turn/end', data: { kind: 'completed', turn: 1 } })
await new Promise(r => setTimeout(r, 50)) // wait for setImmediate drain
const captured = await call('memory_search', { query: 'bun' })
assert.equal(captured.count, 1, 'rule-extracted memory from human turn was stored')
assert.equal((await call('memory_search', { query: '注入的假记忆' })).count, 0, 'injected context not captured')

// aborted turns are ignored
const countBefore = svc.store.activeMemories().length
captureListener(fakeSession, { type: 'turn/end', data: { kind: 'aborted', turn: 2 } })
await new Promise(r => setTimeout(r, 50))
assert.equal(svc.store.activeMemories().length, countBefore, 'aborted turn not captured')

// file permission 0600
import { statSync } from 'node:fs'
assert.equal((statSync(DB).mode & 0o777).toString(8), '600')

svc.store.close()
console.log('smoke OK: tools, add/search/explain/pin/correct/forget/restore, anti-bias, 0600, capture/sanitize/extract/score')
