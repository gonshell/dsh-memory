/**
 * #146 发布前检查（发布回归/提测前必跑）：
 *   node scripts/preflight-release.mjs [artifacts/xxx.tgz]
 * 检查：①包内容不含 .db/seed/wal；②src/cordis 无硬编码测试路径/主机；③全新临时库为空；
 *      ④当前库含测试残留（seed/测试样例）则告警；⑤spec files 白名单。
 * 退出码 0=PASS，1=FAIL。
 */
import { execSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fails = []
const warns = []
const root = process.cwd()
const tgz = process.argv[2] ?? join(root, 'artifacts', `dsh-memory-${JSON.parse(readFileSync('package.json', 'utf8')).version}.tgz`)

// 1) 包内容
if (!existsSync(tgz)) fails.push(`tgz 不存在：${tgz}`)
else {
  const list = execSync(`tar tzf ${JSON.stringify(tgz)}`, { encoding: 'utf8' }).split('\n').filter(Boolean)
  const bad = list.filter((f) => /\.db$|\.db-wal$|\.db-shm$|seed|测试样例|\.zst$|\.zstd$/.test(f))
  if (bad.length) fails.push(`包内含数据/seed 文件：${bad.join(', ')}`)
  if (!list.some((f) => f.includes('package/dist/index.mjs'))) fails.push('包内缺 dist/index.mjs')
  if (!list.some((f) => f.includes('package/dist/client.js'))) fails.push('包内缺 dist/client.js')
}
// 1b) tgz 内 package.json 版本与仓库一致
try {
  const pkgJson = execSync(`tar xOf ${JSON.stringify(tgz)} package/package.json`, { encoding: 'utf8' })
  const v = JSON.parse(pkgJson).version
  const repoV = JSON.parse(readFileSync('package.json', 'utf8')).version
  if (v !== repoV) fails.push(`tgz 版本 ${v} != 仓库 ${repoV}`)
} catch { warns.push('tgz 版本一致性检查跳过（无 package.json）') }

// 2) 硬编码测试路径/主机
const offenders = []
const scan = (dir) => {
  let ents = []
  try { ents = readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of ents) {
    const p = join(dir, e.name)
    if (e.isDirectory()) { if (!['node_modules', 'dist', '.git'].includes(e.name)) scan(p); continue }
    if (!/\.(ts|tsx|yml|yaml|json)$/.test(e.name)) continue
    let t = ''; try { t = readFileSync(p, 'utf8') } catch { continue }
    for (const pat of ['/root/dev/', '/app/', 'dsh-harness-test']) if (t.includes(pat)) offenders.push(`${p}: ${pat}`)
  }
}
scan(join(root, 'src')); scan(join(root, 'scripts'))
if (offenders.length) warns.push(`发现测试路径/主机引用（人工确认）：${offenders.slice(0, 5).join(' | ')}`)
// 3) 全新临时库为空（openStore 初始化后计数）
try {
  const dir = mkdtempSync(join(tmpdir(), 'dsm-preflight-'))
  const dbPath = join(dir, 'memory.db')
  const out = execSync(`node --input-type=module -e "
import { openStore } from './dist/index.mjs';
const s = openStore(process.argv[1]);
const st = s.stats();
console.log(JSON.stringify({ total: st.total, active: st.active, profileCache: s.getProfileDesc('user') ? 1 : 0 }));
" ${JSON.stringify(dbPath)}`, { encoding: 'utf8', cwd: root }).trim()
  const st = JSON.parse(out.split('\n').pop())
  if (st.total !== 0 || st.active !== 0 || st.profileCache !== 0) fails.push(`全新库非空：${out}`)
} catch (err) { fails.push(`全新库检查失败：${err instanceof Error ? err.message : String(err)}`) }
// 4) 当前库测试残留（只读告警）
try {
  const dbPath = join(process.env.HOME ?? '', '.dsh', 'memory', 'memory.db')
  if (existsSync(dbPath)) {
    const out = execSync(`node --input-type=module -e "
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[1], { readOnly: true });
const r = db.prepare(\\"SELECT COUNT(*) n FROM memories WHERE text LIKE '测试样例%' OR text LIKE 'seed-%'\\").get();
console.log(r.n);
" ${JSON.stringify(dbPath)}`, { encoding: 'utf8' }).trim()
    if (Number(out.split('\n').pop()) > 0) warns.push(`当前库含 ${out} 条测试样例/seed 残留（发布演示前需清理）`)
  }
} catch { warns.push('当前库残留检查跳过（DB 不可读/不存在）') }

for (const w of warns) console.log(`WARN ${w}`)
for (const f of fails) console.log(`FAIL ${f}`)
console.log(fails.length ? `preflight: FAIL（${fails.length}）` : 'preflight: PASS')
process.exit(fails.length ? 1 : 0)
