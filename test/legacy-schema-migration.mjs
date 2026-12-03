/**
 * #182 旧 schema（difficulty REAL NOT NULL DEFAULT 5）升级后可写 NULL + FTS 完好；
 * #183/#184 迁移加固断言（备份/残留/索引）；
 * #186-1 旧热修崩溃残局「memories 空 + memories_new 有数据」必须恢复而不是丢弃；
 * #186-2 迁移备份去重（同一迁移只保留一个备份文件）。
 */
import assert from 'node:assert/strict'
import { readdirSync, rmSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openStore } from '../dist/index.mjs'

const dbFiles = (p) => [p, p + '-wal', p + '-shm']
const cleanupDb = (p) => { for (const f of dbFiles(p)) { try { rmSync(f, { force: true }) } catch {} } }
const backupFiles = (p) => {
  try { return readdirSync(dirname(p)).filter((f) => f.startsWith(`${basename(p)}.pre-`)) } catch { return [] }
}
const cleanupBackups = (p) => { for (const f of backupFiles(p)) { try { rmSync(`${dirname(p)}/${f}`, { force: true }) } catch {} } }

const oldSchema = `CREATE TABLE memories (
  id INTEGER PRIMARY KEY, text TEXT NOT NULL, kind TEXT NOT NULL, tier TEXT NOT NULL,
  scope_type TEXT NOT NULL DEFAULT 'user', scope_key TEXT NOT NULL DEFAULT '',
  source_session TEXT, source_event_seq INTEGER, anchor_file TEXT, anchor_topic TEXT,
  noise INTEGER NOT NULL DEFAULT 0, merged_from TEXT, merged_into INTEGER, source_snippet TEXT,
  stability REAL NOT NULL, difficulty REAL NOT NULL DEFAULT 5,
  last_review_at INTEGER NOT NULL, reinforcement_count INTEGER DEFAULT 1, lapse_count INTEGER DEFAULT 0,
  value_score REAL NOT NULL, valid_from INTEGER NOT NULL, valid_to INTEGER,
  state TEXT NOT NULL DEFAULT 'active', hit_sessions TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT 'auto', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`

// ---- 1) #182/#183/#184：旧 schema 正常升级 ----
{
  const path = '/tmp/dsh-mem-legacy-' + Date.now() + '.db'
  try {
    const old = new DatabaseSync(path)
    old.exec(oldSchema)
    old.exec(`INSERT INTO memories (text,kind,tier,stability,last_review_at,value_score,valid_from,created_at,updated_at)
              VALUES ('旧库记忆内容测试 old','semantic','mtm',3,1,0.5,1,1,1)`)
    old.exec('CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(text, content=memories)')
    old.close()

    const s = openStore(path)
    const cols = s.db.prepare("SELECT name, \"notnull\" AS nn FROM pragma_table_info('memories') WHERE name='difficulty'").get()
    assert.equal(Number(cols.nn), 0, '#182: difficulty 列已改为可空')
    const oldRow = s.db.prepare('SELECT id, difficulty FROM memories LIMIT 1').get()
    assert.equal(oldRow.difficulty, null, '#182: 旧 5 迁移为 NULL')
    const id = s.add({ text: '#182 升级后可写 NULL 的新记忆', kind: 'semantic' })
    assert.equal(s.get(id).difficulty, null, '#182: 升级后 new add 写入 NULL（无 NOT NULL 约束）')
    const fts = s.db.prepare('SELECT COUNT(*) AS n FROM memories_fts').get()
    assert.ok(fts.n >= 2, '#182: FTS 重建后索引完整')
    // FTS 检索（中文经 ftsIndexText 预分词，用 getStats/service 已验证；此处用英文 token 验证索引可查）
    const ftsHit = s.db.prepare("SELECT rowid FROM memories_fts WHERE memories_fts MATCH 'old' LIMIT 1").get()
    assert.ok(ftsHit && ftsHit.rowid === 1, '#184-3: FTS MATCH 命中旧行（非恒真断言）')
    const idx = s.db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='memories'").all()
    assert.ok(idx.some((i) => i.name === 'idx_memories_state'), '#184-1: 重建后索引已补建')
    const leftover = s.db.prepare("SELECT name FROM sqlite_master WHERE name='memories_new'").get()
    assert.equal(leftover, undefined, '#183: 无 memories_new 残留')
    s.close()

    // #186-2：迁移成功后重开不得新增备份
    const afterFirst = backupFiles(path).filter((f) => f.includes('.pre-a-difficulty-'))
    assert.equal(afterFirst.length, 1, '#186-2/#184-4: 迁移恰好生成 1 个 .pre-a-difficulty 备份')
    const s2 = openStore(path)
    s2.close()
    const afterSecond = backupFiles(path).filter((f) => f.includes('.pre-a-difficulty-'))
    assert.equal(afterSecond.length, 1, '#186-2: 已迁移库重开不再新增备份')
    // 备份必须是旧 schema（可回溯）
    const bak = new DatabaseSync(`${dirname(path)}/${afterFirst[0]}`, { readOnly: true })
    const bakCol = bak.prepare("SELECT name, \"notnull\" AS nn FROM pragma_table_info('memories') WHERE name='difficulty'").get()
    const bakRows = bak.prepare('SELECT COUNT(*) AS n FROM memories').get()
    bak.close()
    assert.equal(Number(bakCol.nn), 1, '#186-3: 备份为旧 schema（NOT NULL 可回溯）')
    assert.equal(Number(bakRows.n), 1, '#186-3: 备份包含迁移前数据')
    console.log('#182 legacy-schema-migration: PASS')
  } finally { cleanupDb(path); cleanupBackups(path) }
}

