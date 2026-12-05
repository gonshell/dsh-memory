/**
 * v0.15.1 TDD（先红后绿）：
 *  - #194 项目画像归并 project+cwd+repo（同 scope_key）
 *  - #196 ignored 服务端过滤 / 空 key 清理 / 其他重要认知按 memoryId 忽略
 *  - #195 getProfile 返回同步 items（缓存 LLM 项 or 6 槽位降级项）契约
 */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'dsh-mem-scope-'))
process.env.DSH_HOME = join(root, 'home')
process.env.DSH_MEMORY_DB = join(root, 'main.db')
const M = await import('../dist/index.mjs')

let seq = 0
const newStore = (seed = []) => {
  const store = M.openStore(join(root, `s-${++seq}.db`))
  for (const r of seed) store.add(r)
  return store
}
const fakeCtx = () => ({ reflect: { provide: () => () => {} }, get: () => undefined })
const remoteOf = (store) => new M.MemoryRemote(fakeCtx(), store)
const texts = (d) => (d.messages ?? []).map((m) => (m.content ?? []).map((b) => b.text ?? '').join(''))
const fakeChunks = (text) => [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text },
  { type: 'block-end', index: 0, block: { type: 'text', text } },
  { type: 'finish', reason: { kind: 'stop' } },
]

// ── #194：项目画像归并 project+cwd+repo ─────────────────────────────────────
{
  const store = newStore([
    { text: '项目使用 SQLite 存储记忆数据', kind: 'semantic', scope_type: 'project', scope_key: '/app', value_score: 0.8 },
    { text: '测试框架统一用 Vitest', kind: 'preference', scope_type: 'cwd', scope_key: '/app/', value_score: 0.8 },
    { text: '格式化工具统一用 Biome', kind: 'preference', scope_type: 'repo', scope_key: '/app', value_score: 0.8 },
    { text: '团队约定（用户明确说明）：所有接口必须写单元测试，测试覆盖率不低于 80%；适用范围按 /app 理解，不自动外推。', kind: 'preference', scope_type: 'cwd', scope_key: '/app', value_score: 0.8 },
    { text: '团队约定：适用于 /app 工作区下的项目，所有提交代码前必须跑 smoke 测试；后续提交同样要求。', kind: 'preference', scope_type: 'cwd', scope_key: '/app', value_score: 0.8 },
    { text: '项目使用 FTS5 存储检索索引', kind: 'semantic', scope_type: 'cwd', scope_key: '/other', value_score: 0.8 },
  ])
  const remote = remoteOf(store)
  const prof = remote.getProfile()
  const app = (prof.projects ?? []).find((p) => p.scopeKey === '/app')
  assert.ok(app, '#194: 存在 /app 项目（project+cwd+repo 归并）')
  assert.equal((prof.projects ?? []).filter((p) => p.scopeKey === '/app').length, 1, '#194: 同 scope_key 只出现一个项目')
  assert.equal(app.memories, 5, '#194: /app 项目记忆数 = project+cwd(+尾斜杠)+repo+约定×2')
  assert.ok(app.desc.includes('Vitest') || app.desc.includes('Biome'), `#194: 项目描述含 cwd/repo 内容（${app.desc}）`)
  assert.ok(!app.desc.includes('FTS5'), '#194: 异 key 项目内容不混入')
  assert.ok(app.desc.includes('单元测试'), `#194: cwd 团队约定进入项目描述段（${app.desc}）`)
  // #199：不得出现按字符硬切残句
  assert.ok(!app.desc.includes('；适用') && !/适用$/.test(app.desc), `#199: desc 不得以「适用」半句结尾（${app.desc}）`)
  assert.ok(!app.desc.includes('smoke 测；') && !/smoke 测$/.test(app.desc), `#199: desc 不得出现「smoke 测」残句（${app.desc}）`)
  assert.ok(!/；[^；。]{0,2}$/.test(app.desc.trim()), `#199: desc 末句为完整子句（${app.desc}）`)
  const items = await remote.getProfileItems({ kind: 'project', scopeKey: '/app' })
  assert.ok(items.items.length >= 1, '#194: 项目画像项非空')
  const evIds = new Set(items.items.flatMap((i) => i.evidence_ids))
  const cwdId = store.activeMemories().find((r) => r.scope_type === 'cwd' && r.scope_key === '/app/')?.id
  const repoId = store.activeMemories().find((r) => r.scope_type === 'repo')?.id
  assert.ok((cwdId && evIds.has(cwdId)) || (repoId && evIds.has(repoId)), '#194: 项目画像项证据含 cwd/repo 记忆')
  const inj = M.buildProfileInjection(store, { cwd: '/app/', userBudgetChars: 120, projectBudgetChars: 120 })
  assert.ok(inj?.project, '#194: 注入含项目块')
  assert.ok(['SQLite', 'Vitest', 'Biome', '单元测试'].some((t) => inj.project.text.includes(t)), '#194: 项目注入含归并内容')
  assert.ok(!inj.project.text.includes('；适用') && !inj.project.text.includes('smoke 测；'), '#199: 注入同样无残句')
  const injOther = M.buildProfileInjection(store, { cwd: '/other', userBudgetChars: 120, projectBudgetChars: 120 })
  assert.ok(injOther?.project?.text.includes('FTS5'), '#194: /other 项目独立注入自己的内容')
  assert.ok(!injOther.project.text.includes('SQLite'), '#194: /other 不混入 /app 内容')
  store.close()
}

