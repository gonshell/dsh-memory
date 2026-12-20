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
  // T102：旧槽位 group 归一化到 4 类（pkg_mgr→tooling、style/avoid→tone）
  assert.equal(res.items.find((i) => i.topic === '包管理器')?.group, 'tooling', 'T102: pkg_mgr → tooling')
  assert.equal(res.items.find((i) => i.topic === '风格')?.group, 'tone', 'T102: style → tone')
  assert.equal(res.items.find((i) => i.topic === '禁忌项')?.group, 'tone', 'T102: avoid → tone')
  assert.equal(res.items.find((i) => i.topic === '包管理器')?.topic, '包管理器', 'topic: pkg_mgr 默认名')
  assert.equal(res.items.find((i) => i.topic === '风格')?.topic, '风格', 'topic: style 默认名')
  assert.equal(res.items.find((i) => i.topic === '禁忌项')?.topic, '禁忌项', 'topic: avoid 默认名')
  assert.ok(res.items.every((i) => i.topic.length >= 2), 'topic: 无空 topic')
  const cache = store.getProfileItemsCache('user', '')
  assert.ok(cache && !cache.items_json.includes('"topic":""'), 'topic: 缓存内 topic 非空')
  // fallback 项同样非空
  const fb = M.fallbackItemsFromSlots(store.activeMemories(), () => false)
  assert.ok(fb.length >= 1 && fb.every((i) => i.topic.length >= 2), 'topic: fallback 默认名非空')
  assert.equal(fb.find((i) => i.group === 'tooling')?.topic, '包管理器', 'topic: fallback 归一化 group 默认名')
  store.close()
}

// ── 合并模型：手改项进入 items、参与注入、不被 LLM 覆盖、不被上限截断 ──────
{
  const store = M.openStore(join(root, 'override.db'))
  seed(store)
  const llm = llmReturning([
    { topic: '', value: '早期值', group: 'style', confidence: 'strong' },
    { topic: '', value: 'pnpm', group: 'pkg_mgr', confidence: 'strong' },
  ])
  const remote = makeRemote(store, llm)
  await remote.getProfileItems({ kind: 'user' })
  // 旧 override 键 style|（空 topic）应命中默认 topic，并标记 source=manual
  store.setMeta('profile_override:style|', '直接简洁')
  let items = await remote.getProfileItems({ kind: 'user' })
  const style = items.items.find((i) => i.topic === '风格')
  assert.equal(style?.value, '直接简洁', '#210: 手改值进入画像项列表')
  assert.equal(style?.source, 'manual', '#210: 手改项 source=manual')
  // 手改新主题 → 直接新建画像项（不飘在外面）
  store.setMeta('profile_override:style|数学证明排版', '按 已知/假设 → 结论')
  items = await remote.getProfileItems({ kind: 'user' })
  const custom = items.items.find((i) => i.topic === '数学证明排版')
  assert.ok(custom, '#210: 手改新主题自动新建画像项')
  assert.equal(custom?.source, 'manual', '#210: 新建项 source=manual')
  // 注入包含手改自定义项
  const inj = M.buildUserProfileText(store, 120)
  assert.ok(inj && inj.text.includes('已知/假设'), '#210: 手改项 value 参与注入')
  assert.ok(inj.text.includes('已知/假设'), '#210: 手改值进入注入文本')
  // LLM 重新归纳（force）不得覆盖手改值
  const forced = await remote.getProfileItems({ kind: 'user', force: true })
  assert.equal(forced.items.find((i) => i.topic === '风格')?.value, '直接简洁', '#210: LLM 重归纳不覆盖手改值')
  // 上限保护：10 LLM + 2 manual，manual 必须全保留
  const base = Array.from({ length: 10 }, (_, i) => ({ topic: `主题${i}`, value: `v${i}`, group: ['tone', 'deliverable', 'workflow', 'tooling'][i % 4], evidence_ids: [1], confidence: 'strong', updated_at: 1 }))
  const manual = [
    { topic: '手改A', value: 'A', group: 'other', evidence_ids: [], confidence: 'strong', updated_at: 2, source: 'manual' },
    { topic: '手改B', value: 'B', group: 'other', evidence_ids: [], confidence: 'strong', updated_at: 2, source: 'manual' },
  ]
  const capped = M.rankAndCapProfileItems([...base, ...manual])
  assert.ok(capped.some((i) => i.topic === '手改A') && capped.some((i) => i.topic === '手改B'), '#210: 手改项不被上限截断')
  assert.equal(capped.length, 8, '#210: 总上限 8（LLM 项让位）')
  // profileEdit 仍写 override；删除/恢复 API 保留但不作为 UI 主路径
  assert.equal(remote.profileEdit({ slotKey: 'style', value: '新风格' }).ok, true, 'override: profileEdit')
  assert.ok(store.profileOverrides().some((o) => o.group === 'style' && o.topic === '风格'), 'override: profileEdit 空 topic 归一默认名')
  assert.ok((remote.getProfile().overrides ?? []).some((o) => o.group === 'style'), 'override: getProfile 暴露 override 列表')
  store.close()
}