// ---- 2) #186-1：崩溃残局（memories 空 + memories_new 持有数据）必须恢复 ----
{
  const path = '/tmp/dsh-mem-rescue-' + Date.now() + '.db'
  try {
    const seed = new DatabaseSync(path)
    seed.exec(oldSchema)
    seed.exec(`INSERT INTO memories (text,kind,tier,stability,last_review_at,value_score,valid_from,created_at,updated_at)
               VALUES ('残局数据一 rescue','semantic','mtm',3,1,0.5,1,1,1), ('残局数据二 rescue','lesson','mtm',3,1,0.5,1,1,1)`)
    // 模拟 v0.14.58~60 无事务版崩溃：memories_new（迁移用的完整新表）建好并拷完全部数据，memories 被清空。
    seed.exec(`CREATE TABLE memories_new (
      id INTEGER PRIMARY KEY, text TEXT NOT NULL, kind TEXT NOT NULL, tier TEXT NOT NULL,
      scope_type TEXT NOT NULL DEFAULT 'user', scope_key TEXT NOT NULL DEFAULT '',
      source_session TEXT, source_event_seq INTEGER, anchor_file TEXT, anchor_topic TEXT,
      noise INTEGER NOT NULL DEFAULT 0, noise_checked_at INTEGER, merged_from TEXT, merged_into INTEGER,
      source_snippet TEXT, stability REAL NOT NULL, difficulty REAL DEFAULT NULL,
      last_review_at INTEGER NOT NULL, reinforcement_count INTEGER DEFAULT 1, lapse_count INTEGER DEFAULT 0,
      value_score REAL NOT NULL, valid_from INTEGER NOT NULL, valid_to INTEGER,
      state TEXT NOT NULL DEFAULT 'active', hit_sessions TEXT NOT NULL DEFAULT '',
      origin TEXT NOT NULL DEFAULT 'auto', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`)
    seed.exec(`INSERT INTO memories_new (id, text, kind, tier, stability, last_review_at, value_score, valid_from, created_at, updated_at, state, noise)
               SELECT id, text, kind, tier, stability, last_review_at, value_score, valid_from, created_at, updated_at, state, noise FROM memories`)
    seed.exec('DELETE FROM memories')
    seed.close()

    const s = openStore(path)
    const rows = s.db.prepare('SELECT id, text FROM memories ORDER BY id').all()
    assert.equal(rows.length, 2, '#186-1: 残局数据被恢复（未被 DROP 丢弃）')
    assert.ok(rows.every((r) => String(r.text).includes('rescue')), '#186-1: 恢复的是 memories_new 中的数据')
    const leftover = s.db.prepare("SELECT name FROM sqlite_master WHERE name='memories_new'").get()
    assert.equal(leftover, undefined, '#186-1: 恢复后无 memories_new 残留')
    const fts = s.db.prepare('SELECT COUNT(*) AS n FROM memories_fts').get()
    assert.equal(Number(fts.n), 2, '#186-1: 恢复后 FTS 重建完整')
    const cols = s.db.prepare("SELECT \"notnull\" AS nn FROM pragma_table_info('memories') WHERE name='difficulty'").get()
    assert.equal(Number(cols.nn), 0, '#186-1: 恢复后仍完成 difficulty 可空迁移')
    s.close()
    console.log('#186-1 memories_new rescue: PASS')
  } finally { cleanupDb(path); cleanupBackups(path) }
}
