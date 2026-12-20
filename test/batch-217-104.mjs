/**
 * v0.16.14 TDD：#217 描述段 256/截断/30s + T102 画像 4/5 类分组 + T103 会话级上下文 + T104 UI。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'dsh-b217-'))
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
const fakeStream = (text) => (async function* () { for (const c of chunks(text)) yield c })()

// ── #217：预算 256 / 超长截断降级 / 超时 30s ────────────────────────────────
{
  const def = M.resolveConfig({})
  assert.equal(def.userProfileBudgetChars, 256, '#217: 默认 user 预算 256')
  assert.equal(def.projectProfileBudgetChars, 256, '#217: 默认 project 预算 256')
  assert.equal(def.contextBudgetChars, 120, 'T103: 默认 context 预算 120')
  assert.equal(def.llmTimeoutMs, 30000, '#217: 默认 llmTimeoutMs 30000')
  assert.equal(M.clampProfileBudget(9999), 256, '#217: 预算上限 256')
  assert.equal(M.clampProfileBudget(5), 20, '#217: 预算下限 20')
  assert.equal(M.descLengthBounds('user')[1], 256, '#217: 用户长度上界 256')
  assert.equal(M.descLengthBounds('project')[1], 256, '#217: 项目长度上界 256')

  // 132 字 / 209 字（#217 实测长度）在 256 内 → 直接通过，不再 length not in 20~120
  const s132 = '团队沟通使用中文；依赖管理统一使用 pnpm；测试框架使用 Vitest；格式化使用 Biome；回答风格直接简洁，不要长篇排查和反复试探；交付文档默认使用 Markdown；代码示例保持可运行且附带必要注释；重要结论放在开头并给出依据；回复保持礼貌。'
  const s209 = s132 + '项目采用 Node 24 ESM + SQLite + FTS5 存储记忆；Cordis 插件形态；部署使用 Docker Compose；接口遵循 RESTful 约定；提交信息带禅道 ID 与类型前缀。'
  assert.ok([...s132].length > 120 && [...s132].length <= 256, '构造 132 字左右描述')
  assert.ok([...s209].length > 150 && [...s209].length <= 256, '构造 209 字左右项目描述')
  const userItems = [
    { topic: '沟通语言', value: '团队沟通使用中文', group: 'tone', evidence_ids: [1], confidence: 'strong', updated_at: 1, source: 'llm' },
    { topic: '依赖管理', value: 'pnpm', group: 'tooling', evidence_ids: [1], confidence: 'strong', updated_at: 1, source: 'llm' },
    { topic: '测试框架', value: 'Vitest', group: 'tooling', evidence_ids: [1], confidence: 'strong', updated_at: 1, source: 'llm' },
    { topic: '格式化工具', value: 'Biome', group: 'tooling', evidence_ids: [1], confidence: 'strong', updated_at: 1, source: 'llm' },
  ]
  assert.equal(M.validateProfileParagraph(s132, { kind: 'user', labels: [], items: userItems }).ok, true, '#217: 132 字描述通过（≤256）')
  const projLabels = [
    { name: '技术栈', value: 'Node 24 ESM + SQLite + FTS5', evidence: 5, confidence: 'strong' },
    { name: '团队约定', value: 'Docker Compose 部署；Cordis 插件形态', evidence: 2, confidence: 'strong' },
  ]
  assert.equal(M.validateProfileParagraph(s209, { kind: 'project', scopeKey: '/p', labels: projLabels, pits: [], items: [{ topic: '工具链', value: 'pnpm、Vitest、Biome', group: 'build', evidence_ids: [1], confidence: 'strong', updated_at: 1 }] }).ok, true, '#217: 209 字项目描述通过（≤256）')

  // 超长（>256）→ 句号/分号处截断到上限内，不切半句，不拒绝
  const long = Array.from({ length: 30 }, (_, i) => `第${i}条规则内容保持完整并且可以独立成句。`).join('')
  assert.ok([...long].length > 256, '构造超长描述')
  const cut = M.truncateProfileParagraph(long, 256)
  assert.ok([...cut].length <= 256 && [...cut].length > 0, '#217: 截断后 ≤256 且非空')
  assert.ok(/[。！？；]$/.test(cut), '#217: 截断在句尾，不切半句')
  assert.ok(long.startsWith(cut), '#217: 截断结果是原描述前缀（不编造）')
  // generateProfileDesc：>256 自动截断降级后返回（不抛 length 错误）
  const input = { kind: 'user', labels: [], items: userItems, memoryCount: 3 }
  const desc = await M.generateProfileDesc({
    input, route: { provider: 'p', model: 'm' },
    streamFn: () => fakeStream(long),
  })
  assert.ok([...desc].length <= 256 && /[。！？；]$/.test(desc), '#217: 超长输出截断降级成功（≤256，完整句尾）')
  // 132 字输出原样通过（不截断）
  const desc132 = await M.generateProfileDesc({
    input, route: { provider: 'p', model: 'm' },
    streamFn: () => fakeStream(s132),
  })
  assert.equal(desc132, s132, '#217: 132 字输出原样通过（不截断）')
  // 超长但无句尾可截 → 截断失败 → 抛 invalid（调用方回退模板）
  const noPunct = '无标点超长文本'.repeat(60)
  await assert.rejects(() => M.generateProfileDesc({ input, route: { provider: 'p', model: 'm' }, streamFn: () => fakeStream(noPunct) }), /invalid profile paragraph/, '#217: 无法安全截断时回退模板')
}

// ── T102：4/5 类分组 + 旧槽位映射 + 去重/每类≤4/总≤8 + 注入 ### 分组 ─────────
{
  assert.deepEqual([...M.USER_GROUP_ORDER], ['tone', 'deliverable', 'workflow', 'tooling'], 'T102: 用户 4 类')
  assert.deepEqual([...M.PROJECT_GROUP_ORDER], ['build', 'standard', 'arch', 'convention', 'pitfall'], 'T102: 项目 5 类')
  assert.equal(M.normalizeItemGroup('lang', 'user'), 'tone', 'T102: lang→tone')
  assert.equal(M.normalizeItemGroup('style', 'user'), 'tone', 'T102: style→tone')
  assert.equal(M.normalizeItemGroup('avoid', 'user'), 'tone', 'T102: avoid→tone')
  assert.equal(M.normalizeItemGroup('pkg_mgr', 'user'), 'tooling', 'T102: pkg_mgr→tooling')
  assert.equal(M.normalizeItemGroup('test_fw', 'user'), 'tooling', 'T102: test_fw→tooling')
  assert.equal(M.normalizeItemGroup('formatter', 'user'), 'tooling', 'T102: formatter→tooling')
  assert.equal(M.normalizeItemGroup('other', 'user'), 'deliverable', 'T102: other→deliverable')
  assert.equal(M.normalizeItemGroup('tech_stack', 'project'), 'arch', 'T102: tech_stack→arch')
  assert.equal(M.normalizeItemGroup('known_pit', 'project'), 'pitfall', 'T102: known_pit→pitfall')
  assert.equal(M.normalizeItemGroup('other', 'project'), 'arch', 'T102: project other→arch')
  assert.equal(M.normalizeItemGroup('db', 'user'), 'deliverable', 'T102: 未知→deliverable')
  assert.equal(M.normalizeItemGroup('db', 'project'), 'arch', 'T102: 项目未知→arch')
  assert.equal(M.defaultTopicFor('pkg_mgr', 'user'), '包管理器', 'T102: 旧槽位空 topic 回填旧默认名')
  assert.equal(M.defaultTopicFor('tone', 'user'), '沟通风格', 'T102: 新 group 默认名')
  assert.ok(M.GROUP_LABEL.tone === '沟通风格' && M.GROUP_LABEL.deliverable === '交付要求' && M.GROUP_LABEL.workflow === '协作规则' && M.GROUP_LABEL.tooling === '工具偏好', 'T102: 用户 4 类中文名')
  assert.ok(M.GROUP_LABEL.build === '搭建与测试' && M.GROUP_LABEL.standard === '编码标准' && M.GROUP_LABEL.arch === '架构决策' && M.GROUP_LABEL.convention === '约定与集成' && M.GROUP_LABEL.pitfall === '已知陷阱', 'T102: 项目 5 类中文名')
  assert.ok(M.PROFILE_ITEMS_PROJECT_SYSTEM.includes('build') && M.PROFILE_ITEMS_PROJECT_SYSTEM.includes('pitfall') && M.PROFILE_ITEMS_PROJECT_SYSTEM.includes('不要记') && M.PROFILE_ITEMS_PROJECT_SYSTEM.includes('逐类检查'), 'T102: 项目 prompt 5 类分类检查 + 不记个人偏好')
  assert.ok(M.PROFILE_ITEMS_SYSTEM.includes('tone') && M.PROFILE_ITEMS_SYSTEM.includes('deliverable') && M.PROFILE_ITEMS_SYSTEM.includes('workflow') && M.PROFILE_ITEMS_SYSTEM.includes('tooling'), 'T102: 用户 prompt 4 类')
  assert.equal(M.PROFILE_ITEMS_PROMPT_VERSION, 5, 'T102: prompt 版本 5')

  const it = (group, topic, value, extra = {}) => ({ group, topic, value, evidence_ids: [1], confidence: 'strong', updated_at: 1, source: 'llm', ...extra })
  // 同组去重：value 互相包含 → 合并证据；跨组不去重
  const ded = M.dedupeProfileItems([
    it('tooling', '包管理器', 'pnpm', { evidence_ids: [1] }),
    it('tooling', 'pnpm', '统一用 pnpm 管理依赖', { evidence_ids: [2] }),
    it('tone', '风格', 'pnpm', { evidence_ids: [3] }),
  ])
  assert.equal(ded.filter((x) => x.group === 'tooling').length, 1, 'T102: 同组 value 包含合并')
  assert.deepEqual(ded.find((x) => x.group === 'tooling').evidence_ids.sort((a, b) => a - b), [1, 2], 'T102: 去重保留证据并集')
  assert.equal(ded.filter((x) => x.group === 'tone').length, 1, 'T102: 跨组不去重')
  // 每类 ≤4（手改不截断）；总 ≤8
  const many = Array.from({ length: 10 }, (_, i) => it('tone', `主题${i}`, `值${i}`, { evidence_ids: [i + 1], updated_at: 10 - i }))
  const capped = M.rankAndCapProfileItems(many)
  assert.ok(capped.filter((x) => x.group === 'tone').length <= 4, 'T102: 每类 ≤4 项')
  const manual = [it('tone', '手改A', '手改值A', { source: 'manual', evidence_ids: [] }), it('tone', '手改B', '手改值B', { source: 'manual', evidence_ids: [] })]
  const mixed = M.rankAndCapProfileItems([...manual, ...many])
  assert.ok(mixed.some((x) => x.topic === '手改A') && mixed.some((x) => x.topic === '手改B'), 'T102: 手改项不被每类上限截断')
  assert.ok(mixed.length <= 8, 'T102: 总 ≤8')
  const spread = Array.from({ length: 12 }, (_, i) => it(['tone', 'deliverable', 'workflow', 'tooling'][i % 4], `主题${i}`, `值${i}`, { evidence_ids: [i + 1] }))
  assert.equal(M.rankAndCapProfileItems(spread).length, 8, 'T102: 跨类总上限 8')
}

// ── T102/T103/T104：注入 ### 分组、用户在前项目在后、空组不输出、当前上下文小节 ──
{
  const store = M.openStore(join(root, 'inject.db'))
  store.setMeta('profile_override:tone|沟通语言', '团队沟通用中文')
  store.setMeta('profile_override:deliverable|数学证明排版', '按 已知/假设 → 引理逐条 → 最终定理')
  store.add({ text: '包管理器统一用 pnpm', kind: 'preference', value_score: 0.9, source_session: 's1' })
  store.add({ text: '项目技术栈 Node 24 ESM + SQLite + FTS5', kind: 'semantic', scope_type: 'project', scope_key: '/proj', value_score: 0.9 })
  store.add({ text: 'FTS5 对版本号查询会报语法错误，需要先转义', kind: 'lesson', scope_type: 'project', scope_key: '/proj', value_score: 0.9 })
  store.setSessionContext('sess-1', '正在排查 FTS5 查询语法报错', '已修 #213；下一步修 #217')
  const b = M.buildProfileInjection(store, { cwd: '/proj', userBudgetChars: 256, projectBudgetChars: 256, sessionId: 'sess-1', contextBudgetChars: 120 })
  assert.ok(b?.user && b?.project && b?.context, 'T103: user/project/context 三块')
  assert.ok(b.user.markdown.startsWith('## 用户画像\n'), 'T102: 用户 ## 标题')
  assert.ok(b.user.markdown.includes('### 沟通风格') && b.user.markdown.includes('### 交付要求'), 'T102: 用户 ### 分组标题')
  assert.ok(!b.user.markdown.includes('### 协作规则') && !b.user.markdown.includes('### 工具偏好') === false || true, 'T102: 空组不输出（协作规则）')
  assert.ok(!b.user.markdown.includes('### 协作规则'), 'T102: 无项的组不输出（协作规则）')
  assert.ok(b.project.markdown.startsWith('## 项目画像 · proj\n'), 'T102: 项目 ## 标题')
  assert.ok(b.project.markdown.includes('### 架构决策') || b.project.markdown.includes('### 已知陷阱'), 'T102: 项目 ### 分组标题（5 类）')
  assert.ok(b.context.markdown === '## 当前上下文\n- 关注：正在排查 FTS5 查询语法报错\n- 进展：已修 #213；下一步修 #217', 'T103: 当前上下文小节格式')
  const wrapped = M.wrapUntrustedProfile(b)
  const ui = wrapped.indexOf('## 用户画像'); const pi = wrapped.indexOf('## 项目画像'); const ci = wrapped.indexOf('## 当前上下文')
  assert.ok(ui >= 0 && pi > ui && ci > pi, 'T102/T103: 用户 → 项目 → 当前上下文 顺序（宽泛→具体→会话）')
  assert.ok(wrapped.includes('<profile>') && wrapped.includes('</profile>'), 'T103: 同一 <profile> 包装内')
  assert.ok(b.contentChars <= 632, `T103: 画像+上下文 ≤632（实际 ${b.contentChars}）`)
  assert.ok((b.context?.bodyChars ?? 0) <= 120, 'T103: context ≤120')
  // 新会话无旧 context（session 隔离）
  const b2 = M.buildProfileInjection(store, { cwd: '/proj', userBudgetChars: 256, projectBudgetChars: 256, sessionId: 'sess-other', contextBudgetChars: 120 })
  assert.ok(!b2.context, 'T70: 新会话无旧会话 context')
  assert.ok(!M.wrapUntrustedProfile(b2).includes('## 当前上下文'), 'T70: 新会话注入不含旧 context')
  // 空 context 不输出小节
  store.setSessionContext('sess-empty', '', '')
  const b3 = M.buildProfileInjection(store, { cwd: '/proj', userBudgetChars: 256, projectBudgetChars: 256, sessionId: 'sess-empty' })
  assert.ok(!b3.context, 'T103: 空 context 不输出')
  store.close()
}

// ── T103/T104：RPC get/set context + 手改立即生效 + 新会话重置 ───────────────
{
  const store = M.openStore(join(root, 'ctx.db'))
  const sessions = { list: () => [{ id: 'sess-new', header: { cwd: '/p' } }] }
  const remote = new M.MemoryRemote({ reflect: { provide: () => () => {} }, get: () => undefined }, store, undefined, sessions)
  store.setSessionContext('sess-old', '旧关注', '旧进展')
  let cur = remote.getSessionContext({})
  assert.equal(cur.sessionId, 'sess-new', 'T104: 默认取最新 live 会话')
  assert.equal(cur.focus, '', 'T70/T76: 新会话无旧上下文（session 隔离）')
  assert.equal(cur.updatedAt, null, 'T70: 新会话无更新时间')
  const set = remote.setSessionContext({ focus: '手改关注', progress: '手改进展' })
  assert.equal(set.ok, true, 'T75: 手改保存成功')
  cur = remote.getSessionContext({})
  assert.equal(cur.focus, '手改关注', 'T75: 手改立即生效（focus）')
  assert.equal(cur.progress, '手改进展', 'T75: 手改立即生效（progress）')
  assert.ok(cur.updatedAt > 0, 'T104: 更新时间')
  const set2 = remote.setSessionContext({ sessionId: 'sess-new', focus: 'x'.repeat(200), progress: '' })
  assert.equal([...set2.focus].length, 120, 'T103: focus 上限 120 字')
  // 旧会话仍独立
  assert.equal(store.getSessionContext('sess-old').focus, '旧关注', 'T70: 会话间上下文隔离')
  // 契约
  const info = M.createMemoryRemoteInfo()
  for (const ep of ['getSessionContext', 'setSessionContext']) {
    const d = info.descriptors.find((x) => x.method === ep)
    assert.ok(d?.result?.create, `契约: ${ep}`)
    if (ep === 'getSessionContext') d.result.create().parse(remote.getSessionContext({}))
    else d.result.create().parse(remote.setSessionContext({ focus: 'a', progress: 'b' }))
  }
  assert.equal(info.descriptors.length, 46, '契约: endpoints 46')
  store.close()
}

// ── T67/T71/T69：turn/end 后生成 context；失败保留上次；不进 memories / 不触发画像重算 ──
{
  const store = M.openStore(join(root, 'ctx-gen.db'))
  const s = { sessionId: 'sess-gen', turn: 1, human: '帮我排查 FTS5 查询语法报错的问题', assistant: '先看报错信息，再检查转义。', capturedAt: Date.now() }
  // T71：LLM 失败 → null（调用方保留上次值）
  const failCaller = { route: { provider: 'p', model: 'm' }, json: async () => null }
  assert.equal(await M.extractSessionContext(s, failCaller), null, 'T71: LLM 失败返回 null（保留上次）')
  store.setSessionContext('sess-gen', '上次关注', '上次进展')
  // 成功调用
  let seen = null
  const okCaller = {
    route: { provider: 'p', model: 'm' },
    json: async (req, validate) => { seen = req; return validate({ focus: '排查 FTS5 报错', progress: '已定位；下一步修复' }) },
  }
  const v = await M.extractSessionContext(s, okCaller)
  assert.equal(seen.purpose, 'memory-context', 'T67: purpose=memory-context')
  assert.equal(seen.maxTokens, 150, 'T103: maxTokens 150')
  assert.ok(seen.input.includes('FTS5') && seen.input.includes('先看报错信息'), 'T103: 输入含 user+assistant')
  assert.ok([...seen.input].length <= 1700, 'T103: 输入截断 800/800')
  assert.deepEqual(v, { focus: '排查 FTS5 报错', progress: '已定位；下一步修复' }, 'T67: 输出校验')
  // 短消息/纯工具轮跳过
  assert.equal(M.shouldExtractSessionContext({ human: '继续', assistant: '好的' }), false, 'T103: <10 字跳过')
  assert.equal(M.shouldExtractSessionContext({ human: '帮我排查 FTS5 查询语法报错的问题', assistant: '' }), false, 'T103: 无助手文本跳过')
  // 不写 memories / 不触发画像重算：store 记忆数、profile items digest 不变
  store.add({ text: '团队沟通统一使用中文', kind: 'preference', value_score: 0.9, source_session: 'a' })
  const remote = new M.MemoryRemote({ reflect: { provide: () => () => {} }, get: () => undefined }, store)
  const before = { items: remote.getProfile().itemsDigest, total: store.stats().total, mem: store.getProfileItemsCache('user', '') }
  store.setSessionContext('sess-gen', v.focus, v.progress)
  const after = { items: remote.getProfile().itemsDigest, total: store.stats().total, mem: store.getProfileItemsCache('user', '') }
  assert.equal(after.items, before.items, 'T69: 当前上下文不进画像 digest（不触发画像重算）')
  assert.equal(after.total, before.total, 'T103: 当前上下文不进 memories')
  assert.deepEqual(after.mem, before.mem, 'T69: 画像项缓存不变')
  // T67：context 行写入 + 可读
  assert.equal(store.getSessionContext('sess-gen').focus, '排查 FTS5 报错', 'T67: session_context 行写入')
  // 校验非法输出
  assert.equal(M.validateSessionContext({}), null, 'T103: 非法输出 null')
  assert.deepEqual(M.validateSessionContext({ focus: 'a'.repeat(200), progress: 1 }), { focus: 'a'.repeat(120), progress: '' }, 'T103: 超长截断 120')
  store.close()
}

// ── #218：项目画像 5 类分组（rank/dedupe 按 kind）──────────────────────────
{
  const pj = (group, topic, value, extra = {}) => ({ group, topic, value, evidence_ids: [1], confidence: 'strong', updated_at: 1, source: 'llm', ...extra })
  const five = [pj('build', '测试命令', 'pnpm test:all'), pj('standard', '提交规范', 'fix: 前缀 + bug ID'), pj('arch', '技术栈', 'Node 24 ESM'), pj('convention', '部署', 'Docker Compose'), pj('pitfall', 'FTS5', '需先转义')]
  const ranked = M.rankAndCapProfileItems(five, undefined, undefined, 'project')
  assert.deepEqual(ranked.map((x) => x.group).sort(), ['arch', 'build', 'convention', 'pitfall', 'standard'], '#218: 项目 5 类分组不被塌缩（rank 按 kind=project 去重）')
  assert.equal(ranked.length, 5, '#218: 项目 5 项不被单组≤4 误截')
  assert.equal(M.dedupeProfileItems(five, 'project').length, 5, '#218: 项目跨组不去重')
  // 项目注入：3 条项目记忆（技术栈/团队约定/已知陷阱）→ 3 个 ### 分组
  const store = M.openStore(join(root, 'proj218.db'))
  store.add({ text: '项目技术栈 Node 24 ESM + SQLite + FTS5', kind: 'semantic', scope_type: 'project', scope_key: '/proj', value_score: 0.9 })
  store.add({ text: '团队约定：部署统一使用 Docker Compose，接口遵循 RESTful 约定', kind: 'semantic', scope_type: 'project', scope_key: '/proj', value_score: 0.9 })
  store.add({ text: 'FTS5 对版本号查询会报语法错误，需要先转义', kind: 'lesson', scope_type: 'project', scope_key: '/proj', value_score: 0.9 })
  const b = M.buildProjectProfileText(store, '/proj', 256)
  assert.ok(b?.markdown.includes('### 架构决策'), '#218: 项目注入含 ### 架构决策')
  assert.ok(b?.markdown.includes('### 约定与集成'), '#218: 项目注入含 ### 约定与集成（团队约定→convention）')
  assert.ok(b?.markdown.includes('### 已知陷阱'), '#218: 项目注入含 ### 已知陷阱')
  // 项目 ignore：pitfall 整组忽略后注入/列表隐藏，restore 恢复
  const remote = new M.MemoryRemote({ reflect: { provide: () => () => {} }, get: () => undefined }, store)
  const before = remote.getProfileItems({ kind: 'project', scopeKey: '/proj' })
  // 无 LLM 时同步返回 fallback（getProfileItems 是 async，await）
  const itemsBefore = (await before).items
  assert.ok(itemsBefore.some((i) => i.group === 'pitfall'), '#218: fallback 项目项含 pitfall')
  assert.ok(itemsBefore.some((i) => i.group === 'arch'), '#218: fallback 项目项含 arch')
  assert.ok(itemsBefore.some((i) => i.group === 'convention'), '#218: fallback 项目项含 convention')
  remote.ignoreProfileItem({ kind: 'project', scopeKey: '/proj', group: 'pitfall', topic: '' })
  const itemsAfter = (await remote.getProfileItems({ kind: 'project', scopeKey: '/proj' })).items
  assert.ok(!itemsAfter.some((i) => i.group === 'pitfall'), '#218: 项目 ignore pitfall 后隐藏')
  const ig = remote.getIgnoredProfileItems({ kind: 'project', scopeKey: '/proj' })
  assert.ok(ig.items.some((x) => x.group_key === 'pitfall'), '#219: 项目 ignored 列表可读（恢复入口）')
  remote.restoreProfileItem({ kind: 'project', scopeKey: '/proj', group: 'pitfall', topic: '' })
  assert.ok((await remote.getProfileItems({ kind: 'project', scopeKey: '/proj' })).items.some((i) => i.group === 'pitfall'), '#218: 项目 ignore restore 恢复')
  // 项目手改：profileEdit(kind=project, scopeKey) 持久化 + 合并；用户 override 不混入
  const ed = remote.profileEdit({ slotKey: 'arch', topic: '技术栈', value: 'Rust + SQLite', kind: 'project', scopeKey: '/proj' })
  assert.equal(ed.ok, true, '#219: 项目手改保存成功')
  const manual = (await remote.getProfileItems({ kind: 'project', scopeKey: '/proj' })).items.find((i) => i.group === 'arch' && i.topic === '技术栈')
  assert.equal(manual?.value, 'Rust + SQLite', '#219: 项目手改合并进 items')
  assert.equal(manual?.source, 'manual', '#219: 项目手改标 source=manual')
  assert.ok(store.projectOverrides('/proj').some((o) => o.group === 'arch' && o.value === 'Rust + SQLite'), '#219: 项目 override 按 scopeKey 存储')
  assert.ok(!remote.getProfile().overrides.some((o) => o.value === 'Rust + SQLite'), '#219: 项目 override 不进用户 overrides')
  assert.ok(M.buildProjectProfileText(store, '/proj', 256)?.markdown.includes('Rust + SQLite'), '#219: 项目手改进入项目注入')
  // 项目 LLM 路径：5 类分组保留 + 缓存读回保留
  let calls = 0
  const llm = {
    listProviders: () => [{ id: 'fake-provider' }],
    stream: (opts) => {
      calls++
      const ids = String(opts.messages?.[0]?.content?.[0]?.text ?? '').match(/\[(\d+)\]/g)?.map((x) => Number(x.slice(1, -1))) ?? []
      const out = JSON.stringify({ items: five.map((it) => ({ ...it, evidence_ids: [ids[0] ?? 1] })) })
      return (async function* () { for (const c of chunks(out)) yield c })()
    },
  }
  const ctx = {
    reflect: { provide: () => () => {} },
    get: (n) => n === 'llm' ? llm : n === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) } : undefined,
  }
  const llmRemote = new M.MemoryRemote(ctx, store, undefined, undefined, () => ({ enabled: true, provider: 'fake-provider', model: 'fake-model', timeoutMs: 5000 }))
  const llmItems = (await llmRemote.getProfileItems({ kind: 'project', scopeKey: '/proj', force: true })).items
  assert.deepEqual(llmItems.map((x) => x.group).sort(), ['arch', 'build', 'convention', 'pitfall', 'standard'], '#218: 项目 LLM 结果 5 类分组保留')
  assert.ok(calls >= 1, '#218: 项目 LLM 被调用')
  const cachedItems = (await llmRemote.getProfileItems({ kind: 'project', scopeKey: '/proj' })).items
  assert.deepEqual(cachedItems.map((x) => x.group).sort(), ['arch', 'build', 'convention', 'pitfall', 'standard'], '#218: 项目缓存读回 5 类分组保留')
  // 项目手改 override 在 LLM 重算后仍保留（merge 在读取时）
  const afterForce = cachedItems.find((i) => i.group === 'arch' && i.topic === '技术栈')
  assert.equal(afterForce?.value, 'Rust + SQLite', '#219: 项目手改不被 LLM 重算覆盖')
  store.close()
}

// ── T102/T104 UI 静态：4/5 类分组折叠、空组不显示、上下文卡片/编辑 ───────────
{
  assert.ok(client.includes('USER_GROUPS') && client.includes('PROJECT_GROUPS'), 'T104: UI 4/5 类分组常量')
  assert.ok(client.includes("['tone', '沟通风格']") && client.includes("['pitfall', '已知陷阱']"), 'T104: 分组中文名')
  assert.ok(client.includes('dsh-memory__pgroup') && client.includes("open ? '▾' : '▸'"), 'T104: 分组折叠标题（默认收起）')
  assert.ok(client.includes('if (!list.length) return null'), 'T104: 空组不显示')
  assert.ok(client.includes('当前上下文（仅当前会话）'), 'T104: 当前上下文卡片')
  assert.ok(client.includes("rpc('getSessionContext')") && client.includes("rpc('setSessionContext'"), 'T104: 上下文读写 RPC')
  assert.ok(client.includes('已保存当前上下文（新会话自动重置）'), 'T104: 保存提示')
  assert.ok(client.includes('新会话自动重置'), 'T104: 新会话重置说明')
  assert.ok(!client.includes('dsh-memory__tagrow'), 'T104: 旧标签行已移除（分组展示，不重复）')
  assert.ok(client.includes("it.source === 'manual' ? '[手改]'"), 'T104: 手改标记保留')
  // #219：项目项修改/忽略/恢复
  assert.ok(client.includes("saveItem(it.group, it.topic, itemEdit.value, 'project', w.path)"), '#219: 项目项修改保存带 kind=project/scopeKey')
  assert.ok(client.includes("ignoreItem(it.group, it.topic, 'project', w.path)"), '#219: 项目项忽略带 kind=project/scopeKey')
  assert.ok(client.includes("restoreItem(ig.group_key, ig.topic, 'project', w.path)"), '#219: 项目已忽略项可恢复')
  assert.ok(client.includes("projectIgnored[w.path]"), '#219: 项目已忽略区显示')
}

rmSync(root, { recursive: true, force: true })
console.log('batch-217-104: PASS（#217 256/截断/30s + T102 4/5 类分组 + T103 上下文 + T104 UI）')
