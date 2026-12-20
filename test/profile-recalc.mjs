/**
 * v0.16.2 TDD（先红后绿）：#205 项目画像生成 / #204 刷新强制重算 / T101 prompt 重写
 * 顺序：① 项目画像（items/work 区列表）→ ② force 重算 → ③ prompt。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'dsh-recalc-'))
process.env.DSH_HOME = join(root, 'home')
process.env.DSH_MEMORY_DB = join(root, 'main.db')
const M = await import('../dist/index.mjs')

const fakeChunks = (text) => [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text },
  { type: 'block-end', index: 0, block: { type: 'text', text } },
  { type: 'finish', reason: { kind: 'stop' } },
]
const makeLlm = (resolveItems) => {
  const state = { calls: 0, prompts: [] }
  const llm = {
    listProviders: () => [{ id: 'fake-provider' }],
    stream: (opts) => {
      state.calls++
      state.prompts.push(String(opts.messages?.[0]?.content?.[0]?.text ?? ''))
      const out = JSON.stringify(resolveItems(opts, state.calls))
      return (async function* () { for (const c of fakeChunks(out)) yield c })()
    },
  }
  return { llm, state }
}
const fakeCtx = (llm) => ({ reflect: { provide: () => () => {} }, get: (n) => n === 'llm' ? llm : n === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) } : undefined })
const makeRemote = (store, llm, sessions) => {
  const list = sessions?.list?.() ?? []
  const paths = [...new Set(list.map((s) => s.header?.cwd).filter(Boolean))]
  const ctx = fakeCtx(llm)
  const origGet = ctx.get
  ctx.get = (n) => n === 'workspaceRegistry'
    ? { list: () => paths.map((p, i) => ({ id: `w${i}`, path: p, title: p.split('/').filter(Boolean).pop() ?? p })) }
    : origGet(n)
  return new M.MemoryRemote(ctx, store, new M.MemoryService(store, M.DEFAULT_OPTIONS), sessions,
    () => ({ enabled: true, provider: 'fake-provider', model: 'fake-model', timeoutMs: 5000 }))
}
const itemsFromPrompt = (opts) => {
  const ids = String(opts.messages?.[0]?.content?.[0]?.text ?? '').match(/\[(\d+)\]/g)?.map((x) => Number(x.slice(1, -1))) ?? []
  return { items: [{ topic: '部署约定', value: 'Docker Compose 部署', group: 'other', evidence_ids: ids.length ? [ids[0]] : [], confidence: 'strong' }] }
}
const seedProject = (store, scopeKey = '/workspace') => [
  store.add({ text: '用 Docker Compose 部署后端服务', kind: 'semantic', scope_type: 'project', scope_key: scopeKey, value_score: 0.9 }),
  store.add({ text: '部署脚本统一放在 scripts 目录', kind: 'preference', scope_type: 'cwd', scope_key: scopeKey, value_score: 0.9 }),
]

// ── ① #205 项目画像：有记忆就归纳（1~2 条也调 LLM），无记忆不调 ────────────
{
  const store = M.openStore(join(root, 'p205.db'))
  const mems = seedProject(store)
  const emptyStore = M.openStore(join(root, 'p205-empty.db'))
  const { llm, state } = makeLlm((opts) => itemsFromPrompt(opts))
  const sessions = { list: () => [{ id: 's1', header: { cwd: '/workspace' } }, { id: 's2', header: { cwd: '/no-memory-ws' } }] }
  const remote = makeRemote(store, llm, sessions)
  // 1~2 条记忆也必须归纳（旧实现 >=3 才调，会漏）
  const projectItems = await remote.getProfileItems({ kind: 'project', scopeKey: '/workspace' })
  assert.equal(projectItems.source, 'llm', '#205: 2 条项目记忆也调用 LLM（门槛改为 >0）')
  assert.ok(projectItems.items.length >= 1, '#205: 项目画像项非空')
  assert.ok(projectItems.items.every((i) => i.evidence_ids.every((id) => mems.includes(id))), '#205: 项目画像项证据真实')
  assert.ok(store.getProfileItemsCache('project', '/workspace'), '#205: profile_items_cache 写入 project 记录')
  // 无记忆项目不得调 LLM
  const callsBefore = state.calls
  const none = await remote.getProfileItems({ kind: 'project', scopeKey: '/no-memory-ws' })
  assert.equal(state.calls, callsBefore, '#205: 无记忆项目不调 LLM')
  assert.equal(none.items.length, 0, '#205: 无记忆项目空画像项')
  // getProfile 返回 workspaces（含无记忆工作区）
  const prof = remote.getProfile()
  assert.ok(Array.isArray(prof.workspaces), '#205: getProfile.workspaces 数组')
  assert.ok(prof.workspaces.some((w) => w.path === '/workspace' && w.memories >= 2), '#205: workspaces 含有记忆项目')
  assert.ok(prof.workspaces.some((w) => w.path === '/no-memory-ws' && w.memories === 0), '#205: workspaces 含无记忆工作区')
  // 无 labels 的项目描述也必须调 LLM（旧 no profile labels: skip llm 条件过宽）
  const desc = await remote.generateProfileParagraph({ kind: 'project', scopeKey: '/workspace', force: true })
  assert.ok(desc && typeof desc.paragraph === 'string' && desc.paragraph.length > 0, '#205: 项目描述可生成（labels 为空不跳过）')
  store.close(); emptyStore.close()
}

// ── ② #204 force：跳过缓存、写新 digest、失败保旧结果 ─────────────────────
{
  const store = M.openStore(join(root, 'p204.db'))
  seedProject(store)
  store.add({ text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9 })
  const { llm, state } = makeLlm((opts) => itemsFromPrompt(opts))
  const sessions = { list: () => [{ id: 's1', header: { cwd: '/workspace' } }] }
  const remote = makeRemote(store, llm, sessions)
  // 先普通路径生成缓存
  const warm = await remote.getProfileItems({ kind: 'user' })
  const oldDigest = warm.digest
  const oldCalls = state.calls
  const recalc = await remote.recalcProfile()
  assert.equal(recalc.ok, true, '#204: 强制重算成功')
  assert.ok(recalc.count >= 1, '#204: 返回重算项数 N')
  assert.ok(state.calls > oldCalls, '#204: force 实际调用 LLM（不命中缓存）')
  const after = await remote.getProfileItems({ kind: 'user' })
  assert.notEqual(after.digest, undefined, '#204: 重算后 digest 可读')
  assert.equal(after.source, 'cache', '#204: 重算结果已写回缓存（再读命中）')
  assert.ok(after.items.length >= 1, '#204: 重算后画像项非空')
  // 失败路径：LLM 抛错 → ok=false + 旧结果保留（不覆盖缓存）
  const beforeFail = await remote.getProfileItems({ kind: 'user' })
  const failing = makeLlm(() => { throw new Error('llm down') })
  const remoteFail = makeRemote(store, failing.llm, sessions)
  const fail = await remoteFail.recalcProfile()
  assert.equal(fail.ok, false, '#204: LLM 失败重算返回 ok=false')
  const kept = await remoteFail.getProfileItems({ kind: 'user' })
  assert.equal(kept.source, 'cache', '#204: 失败后保留上次缓存')
  assert.deepEqual(kept.items, beforeFail.items, '#204: 失败后旧画像项不被替换')
  store.close()
}

// ── #209：LLM 合法空数组 ≠ 失败；LLM 不可用/非法输出给出明确原因 ─────────
{
  const store = M.openStore(join(root, 'p209.db'))
  store.add({ text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9 })
  const sessions = { list: () => [{ id: 's1', header: { cwd: '/workspace' } }] }
  // 合法空数组：force 应返回 source=llm/items=[]，recalc ok=true（1 条项目记忆可能确实无稳定项）
  const empty = makeLlm(() => ({ items: [] }))
  const remoteEmpty = makeRemote(store, empty.llm, sessions)
  const recalcEmpty = await remoteEmpty.recalcProfile()
  assert.equal(recalcEmpty.ok, true, '#209: LLM 合法空数组算成功（不误报重算失败）')
  const forced = await remoteEmpty.getProfileItems({ kind: 'user', force: true })
  assert.equal(forced.source, 'llm', '#209: 合法空数组 force 仍标记 llm')
  assert.equal(forced.items.length, 0, '#209: 空数组不强行回退规则')
  // 非法输出：ok=false 且 message 明确
  const invalid = { listProviders: () => [{ id: 'fake-provider' }], stream: () => (async function* () { for (const c of fakeChunks('not json')) yield c })() }
  const remoteInvalid = makeRemote(store, invalid, sessions)
  const recalcInvalid = await remoteInvalid.recalcProfile()
  assert.equal(recalcInvalid.ok, false, '#209: 非法输出重算失败')
  assert.ok(String(recalcInvalid.message ?? '').includes('未更新'), '#209: 失败 message 明确（未更新原因）')
  // 原始非空但全部校验失败（编造 evidence）≠ 合法空数组：必须失败且不清空旧缓存
  {
    const store2 = M.openStore(join(root, 'p209-invalid-items.db'))
    seedProject(store2)
    const good = makeLlm((opts) => itemsFromPrompt(opts))
    const warmRemote = makeRemote(store2, good.llm, sessions)
    const warm = await warmRemote.getProfileItems({ kind: 'user' })
    assert.ok(warm.items.length >= 1, '#209: 先有有效旧缓存')
    const oldCache = store2.getProfileItemsCache('user', '')
    const bogus = { listProviders: () => [{ id: 'fake-provider' }], stream: () => (async function* () { for (const c of fakeChunks(JSON.stringify({ items: [{ topic: '编造', value: 'x', group: 'other', evidence_ids: [999999], confidence: 'strong' }] }))) yield c })() }
    const badRemote = makeRemote(store2, bogus, sessions)
    const recalc = await badRemote.recalcProfile()
    assert.equal(recalc.ok, false, '#209: 原始非空全非法 → recalc 失败（不是合法空数组）')
    assert.ok(String(recalc.message ?? '').includes('未更新'), '#209: 全非法失败 message 明确')
    const cacheAfter = store2.getProfileItemsCache('user', '')
    assert.equal(cacheAfter?.items_json, oldCache?.items_json, '#209: 全非法不覆盖旧缓存')
    store2.close()
  }
  // LLM 未启用：明确提示，而不是笼统失败
  const disabled = new M.MemoryRemote(fakeCtx(empty.llm), store, new M.MemoryService(store, M.DEFAULT_OPTIONS), sessions, () => ({ enabled: false, timeoutMs: 5000 }))
  const recalcDisabled = await disabled.recalcProfile()
  assert.equal(recalcDisabled.ok, false, '#209: LLM 关闭重算失败')
  assert.ok(String(recalcDisabled.message ?? '').includes('LLM 未启用'), '#209: 失败 message 指明「LLM 未启用」')
  store.close()
}

// ── #207：UI 描述段与注入必须同一份 LLM 输出（digest 都含 memories）──────
{
  const store = M.openStore(join(root, 'p207.db'))
  store.add({ text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9, source_session: 's1' })
  store.add({ text: '回答尽量简洁', kind: 'preference', value_score: 0.9, source_session: 's2' })
  store.add({ text: '项目 SQLite 存数据', kind: 'semantic', scope_type: 'project', scope_key: '/workspace', value_score: 0.9 })
  const userDesc = '日常更倾向使用 pnpm 来管理依赖，并希望回答尽量简洁。'
  const projDesc = '项目使用 SQLite 存储数据，技术栈保持简单稳定。'
  const llm = {
    listProviders: () => [{ id: 'fake-provider' }],
    stream: (opts) => {
      const text = opts.purpose === 'memory-profile' ? (String(opts.messages?.[0]?.content?.[0]?.text ?? '').includes('【项目】') ? projDesc : userDesc) : '{"items":[]}'
      return (async function* () { for (const c of fakeChunks(text)) yield c })()
    },
  }
  const remote = makeRemote(store, llm, { list: () => [{ id: 's1', header: { cwd: '/workspace' } }] })
  const gu = await remote.generateProfileParagraph({ kind: 'user', force: true })
  assert.equal(gu.paragraph, userDesc, '#207: 用户 LLM 描述写入缓存')
  assert.equal(remote.getProfile().paragraph, userDesc, '#207: getProfile.paragraph 命中同一 LLM 缓存（不退回模板）')
  const injU = M.buildUserProfileText(store, 600)
  assert.ok(injU?.markdown.includes('## 用户画像') && injU?.markdown.includes('pnpm') && injU?.markdown.includes('简洁'), '#212: 注入 user 改为画像项 Markdown（含值）；UI 描述段仍为 LLM 文本')
  const gp = await remote.generateProfileParagraph({ kind: 'project', scopeKey: '/workspace', force: true })
  assert.equal(gp.paragraph, projDesc, '#207: 项目 LLM 描述写入缓存')
  const proj = (remote.getProfile().projects ?? []).find((p) => p.scopeKey === '/workspace')
  assert.equal(proj?.desc, projDesc, '#207: 项目 desc 命中同一 LLM 缓存')
  const injP = M.buildProjectProfileText(store, '/workspace', 600)
  assert.ok(injP?.markdown.startsWith('## 项目画像 · workspace') && injP?.markdown.includes('SQLite'), '#212: 注入 project 改为画像项 Markdown；UI desc 仍为 LLM 文本')
  store.close()
}

// ── ③ T101 prompt 全文/版本/客户端真实提示 ───────────────────────────────
{
  assert.ok(M.PROFILE_ITEMS_SYSTEM.includes('提炼优于归纳，归纳优于精简'), 'T101: 核心原则句')
  assert.ok(M.PROFILE_ITEMS_SYSTEM.includes('请认真区别内容，不是画像的内容不要归纳'), 'T101: 规则 9 句')
  assert.ok(M.PROFILE_ITEMS_SYSTEM.includes('帮我改第3行'), 'T101: 规则 9 反例')
  assert.ok(M.PROFILE_ITEMS_SYSTEM.includes('应尽量填满'), 'T101: 结尾尽量填满')
  assert.ok(!M.PROFILE_ITEMS_SYSTEM.includes('宁缺毋滥'), 'T101: 移除宁缺毋滥')
  assert.equal(M.PROFILE_ITEMS_PROMPT_VERSION, 5, 'T102: prompt 版本 5（4 类/5 类分组）')
  assert.equal(M.profileItemsTimeoutMs(5000), 6000, '#204 真机: 低配置超时仍保底 6s')
  assert.equal(M.profileItemsTimeoutMs(20000), 20000, '#204 真机: 使用配置 llmTimeoutMs（test host 20s）')
  const client = readFileSync(new URL('../src/client.tsx', import.meta.url), 'utf8')
  assert.ok(client.includes('计算中…'), '#204: 按钮重算期间显示「计算中…」')
  assert.ok(client.includes('已重算（'), '#204: 成功 toast 真实项数')
  assert.ok(client.includes('重算失败，已保留上次结果'), '#204: 失败 toast')
  assert.ok(client.includes('await loadItems() // #208'), '#208: 刷新后重新加载用户画像项列表')
  assert.ok(client.includes('rv as { message?: string }'), '#209: 失败 toast 带明确原因')
}

// ── 契约 ────────────────────────────────────────────────────────────────
{
  const store = M.openStore(join(root, 'contract.db'))
  seedProject(store)
  const { llm } = makeLlm((opts) => itemsFromPrompt(opts))
  const remote = makeRemote(store, llm, { list: () => [{ id: 'wc', header: { cwd: '/workspace' } }] })
  const prof = remote.getProfile()
  const recalc = await remote.recalcProfile()
  const info = M.createMemoryRemoteInfo()
  const parse = (ep, value) => {
    const d = info.descriptors.find((x) => x.method === ep)
    assert.ok(d?.result?.create, `契约: ${ep}`)
    d.result.create().parse(value)
  }
  const parsedProf = (() => {
    const d = info.descriptors.find((x) => x.method === 'getProfile')
    assert.ok(d?.result?.create, '契约: getProfile descriptor')
    return d.result.create().parse(prof)
  })()
  assert.ok(Array.isArray(parsedProf.workspaces) && parsedProf.workspaces.length >= 1, '#206: strict result 保留 workspaces（不被剥离）')
  assert.ok('currentWorkspace' in parsedProf, '#206: strict result 保留 currentWorkspace')
  parse('recalcProfile', recalc)
  assert.equal(info.descriptors.length, 46, '契约: endpoints 46')
  store.close()
}

rmSync(root, { recursive: true, force: true })
console.log('profile-recalc: PASS（#205 项目画像 / #204 force 重算 / T101 prompt）')