// ── #196：ignored 服务端过滤 / 空 key / 候选忽略 ────────────────────────────
{
  const store = newStore([
    { text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9 },
    { text: '测试框架统一用 Vitest', kind: 'preference', value_score: 0.9 },
    { text: '格式化工具统一用 Biome', kind: 'preference', value_score: 0.9 },
    { text: 'API 字段一律使用 camelCase 命名', kind: 'preference', value_score: 0.8 },
  ])
  const remote = remoteOf(store)
  const before = await remote.getProfileItems({ kind: 'user' })
  assert.ok(before.items.length >= 1, '#196: 初始画像项非空')
  const target = before.items[0]
  assert.equal(remote.ignoreProfileItem({ group: target.group, topic: target.topic }).ok, true, '#196: 忽略返回 ok')
  const afterIgnore = await remote.getProfileItems({ kind: 'user' })
  assert.ok(!afterIgnore.items.some((i) => i.group === target.group && i.topic === target.topic), '#196: 服务端过滤后画像项消失')
  remote.restoreProfileItem({ group: target.group, topic: target.topic })
  const afterRestore = await remote.getProfileItems({ kind: 'user' })
  assert.ok(afterRestore.items.some((i) => i.group === target.group && i.topic === target.topic), '#196: 恢复后重新出现')
  // 整组忽略（topic=''）
  remote.ignoreProfileItem({ group: 'formatter', topic: '' })
  const wholeGroup = await remote.getProfileItems({ kind: 'user' })
  assert.ok(!wholeGroup.items.some((i) => i.group === 'formatter'), '#196: topic=\"\" 整组过滤')
  remote.restoreProfileItem({ group: 'formatter', topic: '' })
  // 其他重要认知：按 memoryId 忽略
  const otherMem = store.activeMemories().find((r) => r.text.includes('camelCase'))
  assert.ok(otherMem, '#196: 候选记忆存在')
  assert.ok((remote.getProfile().other ?? []).some((o) => o.id === otherMem.id), '#196: 候选在 other 列表')
  assert.equal(remote.ignoreProfileItem({ memoryId: otherMem.id }).ok, true, '#196: 候选忽略返回 ok')
  assert.ok(!(remote.getProfile().other ?? []).some((o) => o.id === otherMem.id), '#196: 忽略后从 other 消失')
  // 通过 getProfileItems 的 LLM 输入验证「忽略后不进归纳输入」（不能直接拿 raw rows 断言，纯函数无 store）
  let capturedInput = ''
  const capLlm = {
    listProviders: () => [{ id: 'fake-provider' }],
    stream: (opts) => {
      capturedInput = String(opts.messages?.[0]?.content?.[0]?.text ?? '')
      return (async function* () { for (const c of fakeChunks('{"items":[]}')) yield c })()
    },
  }
  const capCtx = {
    reflect: { provide: () => () => {} },
    get: (n) => n === 'llm' ? capLlm : n === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) } : undefined,
  }
  const capRemote = new M.MemoryRemote(capCtx, store, undefined, undefined, () => ({ enabled: true, provider: 'fake-provider', model: 'fake-model', timeoutMs: 5000 }))
  await capRemote.getProfileItems({ kind: 'user' })
  assert.ok(!capturedInput.includes(`[${otherMem.id}]`), '#196: 忽略后不进归纳输入（LLM 输入不含该 id）')
  remote.restoreProfileItem({ memoryId: otherMem.id })
  assert.ok((remote.getProfile().other ?? []).some((o) => o.id === otherMem.id), '#196: 恢复后回到 other')
  // 旧文本 topic 兼容（group='other' + topic=候选文本精确匹配）
  remote.ignoreProfileItem({ group: 'other', topic: otherMem.text })
  assert.ok(!(remote.getProfile().other ?? []).some((o) => o.id === otherMem.id), '#196: 旧文本 topic 兼容忽略')
  remote.restoreProfileItem({ group: 'other', topic: otherMem.text })
  // 空 key：profileIgnoreSlot('') 不得写空记录
  remote.profileIgnoreSlot({ slotKey: '' })
  const ignored = remote.getIgnoredProfileItems({ kind: 'user' })
  assert.ok(!(ignored.items ?? []).some((i) => i.group_key === '' && i.topic === ''), '#196: 空 key 不写 ignored 记录')
  // 旧库空行清理：手插空行 → 重开 store 后被清理
  store.db.prepare("INSERT OR REPLACE INTO profile_ignored_v2 (scope_type, scope_key, group_key, topic, at) VALUES ('user','','','',?)").run(Date.now())
  store.close()
  const reopened = M.openStore(`${root}/s-${seq}.db`)
  const emptyLeft = reopened.db.prepare("SELECT COUNT(*) n FROM profile_ignored_v2 WHERE group_key=''").get()
  assert.equal(Number(emptyLeft.n), 0, '#196: openStore 清理空 group/topic 脏记录')
  reopened.close()
  // #196 清理顺序：旧 profile_ignored 空 slot_key 迁移进 v2 后也必须被清掉（先迁移后清理）
  const p2 = join(root, `old-ignored-${++seq}.db`)
  let oldStore = M.openStore(p2)
  oldStore.db.prepare("INSERT INTO profile_ignored (slot_key, at) VALUES ('', 1)").run()
  oldStore.close()
  const old2 = M.openStore(p2)
  assert.equal(Number(old2.db.prepare("SELECT COUNT(*) n FROM profile_ignored_v2 WHERE group_key=''").get().n), 0, '#196: 旧 profile_ignored 空 slot 迁移后同样被清理')
  old2.close()
}

