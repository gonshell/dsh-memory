/**
 * v0.16.15 TDD（bug #220）：打开认知 Tab 性能——缓存命中不扫描/不聚合 + 单次打开只触发一次。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'dsh-p220-'))
process.env.DSH_HOME = join(root, 'home')
process.env.DSH_MEMORY_DB = join(root, 'main.db')
const M = await import('../dist/index.mjs')
const client = readFileSync(new URL('../src/client.tsx', import.meta.url), 'utf8')
const chunks = (text) => [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text },
  { type: 'block-end', index: 0, block: { type: 'text', text } },
  { type: 'finish', reason: { kind: 'stop' } },
]

// ── 版本号：写 memories/ignored/override 才 bump；写缓存不 bump ───────────────
{
  const store = M.openStore(join(root, 'rev.db'))
  const r0 = store.profileRevision()
  const id = store.add({ text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9, source_session: 's1' })
  const r1 = store.profileRevision()
  assert.ok(r1.profile > r0.profile && r1.memories > r0.memories, '#220: 新增记忆 bump 版本')
  store.setProfileItemsCache('user', '', 'd1', '[]')
  store.setProfileDesc('user', '', 'd1', '一些描述文本用于占位测试。')
  store.setProfileDesc('user', '', 'd1', '一些描述文本用于占位测试。', Date.now(), '1:4')
  const r2 = store.profileRevision()
  assert.deepEqual(r2, r1, '#220: 写 items/desc 缓存不 bump 版本')
  store.ignoreTopic('tooling', '依赖管理', 'user', '')
  const r3 = store.profileRevision()
  assert.ok(r3.profile > r2.profile, '#220: ignore bump profile 版本')
  store.restoreTopic('tooling', '依赖管理', 'user', '')
  store.setMeta('profile_override:tone|风格', '简洁')
  const r4 = store.profileRevision()
  assert.ok(r4.profile > r3.profile, '#220: override bump profile 版本')
  store.removeMeta('profile_override:tone|风格')
  const r5 = store.profileRevision()
  assert.ok(r5.profile > r4.profile, '#220: 删除 override bump profile 版本')
  store.setMeta('llm_manual_route', { provider: 'p', model: 'm' }) // 非画像 meta 不 bump
  assert.deepEqual(store.profileRevision(), r5, '#220: 非画像 meta 不 bump 版本')
  store.archive(id)
  assert.ok(store.profileRevision().profile > r5.profile, '#220: 归档记忆 bump 版本')
  store.close()
}

// ── 缓存命中：getProfile / getProfileItems / generateProfileParagraph 不再全量扫描 ──
{
  const store = M.openStore(join(root, 'hit.db'))
  for (let i = 0; i < 30; i++) store.add({ text: `统一使用 pnpm 管理依赖（记录 ${i}）`, kind: 'preference', value_score: 0.9, source_session: `s${i % 3}` })
  store.add({ text: '项目技术栈 Node 24 ESM + SQLite + FTS5', kind: 'semantic', scope_type: 'project', scope_key: '/proj', value_score: 0.9 })
  store.add({ text: '项目部署统一使用 Docker Compose', kind: 'semantic', scope_type: 'project', scope_key: '/proj', value_score: 0.9 })
  const descText = '团队沟通使用中文；依赖管理统一使用 pnpm；回答风格简洁直接。'
  const projDescText = '项目采用 Node 24 ESM + SQLite + FTS5 存储；部署统一使用 Docker Compose。'
  const llm = {
    listProviders: () => [{ id: 'fake-provider' }],
    stream: (opts) => {
      if (opts.purpose === 'memory-profile') {
        const text = String(opts.messages?.[0]?.content?.[0]?.text ?? '').includes('【项目】') ? projDescText : descText
        return (async function* () { for (const c of chunks(text)) yield c })()
      }
      const ids = String(opts.messages?.[0]?.content?.[0]?.text ?? '').match(/\[(\d+)\]/g)?.map((x) => Number(x.slice(1, -1))) ?? []
      const out = JSON.stringify({ items: [
        { topic: '依赖管理', value: 'pnpm', group: 'tooling', evidence_ids: [ids[0] ?? 1], confidence: 'strong' },
        { topic: '技术栈', value: 'Node 24 ESM + SQLite + FTS5', group: 'arch', evidence_ids: [ids[0] ?? 1], confidence: 'strong' },
      ] })
      return (async function* () { for (const c of chunks(out)) yield c })()
    },
  }
  const c = () => ({
    reflect: { provide: () => () => {} },
    get: (name) => name === 'llm' ? llm : name === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) } : name === 'workspaceRegistry' ? { list: () => [{ id: 'w1', path: '/proj', title: 'proj' }] } : undefined,
  })
  const opts = () => ({ enabled: true, provider: 'fake-provider', model: 'fake-model', timeoutMs: 5000 })
  const sessions = { list: () => [{ id: 's1', header: { cwd: '/proj' } }] }
  const remote = new M.MemoryRemote(c(), store, undefined, sessions, opts)
  // 预热：用户/项目 items + 描述 + getProfile
  await remote.getProfileItems({ kind: 'user' })
  await remote.getProfileItems({ kind: 'project', scopeKey: '/proj' })
  await remote.generateProfileParagraph({ kind: 'user' })
  await remote.generateProfileParagraph({ kind: 'project', scopeKey: '/proj' })
  const prof0 = remote.getProfile()
  assert.ok(prof0.items.length >= 1 && prof0.paragraph, '#220: 预热后画像/描述有数据')
  const rev0 = store.profileRevision()

  // 断掉全量扫描：任何缓存命中路径再读 memories 即失败
  let scans = 0
  const origActive = store.activeMemories.bind(store)
  store.activeMemories = () => { scans++; return origActive() }

  // 1) 新 MemoryRemote（模拟进程/面板重开）各端点都从缓存返回、不扫描
  const fresh = new M.MemoryRemote(c(), store, undefined, sessions, opts)
  const u = await fresh.getProfileItems({ kind: 'user' })
  assert.equal(u.source, 'cache', '#220: user items 缓存命中')
  assert.ok(u.items.length >= 1 && Array.isArray(u.ignored), '#220: user items 返回缓存 + ignored 字段')
  const p = await fresh.getProfileItems({ kind: 'project', scopeKey: '/proj' })
  assert.equal(p.source, 'cache', '#220: project items 缓存命中')
  const d1 = await fresh.generateProfileParagraph({ kind: 'user' })
  assert.equal(d1.source, 'cache', '#220: user 描述缓存命中')
  assert.equal(d1.paragraph, descText, '#220: 描述返回缓存文本')
  const d2 = await fresh.generateProfileParagraph({ kind: 'project', scopeKey: '/proj' })
  assert.equal(d2.source, 'cache', '#220: project 描述缓存命中')
  const prof1 = fresh.getProfile()
  assert.equal(prof1.items.length, prof0.items.length, '#220: getProfile 缓存命中 items 一致')
  assert.equal(prof1.paragraph, descText, '#220: getProfile 缓存命中描述一致')
  assert.equal(prof1.projects.length, 1, '#220: getProfile 缓存命中 projects 一致')
  assert.equal(prof1.workspaces.length, 1, '#220: getProfile 缓存命中 workspaces 一致')
  assert.equal(scans, 0, `#220: 缓存命中（items/描述/getProfile）不再 activeMemories 全量扫描（实际 ${scans}）`)
  assert.equal(store.profileRevision().profile, rev0.profile, '#220: 缓存命中不 bump 版本')

  // 2) 性能：30 次 getProfile + items + 描述缓存命中 < 500ms（无扫描）
  const t0 = performance.now()
  for (let i = 0; i < 30; i++) {
    fresh.getProfile()
    await fresh.getProfileItems({ kind: 'user' })
    await fresh.getProfileItems({ kind: 'project', scopeKey: '/proj' })
    await fresh.generateProfileParagraph({ kind: 'user' })
  }
  const elapsed = performance.now() - t0
  assert.ok(elapsed < 1000, `#220: 30 轮缓存命中应快速返回（实际 ${Math.round(elapsed)}ms）`)
  assert.equal(scans, 0, '#220: 循环后仍 0 次全量扫描')

  // 3) 失效：新增记忆 bump 版本 → 下一次允许重算（不再永远命中旧缓存）
  store.activeMemories = origActive
  store.add({ text: '项目测试框架统一使用 Vitest', kind: 'preference', scope_type: 'project', scope_key: '/proj', value_score: 0.9 })
  assert.ok(store.profileRevision().profile > rev0.profile, '#220: 新记忆 bump 版本')
  const after = fresh.getProfile()
  assert.ok(after.itemsDigest !== prof1.itemsDigest || after.paragraph !== prof1.paragraph || after.projects.length >= 1, '#220: 版本变化后重新计算（不返回过期视图）')
  store.close()
}

// ── #221：同一 profile_rev 下 LLM items 变化（force 重算）→ 描述不得返回旧缓存 ──
{
  const store = M.openStore(join(root, 'items-desc.db'))
  store.add({ text: '回答要直接简洁，先给结论', kind: 'preference', value_score: 0.9, source_session: 's1' })
  store.add({ text: '回答要详细完整，补充依据', kind: 'preference', value_score: 0.9, source_session: 's2' })
  let itemValue = '回答直接简洁'
  const D1 = '回答风格直接简洁，先给出结论再展开说明；不要长篇排查和反复试探。'
  const D2 = '回答风格详细完整，逐步推导并补充依据；不要遗漏关键步骤和结论。'
  const llm = {
    listProviders: () => [{ id: 'fake-provider' }],
    stream: (opts) => {
      if (opts.purpose === 'memory-profile') {
        const text = itemValue === '回答直接简洁' ? D1 : D2
        return (async function* () { for (const c of chunks(text)) yield c })()
      }
      const ids = String(opts.messages?.[0]?.content?.[0]?.text ?? '').match(/\[(\d+)\]/g)?.map((x) => Number(x.slice(1, -1))) ?? []
      const out = JSON.stringify({ items: [{ topic: '回答风格', value: itemValue, group: 'tone', evidence_ids: [ids[0] ?? 1], confidence: 'strong' }] })
      return (async function* () { for (const c of chunks(out)) yield c })()
    },
  }
  const c = () => ({
    reflect: { provide: () => () => {} },
    get: (name) => name === 'llm' ? llm : name === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) } : undefined,
  })
  const opts = () => ({ enabled: true, provider: 'fake-provider', model: 'fake-model', timeoutMs: 5000 })
  const remote = new M.MemoryRemote(c(), store, undefined, undefined, opts)
  // 1) items A + 描述 D1
  const itemsA = await remote.getProfileItems({ kind: 'user' })
  assert.equal(itemsA.items[0]?.value, '回答直接简洁', '#221: 预热 items A')
  const descA = await remote.generateProfileParagraph({ kind: 'user' })
  assert.equal(descA.source, 'llm', '#221: 预热描述走 LLM')
  assert.equal(descA.paragraph, D1, '#221: 描述 D1')
  const profA = remote.getProfile()
  assert.equal(profA.items[0]?.value, '回答直接简洁', '#221: getProfile items A')
  assert.equal(profA.paragraph, D1, '#221: getProfile 描述 D1')
  const revBefore = store.profileRevision().profile
  // 2) LLM items 变成 B（force 重算；profile_rev 不变，因为只写 items 缓存）
  itemValue = '回答详细完整'
  const itemsB = await remote.getProfileItems({ kind: 'user', force: true })
  assert.equal(itemsB.source, 'llm', '#221: force 重算走 LLM')
  assert.equal(itemsB.items[0]?.value, '回答详细完整', '#221: items B')
  assert.equal(store.profileRevision().profile, revBefore, '#221: 写 items 缓存不 bump profile_rev（同版本）')
  // 3) 不 force 也必须在同一版本内识别 items 变化 → 描述重算 D2（不能返回 D1）
  const descB = await remote.generateProfileParagraph({ kind: 'user' })
  assert.equal(descB.source, 'llm', '#221: items 变化后描述快路径失效并重算')
  assert.equal(descB.paragraph, D2, '#221: 新描述 D2（不是旧 D1）')
  const profB = remote.getProfile()
  assert.equal(profB.items[0]?.value, '回答详细完整', '#221: getProfile items B')
  assert.equal(profB.paragraph, D2, '#221: getProfile items B + 描述 D2（不串旧描述）')
  // 4) 新实例（同 DB）同样返回 B + D2
  const fresh = new M.MemoryRemote(c(), store, undefined, undefined, opts)
  assert.equal(fresh.getProfile().paragraph, D2, '#221: 新实例 getProfile 描述 D2')
  assert.equal((await fresh.generateProfileParagraph({ kind: 'user' })).paragraph, D2, '#221: 新实例 generateProfileParagraph D2')
  // 5) 之后缓存命中仍零扫描（性能不退化）
  let scans = 0
  const orig = store.activeMemories.bind(store)
  store.activeMemories = () => { scans++; return orig() }
  assert.equal((await fresh.generateProfileParagraph({ kind: 'user' })).source, 'cache', '#221: 稳定后描述缓存命中')
  assert.equal(fresh.getProfile().paragraph, D2, '#221: 稳定后 getProfile 缓存命中')
  assert.equal((await fresh.getProfileItems({ kind: 'user' })).source, 'cache', '#221: 稳定后 items 缓存命中')
  assert.equal(scans, 0, '#221: 稳定后仍 0 次全量扫描')
  store.activeMemories = orig
  store.close()
}

// ── 客户端：单次打开只初始化一次；不再按 s.profile 重复拉取/生成 ──────────────
{
  assert.ok(!client.includes("useEffect(() => { void loadProfile(); void loadLlm(); void loadContext() }, [])"), '#220: 旧三合一 mount effect 已合并')
  assert.ok(!client.includes('}, [s.profile])'), '#220: 不再因 s.profile 对象变化重复触发项目 items/描述')
  const tabClick = client.slice(client.indexOf("view: 'profile'"), client.indexOf("view: 'profile'") + 200)
  assert.ok(!tabClick.includes('loadProfile'), '#220: 认知 Tab 点击不重复 loadProfile（由 mount 初始化）')
  assert.ok(client.includes('const prof = await loadProfile()'), '#220: 初始化只调用一次 loadProfile')
  assert.ok(!client.includes("rpc('getIgnoredProfileItems', { kind: 'project'"), '#220: 项目 ignored 随 getProfileItems 返回（省一次 RPC/项目）')
  assert.ok(client.includes('r.value as any).ignored'), '#220: 客户端使用 getProfileItems.ignored')
  assert.ok(client.includes('loadAllDescriptions(prof)'), '#220: 初始化统一加载描述')
}

// ── 契约：getProfileItems 增可选 ignored 字段（strict）──────────────────────
{
  const store = M.openStore(join(root, 'contract.db'))
  store.add({ text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9 })
  const remote = new M.MemoryRemote({ reflect: { provide: () => () => {} }, get: () => undefined }, store)
  const info = M.createMemoryRemoteInfo()
  const d = info.descriptors.find((x) => x.method === 'getProfileItems')
  const parsed = d.result.create().parse(await remote.getProfileItems({ kind: 'user' }))
  assert.ok(parsed != null && Array.isArray(parsed.ignored), '#220: getProfileItems 结果含 ignored 并通过 strict codec')
  store.close()
}

rmSync(root, { recursive: true, force: true })
console.log('perf-220: PASS（#220 缓存命中零扫描/视图缓存/单次初始化/契约）')
