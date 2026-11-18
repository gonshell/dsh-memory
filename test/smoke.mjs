/**
 * Reproducible smoke test for dsh-memory.
 * Run after build:  DSH_MEMORY_DB=/tmp/dsh-memory-smoke/memory.db node test/smoke.mjs
 * No test framework needed; uses plain assertions.
 */
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { apply, name, inject } from '../dist/index.mjs'

const DB = process.env.DSH_MEMORY_DB || '/tmp/dsh-memory-smoke/memory.db'
rmSync(DB, { force: true })

assert.equal(name, 'dsh-memory')
assert.deepEqual(inject, ['tools'])

const defs = {}
const ctx = { tools: { register: (def) => { defs[def.name] = def } } }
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

// file permission 0600
import { statSync } from 'node:fs'
assert.equal((statSync(DB).mode & 0o777).toString(8), '600')

svc.store.close()
console.log('smoke OK: tools, add/search/explain/pin/correct/forget/restore, anti-bias, 0600')
