/** #182：旧 schema（difficulty REAL NOT NULL DEFAULT 5）升级后必须可写 NULL + FTS 完好。 */
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { openStore } from '../dist/index.mjs'
const path = '/tmp/dsh-mem-legacy-' + Date.now() + '.db'
const cleanup = () => { for (const f of [path, path + '-wal', path + '-shm']) { try { rmSync(f, { force: true }) } catch {} } }
try {
  // 构造旧 schema（difficulty NOT NULL DEFAULT 5）
  const old = new DatabaseSync(path)
  old.exec(`CREATE TABLE memories (
    id INTEGER PRIMARY KEY, text TEXT NOT NULL, kind TEXT NOT NULL, tier TEXT NOT NULL,
    scope_type TEXT NOT NULL DEFAULT 'user', scope_key TEXT NOT NULL DEFAULT '',
    source_session TEXT, source_event_seq INTEGER, anchor_file TEXT, anchor_topic TEXT,
    noise INTEGER NOT NULL DEFAULT 0, merged_from TEXT, merged_into INTEGER, source_snippet TEXT,
    stability REAL NOT NULL, difficulty REAL NOT NULL DEFAULT 5,
    last_review_at INTEGER NOT NULL, reinforcement_count INTEGER DEFAULT 1, lapse_count INTEGER DEFAULT 0,
    value_score REAL NOT NULL, valid_from INTEGER NOT NULL, valid_to INTEGER,
    state TEXT NOT NULL DEFAULT 'active', hit_sessions TEXT NOT NULL DEFAULT '',
    origin TEXT NOT NULL DEFAULT 'auto', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`)
  old.exec(`INSERT INTO memories (text,kind,tier,stability,last_review_at,value_score,valid_from,created_at,updated_at)
            VALUES ('旧库记忆内容测试 old','semantic','mtm',3,1,0.5,1,1,1)`)
  old.exec('CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(text, content=memories)')
  old.close()

  // 升级：openStore 应重建表并允许 NULL
  const s = openStore(path)
  const cols = s.db.prepare("SELECT name, \"notnull\" AS nn FROM pragma_table_info('memories') WHERE name='difficulty'").get()
  assert.equal(Number(cols.nn), 0, '#182: difficulty 列已改为可空')
  const oldRow = s.db.prepare('SELECT id, difficulty FROM memories LIMIT 1').get()
  assert.equal(oldRow.difficulty, null, '#182: 旧 5 迁移为 NULL')
  const id = s.add({ text: '#182 升级后可写 NULL 的新记忆', kind: 'semantic' })
  assert.equal(s.get(id).difficulty, null, '#182: 升级后 new add 写入 NULL（无 NOT NULL 约束）')
  const fts = s.db.prepare("SELECT COUNT(*) AS n FROM memories_fts").get()
  assert.ok(fts.n >= 2, '#182: FTS 重建后索引完整')
  // FTS 检索（中文经 ftsIndexText 预分词，用 getStats/service 已验证；此处用英文 token 验证索引可查）
  const ftsHit = s.db.prepare("SELECT rowid FROM memories_fts WHERE memories_fts MATCH 'old' LIMIT 1").get()
  assert.ok(ftsHit && ftsHit.rowid === 1, '#184-3: FTS MATCH 命中旧行（非恒真断言）')
  const idx = s.db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='memories'").all()
  assert.ok(idx.some((i) => i.name === 'idx_memories_state'), '#184-1: 重建后索引已补建')
  const leftover = s.db.prepare("SELECT name FROM sqlite_master WHERE name='memories_new'").get()
  assert.equal(leftover, undefined, '#183: 无 memories_new 残留')
  s.close()
  console.log('#182 legacy-schema-migration: PASS')
} finally { cleanup() }
