/** #170 迁移一次性验证：difficulty 5→NULL 只执行一次（不重置使用信号学到的合法 5）。 */
import assert from 'node:assert/strict'
import { readdirSync, rmSync } from 'node:fs'
import { openStore } from '../dist/index.mjs'

const rmDb = (path) => {
  for (const f of [path, path + '-wal', path + '-shm']) {
    try { rmSync(f, { force: true }) } catch {}
  }
}
const dir = '/tmp'
const cleanupBackups = (prefix) => {
  for (const f of readdirSync(dir)) {
    if (f.startsWith(prefix) && /\.pre-(batchB|a-difficulty)-\d+$/.test(f)) { try { rmSync(`${dir}/${f}`, { force: true }) } catch {} }
  }
}
const countBackups = (prefix) => readdirSync(dir).filter((f) => f.startsWith(prefix) && /\.pre-batchB-\d+$/.test(f)).length

// ---- #170 difficulty 5→NULL 一次性 ----
{
  const path = '/tmp/dsh-mem-mig-' + Date.now() + '.db'
  try {
    let s = openStore(path)
    const id = s.add({ text: '迁移一次性验证记忆内容', kind: 'semantic' })
    assert.equal(s.get(id).difficulty, null, '新记忆 difficulty=NULL')
    s.close()
    s = openStore(path)
    assert.equal(s.get(id).difficulty, null, '重开后仍 NULL（已迁移）')
    // 模拟使用信号学到 difficulty=5
    s.db.prepare('UPDATE memories SET difficulty = 5 WHERE id = ?').run(id)
    s.close()
    s = openStore(path)
    assert.equal(s.get(id).difficulty, 5, '#170: 合法 5 分不被再次迁移重置')
    s.close()
    console.log('#170 migration-oneshot: PASS')
  } finally { rmDb(path) }
}

// ---- #185 批次B（noise→archive）迁移：备份与日志只执行一次 ----
// 缺陷：migrateNoiseToArchive 的 done 守卫只拦住写库，没拦住备份/diag；
// 只要库里仍有 noise=1 残句（短句），每次 openStore 都会 copy 整个 DB 并追加日志。
{
  const path = '/tmp/dsh-mem-mig185-' + Date.now() + '.db'
  const prefix = path.slice(dir.length + 1) // 备份文件名为 <dbname>.pre-batchB-<ts>
  try {
    let s = openStore(path) // 建 schema；空库无 noise 行 → 只落一次性标记
    assert.equal(s.getMeta('migrated_b_noise'), true, '#185: 空库首次打开即落一次性标记')
    // 回到「未迁移」状态并造两条 noise=1：疑问句（应归档）+ 短残句（应保留 noise）
    s.db.prepare("DELETE FROM meta WHERE key = 'migrated_b_noise'").run()
    const qid = s.add({ text: '这条疑问句是不是应该被归档处理呢？', kind: 'semantic' })
    const sid = s.add({ text: '短句', kind: 'semantic' })
    s.db.prepare('UPDATE memories SET noise = 1 WHERE id IN (?, ?)').run(qid, sid)
    s.close()
    cleanupBackups(prefix)
    assert.equal(countBackups(prefix), 0, '#185: 迁移前无备份')

    s = openStore(path) // 真正执行迁移 → 应备份一次
    assert.equal(s.get(qid).state, 'archived', '#185: 疑问 noise 记忆已归档')
    assert.equal(s.get(sid).noise, 1, '#185: 短残句保留 noise')
    assert.equal(s.get(sid).state, 'active', '#185: 短残句仍 active')
    assert.equal(s.getMeta('migrated_b_noise'), true, '#185: 迁移后置一次性标记')
    assert.equal(countBackups(prefix), 1, '#185: 真正迁移时备份一次')
    s.close()

    s = openStore(path) // 再次启动：不得重复备份
    assert.equal(countBackups(prefix), 1, '#185: 已迁移后重启不再复制备份')
    s.close()
    s = openStore(path)
    assert.equal(countBackups(prefix), 1, '#185: 第三次启动仍不复制备份')
    s.close()
    console.log('#185 batchB migration-oneshot: PASS')
  } finally {
    rmDb(path)
    cleanupBackups(prefix)
  }
}
