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
const cmpOp = (version, clause) => {
  if (clause.startsWith('>=')) return cmp(version, clause.slice(2)) >= 0
  if (clause.startsWith('<=')) return cmp(version, clause.slice(2)) <= 0
  if (clause.startsWith('<')) return cmp(version, clause.slice(1)) < 0
  if (clause.startsWith('>')) return cmp(version, clause.slice(1)) > 0
  throw new Error(`unsupported clause ${clause}`)
}
const isPre = (v) => parse(v).pre.length > 0
const tuple = (v) => { const p = parse(v); return `${p.major}.${p.minor}.${p.patch}` }
/**
 * semver 语义：
 * - includePrerelease=false（pnpm/npm peers 默认）：预发布版本只有在同一 OR 子句里存在
 *   同 major.minor.patch 且带 prerelease 的比较器时才可能满足（否则 false）；
 * - includePrerelease=true（DSH app-boot engines.dsh）：预发布版本正常参与比较。
 */
const satisfies = (version, range, { includePrerelease = false } = {}) => {
  const clauses = String(range).trim().split('||').map((c) => c.trim())
  return clauses.some((clause) => {
    const ops = clause.split(/\s+/).filter(Boolean)
    if (!ops.every((c) => cmpOp(version, c))) return false
    if (includePrerelease || !isPre(version)) return true
    return ops.some((c) => {
      const bound = c.replace(/^(>=|<=|>|<)/, '').trim()
      return isPre(bound) && tuple(bound) === tuple(version)
    })
  })
}

// 1) 清单字段：不再精确钉 0.2.2-rc.1；加 engines.dsh；cordis 放宽
assert.equal(pkg.engines?.dsh, '>=0.2.2-rc.1 <0.5.0-0', '#222/#223: engines.dsh 覆盖 0.2.2-rc.1~0.4.x 且排除 0.5.0 预发布')
for (const name of ['@deepseek-ai/dsh-llm', '@deepseek-ai/dsh-session', '@deepseek-ai/dsh-system-prompt', '@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-typert-protocol']) {
  const r = pkg.peerDependencies?.[name]
  assert.ok(r, `#222: peer ${name} 存在`)
  assert.notEqual(r, '0.2.2-rc.1', `#222: peer ${name} 不再精确钉 0.2.2-rc.1`)
  assert.ok(!/^\^?0\.2\.2/.test(r), `#222: peer ${name} 不限于 0.2.x（旧 ^0.2.2-rc.1 会排除 0.3+）`)
}
assert.equal(pkg.peerDependencies['@deepseek-ai/cordis'], '>=4.1.0 <5.0.0-0 || >=4.2.2-alpha.4 <5.0.0-0', '#222/#223: cordis peer 覆盖 4.1/4.2（含 4.2.2-alpha.4）且拒绝 5.x')
// 兼容判定：有 engines.dsh 时只看它（与 dsh-app-boot unmetRequirements 一致）
for (const v of ['0.2.2-rc.1', '0.3.0-rc.5', '0.4.0-alpha.2']) {
  // DSH evaluator 使用 includePrerelease:true
  assert.equal(satisfies(v, pkg.engines.dsh, { includePrerelease: true }), true, `#222: engines.dsh 允许 ${v}`)
  // pnpm/npm peers 默认标准 semver：预发布需显式覆盖
  const peerNames = Object.keys(pkg.peerDependencies).filter((n) => n.startsWith('@deepseek-ai/dsh'))
  assert.ok(peerNames.length >= 5, '#222: 5 个 dsh-* peers 存在')
  for (const name of peerNames) {
    assert.equal(satisfies(v, pkg.peerDependencies[name]), true, `#223: peer ${name} 标准 semver 允许 ${v}`)
    assert.ok(pkg.peerDependencies[name].includes('<0.5.0-0'), `#223: peer ${name} 上界排除 0.5.0 预发布`)
  }
}
for (const v of ['0.2.1', '0.2.2-rc.0', '0.5.0', '0.5.0-rc.1']) {
  assert.equal(satisfies(v, pkg.engines.dsh, { includePrerelease: true }), false, `#223: engines.dsh 拒绝范围外 ${v}`)
  for (const name of Object.keys(pkg.peerDependencies).filter((n) => n.startsWith('@deepseek-ai/dsh'))) {
    assert.equal(satisfies(v, pkg.peerDependencies[name]), false, `#223: peer ${name} 拒绝范围外 ${v}`)
  }
}
for (const v of ['0.3.0', '0.4.0', '0.4.9']) {
  for (const name of Object.keys(pkg.peerDependencies).filter((n) => n.startsWith('@deepseek-ai/dsh'))) {
    assert.equal(satisfies(v, pkg.peerDependencies[name]), true, `#223: peer ${name} 允许正式版 ${v}`)
  }
}
// cordis 4.1/4.2（含 0.4.0-alpha.2 的 4.2.2-alpha.4）标准 semver 下满足；5.x 拒绝
for (const v of ['4.1.0', '4.2.1', '4.2.2-alpha.4', '4.2.2', '4.9.9']) {
  assert.equal(satisfies(v, pkg.peerDependencies['@deepseek-ai/cordis']), true, `#223: cordis peer 标准 semver 允许 ${v}`)
}
for (const v of ['4.0.0', '5.0.0', '5.0.0-rc.1']) {
  assert.equal(satisfies(v, pkg.peerDependencies['@deepseek-ai/cordis']), false, `#223: cordis peer 拒绝范围外 ${v}`)
}
assert.ok(pkg.peerDependencies['@deepseek-ai/cordis'].includes('4.2.2-alpha.4'), '#223: cordis peer 显式覆盖 4.2.2-alpha.4')
assert.ok(pkg.peerDependencies['@deepseek-ai/cordis'].includes('<5.0.0-0'), '#223: cordis peer 上界 <5.0.0-0')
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

console.log('compat-222: PASS（#222/#223 engines.dsh + peers 标准 semver 覆盖预发布/0.2.2~0.4.x/cordis 4.1~4.2 含 4.2.2-alpha.4/拒绝 0.5.0-rc.1）')
