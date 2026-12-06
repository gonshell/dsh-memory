/**
 * v0.16.5 TDD（bug #210）：画像区三分区 / override 可对应 / topic 回填。
 * 后端契约：items.topic 非空、getProfile.overrides、profileEdit topic 规范化、deleteProfileOverride。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'dsh-override-'))
process.env.DSH_HOME = join(root, 'home')
process.env.DSH_MEMORY_DB = join(root, 'main.db')
const M = await import('../dist/index.mjs')
const chunks = (text) => [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text },
  { type: 'block-end', index: 0, block: { type: 'text', text } },
  { type: 'finish', reason: { kind: 'stop' } },
]
const fakeCtx = (llm) => ({ reflect: { provide: () => () => {} }, get: (n) => n === 'llm' ? llm : n === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) } : undefined })
const makeRemote = (store, llm) => new M.MemoryRemote(fakeCtx(llm), store, new M.MemoryService(store, M.DEFAULT_OPTIONS), { list: () => [] }, () => ({ enabled: true, provider: 'fake-provider', model: 'fake-model', timeoutMs: 5000 }))
const llmReturning = (items) => ({ listProviders: () => [{ id: 'fake-provider' }], stream: (opts) => {
  const ids = String(opts.messages?.[0]?.content?.[0]?.text ?? '').match(/\[(\d+)\]/g)?.map((x) => Number(x.slice(1, -1))) ?? []
  const withIds = items.map((it) => ({ ...it, evidence_ids: it.evidence_ids ?? [ids[0]] }))
  const out = JSON.stringify({ items: withIds })
  return (async function* () { for (const c of chunks(out)) yield c })()
} })
const seed = (store) => [
  store.add({ text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9 }),
  store.add({ text: '回答直接，不要长篇排查', kind: 'preference', value_score: 0.9 }),
  store.add({ text: '不要反复试探', kind: 'preference', value_score: 0.9 }),
]

// ── topic 回填：LLM 返回空 topic 也必须落到默认名；cache 也不得留空 ──────────
{
  const store = M.openStore(join(root, 'topic.db'))
  seed(store)
  const remote = makeRemote(store, llmReturning([
    { topic: '', value: 'pnpm', group: 'pkg_mgr', confidence: 'strong' },
    { topic: '', value: '直接', group: 'style', confidence: 'weak' },
    { topic: '', value: '不要长篇排查', group: 'avoid', confidence: 'strong' },
  ]))
  const res = await remote.getProfileItems({ kind: 'user' })
  assert.equal(res.source, 'llm', 'topic: LLM 路径')
  const byGroup = Object.fromEntries(res.items.map((i) => [i.group, i.topic]))
  assert.equal(byGroup.pkg_mgr, '包管理器', 'topic: pkg_mgr 默认名')
  assert.equal(byGroup.style, '风格', 'topic: style 默认名')
  assert.equal(byGroup.avoid, '禁忌项', 'topic: avoid 默认名')
  assert.ok(res.items.every((i) => i.topic.length >= 2), 'topic: 无空 topic')
  const cache = store.getProfileItemsCache('user', '')
  assert.ok(cache && !cache.items_json.includes('"topic":""'), 'topic: 缓存内 topic 非空')
  // fallback 项同样非空
  const fb = M.fallbackItemsFromSlots(store.activeMemories(), () => false)
  assert.ok(fb.length >= 1 && fb.every((i) => i.topic.length >= 2), 'topic: fallback 默认名非空')
  assert.equal(fb.find((i) => i.group === 'pkg_mgr')?.topic, '包管理器', 'topic: fallback group 默认名')
  store.close()
}

// ── override 对应/恢复/删除：空 topic 兼容默认名；custom topic 无法对应也保留 ──
{
  const store = M.openStore(join(root, 'override.db'))
  seed(store)
  const llm = llmReturning([
    { topic: '', value: '早期值', group: 'style', confidence: 'strong' },
    { topic: '', value: 'pnpm', group: 'pkg_mgr', confidence: 'strong' },
  ])
  const remote = makeRemote(store, llm)
  await remote.getProfileItems({ kind: 'user' })
  // 旧 override 键 style|（空 topic）应能对应到 style/风格
  store.setMeta('profile_override:style|', '直接简洁')
  let items = await remote.getProfileItems({ kind: 'user' })
  assert.equal(items.items.find((i) => i.group === 'style')?.value, '直接简洁', 'override: 空 topic 兼容默认名')
  assert.ok((remote.getProfile().overrides ?? []).some((o) => o.group === 'style' && o.topic === ''), 'override: getProfile 暴露 override 列表')
  // 恢复 = 删除 override，回到 LLM 原值
  assert.equal(remote.deleteProfileOverride({ group: 'style', topic: '' }).ok, true, 'override: 删除/恢复接口')
  items = await remote.getProfileItems({ kind: 'user' })
  assert.equal(items.items.find((i) => i.group === 'style')?.value, '早期值', 'override: 恢复后回原值')
  assert.ok(!(remote.getProfile().overrides ?? []).some((o) => o.group === 'style'), 'override: 已移除')
  // profileEdit 空 topic 规范化为默认 topic
  assert.equal(remote.profileEdit({ slotKey: 'style', value: '新风格' }).ok, true, 'override: profileEdit')
  assert.ok(store.profileOverrides().some((o) => o.group === 'style' && o.topic === '风格'), 'override: profileEdit 空 topic 归一默认名')
  // 无法对应的 custom topic override 仍在列表中（UI 单独展示）
  store.setMeta('profile_override:style|数学证明排版', '按 已知/假设')
  const prof = remote.getProfile()
  assert.ok((prof.overrides ?? []).some((o) => o.topic === '数学证明排版' && o.value === '按 已知/假设'), 'override: 无法对应项仍暴露')
  store.close()
}

// ── UI 静态：三分区文案/高可信标签可展开/去掉已手改的忽略 ─────────────────
{
  const client = readFileSync(new URL('../src/client.tsx', import.meta.url), 'utf8')
  assert.ok(client.includes('已手动调整'), 'UI: 已手动调整分区')
  assert.ok(client.includes('待确认'), 'UI: 待确认分区')
  assert.ok(client.includes('deleteProfileOverride'), 'UI: 恢复 override 调用')
  assert.ok(client.includes('strongEdit'), 'UI: 标签行点击展开编辑')
}

// ── 契约 ────────────────────────────────────────────────────────────────
{
  const store = M.openStore(join(root, 'contract.db')); seed(store)
  const remote = makeRemote(store, llmReturning([{ topic: '', value: 'pnpm', group: 'pkg_mgr', confidence: 'strong' }]))
  await remote.getProfileItems({ kind: 'user' })
  const info = M.createMemoryRemoteInfo()
  const parse = (ep, value) => {
    const d = info.descriptors.find((x) => x.method === ep)
    assert.ok(d?.result?.create, `契约: ${ep}`)
    d.result.create().parse(value)
  }
  parse('getProfile', remote.getProfile())
  parse('deleteProfileOverride', remote.deleteProfileOverride({ group: 'style', topic: '' }))
  assert.equal(info.descriptors.length, 44, '契约: endpoints 44')
  store.close()
}

rmSync(root, { recursive: true, force: true })
console.log('profile-overrides: PASS（#210 topic 回填/override 对应/恢复/契约）')
