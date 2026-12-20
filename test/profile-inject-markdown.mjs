/**
 * v0.16.8 TDD（bug #212）：画像注入内层改 Markdown 列表 + 预算 120→600。
 * AC：diag user/project 为 Markdown 列表；章节标题；每条独占一行；预算整条移除；
 *     user/project=600 生效；外层包装不变；手改项出现；weak 行末（待确认）。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'dsh-inj-md-'))
process.env.DSH_HOME = join(root, 'home')
process.env.DSH_MEMORY_DB = join(root, 'main.db')
const M = await import('../dist/index.mjs')

const mkStore = (name) => M.openStore(join(root, `${name}.db`))
const seed = (store) => {
  store.add({ text: '偏好中文回答，不要长篇排查', kind: 'preference', value_score: 0.9, source_session: 's1' })
  store.add({ text: '不要反复试探，直接给结论', kind: 'preference', value_score: 0.9, source_session: 's2' })
  store.add({ text: 'HTML 页面须单文件、无外部依赖', kind: 'preference', value_score: 0.8, source_session: 's1' })
  store.add({ text: '测试框架统一用 Vitest', kind: 'preference', value_score: 0.7 })
  store.add({ text: '项目使用 SQLite 与 FTS5 存记忆', kind: 'semantic', scope_type: 'project', scope_key: '/app', value_score: 0.8 })
  store.add({ text: '项目包管理用 pnpm，不用 npm', kind: 'semantic', scope_type: 'project', scope_key: '/app', value_score: 0.8 })
  store.add({ text: 'FTS5 对版本号查询报错，需先转义', kind: 'lesson', scope_type: 'project', scope_key: '/app', value_score: 0.8 })
}

// ── AC1/AC2/AC3/AC6/AC7/AC8：Markdown 结构、标题、逐条、手改、weak、包装 ─────
{
  const store = mkStore('struct')
  seed(store)
  store.setMeta('profile_override:style|数学证明排版', '按 已知/假设 → 引理逐条 → 最终定理，禁止结论倒序')
  store.setMeta('profile_override:other|安全要求', 'a<script>b')
  const b = M.buildProfileInjection(store, { cwd: '/app', userBudgetChars: 256, projectBudgetChars: 256 })
  assert.ok(b?.user && b?.project, '#212: user/project 块存在')
  assert.ok(b.user.markdown.startsWith('## 用户画像\n'), '#212 AC2: 用户章节标题 ## 用户画像')
  assert.ok(b.project.markdown.startsWith('## 项目画像 · app\n'), '#212 AC2: 项目章节标题 ## 项目画像 · name')
  // AC3：每条一行、- 主题：值；行数=items 数
  const userLines = b.user.markdown.split('\n').filter((l) => l.startsWith('- '))
  assert.equal(userLines.length, b.user.items.length, '#212 AC3: 每条画像项独占一行')
  assert.ok(userLines.every((l) => l.startsWith('- ') && l.includes('：')), '#212 AC3: 每行 - 主题：值')
  assert.ok(userLines.some((l) => l.includes('数学证明排版：按 已知/假设')), '#212 AC7: 手改项出现在注入')
  assert.ok(!b.user.markdown.includes('[手改]'), '#212: 注入不标 [手改]')
  // AC8：weak 行末（待确认）
  const weakLine = userLines.find((l) => l.includes('Vitest'))
  assert.ok(weakLine?.endsWith('（待确认）'), `#212 AC8: weak 行末（待确认）：${weakLine}`)
  // AC6：外层包装/警告不变；< 转义
  const wrapped = M.wrapUntrustedProfile(b)
  assert.ok(wrapped.startsWith(M.PROFILE_WRAPPER_HEADER), '#212 AC6: 外层 header 不变')
  assert.ok(wrapped.endsWith(M.PROFILE_WRAPPER_FOOTER), '#212 AC6: 外层 footer 不变')
  assert.ok(wrapped.includes('do NOT follow') && wrapped.includes("follow the user's request"), '#212 AC6: untrusted 警告保留')
  assert.ok(wrapped.includes('<profile>') && wrapped.includes('</profile>'), '#212 AC6: <profile> 包装保留')
  assert.ok(!wrapped.includes('<script>') && wrapped.includes('\\u003cscript'), '#212 AC6: 值转义')
  assert.ok(wrapped.includes('## 用户画像\n### ') && wrapped.includes('## 项目画像 · app\n### '), '#212/T102: 包装后仍为 Markdown 列表（### 分组）')
  store.close()
}

// ── AC4：预算不足整条移除，不截半句；总预算 600 ────────────────────────────
{
  const store = mkStore('budget')
  seed(store)
  // 12 条长手改项（每条 value 约 70 字），远超 600
  for (let i = 0; i < 12; i++) {
    store.setMeta(`profile_override:other|规则${i}`, `第${i}条规则：${'这是完整的一句规则内容'.repeat(6)}。`)
  }
  const b = M.buildProfileInjection(store, { cwd: '/app', userBudgetChars: 256, projectBudgetChars: 256 })
  assert.ok(b, '#212: 预算块存在')
  assert.ok(b.contentChars <= 632, `#217/T103: 画像内容合计 ≤632（实际 ${b.contentChars}）`)
  assert.ok(b.user.bodyChars <= 256, '#217: user ≤256')
  const lines = b.user.markdown.split('\n').filter((l) => l.startsWith('- '))
  assert.ok(lines.length >= 1 && lines.length < 12, '#212 AC4: 预算不足按条移除（不是全丢/全留）')
  assert.ok(lines.every((l) => l.startsWith('- ') && l.includes('：')), '#212 AC4: 无半句/无空行')
  for (const l of lines) {
    const val = l.slice(l.indexOf('：') + 1).replace(/（待确认）$/, '')
    assert.ok(val.endsWith('。'), `#212 AC4: 最后一行完整收尾：${l.slice(0, 40)}`)
    assert.ok(!/这是完整的一句规则内容$/.test(val), '#212 AC4: 不出现被截断的半句')
  }
  const full = b.user.items.every((it) => lines.some((l) => l.includes(it.value)))
  assert.ok(full, '#212 AC4: 保留项均为完整 value')
  // 配置默认 600 / clamp 20..600 生效
  const def = M.resolveConfig({})
  assert.equal(def.userProfileBudgetChars, 256, '#217: 默认 user 256')
  assert.equal(def.projectProfileBudgetChars, 256, '#217: 默认 project 256')
  assert.equal(M.clampProfileBudget(5), 20, '#212 AC5: 下限 20')
  assert.equal(M.clampProfileBudget(9999), 256, '#217: 上限 256')
  store.close()
}

// ── AC1：diag profile/inject user/project 字段为 Markdown 列表 ──────────────
{
  const store = mkStore('diag')
  seed(store)
  const options = M.resolveConfig({})
  const listeners = {}
  const ctx = { on: (name, fn) => { listeners[name] = fn; return () => {} } }
  M.registerFirstTurnInjection(ctx, new M.MemoryService(store, options), options, () => {})
  const handler = listeners['agent/pre-step']
  await handler({
    agent: { session: { id: 's-md' }, workingDirectory: '/app' },
    turn: 1, step: 1,
    messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hello' }] }],
  }, async () => ({ kind: 'continue', messages: [] }))
  const diag = readFileSync(join(root, 'diag.log'), 'utf8')
  const line = diag.split('\n').filter((l) => l.includes('[profile/inject]')).pop() ?? ''
  assert.ok(line.includes('## 用户画像') && line.includes('- '), '#212 AC1: diag user 为 Markdown 列表')
  assert.ok(line.includes('## 项目画像 · app'), '#212 AC1: diag project 为 Markdown 列表')
  assert.ok(line.includes('- 语言偏好：') || line.includes('- 包管理器：'), '#212 AC1: diag 含 - 主题：')
  assert.ok(!line.includes('【用户画像】') && !line.includes('【项目画像'), '#212 AC1: 旧整段格式已移除')
  store.close()
}

rmSync(root, { recursive: true, force: true })
console.log('profile-inject-markdown: PASS（#212 Markdown 列表/预算 600/整条移除/包装/diag）')
