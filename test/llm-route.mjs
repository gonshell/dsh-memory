/**
 * v0.16.9 TDD（bug #213）：AI 模型手动指定——跳过 0 模型 provider、精确报错、保存/重启保持、全局洞察同源。
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'dsh-llm213-'))
process.env.DSH_HOME = join(root, 'home')
process.env.DSH_MEMORY_DB = join(root, 'main.db')
const M = await import('../dist/index.mjs')

const providerModels = {
  'deepseek-official': [],
  'deepseek-account': ['deepseek-chat', 'deepseek-reasoner'],
  'workbuddy': ['hy4flash', 'hy4flash-free'],
}
const fakeLlm = {
  listProviders: () => Object.keys(providerModels).map((id) => ({ id })),
  listModels: async (id) => providerModels[id].map((x) => ({ id: x })),
  stream: () => (async function* () {})(),
}
const fakeCtx = (defaultRoute = { provider: 'workbuddy', model: 'hy4flash' }) => ({
  reflect: { provide: () => () => {} },
  get: (name) => name === 'llm' ? fakeLlm
    : name === 'agentDefaultModel' ? { currentSelection: () => defaultRoute }
      : undefined,
})
const makeRemote = (store, defaultRoute) => new M.MemoryRemote(fakeCtx(defaultRoute), store, undefined, undefined,
  () => ({ enabled: true, timeoutMs: 5000 }))

// ── 默认数据：第一个 provider 0 模型；应识别出可用 provider ───────────────────
{
  const store = M.openStore(join(root, 'options.db'))
  const remote = makeRemote(store)
  const v = await remote.getLlmOptions()
  assert.equal(v.providers[0].id, 'deepseek-official', '#213: 服务端仍返回完整 providers（含 0 模型）')
  assert.equal(v.providers[0].models.length, 0, '#213: 首个 provider 0 模型')
  assert.equal(v.source, 'default', '#213: 初始 source=default')
  assert.deepEqual(v.defaultRoute, { provider: 'workbuddy', model: 'hy4flash' }, '#213: defaultRoute 可读')
  // 客户端默认选中第一个有模型 provider，而不是 providers[0]
  const src = readFileSync(new URL('../src/client.tsx', import.meta.url), 'utf8')
  assert.ok(src.includes('firstUsable'), '#213: 客户端用 firstUsable 初始化')
  assert.ok(/firstUsable.*models|models.*firstUsable/s.test(src), '#213: firstUsable 基于 models 非空')
  assert.ok(src.includes("models.length > 0"), '#213: 下拉过滤 0 模型 provider')
  assert.ok(src.includes('未配置模型'), '#213: 无模型 provider 的精确报错')
  assert.ok(src.includes('保存失败：'), '#213补: UI 保存失败文案为「保存失败：<原因>」')
  assert.ok(!src.includes('宿主未返回可用 provider/model 列表'), '#213: 误导性错误文案已移除')
  // #214：AI 模型错误局部渲染；load/choose 不再写全局 actionError，成功后清空
  const llmStart = src.indexOf('async function loadLlm')
  const llmBlock = src.slice(llmStart, src.indexOf('  const slots = prof?.user ?? []', llmStart))
  assert.ok(llmBlock.length > 1000, '#214: 定位 loadLlm/chooseLlm 代码块')
  assert.ok(llmBlock.includes('setLlmError'), '#214: LLM 单元使用局部错误状态')
  assert.ok(!llmBlock.includes('actionError'), '#214: loadLlm/chooseLlm 不写全局 actionError')
  assert.ok(src.includes('{llmError ? <p className="dsh-memory__error" role="alert"'), '#214: 认知 Tab AI 模型单元内渲染错误')
  assert.ok(/setLlmError\(null\)/.test(llmBlock), '#214: 成功路径清理局部错误')
  store.close()
}

// ── 校验：0 模型 provider 精确报错；不写入；不改变当前来源 ────────────────────
{
  const store = M.openStore(join(root, 'validate.db'))
  const remote = makeRemote(store)
  const noModel = await remote.setLlmRoute({ provider: 'deepseek-official', model: 'deepseek-chat' })
  assert.equal(noModel.ok, false, '#213: 0 模型 provider 拒绝保存')
  assert.ok(noModel.error?.message.includes('deepseek-official') && noModel.error?.message.includes('未配置模型'), `#213: 报错指出 provider 未配置模型：${noModel.error?.message}`)
  assert.ok(store.getMeta('llm_manual_route') == null, '#213: 失败不写兜底路由')
  assert.equal((await remote.getLlmOptions()).source, 'default', '#213: 失败不改变 source')
  const badModel = await remote.setLlmRoute({ provider: 'deepseek-account', model: 'nope' })
  assert.equal(badModel.ok, false, '#213: 不存在的 model 拒绝')
  assert.ok(badModel.error?.message.includes('deepseek-account') && badModel.error?.message.includes('nope'), '#213: 报错指出 provider/model')
  const badProvider = await remote.setLlmRoute({ provider: 'no-such-provider', model: 'x' })
  assert.equal(badProvider.ok, false, '#213: 不存在的 provider 拒绝')
  assert.ok(badProvider.error?.message.includes('不存在'), '#213: 报错指出 provider 不存在')
  store.close()
}

// ── 保存成功：patch 不可用时仍内存+DB 兜底；新实例（模拟重启）仍 manual ──────
{
  const store = M.openStore(join(root, 'save.db'))
  const remote = makeRemote(store)
  const saved = await remote.setLlmRoute({ provider: 'deepseek-account', model: 'deepseek-chat' })
  assert.equal(saved.ok, true, '#213: 合法 provider/model 保存成功')
  assert.equal(saved.persisted, false, '#213: 无 configEditor/settings 时如实 persisted=false')
  const after = await remote.getLlmOptions()
  assert.equal(after.source, 'manual', '#213: 保存后立即 manual（不跳回默认）')
  assert.deepEqual(after.custom, { provider: 'deepseek-account', model: 'deepseek-chat' }, '#213: custom 生效')
  const meta = store.getMeta('llm_manual_route')
  assert.deepEqual(meta, { provider: 'deepseek-account', model: 'deepseek-chat' }, '#213: memory.db meta 有手动路由兜底')
  // 模拟进程重启：新 MemoryRemote，基础配置无 provider/model，从 meta 恢复
  const restarted = makeRemote(store)
  const afterRestart = await restarted.getLlmOptions()
  assert.equal(afterRestart.source, 'manual', '#213: 重启后仍 manual（不静默回退 default）')
  assert.deepEqual(afterRestart.current, { provider: 'deepseek-account', model: 'deepseek-chat' }, '#213: 重启后 current=手动路由')
  // 清除
  const cleared = await restarted.setLlmRoute({ provider: null, model: null })
  assert.equal(cleared.ok, true, '#213: 清除成功')
  assert.ok(store.getMeta('llm_manual_route') == null, '#213: 清除删除 meta 兜底')
  const afterClear = await restarted.getLlmOptions()
  assert.equal(afterClear.source, 'default', '#213: 清除后回 DSH 默认')
  assert.equal((await makeRemote(store).getLlmOptions()).source, 'default', '#213: 重启后仍 default')
  store.close()
}

// ── #213 补充：bundle 安装（profile patch 无 entry）+ settings 失败 → 创建覆盖条目保留全量 config ──
{
  const store = M.openStore(join(root, 'bundle.db'))
  const patchPath = join(root, 'bundle.patch.yml')
  writeFileSync(patchPath, '# user patch\n- id: other-plugin\n  name: other-plugin\n  config:\n    a: 1\n')
  const bundleCtx = {
    reflect: { provide: () => () => {} },
    get: (name) => {
      if (name === 'configEditor') return {
        documentPath: patchPath,
        configuration: () => [{ entry: { options: { id: 'dsh-memory', name: 'dsh-memory', config: { enabled: true, topK: 4, extractMode: 'llm', llmProfile: true } } }, inherited: {}, override: {} }],
      }
      if (name === 'settings') return { update: async () => { throw new Error('Configuration for dsh-memory is overridden by a home patch or command-line overlay') } }
      if (name === 'llm') return fakeLlm
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'workbuddy', model: 'hy4flash' }) }
      return undefined
    },
  }
  const remote = new M.MemoryRemote(bundleCtx, store, undefined, undefined, () => ({ enabled: true, timeoutMs: 5000 }))
  const saved = await remote.setLlmRoute({ provider: 'deepseek-account', model: 'deepseek-chat' })
  assert.equal(saved.ok, true, '#213补: settings 失败后创建 patch 条目成功')
  assert.equal(saved.persisted, true, '#213补: 创建条目后 persisted=true')
  assert.ok(readFileSync(join(root, 'diag.log'), 'utf8').includes('"via":"patch-file-created"'), '#213补: diag via=patch-file-created')
  const text = readFileSync(patchPath, 'utf8')
  assert.ok(text.includes('- id: dsh-memory'), '#213补: profile patch 出现 dsh-memory 条目')
  assert.ok(text.includes('enabled: true') && text.includes('topK: 4') && text.includes('extractMode: "llm"') && text.includes('llmProfile: true'), '#213补: 覆盖条目重述当前生效 config（不丢其它字段）')
  assert.ok(text.includes('llmProvider: "deepseek-account"') && text.includes('llmModel: "deepseek-chat"'), '#213补: 覆盖条目含路由')
  assert.ok(text.includes('- id: other-plugin') && text.includes('a: 1'), '#213补: 原 patch 保留')
  assert.equal(store.getMeta('llm_manual_route')?.provider, 'deepseek-account', '#213补: meta 兜底同步写入')
  assert.equal((await remote.getLlmOptions()).source, 'manual', '#213补: 保存后 manual')
  // 再次保存/清除：已创建条目 → 走定向 patch 编辑，不重复创建
  const cleared = await remote.setLlmRoute({ provider: null, model: null })
  assert.equal(cleared.ok, true, '#213补: 清除成功')
  const after = readFileSync(patchPath, 'utf8')
  assert.equal((after.match(/- id: dsh-memory/g) ?? []).length, 1, '#213补: 不重复创建条目')
  assert.ok(!after.includes('llmProvider') && !after.includes('llmModel'), '#213补: 清除移除路由')
  assert.ok(after.includes('enabled: true') && after.includes('topK: 4'), '#213补: 清除后其它 config 保留')
  assert.equal((await remote.getLlmOptions()).source, 'default', '#213补: 清除后回 default')
  store.close()
}

// ── 所有持久化路径都失败：返回明确失败 + 恢复原值（禁止静默半成功） ────────
{
  const store = M.openStore(join(root, 'fail.db'))
  const remote = makeRemote(store)
  remote.setLlmRoute = remote.setLlmRoute.bind(remote)
  const origSetMeta = store.setMeta.bind(store)
  store.setMeta = () => { throw new Error('disk full') }
  const failed = await remote.setLlmRoute({ provider: 'deepseek-account', model: 'deepseek-chat' })
  store.setMeta = origSetMeta
  assert.equal(failed.ok, false, '#213补: meta 也失败时返回 ok=false')
  assert.ok(failed.error?.message.startsWith('保存失败：'), `#213补: 失败原因明确：${failed.error?.message}`)
  assert.ok(store.getMeta('llm_manual_route') == null, '#213补: 失败不留下 meta')
  assert.equal((await remote.getLlmOptions()).source, 'default', '#213补: 失败保留原值（source 不变）')
  store.close()
}

// ── #213 补充：setLlmConsolidate / setExtractMode 同样支持无 entry 创建 + 只读失败返回 UI ──
{
  const store = M.openStore(join(root, 'bundle-more.db'))
  const patchPath = join(root, 'bundle-more.patch.yml')
  writeFileSync(patchPath, '- id: other-plugin\n  name: other-plugin\n  config:\n    a: 1\n')
  const ctx = {
    reflect: { provide: () => () => {} },
    get: (name) => {
      if (name === 'configEditor') return {
        documentPath: patchPath,
        configuration: () => [{ entry: { options: { id: 'dsh-memory', name: 'dsh-memory', config: { enabled: true, topK: 4 } } }, inherited: {}, override: {} }],
      }
      if (name === 'settings') return { update: async () => { throw new Error('settings unavailable') } }
      if (name === 'llm') return fakeLlm
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'workbuddy', model: 'hy4flash' }) }
      return undefined
    },
  }
  const remote = new M.MemoryRemote(ctx, store, undefined, undefined, () => ({ enabled: true, timeoutMs: 5000 }))
  const c1 = await remote.setLlmConsolidate({ enabled: true })
  assert.equal(c1.ok, true, '#213补: 无 entry 开启 LLM 整理成功')
  assert.equal(c1.persisted, true, '#213补: consolidate 创建条目 persisted=true')
  let text = readFileSync(patchPath, 'utf8')
  assert.ok(text.includes('- id: dsh-memory') && text.includes('llmConsolidate: true') && text.includes('topK: 4'), '#213补: consolidate 无 entry 创建条目并保留 config')
  const e1 = await remote.setExtractMode({ mode: 'regex' })
  assert.equal(e1.ok, true, '#213补: 无 entry 切换抽取方式成功')
  assert.equal(e1.persisted, true, '#213补: extract 创建/更新条目 persisted=true')
  text = readFileSync(patchPath, 'utf8')
  assert.equal((text.match(/- id: dsh-memory/g) ?? []).length, 1, '#213补: consolidate/extract 共用一个条目')
  assert.ok(text.includes('extractMode: regex') && text.includes('llmConsolidate: true'), '#213补: extract 写入且不丢 consolidate')
  assert.equal((await remote.getLlmOptions()).consolidate, true, '#213补: consolidate 运行时生效')
  assert.equal((await remote.getLlmOptions()).extractMode, 'regex', '#213补: extract 运行时生效')
  // 只读/不可写 patch：模型保存必须返回 UI 错误、保留原值，不能用 meta 静默成功
  const store2 = M.openStore(join(root, 'readonly.db'))
  const dirPath = join(root, 'patch-is-a-dir')
  mkdirSync(dirPath)
  const roCtx = {
    reflect: { provide: () => () => {} },
    get: (name) => {
      if (name === 'configEditor') return { documentPath: dirPath }
      if (name === 'settings') return { update: async () => { throw new Error('settings unavailable') } }
      if (name === 'llm') return fakeLlm
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'workbuddy', model: 'hy4flash' }) }
      return undefined
    },
  }
  const roRemote = new M.MemoryRemote(roCtx, store2, undefined, undefined, () => ({ enabled: true, timeoutMs: 5000 }))
  const ro = await roRemote.setLlmRoute({ provider: 'deepseek-account', model: 'deepseek-chat' })
  assert.equal(ro.ok, false, '#213补: 不可写 patch 时保存失败（不静默 meta 成功）')
  assert.ok(ro.error?.message?.startsWith('保存失败：'), `#213补: 只读错误文案：${ro.error?.message}`)
  assert.ok(store2.getMeta('llm_manual_route') == null, '#213补: 只读失败不写 meta')
  assert.equal((await roRemote.getLlmOptions()).source, 'default', '#213补: 只读失败保留原值')
  store.close(); store2.close()
}

// ── 契约：setLlmRoute 结果带可选 error；strict codec 通过 ──────────────────
{
  const store = M.openStore(join(root, 'contract.db'))
  const remote = makeRemote(store)
  const info = M.createMemoryRemoteInfo()
  const d = info.descriptors.find((x) => x.method === 'setLlmRoute')
  assert.ok(d?.result?.create, '#213: setLlmRoute descriptor')
  const bad = await remote.setLlmRoute({ provider: 'deepseek-official', model: 'x' })
  assert.ok(d.result.create().parse(bad) != null, '#213: 失败结果（含 error）通过 strict codec')
  const ok = await remote.setLlmRoute({ provider: 'deepseek-account', model: 'deepseek-reasoner' })
  assert.ok(d.result.create().parse(ok) != null, '#213: 成功结果通过 strict codec')
  const dCons = info.descriptors.find((x) => x.method === 'setLlmConsolidate')
  const dExt = info.descriptors.find((x) => x.method === 'setExtractMode')
  assert.ok(dCons?.result?.create && dExt?.result?.create, '#213补: consolidate/extract descriptor')
  assert.ok(dCons.result.create().parse({ ok: false, persisted: false, error: { message: '保存失败：x' } }) != null, '#213补: consolidate 失败结果 strict')
  assert.ok(dExt.result.create().parse({ ok: false, persisted: false, error: { message: '保存失败：x' } }) != null, '#213补: extract 失败结果 strict')
  store.close()
}

rmSync(root, { recursive: true, force: true })
console.log('llm-route: PASS（#213 跳过 0 模型 provider/精确报错/保存+重启保持/契约）')