// ── 描述段单一数据流：输入=items；手改必须进描述；digest 随 items 变化 ─────
{
  const store = M.openStore(join(root, 'desc-flow.db'))
  store.add({ text: '团队沟通使用中文', kind: 'preference', value_score: 0.9, source_session: 's1' })
  store.add({ text: '主库用 PostgreSQL（需事务）', kind: 'semantic', value_score: 0.9, source_session: 's2' })
  store.add({ text: '依赖管理统一用 pnpm', kind: 'preference', value_score: 0.9, source_session: 's1' })
  store.setMeta('profile_override:style|技术选型', '主库用PostgreSQL（需事务）')
  let calls = 0
  const llm = { listProviders: () => [{ id: 'fake-provider' }], stream: (opts) => {
    if (opts.purpose === 'memory-profile') {
      calls++
      const promptText = String(opts.messages?.[0]?.content?.[0]?.text ?? '')
      const out = promptText.includes('MySQL')
        ? '团队沟通统一使用中文；主库改用 MySQL，便于事务处理。'
        : '团队沟通统一使用中文；主库用PostgreSQL（需事务），便于事务处理。'
      return (async function* () { for (const c of chunks(out)) yield c })()
    }
    const ids = String(opts.messages?.[0]?.content?.[0]?.text ?? '').match(/\[(\d+)\]/g)?.map((x) => Number(x.slice(1, -1))) ?? []
    const out = JSON.stringify({ items: [{ topic: '沟通语言', value: '团队沟通使用中文', group: 'lang', evidence_ids: [ids[0]], confidence: 'strong' }] })
    return (async function* () { for (const c of chunks(out)) yield c })()
  } }
  const remote = makeRemote(store, llm)
  await remote.getProfileItems({ kind: 'user' })
  const g1 = await remote.generateProfileParagraph({ kind: 'user', force: true })
  assert.equal(g1.source, 'llm', '#210: 描述段走画像项 LLM')
  assert.ok(g1.paragraph.includes('主库用PostgreSQL（需事务）'), '#210: 描述段含手改值')
  const digest1 = store.getProfileDesc('user')?.digest
  assert.ok(digest1, '#210: 描述段缓存 digest')
  // 画像项（手改）变化 → digest 必须变并重算
  store.setMeta('profile_override:style|技术选型', '主库改用 MySQL')
  const g2 = await remote.generateProfileParagraph({ kind: 'user', force: true })
  assert.equal(g2.source, 'llm', '#210: 手改变化后重新调用 LLM')
  assert.ok(calls >= 2, '#210: 手改变化触发重算')
  assert.notEqual(store.getProfileDesc('user')?.digest, digest1, '#210: 画像项变化 → desc digest 变化')
  // 无 LLM 兜底描述仍包含手改值
  const noLlm = new M.MemoryRemote(fakeCtx(undefined), store)
  const prof = noLlm.getProfile()
  assert.ok(prof.paragraph.includes('MySQL'), '#210: 无 LLM 兜底描述含手改值')
  store.close()
}

// ── #211：已忽略项不得进入描述段/注入/digest（与可见列表同源）─────────────
{
  const store = M.openStore(join(root, 'ignored-desc.db'))
  store.add({ text: '团队沟通使用中文', kind: 'preference', value_score: 0.9, source_session: 's1' })
  store.add({ text: '依赖管理统一用 pnpm', kind: 'preference', value_score: 0.9, source_session: 's2' })
  store.add({ text: '测试用 Vitest', kind: 'preference', value_score: 0.9, source_session: 's1' })
  const llm = llmReturning([
    { topic: '沟通语言', value: '团队沟通使用中文', group: 'lang', confidence: 'strong' },
    { topic: '依赖管理', value: 'pnpm', group: 'pkg_mgr', confidence: 'weak' },
  ])
  const remote = makeRemote(store, llm)
  await remote.getProfileItems({ kind: 'user' })
  const pkg = (await remote.getProfileItems({ kind: 'user' })).items.find((i) => i.topic === '依赖管理')
  assert.ok(pkg, '#211: 忽略前存在 pkg_mgr 项')
  remote.ignoreProfileItem({ group: pkg.group, topic: pkg.topic })
  const visible = (await remote.getProfileItems({ kind: 'user' })).items
  assert.ok(!visible.some((i) => i.topic === '依赖管理'), '#211: 忽略后可见列表隐藏')
  const prof = remote.getProfile()
  assert.ok(!prof.paragraph.includes('pnpm'), '#211: 忽略后 getProfile 描述段不含该项')
  const inj = M.buildUserProfileText(store, 120)
  assert.ok(inj && !inj.text.includes('pnpm'), '#211: 忽略后注入不含该项')
  // 恢复 ignore 后重新出现
  remote.restoreProfileItem({ group: pkg.group, topic: pkg.topic })
  const after = remote.getProfile()
  assert.ok(after.paragraph.includes('pnpm'), '#211: 恢复后面描述段重新包含')
  store.close()
}

// ── UI 静态：单一列表/无独立手改分区/[手改] 标记/无[恢复] ─────────────────
{
  const client = readFileSync(new URL('../src/client.tsx', import.meta.url), 'utf8')
  assert.ok(client.includes('[手改]'), 'UI: [手改] 来源标记')
  assert.ok(!client.includes('已手动调整'), 'UI: 不存在「已手动调整」独立分区')
  assert.ok(client.includes('strongEdit'), 'UI: 标签行点击展开编辑')
  assert.ok(!client.includes('deleteOverride'), 'UI: 手改项无恢复/删除按钮')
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
  assert.equal(info.descriptors.length, 46, '契约: endpoints 46')
  store.close()
}

rmSync(root, { recursive: true, force: true })
console.log('profile-overrides: PASS（#210 topic 回填/override 对应/恢复/契约）')