// ── #198：ignore → 期间缓存刷新（新增记忆）→ restore 必须恢复 ─────────────
{
  const store = newStore([
    { text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9 },
    { text: '测试框架统一用 Vitest', kind: 'preference', value_score: 0.9 },
    { text: '格式化工具统一用 Biome', kind: 'preference', value_score: 0.9 },
  ])
  const remote = remoteOf(store)
  const first = await remote.getProfileItems({ kind: 'user' })
  const target = first.items.find((i) => i.group === 'pkg_mgr') ?? first.items[0]
  remote.ignoreProfileItem({ group: target.group, topic: target.topic })
  // 期间新增记忆 → digest 变化 → getProfileItems 重算并写缓存
  store.add({ text: '数据库统一使用 SQLite 存储', kind: 'semantic', value_score: 0.9 })
  const during = await remote.getProfileItems({ kind: 'user' })
  assert.ok(!during.items.some((i) => i.group === target.group && i.topic === target.topic), '#198: ignore 后不可见')
  remote.restoreProfileItem({ group: target.group, topic: target.topic })
  const after = await remote.getProfileItems({ kind: 'user' })
  assert.ok(after.items.some((i) => i.group === target.group && i.topic === target.topic), '#198: 期间缓存刷新后 restore 仍能恢复（缓存存原始项）')
  assert.ok(remote.getProfile().items.some((i) => i.group === target.group && i.topic === target.topic), '#198: getProfile.items 也恢复')
  store.close()
}

