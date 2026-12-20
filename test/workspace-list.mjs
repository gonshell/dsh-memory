/**
 * v0.16.12 TDD（bug #215）：工作区列表唯一来源 = DSH Workspace 实体。
 * 验收 #211~#216：总数=DSH 工作区数；无临时目录；同目录不同写法合并；空工作区保留；重开稳定。
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'dsh-ws215-'))
process.env.DSH_HOME = join(root, 'home')
process.env.DSH_MEMORY_DB = join(root, 'main.db')
const M = await import('../dist/index.mjs')

const wsA = join(root, 'workspace-a')
const wsB = join(root, 'empty-ws')
const wsC = join(root, 'workspace-c')
const linkA = join(root, 'link-a')
for (const d of [wsA, wsB, wsC]) mkdirSync(d, { recursive: true })
symlinkSync(wsA, linkA)
const tempCwd = join(root, 'tmp-cwd')
mkdirSync(tempCwd, { recursive: true })

const makeCtx = (registry) => ({
  reflect: { provide: () => () => {} },
  get: (n) => n === 'workspaceRegistry' ? (registry ? { list: () => registry } : undefined) : undefined,
})
const makeRemote = (store, registry, sessions) => new M.MemoryRemote(makeCtx(registry), store, undefined, sessions)
const registry = [
  { id: 'w1', path: wsA, title: '工作区A' },
  { id: 'w2', path: wsB, title: '空工作区B' },
  { id: 'w3', path: wsC, title: '工作区C' },
]
const add = (store, text, scope_key, scope_type = 'project') => store.add({ text, kind: 'semantic', scope_type, scope_key, value_score: 0.9 })

// ── #211/#212/#213/#214/#216：实体来源 / 无临时目录 / 合并 / 空态 / 稳定 ──────
{
  const store = M.openStore(join(root, 'ws.db'))
  add(store, '项目用 SQLite 存数据', wsA)
  add(store, '部署用 Docker Compose', `${wsA}/`)            // 尾斜杠
  add(store, '路径写法为符号链接', `${linkA}/`)               // 符号链接 → 同 wsA
  add(store, '临时目录记忆一', tempCwd, 'cwd')
  add(store, '临时目录记忆二', tempCwd, 'repo')
  add(store, '未归类的项目记忆', join(root, 'not-a-workspace'))
  const sessions = { list: () => [{ id: 's1', header: { cwd: tempCwd } }] }
  const remote = makeRemote(store, registry, sessions)
  const prof = remote.getProfile()
  // AC 总数 = DSH 工作区数（3），不是 scope_key 数（4/6）
  assert.equal(prof.workspaces.length, registry.length, '#215: 工作区总数 = DSH Workspace 数')
  assert.deepEqual(prof.workspaces.map((w) => w.path), [wsA, wsB, wsC], '#215: 列表来自 Workspace 实体（保持 DSH 顺序）且路径归一化')
  // AC 无临时目录 / 未归类的 scope_key 不产生伪工作区
  assert.ok(!prof.workspaces.some((w) => w.path === tempCwd || w.path.includes('tmp-cwd')), '#215: 临时 cwd 不出现在工作区列表')
  assert.ok(!prof.workspaces.some((w) => w.path.includes('not-a-workspace')), '#215: scope_key 不反推工作区')
  // AC 同目录不同写法（尾斜杠/符号链接）合并计数
  const a = prof.workspaces.find((w) => w.path === wsA)
  assert.equal(a?.memories, 3, '#215: /ws、/ws/、symlink 合并为同一工作区（3 条）')
  assert.equal(a?.name, '工作区A', '#215: 名称取 Workspace title')
  // AC 空工作区保留
  assert.equal(prof.workspaces.find((w) => w.path === wsB)?.memories, 0, '#215: 无记忆工作区保留且 memories=0')
  assert.equal(prof.workspaces.find((w) => w.path === wsC)?.memories, 0, '#215: 其余空工作区保留')
  // projects 只含 Workspace 内项目（临时 cwd/未归类不产生项目画像卡）
  assert.deepEqual(prof.projects.map((p) => p.scopeKey), [wsA], '#215: 项目画像只来自 Workspace 归属')
  // currentWorkspace：最新会话 cwd 是临时目录 → 不属于任何 Workspace
  assert.equal(prof.currentWorkspace, null, '#215: 临时 cwd 不是当前工作区')
  // AC 重开面板数字稳定
  for (let i = 0; i < 3; i++) {
    const p2 = makeRemote(store, registry, sessions).getProfile()
    assert.equal(p2.workspaces.length, registry.length, '#215: 重开面板总数稳定')
    assert.equal(p2.workspaces.find((w) => w.path === wsA)?.memories, 3, '#215: 重开面板计数稳定')
  }
  // 最新会话 cwd = 符号链接 → 归一化后匹配 wsA
  const linked = makeRemote(store, registry, { list: () => [{ id: 's2', header: { cwd: `${linkA}/` } }] }).getProfile()
  assert.deepEqual(linked.currentWorkspace, { path: wsA, name: '工作区A' }, '#215: currentWorkspace 按归一化路径匹配 Workspace')
  store.close()
}

// ── 无 workspaceRegistry：列表为空（绝不用 scope_key/cwd 反推）；projects 兼容保留 ──
{
  const store = M.openStore(join(root, 'noreg.db'))
  add(store, '项目记忆', '/workspace')
  const prof = makeRemote(store, null, { list: () => [{ id: 's', header: { cwd: '/tmp' } }] }).getProfile()
  assert.deepEqual(prof.workspaces, [], '#215: 无 Workspace 服务时工作区列表为空（不反推）')
  assert.equal(prof.currentWorkspace, null, '#215: 无 Workspace 服务时 currentWorkspace=null')
  assert.equal(prof.projects.length, 1, '#215: 无 registry 时 projects 兼容保留（非 UI 工作区来源）')
  store.close()
}

rmSync(root, { recursive: true, force: true })
console.log('workspace-list: PASS（#215 工作区实体来源/无临时目录/路径合并/空态/稳定）')
