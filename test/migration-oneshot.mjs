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

// ---- #186-2 迁移持久失败时备份去重（失败重试不重复复制整库） ----
// 构造：旧 schema 且 stability 可空 + 一行 NULL stability → 重建 INSERT 违反 memories_new 的 NOT NULL → 迁移失败。
{
  const { DatabaseSync } = await import('node:sqlite')
  const path = '/tmp/dsh-mem-migfail-' + Date.now() + '.db'
  const prefix = path.slice(dir.length + 1)
  const countA = () => readdirSync(dir).filter((f) => f.startsWith(prefix) && /\.pre-a-difficulty-\d+$/.test(f)).length
  try {
    const old = new DatabaseSync(path)
    old.exec(`CREATE TABLE memories (
      id INTEGER PRIMARY KEY, text TEXT NOT NULL, kind TEXT NOT NULL, tier TEXT NOT NULL,
      scope_type TEXT NOT NULL DEFAULT 'user', scope_key TEXT NOT NULL DEFAULT '',
      source_session TEXT, source_event_seq INTEGER, anchor_file TEXT, anchor_topic TEXT,
      noise INTEGER NOT NULL DEFAULT 0, merged_from TEXT, merged_into INTEGER, source_snippet TEXT,
      stability REAL, difficulty REAL NOT NULL DEFAULT 5,
      last_review_at INTEGER NOT NULL, reinforcement_count INTEGER DEFAULT 1, lapse_count INTEGER DEFAULT 0,
      value_score REAL NOT NULL, valid_from INTEGER NOT NULL, valid_to INTEGER,
      state TEXT NOT NULL DEFAULT 'active', hit_sessions TEXT NOT NULL DEFAULT '',
      origin TEXT NOT NULL DEFAULT 'auto', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`)
    old.exec(`INSERT INTO memories (text,kind,tier,stability,last_review_at,value_score,valid_from,created_at,updated_at)
              VALUES ('迁移失败测试 migfail','semantic','mtm',NULL,1,0.5,1,1,1)`)
    old.close()
    let s = openStore(path) // 第一次失败：备份 1 次，旧 schema 保留
    const notnull1 = s.db.prepare("SELECT \"notnull\" AS nn FROM pragma_table_info('memories') WHERE name='difficulty'").get()
    assert.equal(Number(notnull1.nn), 1, '#186-2: 迁移失败保留旧 schema（不假装成功）')
    const backups1 = countA()
    assert.equal(backups1, 1, '#186-2: 第一次失败生成 1 个备份')
    s.close()
    s = openStore(path) // 第二次仍失败：不得新增备份
    const notnull2 = s.db.prepare("SELECT \"notnull\" AS nn FROM pragma_table_info('memories') WHERE name='difficulty'").get()
    assert.equal(Number(notnull2.nn), 1, '#186-2: 重试仍失败且旧 schema 仍保留')
    assert.equal(countA(), 1, '#186-2: 持久失败重试不重复复制整库备份')
    s.close()
    console.log('#186-2 migration-failure backup dedupe: PASS')
  } finally { rmDb(path); cleanupBackups(prefix) }
}
