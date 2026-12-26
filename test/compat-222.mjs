/**
 * v0.16.16 TDD（bug #222）：新版 dsh（0.3.0-rc.5 / 0.4.0-alpha.2）可安装；0.2.2-rc.1 仍可安装。
 * 校验清单：engines.dsh 覆盖 0.2.2-rc.1~0.4.x；dsh-* peers 放宽；cordis >=4.1.0（含 4.2.x）。
 */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

// 最小 semver range 判定（支持 >=x <y，含 prerelease 比较；仅用于本测试校验清单范围）
const parse = (v) => {
  const m = String(v).trim().match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/)
  if (!m) throw new Error(`bad semver: ${v}`)
  const pre = m[4] ? m[4].split('.') : []
  return { major: +m[1], minor: +m[2], patch: +m[3], pre }
}
const cmpPre = (a, b) => {
  if (!a.length && !b.length) return 0
  if (!a.length) return 1 // release > prerelease
  if (!b.length) return -1
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === undefined) return -1
    if (b[i] === undefined) return 1
    const an = /^\d+$/.test(a[i]), bn = /^\d+$/.test(b[i])
    if (an && bn) { const d = Number(a[i]) - Number(b[i]); if (d) return d }
    else if (an !== bn) return an ? -1 : 1
    else { const d = a[i] < b[i] ? -1 : a[i] > b[i] ? 1 : 0; if (d) return d }
  }
  return 0
}
const cmp = (a, b) => {
  const x = parse(a), y = parse(b)
  for (const k of ['major', 'minor', 'patch']) if (x[k] !== y[k]) return x[k] - y[k]
  return cmpPre(x.pre, y.pre)
}
// includePrerelease: 允许 prerelease 版本参与比较（与 DSH 的 semver.satisfies(..., {includePrerelease:true}) 同口径）
const satisfies = (version, range) => {
  const clauses = String(range).trim().split(/\s+/)
  return clauses.every((c) => {
    if (c.startsWith('>=')) return cmp(version, c.slice(2)) >= 0
    if (c.startsWith('<')) return cmp(version, c.slice(1)) < 0
    if (c.startsWith('>')) return cmp(version, c.slice(1)) > 0
    throw new Error(`unsupported clause ${c}`)
  })
}

// 1) 清单字段：不再精确钉 0.2.2-rc.1；加 engines.dsh；cordis 放宽
assert.equal(pkg.engines?.dsh, '>=0.2.2-rc.1 <0.5.0', '#222: engines.dsh 覆盖 0.2.2-rc.1~0.4.x')
for (const name of ['@deepseek-ai/dsh-llm', '@deepseek-ai/dsh-session', '@deepseek-ai/dsh-system-prompt', '@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-typert-protocol']) {
  const r = pkg.peerDependencies?.[name]
  assert.ok(r, `#222: peer ${name} 存在`)
  assert.notEqual(r, '0.2.2-rc.1', `#222: peer ${name} 不再精确钉 0.2.2-rc.1`)
  assert.ok(!/^\^?0\.2\.2/.test(r), `#222: peer ${name} 不限于 0.2.x（旧 ^0.2.2-rc.1 会排除 0.3+）`)
}
assert.equal(pkg.peerDependencies['@deepseek-ai/cordis'], '>=4.1.0', '#222: cordis peer 放宽到 >=4.1.0')
// 兼容判定：有 engines.dsh 时只看它（与 dsh-app-boot unmetRequirements 一致）
for (const v of ['0.2.2-rc.1', '0.3.0-rc.5', '0.4.0-alpha.2']) {
  assert.equal(satisfies(v, pkg.engines.dsh), true, `#222: engines.dsh 允许 ${v}`)
  for (const name of Object.keys(pkg.peerDependencies).filter((n) => n.startsWith('@deepseek-ai/dsh'))) {
    assert.equal(satisfies(v, pkg.peerDependencies[name]), true, `#222: peer ${name} 允许 ${v}`)
  }
}
for (const v of ['0.2.1', '0.2.2-rc.0', '0.5.0']) {
  assert.equal(satisfies(v, pkg.engines.dsh), false, `#222: engines.dsh 拒绝范围外 ${v}`)
}
// cordis 4.1/4.2（含 0.4.0-alpha.2 的 4.2.2-alpha.4）都在 >=4.1.0 内
for (const v of ['4.1.0', '4.2.1', '4.2.2-alpha.4']) {
  assert.equal(satisfies(v, pkg.peerDependencies['@deepseek-ai/cordis']), true, `#222: cordis peer 允许 ${v}`)
}
// 2) 清单其余字段（bundle patch / client / exports）保持
assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml', '#222: dsh.bundle.patch 保留')
assert.equal(pkg.dsh?.client?.platform, 'web', '#222: dsh.client.platform 保留')
assert.ok(pkg.exports?.['.'] && pkg.exports?.['./client'] && pkg.exports?.['./typert'], '#222: exports 保留（. / ./client / ./typert）')
assert.equal(pkg.engines?.node, '>=24.9.0', '#222: engines.node 保留')

// 3) cordis 4.2 兼容静态检查：源码不使用 ctx.root（4.2 已移除）
const srcDir = new URL('../src/', import.meta.url)
const files = readdirSync(srcDir).filter((f) => /\.(ts|tsx)$/.test(f))
const bad = []
for (const f of files) {
  const t = readFileSync(join(srcDir.pathname, f), 'utf8')
  // 负向前瞻排除 rule target.root / options.root 等普通对象字段；只查 ctx.root / this.ctx.root / context.root
  if (/\b(?:ctx|context|ownerContext|rootCtx)\s*\.\s*root\b/.test(t)) bad.push(f)
}
assert.deepEqual(bad, [], '#222: 源码不使用 ctx.root（cordis 4.2 移除）')

console.log('compat-222: PASS（#222 engines.dsh/peers 放宽/0.2.2~0.4.x 兼容/cordis>=4.1/静态 cordis 4.2 检查）')
