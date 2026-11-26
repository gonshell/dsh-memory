// [AI-审查] 探针：画像 §2.3.3 矛盾判定 + 前端 UI 对齐情况
import { apply } from '/root/dev/dsh-memory/dist/index.mjs'
import { aggregateProfile } from '/root/dev/dsh-memory/dist/index.mjs'
process.env.DSH_MEMORY_DB = '/tmp/s2p5/memory.db'
const ctx = { tools: { register: () => {} }, on: () => () => true, effect: (f) => { f(); return () => {} }, provide: () => () => {}, typert: { local: { get: () => undefined, list: () => [] }, remotes: { register: () => () => {} } }, connection: { fetch: { register: () => () => {} } } }
const p = apply(ctx, { decaySweepIntervalMs: 3_600_000 })
const s = p.service.store
// 两个值各出现在 2 个不同会话 → SPEC「矛盾」；latest 更晚的成为画像值
const old = Date.now() - 6 * 86_400_000
const addM = (text, sess, at) => { const id = s.add({ text, kind: 'preference', source_session: sess }); s.db.prepare('UPDATE memories SET updated_at=?, created_at=? WHERE id=?').run(at, at, id); return id }
addM('以后都用 pnpm', 'sess-1', old)
addM('以后都用 pnpm', 'sess-2', old + 3600_000)
addM('以后统一使用 yarn', 'sess-3', Date.now() - 3600_000)
addM('以后统一使用 yarn', 'sess-4', Date.now())
const rows = s.activeMemories()
const prof = aggregateProfile(rows, () => false).user.find((x) => x.slot_key === 'pkg_mgr')
console.log('SPEC §2.3.3 场景（pnpm 2 会话 + yarn 2 会话）→', JSON.stringify({ value: prof.value, confidence: prof.confidence, conflicts: prof.conflicts }))
console.log('期望: value=yarn（latest 最新）, confidence 依 SPEC 需标出矛盾（conflicts 非空 / 待确定）')
