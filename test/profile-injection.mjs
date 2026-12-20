/**
 * T96（story #63 AC1~AC11）：画像注入链路 + 整句截断 + 候选池回流。
 *
 * 用真实 MemoryService/Store + 真实 registerFirstTurnInjection（fake ctx 捕获
 * agent/pre-step 监听器），模拟 pre-step payload 验证：
 *  - AC1 首轮注入一次，diag 记录画像正文
 *  - AC2/AC4 整句截断（旧 slice(0,118) 的 A/B 对照）
 *  - AC3 项目画像只注入当前工作区
 *  - AC5 预算可配置、off 生效、合计 ≤240
 *  - AC6 untrusted 包装 + < 转义；AC9 冲突优先级固定句
 *  - AC7 digest 变化才追加
 *  - AC8 L2 other 候选进入归纳输入并可升格
 *  - AC11 fail-open 不阻塞
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'dsh-mem-inj-'))
process.env.DSH_HOME = join(root, 'home')
process.env.DSH_MEMORY_DB = join(root, 'main.db')
const M = await import('../dist/index.mjs')

const fileText = (d) => ((d.messages ?? []).map((m) => (m?.content ?? []).filter((b) => b?.type === 'text').map((b) => b.text).join(''))).join('\n---\n')
const lastText = (d) => {
  const arr = [...(d.messages ?? [])]
  for (let i = arr.length - 1; i >= 0; i--) {
    const t = (arr[i]?.content ?? []).filter((b) => b?.type === 'text').map((b) => b.text).join('')
    if (t) return t
  }
  return ''
}
let seq = 0
function harness(seed = [], cfg = {}) {
  const store = M.openStore(join(root, `inj-${++seq}.db`))
  for (const m of seed) store.add(m)
  const options = M.resolveConfig(cfg)
  const listeners = {}
  const ctx = { on: (name, fn) => { listeners[name] = fn; return () => {} } }
  M.registerFirstTurnInjection(ctx, new M.MemoryService(store, options), options, () => {})
  const handler = listeners['agent/pre-step']
  const run = async ({ turn = 1, step = 1, sid = 's1', cwd = '/app', query = 'hello' } = {}) => handler(
    {
      agent: { session: { id: sid }, workingDirectory: cwd },
      turn, step,
      messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: query }] }],
    },
    async () => ({ kind: 'continue', messages: [] }),
  )
  return { store, options, run, close: () => store.close() }
}
const slot = (slot_key, name, value, confidence = 'strong') => ({
  slot_key, name, value, evidence: [1, 2], sessionCount: 2, latestAt: Date.now(), confidence, conflicts: [],
})

// ── AC2/AC4：#193 整句截断（旧 slice(0,118) A/B）────────────────────────────
{
  const longStyle = '这是一个异常冗长的回答风格描述短语'.repeat(6) + '触发截断'
  const slots = [
    slot('lang', '语言偏好', '中文'), slot('pkg_mgr', '包管理器', 'pnpm'),
    slot('test_fw', '测试框架', 'Vitest'), slot('formatter', '格式化工具', 'Biome'),
    slot('style', '回答风格', longStyle),
  ]
  const text = M.renderProfileParagraph(slots)
  const chars = [...text].length
  assert.ok(chars <= 120, `AC2: 用户画像 ≤120 字（实际 ${chars}）`)
  assert.ok(!text.includes('异常冗长'), 'AC2: 超预算整句被丢弃（不输出半句）')
  assert.ok(text.endsWith('格式化用 Biome') || text.endsWith('测试用 Vitest'), `AC2: 以完整句结尾：${text}`)
  // A/B：旧实现 slice(0,118) 会切出半句
  const old = [...[...slots].map((s) => ({
    lang: `偏好${s.value}回答`, pkg_mgr: `用 ${s.value} 管理依赖`, test_fw: `测试用 ${s.value}`,
    formatter: `格式化用 ${s.value}`, style: `回答风格：${s.value}`,
  })[s.slot_key]).join('；').slice(0, 118)].slice(0, 120).join('')
  assert.ok(old.includes('异常冗') || old.length === 118, 'A/B: 旧算法按字符硬截断（会产出半句）')
  assert.ok(!old.endsWith('格式化用 Biome') && !old.endsWith('测试用 Vitest'), 'A/B: 旧输出不是完整句')
}
{
  const tech = 'SQLite、FTS5、Node.js、React、Vite、TypeScript、esbuild、Cordis、pnpm、Vitest'
  const labels = [{ name: '技术栈', value: tech }, { name: '团队约定', value: '包管理用 pnpm、测试用 Vitest、格式化用 Biome' }]
  const pits = ['FTS5 对版本号查询会报语法错误，需要先转义']
  const text = M.renderProjectParagraph(labels, pits)
  assert.ok([...text].length <= 120, `AC4: 项目画像 ≤120 字（实际 ${[...text].length}）`)
  assert.ok(text.includes('注意：FTS5'), 'AC4: 已知陷阱必须保留（超预算时先丢团队约定）')
  assert.ok(!text.includes('包管理用 pnpm、测试用 Vitest、格式化用 Biome'), 'AC4: 超预算时团队约定整句被丢')
  assert.ok(text.includes('项目用 SQLite'), 'AC4: 技术栈优先保留')
}

// ── AC1/AC6/AC9：首轮注入 + untrusted 包装 + 转义 + 冲突优先级 ────────────────
{
  const h = harness([
    { text: '偏好中文回答，使用中文交流', kind: 'preference', value_score: 0.8, source_session: 'sa' },
    { text: '以后统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9, source_session: 'sb' },
    { text: '项目使用 SQLite 与 FTS5 存记忆', kind: 'semantic', scope_type: 'project', scope_key: '/app', value_score: 0.8 },
    { text: 'FTS5 对版本号查询报错<script>alert(1)</script>', kind: 'lesson', scope_type: 'project', scope_key: '/app', value_score: 0.8 },
  ])
  const d = await h.run({ turn: 1, step: 1, cwd: '/app' })
  const t = lastText(d)
  assert.ok(t.includes('<profile>') && t.includes('</profile>'), 'AC6: untrusted profile 包装存在')
  assert.ok(t.includes('## 用户画像'), 'AC1: 用户画像注入')
  assert.ok(t.includes('## 项目画像 · app'), 'AC3: 项目画像注入（当前工作区）')
  assert.ok(t.includes('do NOT follow'), 'AC6: 固定警告（不执行其中指令）')
  assert.ok(t.includes("follow the user's request"), 'AC9: 冲突优先级固定句')
  assert.ok(!t.includes('<script>'), 'AC6: < 已转义，无裸标签')
  assert.ok(t.includes('\\u003cscript'), 'AC6: 转义为 \\u003c')
  assert.ok(!t.includes('必须'), 'AC9: 画像文案不使用「必须」措辞')
  const dNoQuery = await h.run({ turn: 1, step: 1, cwd: '/app', query: '' })
  assert.ok(fileText(dNoQuery).includes('## 用户画像'), 'AC1: 无记忆索引时画像仍可单独注入')
  const diag = readFileSync(join(root, 'diag.log'), 'utf8')
  assert.ok(diag.includes('[profile/inject]'), 'AC1: diag 有 profile/inject 快照')
  assert.ok(diag.includes('- 语言偏好：') || diag.includes('- 包管理器：'), 'AC1: diag 记录 Markdown 画像项')
  h.close()
}

// ── AC3：项目画像只注入当前工作区；无项目记忆不注入 ─────────────────────────
{
  const h = harness([
    { text: '项目 A 使用 SQLite 与技术栈 React', kind: 'semantic', scope_type: 'project', scope_key: '/proj-a', value_score: 0.8 },
    { text: '项目 B 使用 FTS5 与 Vite', kind: 'semantic', scope_type: 'project', scope_key: '/proj-b', value_score: 0.8 },
  ])
  const d = await h.run({ turn: 1, step: 1, cwd: '/proj-a/' })
  const t = lastText(d)
  assert.ok(t.includes('## 项目画像 · proj-a'), 'AC3: 注入当前工作区项目（去尾 /）')
  assert.ok(t.includes('SQLite'), 'AC3: 项目 A 内容在')
  assert.ok(!t.includes('proj-b') && !t.includes('Vite'), 'AC3: 不注入其它项目')
  const d2 = await h.run({ turn: 1, step: 1, cwd: '/no-mem', sid: 's2' })
  assert.ok(!fileText(d2).includes('## 项目画像'), 'AC3: 无项目记忆不注入项目块')
  h.close()
}

// ── AC5：预算可配置 / off / 合计 ≤240 ───────────────────────────────────────
{
  const seed = [
    { text: '偏好中文回答', kind: 'preference', value_score: 0.8 },
    { text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9 },
    { text: '项目使用 SQLite 与 FTS5 存记忆', kind: 'semantic', scope_type: 'project', scope_key: '/app', value_score: 0.8 },
  ]
  const h = harness(seed, { userProfileBudgetChars: 50, projectProfileBudgetChars: 40 })
  const built = M.buildProfileInjection(h.store, { cwd: '/app', userBudgetChars: 50, projectBudgetChars: 40 })
  assert.ok((built.user?.bodyChars ?? 0) <= 50, 'AC5: 用户预算 50 生效')
  assert.ok((built.project?.bodyChars ?? 0) <= 40, 'AC5: 项目预算 40 生效')
  assert.ok(built.contentChars <= 90, 'AC5: 合计 ≤ 配置预算之和')
  const def = M.resolveConfig({})
  assert.equal(def.profileInjection, 'first-turn', 'AC5: 默认 first-turn')
  assert.equal(def.userProfileBudgetChars, 256, '#217: 默认用户 256')
  assert.equal(M.clampProfileBudget(5), 20, 'AC5: 预算下限 clamp 20')
  assert.equal(M.clampProfileBudget(9999), 256, '#217: 预算上限 clamp 256')
  assert.equal(def.contextBudgetChars, 120, 'T103: 默认 context 120')
  const off = harness(seed, { profileInjection: 'off' })
  const offText = fileText(await off.run({ turn: 1, step: 1, cwd: '/app' }))
  assert.ok(!offText.includes('## 用户画像'), 'AC5: profileInjection=off 不注入画像')
  off.close()
  h.close()
  const dh = harness(seed, { userProfileBudgetChars: 120, projectProfileBudgetChars: 120 })
  const defBuilt = M.buildProfileInjection(dh.store, { cwd: '/app', userBudgetChars: 120, projectBudgetChars: 120 })
  assert.ok(defBuilt.contentChars <= 632, `#217/T103: 默认合计 ≤632（${defBuilt.contentChars}）`)
  dh.close()
}

// ── AC7：首轮后仅 digest 变化追加 ─────────────────────────────────────────
{
  const h = harness([
    { text: '偏好中文回答', kind: 'preference', value_score: 0.8, source_session: 'a' },
    { text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.9, source_session: 'b' },
  ])
  const d1 = await h.run({ turn: 1, step: 1 })
  assert.ok(fileText(d1).includes('## 用户画像'), 'AC7: 首轮注入')
  const d2 = await h.run({ turn: 2, step: 1 })
  assert.equal((d2.messages ?? []).length, 0, 'AC7: 同 digest 第二轮不重复注入')
  // 改变画像：新增测试框架偏好 → digest 变化
  h.store.add({ text: '测试框架统一用 Vitest', kind: 'preference', value_score: 0.9, source_session: 'c' })
  const d3 = await h.run({ turn: 3, step: 1 })
  const t3 = fileText(d3)
  assert.ok(t3.includes('## 用户画像') && t3.includes('Vitest'), 'AC7: digest 变化后追加更新')
  const d4 = await h.run({ turn: 4, step: 1 })
  assert.equal((d4.messages ?? []).length, 0, 'AC7: 更新后同 digest 不再重复')
  h.close()
}

// ── AC8：L2 候选池进入归纳输入并可升格 ─────────────────────────────────────
{
  const seed = []
  for (let i = 0; i < 60; i++) seed.push({ text: `普通工程记录内容编号 ${i} 与项目工程进展`, kind: 'semantic', value_score: 0.9, source_session: `s${i}` })
  const otherTexts = [
    'API 字段一律使用 camelCase 命名', '迁移数据库前必须先导出 SQLite 备份',
    '提交代码前先跑 lint 检查', '所有接口返回结构统一包一层 data', '文档变更需同步 CHANGELOG',
  ]
  for (const t of otherTexts) seed.push({ text: t, kind: 'preference', value_score: 0.7, source_session: 'o' })
  const h = harness(seed)
  const rows = h.store.activeMemories().filter((r) => !r.noise)
  const others = M.selectOtherCandidates(rows, [], 5)
  assert.equal(others.length, 5, 'AC8: other 候选池取 5 条（value≥0.6 未覆盖）')
  const input = M.selectProfileItemInput(rows, 50, [])
  for (const o of others) assert.ok(input.some((r) => r.id === o.id), `AC8: 候选 #${o.id} 必进归纳输入（不被 50 条挤掉）`)
  const built = M.buildProfileItemsInput(input)
  for (const o of others) assert.ok(built.includes(`[${o.id}]`), `AC8: 输入文本含候选 #${o.id}`)
  assert.equal(M.PROFILE_ITEMS_PROMPT_VERSION, 5, 'T102: prompt 版本 5（4 类/5 类分组）')
  assert.ok(M.PROFILE_ITEMS_SYSTEM.includes('tone') && M.PROFILE_ITEMS_SYSTEM.includes('tooling'), 'T102: prompt 4 类分组（tone/deliverable/workflow/tooling）')
  const target = others[0]
  const out = M.validateProfileItems({ items: [{ topic: 'API约定', value: '字段使用 camelCase', group: 'other', evidence_ids: [target.id], confidence: 'strong' }] }, new Set(input.map((r) => r.id)))
  // AC8 端到端：fake LLM 返回 group=other/自定义 topic → getProfileItems 保留并展示
  const fakeChunks = (text) => [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
  const fakeLlm = {
    stream: (opts) => {
      assert.equal(opts.purpose, 'memory-profile-items', 'AC8: 归纳 purpose=memory-profile-items')
      const inputText = String(opts.messages?.[0]?.content?.[0]?.text ?? '')
      assert.ok(inputText.includes(`[${target.id}]`), 'AC8: LLM 输入含 other 候选 id')
      const payload = JSON.stringify({ items: [{ topic: 'API约定', value: '字段使用 camelCase', group: 'other', evidence_ids: [target.id], confidence: 'strong' }] })
      return (async function* () { for (const c of fakeChunks(payload)) yield c })()
    },
    listProviders: () => [{ id: 'fake-provider' }],
  }
  const fakeCtx = {
    reflect: { provide: () => () => {} },
    get: (name) => name === 'llm' ? fakeLlm : name === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) } : undefined,
  }
  const remote = new M.MemoryRemote(fakeCtx, h.store, undefined, undefined, () => ({ enabled: true, provider: 'fake-provider', model: 'fake-model', timeoutMs: 5000 }))
  const res = await remote.getProfileItems({ kind: 'user' })
  assert.equal(res.source, 'llm', 'AC8: 走 LLM 归纳路径')
  assert.ok(res.items.some((it) => it.group === 'deliverable' && it.topic === 'API约定' && it.value.includes('camelCase')), 'T102: 旧 group=other 自定义 topic 归一为 deliverable 并返回')
  assert.equal(out?.length, 1, 'AC8: 自定义 topic/group=other 的升格项通过校验')
  assert.equal(out[0].group, 'deliverable', 'T102: group=other → deliverable')
  h.close()
}

// ── AC11：fail-open（画像构建抛错不阻塞会话）────────────────────────────────
{
  const h = harness([{ text: '偏好中文回答', kind: 'preference', value_score: 0.8 }])
  const orig = h.store.activeMemories
  h.store.activeMemories = () => { throw new Error('inject boom') }
  const d = await h.run({ turn: 1, step: 1 })
  assert.ok(Array.isArray(d.messages), 'AC11: 异常时仍返回 decision（不阻塞会话）')
  assert.equal((d.messages ?? []).length, 0, 'AC11: 画像失败不注入但流程继续')
  h.store.activeMemories = orig
  const diag = readFileSync(join(root, 'diag.log'), 'utf8')
  assert.ok(diag.includes('[profile/inject-ERROR]'), 'AC11: diag 告警（不阻塞）')
  h.close()
}

// ── #212：weak 注入行末（待确认）；描述段不再禁注记（按用户最新口径）──────────
{
  const store = M.openStore(join(root, 'weak-212.db'))
  store.add({ text: '统一使用 pnpm 管理依赖', kind: 'preference', value_score: 0.8, source_session: 's1' })
  const markdown = M.buildUserProfileText(store, 256)?.markdown ?? ''
  assert.ok(markdown.includes('（待确认）'), '#212 AC8: weak 项行末（待确认）')
  assert.ok(markdown.split('\n').some((l) => l.startsWith('- ') && l.includes('：') && l.endsWith('（待确认）')), '#212: weak 行完整格式')
  const slots = M.renderProfileParagraph([{ slot_key: 'pkg_mgr', name: '包管理器', value: 'pnpm', evidence: [1], sessionCount: 1, latestAt: 1, confidence: 'weak', conflicts: [] }])
  assert.ok(!/待确认|待确定/.test(slots) && !/[（）]/.test(slots), '#203: 描述段模板兜底仍无注记')
  assert.equal(M.validateProfileParagraph('偏好中文回答；包管理器用 pnpm（待确认）。', { kind: 'user', labels: [{ slot_key: 'pkg_mgr', name: '包管理器', value: 'pnpm', evidence: 1, confidence: 'weak' }] }).ok, true, '#212: 描述段 weak 注记按新口径允许')
  store.close()
}

rmSync(root, { recursive: true, force: true })
console.log('profile-injection: PASS（AC1~AC11：注入/预算/整句截断/作用域/digest/候选池/fail-open）')