// ── #195：getProfile().items 契约（同步缓存 or 降级）────────────────────────
{
  const store = newStore([
    { text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9 },
    { text: '测试框架统一用 Vitest', kind: 'preference', value_score: 0.9 },
    { text: '数据库统一使用 SQLite 存储', kind: 'semantic', value_score: 0.9 },
  ])
  const remote = remoteOf(store)
  const prof = remote.getProfile()
  assert.ok(Array.isArray(prof.items), '#195: getProfile 返回 items 数组')
  assert.ok(prof.items.length >= 1, '#195: items 非空（降级也要有结构）')
  for (const it of prof.items) {
    assert.equal(typeof it.topic, 'string', '#195: item.topic')
    assert.equal(typeof it.value, 'string', '#195: item.value')
    assert.equal(typeof it.group, 'string', '#195: item.group')
    assert.ok(Array.isArray(it.evidence_ids) && it.evidence_ids.length >= 1, '#195: item.evidence_ids 指向真实记忆')
    assert.ok(it.confidence === 'strong' || it.confidence === 'weak', '#195: item.confidence')
  }
  assert.ok(prof.items.every((it) => store.get(it.evidence_ids[0])), '#195: evidence id 均可解析')
  assert.ok(['cache', 'regex-fallback'].includes(prof.itemsSource), '#195: itemsSource 合法')
  assert.equal(typeof prof.itemsDigest, 'string', '#195: itemsDigest')
  // fake LLM 预热缓存 → getProfile.itemsSource=cache 且含 LLM topic
  const fakeLlm = {
    listProviders: () => [{ id: 'fake-provider' }],
    stream: (opts) => {
      assert.equal(opts.purpose, 'memory-profile-items')
      const ids = String(opts.messages?.[0]?.content?.[0]?.text ?? '').match(/\[(\d+)\]/g)?.map((x) => Number(x.slice(1, -1))) ?? []
      const payload = JSON.stringify({ items: [{ topic: '数据库约定', value: 'SQLite 存储', group: 'other', evidence_ids: [ids[0]], confidence: 'weak' }] })
      return (async function* () { for (const c of fakeChunks(payload)) yield c })()
    },
  }
  const fakeCtx2 = {
    reflect: { provide: () => () => {} },
    get: (n) => n === 'llm' ? fakeLlm : n === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) } : undefined,
  }
  const llmRemote = new M.MemoryRemote(fakeCtx2, store, undefined, undefined, () => ({ enabled: true, provider: 'fake-provider', model: 'fake-model', timeoutMs: 5000 }))
  const got = await llmRemote.getProfileItems({ kind: 'user' })
  assert.equal(got.source, 'llm', '#195: 预热走 LLM 路径')
  const prof2 = llmRemote.getProfile()
  assert.equal(prof2.itemsSource, 'cache', '#195: 缓存预热后 getProfile.itemsSource=cache')
  assert.ok(prof2.items.some((i) => i.value.includes('SQLite')), '#195: getProfile.items 含 LLM 归纳项')
  store.close()
}

rmSync(root, { recursive: true, force: true })
console.log('profile-scope-ignore: PASS（#194 scope 归并 / #196 ignored 一致+候选忽略 / #195 getProfile items 契约）')
