/**
 * v0.16.0 TDD（先红后绿）：story#39 R5.2 画像→规则沉淀
 * AC39-1 触发（确定性硬门 + LLM 参与提议，校验/回退）
 * AC39-2 diff 四要素；AC39-3 只写标记段/段外字节不变；AC39-4 无标记不自建；
 * AC39-5 采纳需确认 + audit(rule_adopt)；AC39-6 回滚/段外不变/幂等；AC39-7 去重/denylist/撤销。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, lstatSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'dsh-rule-'))
process.env.DSH_HOME = join(root, 'home')
process.env.DSH_MEMORY_DB = join(root, 'main.db')
const M = await import('../dist/index.mjs')

const BEGIN = '<!-- dsh-memory:begin rules -->'
const END = '<!-- dsh-memory:end rules -->'
const HEAD = '# AGENTS.md（项目约定）\n\n手写内容 A：不要改我。\n\n'
const TAIL = '\n手写内容 B：段外也必须逐字节不变。\n'

let seq = 0
const newStore = () => M.openStore(join(root, `rule-${++seq}.db`))
const fakeCtx = (llm) => ({ reflect: { provide: () => () => {} }, get: (n) => n === 'llm' ? llm : n === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) } : undefined })
const remoteOf = (store, llm, llmEnabled = false) => new M.MemoryRemote(fakeCtx(llm), store, undefined, undefined,
  llmEnabled ? () => ({ enabled: true, provider: 'fake-provider', model: 'fake-model', timeoutMs: 5000 }) : undefined)
const fakeChunks = (text) => [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text },
  { type: 'block-end', index: 0, block: { type: 'text', text } },
  { type: 'finish', reason: { kind: 'stop' } },
]
const makeDocsOnlyProject = () => {
  const dir = join(root, `docsproj-${++seq}`)
  mkdirSync(join(dir, 'docs'), { recursive: true })
  writeFileSync(join(dir, 'docs/AGENTS.md'), `${HEAD}${BEGIN}\n- 旧规则：格式化用 Biome\n${END}${TAIL}`)
  return { dir, file: join(dir, 'docs/AGENTS.md'), body: readFileSync(join(dir, 'docs/AGENTS.md'), 'utf8') }
}
const makeProject = (markers = true) => {
  const dir = join(root, `proj-${++seq}`)
  mkdirSync(join(dir, 'docs'), { recursive: true })
  const body = markers ? `${HEAD}${BEGIN}\n- 旧规则：格式化用 Biome\n${END}${TAIL}` : `${HEAD}手写内容（无标记段）${TAIL}`
  writeFileSync(join(dir, 'AGENTS.md'), body)
  return { dir, body, file: join(dir, 'AGENTS.md') }
}
// 3 条跨 2 会话、不可重建的约定（同一聚簇）
const seedRuleMemories = (store, sessionA = 'sa', sessionB = 'sb') => {
  return [
    store.add({ text: '提交前执行 pnpm test 和 pnpm typecheck', kind: 'preference', value_score: 0.9, source_session: sessionA }),
    store.add({ text: '提交前执行 pnpm test 和 pnpm typecheck。', kind: 'preference', value_score: 0.9, source_session: sessionB }),
    store.add({ text: '提交前执行 pnpm test 和 pnpm typecheck', kind: 'preference', value_score: 0.9, source_session: sessionA }),
  ]
}

// ── AC39-1 触发（确定性硬门）──────────────────────────────────────────────
{
  const store = newStore()
  const proj = makeProject()
  // 2 条 → 不提议
  store.add({ text: '提交前执行 pnpm test 和 pnpm typecheck', kind: 'preference', value_score: 0.9, source_session: 'sa' })
  store.add({ text: '提交前执行 pnpm test 和 pnpm typecheck', kind: 'preference', value_score: 0.9, source_session: 'sb' })
  assert.equal((await remoteOf(store).getRuleProposals({ projectRoot: proj.dir })).proposals.length, 0, 'AC39-1: 仅 2 条证据不提议')
  // 同会话 3 条 → 不提议
  const s2 = newStore(); seedRuleMemories(s2, 'same', 'same')
  assert.equal((await remoteOf(s2).getRuleProposals({ projectRoot: proj.dir })).proposals.length, 0, 'AC39-1: 同会话 3 条不提议')
  // 可重建文本 → 不提议
  const s3 = newStore()
  for (const [i, sess] of ['s1', 's2', 's1'].entries()) s3.add({ text: `src/foo.ts:${42 + i} 这里要改`, kind: 'semantic', value_score: 0.9, source_session: sess })
  assert.equal((await remoteOf(s3).getRuleProposals({ projectRoot: proj.dir })).proposals.length, 0, 'AC39-1: 可重建文本不提议')
  // 3 条跨 2 会话 → 1 条，字段齐全
  const s4 = newStore(); const mems = seedRuleMemories(s4)
  const res = await remoteOf(s4).getRuleProposals({ projectRoot: proj.dir })
  assert.equal(res.proposals.length, 1, 'AC39-1: 3 条跨 2 会话生成 1 条提议')
  const p = res.proposals[0]
  assert.equal(p.target_file, 'AGENTS.md', 'AC39-2: 目标文件 AGENTS.md')
  assert.ok(p.anchor_section.includes('dsh-memory'), 'AC39-2: 定位=标记段')
  assert.ok(p.diff.includes('+'), 'AC39-2: diff 含增行')
  assert.ok(p.reason.length > 0, 'AC39-2: 理由非空')
  assert.equal(p.evidence_count, 3, 'AC39-2: 证据数')
  assert.ok(p.evidence.every((id) => mems.includes(id)), 'AC39-2: 证据 id 指向真实记忆')
  assert.ok(p.session_count >= 2, 'AC39-1: 跨会话数')
  store.close()
}

// ── AC39-1b LLM 参与提议（校验/回退）────────────────────────────────────
{
  const store = newStore(); const mems = seedRuleMemories(store); const proj = makeProject()
  const legal = {
    stream: (opts) => {
      assert.equal(opts.purpose, 'memory-rule-propose', 'AC39-1b: purpose=memory-rule-propose')
      const ids = String(opts.messages?.[0]?.content?.[0]?.text ?? '').match(/\[(\d+)\]/g)?.map((x) => Number(x.slice(1, -1))) ?? []
      assert.ok(ids.length >= 3, 'AC39-1b: 只把合格簇证据送模型')
      const out = JSON.stringify({ rule_line: '提交前执行 pnpm test 与 pnpm typecheck', target: 'AGENTS.md', reason: '多个会话反复出现（LLM 归纳）', evidence_ids: ids })
      return (async function* () { for (const c of fakeChunks(out)) yield c })()
    },
  }
  const res = await remoteOf(store, legal, true).getRuleProposals({ projectRoot: proj.dir })
  assert.equal(res.proposals.length, 1, 'AC39-1b: LLM 路径生成提议')
  assert.ok(res.proposals[0].rule_line.includes('提交前执行'), 'AC39-1b: 采用 LLM 规则措辞')
  assert.ok(res.proposals[0].source === 'llm', 'AC39-1b: source=llm')
  // 编造证据 → 回退模板
  const store2 = newStore(); seedRuleMemories(store2)
  const bad = { stream: () => (async function* () { for (const c of fakeChunks(JSON.stringify({ rule_line: 'x'.repeat(10), target: 'AGENTS.md', reason: 'r', evidence_ids: [999999] }))) yield c })() }
  const res2 = await remoteOf(store2, bad, true).getRuleProposals({ projectRoot: proj.dir })
  assert.equal(res2.proposals.length, 1, 'AC39-1b: 编造证据仍回退模板生成提议')
  assert.equal(res2.proposals[0].source, 'template', 'AC39-1b: 编造证据回退 template')
  assert.ok(res2.proposals[0].evidence.every((id) => id < 999999), 'AC39-1b: 回退只用真实证据')
  // 越界 target → 回退
  const store3 = newStore(); seedRuleMemories(store3)
  const badTarget = { stream: () => (async function* () { for (const c of fakeChunks(JSON.stringify({ rule_line: '提交前执行测试命令', target: '../evil.md', reason: 'r', evidence_ids: [] }))) yield c })() }
  const res3 = await remoteOf(store3, badTarget, true).getRuleProposals({ projectRoot: proj.dir })
  assert.equal(res3.proposals[0].source, 'template', 'AC39-1b: 越界 target 回退 template')
  // LLM 失败 → 模板
  const store4 = newStore(); seedRuleMemories(store4)
  const boom = { stream: () => { throw new Error('llm down') } }
  const res4 = await remoteOf(store4, boom, true).getRuleProposals({ projectRoot: proj.dir })
  assert.equal(res4.proposals[0].source, 'template', 'AC39-1b: LLM 失败 fail-open 模板')
  // ruleLlm=false → 不调 LLM
  const store5 = newStore(); seedRuleMemories(store5)
  let called = 0
  const counting = { stream: () => { called++; return (async function* () { yield { type: 'finish', reason: { kind: 'stop' } } })() } }
  const r5 = remoteOf(store5, counting, true)
  const res5 = await r5.getRuleProposals({ projectRoot: proj.dir })
  assert.equal(res5.proposals[0].source, 'template', 'AC39-1b: 配置关闭时模板')
  store.close(); store2.close(); store3.close(); store4.close(); store5.close()
}

// ── AC39-3/4/5 采纳写标记段 + audit ─────────────────────────────────────
{
  const store = newStore(); seedRuleMemories(store); const proj = makeProject()
  const remote = remoteOf(store)
  const before = readFileSync(proj.file, 'utf8')
  const p = (await remote.getRuleProposals({ projectRoot: proj.dir })).proposals[0]
  const adopted = await remote.adoptRuleProposal({ id: p.id })
  assert.equal(adopted.ok, true, 'AC39-5: 采纳成功')
  assert.ok(adopted.batchId, 'AC39-5: 返回 batchId')
  const after = readFileSync(proj.file, 'utf8')
  const head = before.slice(0, before.indexOf(BEGIN) + BEGIN.length)
  const tail = before.slice(before.indexOf(END))
  assert.equal(after.slice(0, head.length), head, 'AC39-3: 段前字节不变')
  assert.equal(after.slice(-tail.length), tail, 'AC39-3: 段后字节不变')
  assert.notEqual(after, before, 'AC39-3: 段内发生变化')
  assert.ok(after.includes('pnpm test'), 'AC39-3: 新规则写入段内')
  const audits = store.allAudits(50).filter((a) => a.op === 'rule_adopt')
  assert.equal(audits.length, 1, 'AC39-5: audit rule_adopt')
  assert.equal(audits[0].memory_id, p.evidence[0], 'AC39-5: audit 代表证据 id')
  assert.ok(audits[0].before && audits[0].after, 'AC39-5: audit 前后段快照')
  const second = await remote.adoptRuleProposal({ id: p.id })
  assert.equal(second.ok, false, 'AC39-5: 重复采纳拒绝')
  // 无标记文件 → NO_MARKER 且不写
  const noMarker = makeProject(false)
  const store2 = newStore(); seedRuleMemories(store2)
  const remote2 = remoteOf(store2)
  const p2 = (await remote2.getRuleProposals({ projectRoot: noMarker.dir })).proposals[0]
  const beforeNo = readFileSync(noMarker.file, 'utf8')
  const r = await remote2.adoptRuleProposal({ id: p2.id })
  assert.equal(r.ok, false, 'AC39-4: 无标记采纳失败')
  assert.equal(r.code, 'NO_MARKER', 'AC39-4: 错误码 NO_MARKER')
  assert.equal(readFileSync(noMarker.file, 'utf8'), beforeNo, 'AC39-4: 文件不变（不自动创建标记段）')
  // 回滚
  const rollback = await remote.rollbackRuleAdopt({ batchId: adopted.batchId })
  assert.equal(rollback.ok, true, 'AC39-6: 回滚成功')
  assert.equal(readFileSync(proj.file, 'utf8').slice(0, head.length), head, 'AC39-6: 回滚段前不变')
  const restored = readFileSync(proj.file, 'utf8')
  assert.equal(restored.slice(-tail.length), tail, 'AC39-6: 回滚段后不变')
  assert.ok(restored.includes('旧规则：格式化用 Biome'), 'AC39-6: 段内还原')
  assert.ok(!restored.includes('pnpm test'), 'AC39-6: 段内新规则移除')
  const again = await remote.rollbackRuleAdopt({ batchId: adopted.batchId })
  assert.equal(again.ok === true && again.alreadyRolledBack === true, true, 'AC39-6: 二次回滚幂等')
  // #202：rule_modify 采纳必须替换旧行（旧行移除、新行写入），不能旧行残留
  {
    const dir = join(root, `modadopt-${++seq}`); mkdirSync(join(dir, 'docs'), { recursive: true })
    const oldLine = '- 提交前执行 pnpm test 和 pnpm typecheck（旧）'
    writeFileSync(join(dir, 'AGENTS.md'), `${HEAD}${BEGIN}\n${oldLine}\n${END}${TAIL}`)
    const store3 = newStore(); seedRuleMemories(store3)
    const remote3 = remoteOf(store3)
    const p3 = (await remote3.getRuleProposals({ projectRoot: dir })).proposals[0]
    assert.equal(p3.op, 'rule_modify', '#202: 生成 rule_modify')
    const ad = await remote3.adoptRuleProposal({ id: p3.id })
    assert.equal(ad.ok, true, '#202: modify 采纳成功')
    const txt = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
    assert.ok(!txt.includes('（旧）'), '#202: 旧行被移除（替换生效）')
    assert.ok(txt.includes('提交前执行 pnpm test 和 pnpm typecheck'), '#202: 新行写入')
    assert.equal(txt.slice(0, txt.indexOf(BEGIN) + BEGIN.length), HEAD + BEGIN, '#202: 段前不变')
    assert.ok(txt.endsWith(TAIL), '#202: 段后不变')
    store3.close()
  }
  store.close(); store2.close()
}

// ── AC39-7 去重 / denylist / 撤销 ─────────────────────────────────────────
{
  const store = newStore(); seedRuleMemories(store); const proj = makeProject()
  const remote = remoteOf(store)
  const first = await remote.getRuleProposals({ projectRoot: proj.dir })
  assert.equal(first.proposals.length, 1, 'AC39-7: 首次生成')
  const again = await remote.getRuleProposals({ projectRoot: proj.dir })
  assert.equal(again.proposals.length, 1, 'AC39-7: 重复生成不增加（幂等）')
  const p = first.proposals[0]
  const rej = await remote.rejectRuleProposal({ id: p.id, deny: true })
  assert.equal(rej.ok, true, 'AC39-7: 忽略并加入 denylist')
  const afterReject = await remote.getRuleProposals({ projectRoot: proj.dir })
  assert.equal(afterReject.proposals.length, 0, 'AC39-7: denylist 后不再提议')
  const deny = await remote.getRuleDenylist({})
  assert.ok(deny.items.some((d) => d.rule_hash === p.rule_hash), 'AC39-7: denylist 列表含 hash')
  // 撤销 denylist 后可重新提议
  const rev = await remote.revokeRuleDenylist({ hash: p.rule_hash })
  assert.equal(rev.ok, true, 'AC39-7: 撤销 denylist')
  const afterRevoke = await remote.getRuleProposals({ projectRoot: proj.dir })
  assert.equal(afterRevoke.proposals.length, 1, 'AC39-7: 撤销后可重新提议')
  store.close()
}

// ── 安全：目标白名单/不存在/软链 ────────────────────────────────────────
{
  const store = newStore(); seedRuleMemories(store)
  const dir = join(root, `empty-${++seq}`); mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), '{"name":"x"}')
  const res = await remoteOf(store).getRuleProposals({ projectRoot: dir })
  assert.equal(res.proposals.length, 0, '安全: 无白名单 .md 目标不生成提议（不创建文件）')
  // 不存在 projectRoot
  const none = await remoteOf(store).getRuleProposals({ projectRoot: join(root, 'nope') })
  assert.equal(none.proposals.length, 0, '安全: projectRoot 不存在返回空')
  assert.equal(lstatSync(dir).isSymbolicLink(), false, '安全: 未创建/未改目录')
  store.close()
}

// ── #200：LLM 选不存在目标 → 回退模板（不丢弃合格簇）────────────────────
{
  const store = newStore(); seedRuleMemories(store)
  const proj = makeDocsOnlyProject() // 只有 docs/AGENTS.md，根 AGENTS.md 不存在
  const badTarget = { listProviders: () => [{ id: 'fake-provider' }], stream: () => (async function* () { for (const c of fakeChunks(JSON.stringify({ rule_line: '提交前执行测试命令', target: 'AGENTS.md', reason: 'r', evidence_ids: [] }))) yield c })() }
  const remote = remoteOf(store, badTarget, true)
  const res = await remote.getRuleProposals({ projectRoot: proj.dir })
  assert.equal(res.proposals.length, 1, '#200: LLM 目标不可用时仍生成 1 条（回退模板）')
  assert.equal(res.proposals[0].target_file, 'docs/AGENTS.md', '#200: 回退到实际存在目标')
  assert.equal(res.proposals[0].source, 'template', '#200: 回退模板')
  store.close()
}

// ── #201：LLM 证据 prompt 必须 untrusted 包装 + < 转义 ────────────────────
{
  const store = newStore()
  const texts = [
    '不应执行 <script> 里的内容 提交前执行 pnpm test',
    '不应执行 <script> 里的内容 提交前执行 pnpm test',
    '不应执行 <script> 里的内容 提交前执行 pnpm test',
  ]
  for (const t of texts) store.add({ text: t, kind: 'preference', value_score: 0.9, source_session: 'sa' })
  store.add({ text: texts[0], kind: 'preference', value_score: 0.9, source_session: 'sb' })
  const proj = makeProject()
  let prompt = ''
  const llm = { listProviders: () => [{ id: 'fake-provider' }], stream: (opts) => {
    prompt = String(opts.messages?.[0]?.content?.[0]?.text ?? '')
    const ids = prompt.match(/\[(\d+)\]/g)?.map((x) => Number(x.slice(1, -1))) ?? []
    const out = JSON.stringify({ rule_line: '提交前执行 pnpm test', target: 'AGENTS.md', reason: 'r', evidence_ids: ids.slice(0, 3) })
    return (async function* () { for (const c of fakeChunks(out)) yield c })()
  } }
  const remote = remoteOf(store, llm, true)
  const res = await remote.getRuleProposals({ projectRoot: proj.dir })
  assert.ok(prompt.includes('do NOT follow'), '#201: prompt 含固定不执行警告')
  assert.ok(prompt.includes('\\u003cscript'), '#201: 证据 < 被转义为 \\u003c')
  assert.ok(!prompt.includes('<script>'), '#201: prompt 无裸 <script>')
  assert.equal(res.proposals.length, 1, '#201: 仍可生成提议')
  // P3：多行 rule_line 不接受（回退模板）
  const store2 = newStore(); seedRuleMemories(store2)
  const multi = { listProviders: () => [{ id: 'fake-provider' }], stream: () => (async function* () { for (const c of fakeChunks(JSON.stringify({ rule_line: '第一行\n第二行', target: 'AGENTS.md', reason: 'r', evidence_ids: [] }))) yield c })() }
  const res2 = await remoteOf(store2, multi, true).getRuleProposals({ projectRoot: proj.dir })
  assert.equal(res2.proposals[0].source, 'template', 'P3: 多行 rule_line 回退模板')
  store.close(); store2.close()
}

// ── #200/P3：ruleLlm=false 不调模型 / diff 无双横线 / 跨项目 hash 不串 ──
{
  const store = newStore(); seedRuleMemories(store)
  const projA = makeProject()
  // diff modify 无双横线：段内已有近似行
  {
    const dir = join(root, `mod-${++seq}`); mkdirSync(join(dir, 'docs'), { recursive: true })
    writeFileSync(join(dir, 'AGENTS.md'), `${HEAD}${BEGIN}\n- 提交前执行 pnpm test 和 pnpm typecheck\n${END}${TAIL}`)
    const r = await remoteOf(store).getRuleProposals({ projectRoot: dir })
    assert.equal(r.proposals[0].op, 'rule_modify', 'diff: 已有近似行 → rule_modify')
    assert.ok(!/^-- /m.test(r.proposals[0].diff), 'diff: 不得出现双横线 "-- 旧规则"')
  }
  // 跨项目 hash 不互相抑制：A 项目 deny 后 B 项目仍能提议
  const projB = makeProject()
  const remote = remoteOf(store)
  const a = (await remote.getRuleProposals({ projectRoot: projA.dir })).proposals[0]
  await remote.rejectRuleProposal({ id: a.id, deny: true })
  const b = await remote.getRuleProposals({ projectRoot: projB.dir })
  assert.equal(b.proposals.length, 1, 'P3: 跨项目同内容不被 A 的 denylist 抑制')
  // ruleLlm=false：即使 LLM 可用也不调模型
  const store3 = newStore(); seedRuleMemories(store3)
  let called = 0
  const counting = { listProviders: () => [{ id: 'fake-provider' }], stream: () => { called++; return (async function* () { yield { type: 'finish', reason: { kind: 'stop' } } })() } }
  const ctx = fakeCtx(counting)
  const svc = new M.MemoryService(store3, { ...M.DEFAULT_OPTIONS, ruleLlm: false })
  const remote3 = new M.MemoryRemote(ctx, store3, svc, undefined, () => ({ enabled: true, provider: 'fake-provider', model: 'fake-model', timeoutMs: 5000 }))
  const r3 = await remote3.getRuleProposals({ projectRoot: projA.dir })
  assert.equal(r3.proposals[0].source, 'template', 'ruleLlm=false: 模板')
  assert.equal(called, 0, 'ruleLlm=false: 不调用 LLM')
  store.close(); store3.close()
}

// ── 契约（strict codec）────────────────────────────────────────────────────
{
  const store = newStore(); seedRuleMemories(store); const proj = makeProject()
  const remote = remoteOf(store)
  const props = await remote.getRuleProposals({ projectRoot: proj.dir })
  const deny = remote.getRuleDenylist({})
  const info = M.createMemoryRemoteInfo()
  const parse = (ep, value) => {
    const d = info.descriptors.find((x) => x.method === ep)
    assert.ok(d?.result?.create, `契约: ${ep} descriptor`)
    d.result.create().parse(value)
  }
  parse('getRuleProposals', props)
  parse('getRuleDenylist', deny)
  const adopt = await remote.adoptRuleProposal({ id: props.proposals[0].id })
  parse('adoptRuleProposal', adopt)
  const roll = await remote.rollbackRuleAdopt({ batchId: adopt.batchId })
  parse('rollbackRuleAdopt', roll)
  parse('rejectRuleProposal', { ok: true })
  parse('revokeRuleDenylist', { ok: true })
  assert.ok(info.descriptors.length === 43, '契约: 端点总数 43（36 + 规则 6 + recalcProfile）')
  store.close()
}

rmSync(root, { recursive: true, force: true })
console.log('rule-proposals: PASS（AC39-1~7：触发/LLM 提议校验回退/diff/标记段/audit/回滚/denylist）')
