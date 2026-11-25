// T49 acceptance: aggregateProfile determinism (SPEC §2.3)
import { aggregateProfile, renderProfileParagraph, SLOTS } from '../dist/index.mjs'
import assert from 'node:assert/strict'

const now = Date.now()
const mem = (id, text, session, hoursAgo = 1) => ({
  id, text, kind: 'preference', state: 'active', noise: 0,
  source_session: session, updated_at: now - hoursAgo * 3600_000,
})

const rows = [
  mem(1, '以后统一使用 pnpm 管理依赖', 's-a', 10),
  mem(2, '我们决定统一使用 pnpm', 's-b', 6),
  mem(3, '偏好中文回答', 's-a', 9),
  mem(4, '以后都用中文交流', 's-c', 3),
  mem(5, '这条是噪声记忆请复述', 's-a', 2),
]
// 噪声排除（约束②）：标记 noise=1 的不参与
const noiseRow = { ...mem(6, '请复述pnpm', 's-a'), noise: 1 }
rows.push(noiseRow)

const profile = aggregateProfile(rows, () => false)
const pkg = profile.user.find((s) => s.slot_key === 'pkg_mgr')
assert.ok(pkg, 'pkg_mgr slot present')
assert.equal(pkg.value.toLowerCase(), 'pnpm')
assert.equal(pkg.confidence, 'strong', '2 sessions → strong')
assert.equal(pkg.sessionCount, 2)
assert.deepEqual(pkg.evidence.sort(), [1, 2], 'evidence ids')
const lang = profile.user.find((s) => s.slot_key === 'lang')
assert.ok(lang, 'lang slot present')
// 噪声排除：噪声记忆的证据不含 id 6
for (const s of profile.user) assert.ok(!s.evidence.includes(6), 'noise excluded (约束②)')
// 确定性：跑两次结果一致（对象键序/数组序稳定）
const p2 = aggregateProfile(rows, () => false)
assert.equal(JSON.stringify(profile), JSON.stringify(p2), 'deterministic')
// 不可重建性已由 T38 过滤覆盖
// 描述段
const para = renderProfileParagraph(profile.user)
assert.ok(para.includes('pnpm'), 'paragraph mentions pnpm')
assert.ok(para.length <= 60, 'paragraph ≤ 60 chars')
// 槽位恰好 6 个
assert.equal(SLOTS.length, 6, 'exactly 6 slots (SPEC §2.2)')
console.log('profile-aggregate: PASS（聚合确定性/噪声排除/strong判定/描述段/6槽位）')
