/**
 * Memory store backed by node:sqlite (T5 + T6).
 * - $DSH_HOME/memory/memory.db, created 0600, owner-only
 * - memories table + FTS5 virtual table + reviews log
 * - bi-temporal (valid_from / valid_to), lifecycle states, soft delete
 * Design source: DSH-04 §5.2 / §6.3, zenTao story #7.
 */
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { chmodSync, mkdirSync, existsSync, copyFileSync, readdirSync } from 'node:fs'
import { diag } from './diag.ts'
import { basename, dirname, join } from 'node:path'
import { homedir } from 'node:os'

export type MemoryKind = 'episodic' | 'semantic' | 'procedural' | 'preference' | 'lesson' | 'summary'
export type MemoryTier = 'stm' | 'mtm' | 'ltm'
export type ScopeType = 'user' | 'project' | 'cwd' | 'repo'
export type MemoryState = 'active' | 'archived' | 'tombstone'
/** origin (T26/story #17): auto-extracted vs user-created vs user-edited. */
export type MemoryOrigin = 'auto' | 'manual' | 'human_edited'

/** T33: diagnostic table row (id + summary, avoids N+1 get() calls). */
export interface DiagItem {
  id: number
  text: string
  kind: string
  updatedAt: number
}

export interface MemoryRow {
  id: number
  text: string
  kind: MemoryKind
  tier: MemoryTier
  scope_type: ScopeType
  scope_key: string
  source_session: string | null
  source_event_seq: number | null
  anchor_file: string | null
  anchor_topic: string | null
  noise: number
  /** #144：层2 噪声判定时间（NULL=未判定）。 */
  noise_checked_at?: number | null
  merged_from: string | null
  merged_into: number | null
  source_snippet: string | null
  stability: number
  difficulty: number | null // T91：NULL=未评估
  last_review_at: number
  reinforcement_count: number
  lapse_count: number
  value_score: number
  valid_from: number
  valid_to: number | null
  state: MemoryState
  hit_sessions: string
  origin: MemoryOrigin
  created_at: number
  updated_at: number
}

export interface NewMemory {
  text: string
  kind?: MemoryKind
  tier?: MemoryTier
  scope_type?: ScopeType
  scope_key?: string
  source_session?: string | null
  source_event_seq?: number | null
  /** T41 (story #40): navigation anchors. */
  anchor_file?: string | null
  anchor_topic?: string | null
  stability?: number
  difficulty?: number | null
  value_score?: number
  origin?: MemoryOrigin
}

export interface RuleProposalRow {
  id: number
  target_file: string
  project_root: string
  anchor_section: string
  op: string
  diff: string
  reason: string
  evidence: string
  evidence_count: number
  session_count: number
  status: string
  rule_hash: string
  rule_line: string
  source: string
  batch_id: string
  created_at: number
  decided_at: number | null
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS memories (
  id INTEGER PRIMARY KEY,
  text TEXT NOT NULL,
  kind TEXT NOT NULL,
  tier TEXT NOT NULL,
  scope_type TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  source_session TEXT,
  source_event_seq INTEGER,
  anchor_file TEXT,
  anchor_topic TEXT,
  noise INTEGER NOT NULL DEFAULT 0,
  noise_checked_at INTEGER, -- #144：层2 噪声判定覆盖游标（NULL=未判定）
  merged_from TEXT,
  merged_into INTEGER,
  source_snippet TEXT,
  stability REAL NOT NULL,
  difficulty REAL DEFAULT NULL, -- T91（§2.14.2）：NULL=未评估（不伪造）
  last_review_at INTEGER NOT NULL,
  reinforcement_count INTEGER DEFAULT 1,
  lapse_count INTEGER DEFAULT 0,
  value_score REAL NOT NULL,
  valid_from INTEGER NOT NULL,
  valid_to INTEGER,
  state TEXT NOT NULL DEFAULT 'active',
  hit_sessions TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT 'auto',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(text, content=memories);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY,
  memory_id INTEGER NOT NULL,
  at INTEGER NOT NULL,
  grade INTEGER,
  used_in_answer INTEGER DEFAULT 0,
  score_snapshot TEXT
);
-- #121: imported sessions as a table (capture must not rewrite a JSON array every turn).
CREATE TABLE IF NOT EXISTS imported_sessions (
  session_id TEXT PRIMARY KEY,
  at INTEGER NOT NULL
);
-- R7 (DSH-19): import bookkeeping meta (imported_sessions / dismissed / last_import_at / batch / progress).
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  at INTEGER NOT NULL
);
-- T89（DSH-18 §2.14）: LLM 归纳的画像项缓存
CREATE TABLE IF NOT EXISTS profile_items_cache (
  kind TEXT NOT NULL,
  scope_key TEXT NOT NULL DEFAULT '',
  digest TEXT NOT NULL,
  items_json TEXT NOT NULL,
  at INTEGER NOT NULL,
  rev TEXT,
  PRIMARY KEY (kind, scope_key)
);
-- T90：忽略粒度迁移为 (scope_type, scope_key, group_key, topic)
CREATE TABLE IF NOT EXISTS profile_ignored_v2 (
  scope_type TEXT NOT NULL DEFAULT 'user',
  scope_key TEXT NOT NULL DEFAULT '',
  group_key TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  PRIMARY KEY (scope_type, scope_key, group_key, topic)
);
-- T72（DSH-18 §2.4）: 画像描述段 LLM 结果缓存（source_digest 未变则复用）。
CREATE TABLE IF NOT EXISTS profile_desc_cache (
  kind TEXT NOT NULL,
  scope_key TEXT NOT NULL DEFAULT '',
  digest TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL,
  rev TEXT,
  PRIMARY KEY (kind, scope_key)
);
-- T103（DSH-18 §2.16）：会话级上下文（每会话 1 行；覆盖写；不进 memories/画像 digest）
CREATE TABLE IF NOT EXISTS session_context (
  session_id TEXT PRIMARY KEY,
  focus TEXT NOT NULL DEFAULT '',
  progress TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
-- T97~T99（story#39 R5.2）：规则提议 + 不再提议 denylist
CREATE TABLE IF NOT EXISTS rule_proposals (
  id             INTEGER PRIMARY KEY,
  target_file    TEXT NOT NULL,
  project_root   TEXT NOT NULL DEFAULT '',
  anchor_section TEXT NOT NULL DEFAULT 'AGENTS.md › dsh-memory 标记段',
  op             TEXT NOT NULL,
  diff           TEXT NOT NULL,
  reason         TEXT NOT NULL,
  evidence       TEXT NOT NULL,
  evidence_count INTEGER NOT NULL,
  session_count  INTEGER NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending',
  rule_hash      TEXT NOT NULL,
  rule_line      TEXT NOT NULL DEFAULT '',
  source         TEXT NOT NULL DEFAULT 'template',
  batch_id       TEXT NOT NULL DEFAULT '',
  created_at     INTEGER NOT NULL,
  decided_at     INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_rule_proposal_hash ON rule_proposals(rule_hash) WHERE status != 'rejected';
CREATE INDEX IF NOT EXISTS idx_rule_proposal_status ON rule_proposals(status);
CREATE TABLE IF NOT EXISTS rule_denylist (
  rule_hash   TEXT PRIMARY KEY,
  target_file TEXT NOT NULL,
  reason      TEXT NOT NULL DEFAULT '',
  at          INTEGER NOT NULL
);
-- Injection log for hit-rate / precision / staleness metrics (DSH-04 §2.3).
CREATE TABLE IF NOT EXISTS injections (
  id INTEGER PRIMARY KEY,
  memory_id INTEGER NOT NULL,
  session_id TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  query_sim REAL DEFAULT 0,
  retrievability REAL DEFAULT 0,
  used INTEGER DEFAULT 0
);
-- T26: write-operation audit + version history (story #17).
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  memory_id INTEGER NOT NULL,
  op TEXT NOT NULL,
  origin TEXT NOT NULL DEFAULT 'manual',
  before TEXT,
  after TEXT,
  batch_id TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_memory ON audit_log(memory_id);
CREATE INDEX IF NOT EXISTS idx_injections_memory ON injections(memory_id);
CREATE INDEX IF NOT EXISTS idx_memories_state ON memories(state);
CREATE INDEX IF NOT EXISTS idx_memories_scope ON memories(scope_type, scope_key);
-- #220：画像数据版本号（触发器维护；缓存命中时据此跳过全量扫描/正则聚合）
CREATE TABLE IF NOT EXISTS data_rev (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  profile_rev INTEGER NOT NULL DEFAULT 0,
  memories_rev INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO data_rev (id, profile_rev, memories_rev) VALUES (1, 0, 0);
CREATE TRIGGER IF NOT EXISTS trg_dr_mem_ai AFTER INSERT ON memories BEGIN UPDATE data_rev SET profile_rev = profile_rev + 1, memories_rev = memories_rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_dr_mem_au AFTER UPDATE ON memories BEGIN UPDATE data_rev SET profile_rev = profile_rev + 1, memories_rev = memories_rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_dr_mem_ad AFTER DELETE ON memories BEGIN UPDATE data_rev SET profile_rev = profile_rev + 1, memories_rev = memories_rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_dr_ign_ai AFTER INSERT ON profile_ignored_v2 BEGIN UPDATE data_rev SET profile_rev = profile_rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_dr_ign_ad AFTER DELETE ON profile_ignored_v2 BEGIN UPDATE data_rev SET profile_rev = profile_rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_dr_meta_ai AFTER INSERT ON meta WHEN NEW.key LIKE 'profile_override:%' OR NEW.key LIKE 'profile_ignored_memory:%' BEGIN UPDATE data_rev SET profile_rev = profile_rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_dr_meta_au AFTER UPDATE ON meta WHEN NEW.key LIKE 'profile_override:%' OR OLD.key LIKE 'profile_override:%' OR NEW.key LIKE 'profile_ignored_memory:%' OR OLD.key LIKE 'profile_ignored_memory:%' BEGIN UPDATE data_rev SET profile_rev = profile_rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_dr_meta_ad AFTER DELETE ON meta WHEN OLD.key LIKE 'profile_override:%' OR OLD.key LIKE 'profile_ignored_memory:%' BEGIN UPDATE data_rev SET profile_rev = profile_rev + 1 WHERE id = 1; END;
`

/** Resolve the database path: $DSH_HOME/memory/memory.db, default ~/.dsh. */
export function defaultDbPath(): string {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'memory', 'memory.db')
}

/**
 * Open (or create) the memory database with owner-only permissions.
 * Fail-open: callers may catch and continue without memory.
 */

/** #186-2：迁移备份去重——同目录已有该迁移的备份时复用，避免持久失败每次启动复制整库。 */
function hasMigrationBackup(dbPath: string, marker: 'pre-a-difficulty' | 'pre-batchB'): boolean {
  try {
    const dir = dirname(dbPath)
    const base = basename(dbPath)
    return readdirSync(dir).some((f) => f.startsWith(`${base}.${marker}-`))
  } catch { return false }
}

export function openStore(path: string = defaultDbPath()): MemoryStore {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  // Restrict file permissions even if the file already existed with wider perms.
  if (existsSync(path)) chmodSync(path, 0o600)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA busy_timeout = 5000;')
  db.exec(SCHEMA)
  // #220：老库补 rev 列（缓存版本号）；无 rev 的旧缓存视为 miss 一次后写入
  try {
    const picCols = db.prepare('PRAGMA table_info(profile_items_cache)').all() as { name: string }[]
    if (!picCols.some((c) => c.name === 'rev')) db.exec('ALTER TABLE profile_items_cache ADD COLUMN rev TEXT')
    const pdcCols = db.prepare('PRAGMA table_info(profile_desc_cache)').all() as { name: string }[]
    if (!pdcCols.some((c) => c.name === 'rev')) db.exec('ALTER TABLE profile_desc_cache ADD COLUMN rev TEXT')
  } catch { /* best-effort */ }
  // Migration: older DBs lack hit_sessions (T7 cross-session promotion).
  const cols = db.prepare('PRAGMA table_info(memories)').all() as { name: string }[]
  if (!cols.some((c) => c.name === 'hit_sessions')) {
    db.exec("ALTER TABLE memories ADD COLUMN hit_sessions TEXT NOT NULL DEFAULT ''")
  }
  if (!cols.some((c) => c.name === 'origin')) {
    db.exec("ALTER TABLE memories ADD COLUMN origin TEXT NOT NULL DEFAULT 'auto'")
  }
  // BUG #39: reviews need the session id for the human-readable hit timeline.
  const rcols = db.prepare('PRAGMA table_info(reviews)').all() as { name: string }[]
  if (!rcols.some((c) => c.name === 'session_id')) {
    db.exec('ALTER TABLE reviews ADD COLUMN session_id TEXT')
  }
  // T41 (story #40): navigation anchors (file / topic) — Agent-built structure.
  if (!cols.some((c) => c.name === 'anchor_file')) {
    db.exec("ALTER TABLE memories ADD COLUMN anchor_file TEXT")
    db.exec("ALTER TABLE memories ADD COLUMN anchor_topic TEXT")
  }
  if (!cols.some((c) => c.name === 'noise_checked_at')) {
    db.exec('ALTER TABLE memories ADD COLUMN noise_checked_at INTEGER')
  }
  // #145：历史 manual 写入的 NULL 来源补标记（auto 且 NULL 的保持「来源未知」不伪造 session）
  try { db.exec("UPDATE memories SET source_session = 'manual' WHERE source_session IS NULL AND origin IN ('manual', 'human_edited')") } catch { /* best-effort */ }
  if (!cols.some((c) => c.name === 'noise')) {
    db.exec("ALTER TABLE memories ADD COLUMN noise INTEGER NOT NULL DEFAULT 0")
  }
  // T47 (SPEC §4.3): noise samples queue for layer-1 rule tuning.
  db.exec('CREATE TABLE IF NOT EXISTS noise_samples (id INTEGER PRIMARY KEY, text TEXT NOT NULL, at INTEGER NOT NULL)')
  // T48 (SPEC §2.5): ignored profile slots.
  db.exec('CREATE TABLE IF NOT EXISTS profile_ignored (slot_key TEXT PRIMARY KEY, at INTEGER NOT NULL)')
  // T58 (SPEC §6.5.2): consolidation schedule config.
  db.exec(`CREATE TABLE IF NOT EXISTS consolidation_config (
    key TEXT PRIMARY KEY, value TEXT NOT NULL,
    at INTEGER NOT NULL)`)
  // T53 (SPEC §5.1): merge provenance columns.
  if (!cols.some((c) => c.name === 'merged_from')) {
    db.exec("ALTER TABLE memories ADD COLUMN merged_from TEXT")
  }
  if (!cols.some((c) => c.name === 'merged_into')) {
    db.exec("ALTER TABLE memories ADD COLUMN merged_into INTEGER")
  }
  if (!cols.some((c) => c.name === 'source_snippet')) {
    db.exec("ALTER TABLE memories ADD COLUMN source_snippet TEXT")
  }
  // #182/#183：旧库 memories.difficulty 为 NOT NULL DEFAULT 5（T91 前 schema）→ 重建表为可空
  // #183：事务包裹 + 残留清理 + 备份 + 索引重建；失败保留旧 schema（不假装成功）
  try {
    // #186-1：旧热修（v0.14.58~60，无事务）崩溃残局可能是「memories 空 + memories_new 持全部数据」。
    // 此时不能直接 DROP 掉唯一数据：先恢复；只有 memories 非空或 memories_new 为空才清理残留。
    const residualExists = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'memories_new'").get()
    if (residualExists) {
      let memoryRows = 0
      let residualRows = 0
      try { memoryRows = (db.prepare('SELECT COUNT(*) AS n FROM memories').get() as { n: number }).n } catch { /* memories 可能缺失 */ }
      try { residualRows = (db.prepare('SELECT COUNT(*) AS n FROM memories_new').get() as { n: number }).n } catch { /* 结构异常 */ }
      if (memoryRows === 0 && residualRows > 0) {
        try {
          db.exec('DROP TABLE memories')
          db.exec('ALTER TABLE memories_new RENAME TO memories')
          diag('migrate/a-rescue-memories-new', { rescued: residualRows })
        } catch (err) {
          // 恢复失败时保留 memories_new（不删唯一数据），留给人工/下轮处理
          diag('migrate/a-rescue-failed', { message: err instanceof Error ? err.message : String(err) })
        }
      } else {
        db.exec('DROP TABLE IF EXISTS memories_new')
      }
    }
    const diffCol = (db.prepare('PRAGMA table_info(memories)').all() as { name: string; notnull: number; dflt_value: string | null }[])
      .find((c) => c.name === 'difficulty')
    if (diffCol && Number(diffCol.notnull) === 1) {
      let backedUp = false
      let backupReused = false
      try {
        const dbPath = db.location?.() ?? undefined
        if (dbPath && dbPath !== ':memory:') {
          if (hasMigrationBackup(dbPath, 'pre-a-difficulty')) backupReused = true
          else { copyFileSync(dbPath, `${dbPath}.pre-a-difficulty-${Date.now()}`); backedUp = true }
        }
      } catch { /* best-effort */ }
      db.exec('BEGIN IMMEDIATE')
      try {
        db.exec(`CREATE TABLE memories_new (
          id INTEGER PRIMARY KEY,
          text TEXT NOT NULL, kind TEXT NOT NULL, tier TEXT NOT NULL,
          scope_type TEXT NOT NULL DEFAULT 'user', scope_key TEXT NOT NULL DEFAULT '',
          source_session TEXT, source_event_seq INTEGER,
          anchor_file TEXT, anchor_topic TEXT, noise INTEGER NOT NULL DEFAULT 0,
          noise_checked_at INTEGER, merged_from TEXT, merged_into INTEGER, source_snippet TEXT,
          stability REAL NOT NULL, difficulty REAL DEFAULT NULL,
          last_review_at INTEGER NOT NULL, reinforcement_count INTEGER DEFAULT 1, lapse_count INTEGER DEFAULT 0,
          value_score REAL NOT NULL, valid_from INTEGER NOT NULL, valid_to INTEGER,
          state TEXT NOT NULL DEFAULT 'active', hit_sessions TEXT NOT NULL DEFAULT '',
          origin TEXT NOT NULL DEFAULT 'auto', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
        )`)
        db.exec('INSERT INTO memories_new SELECT id, text, kind, tier, scope_type, scope_key, source_session, source_event_seq, anchor_file, anchor_topic, noise, noise_checked_at, merged_from, merged_into, source_snippet, stability, difficulty, last_review_at, reinforcement_count, lapse_count, value_score, valid_from, valid_to, state, hit_sessions, origin, created_at, updated_at FROM memories')
        db.exec('DROP TABLE memories')
        db.exec('ALTER TABLE memories_new RENAME TO memories')
        db.exec('CREATE INDEX IF NOT EXISTS idx_memories_state ON memories(state)')
        db.exec('CREATE INDEX IF NOT EXISTS idx_memories_scope ON memories(scope_type, scope_key)')
        db.exec('COMMIT')
        diag('migrate/a-difficulty-nullable', { rebuilt: true, backedUp, backupReused })
      } catch (err) {
        try { db.exec('ROLLBACK') } catch { /* already rolled back */ }
        diag('migrate/a-difficulty-nullable-failed', { message: err instanceof Error ? err.message : String(err) })
      }
    } else if (diffCol) {
      db.exec('CREATE INDEX IF NOT EXISTS idx_memories_state ON memories(state)')
      db.exec('CREATE INDEX IF NOT EXISTS idx_memories_scope ON memories(scope_type, scope_key)')
    }
  } catch (err) {
    diag('migrate/a-difficulty-nullable-error', { message: err instanceof Error ? err.message : String(err) })
  }
  // BUG #9 follow-up: rebuild the FTS index so existing memories get the
  // CJK-presegmented index text (older rows were indexed as whole sentences
  // and were unmatchable by Chinese queries).
  const rows = db.prepare('SELECT id, text FROM memories').all() as { id: number; text: string }[]
  // #184-2：先删除再重建虚拟表（避免建表重建后 FTS 影子表与主表失配导致 malformed）
  db.exec('DROP TABLE IF EXISTS memories_fts')
  db.exec('CREATE VIRTUAL TABLE memories_fts USING fts5(text, content=memories)')
  for (const r of rows) {
    db.prepare('INSERT INTO memories_fts(rowid, text) VALUES (?, ?)').run(r.id, ftsIndexText(r.text))
  }
  // T91：difficulty 恒 5 → NULL（一次性；#170 加 meta 守卫，避免反复重置使用信号学到的合法值）
  try {
    const m = db.prepare("SELECT value FROM meta WHERE key = 'migrated_a_difficulty'").get() as { value: string } | undefined
    if (!m) {
      const touched = db.prepare('UPDATE memories SET difficulty = NULL WHERE difficulty = 5').run()
      diag('migrate/a-difficulty', { nulled: Number(touched.changes ?? 0) })
      db.prepare("INSERT INTO meta (key, value, at) VALUES ('migrated_a_difficulty', 'true', ?) ON CONFLICT(key) DO UPDATE SET value='true'").run(Date.now())
    }
  } catch { /* fail-open */ }
  // T90：profile_ignored(slot_key) → profile_ignored_v2(scope,group,topic)
  try {
    const old = db.prepare('SELECT slot_key, at FROM profile_ignored').all() as { slot_key: string; at: number }[]
    if (old.length) {
      const ins = db.prepare('INSERT OR IGNORE INTO profile_ignored_v2 (scope_type, scope_key, group_key, topic, at) VALUES (?,?,?,?,?)')
      for (const r of old) ins.run('user', '', r.slot_key, '', r.at)
      db.exec('DELETE FROM profile_ignored')
    }
  } catch { /* fail-open */ }
  // v0.15.1（#196）：清理历史空 group/topic 脏记录（旧 profileIgnoreSlot('')/对象形状误写）
  try {
    const cleaned = db.prepare("DELETE FROM profile_ignored_v2 WHERE group_key = ''").run()
    if (Number(cleaned.changes ?? 0) > 0) diag('migrate/ignored-empty-cleaned', { n: Number(cleaned.changes) })
  } catch { /* fail-open */ }
  // T99（story#39）：audit_log 增 batch_id（规则采纳/回滚批次），存量库 ALTER 追加
  try {
    const cols = db.prepare("PRAGMA table_info(audit_log)").all() as { name: string }[]
    if (!cols.some((c) => c.name === 'batch_id')) db.exec('ALTER TABLE audit_log ADD COLUMN batch_id TEXT')
  } catch { /* fail-open */ }
  // #125：v0.14.30 及以前 imported_sessions 存 meta JSON 数组 → 迁移到独立表（一次性）
  try {
    const legacy = db.prepare("SELECT value FROM meta WHERE key = 'imported_sessions'").get() as { value: string } | undefined
    if (legacy) {
      const arr = JSON.parse(legacy.value)
      if (Array.isArray(arr)) {
        const ins = db.prepare('INSERT OR IGNORE INTO imported_sessions (session_id, at) VALUES (?, ?)')
        const now = Date.now()
        for (const id of arr) if (typeof id === 'string' && id) ins.run(id, now)
      }
      db.prepare("DELETE FROM meta WHERE key = 'imported_sessions'").run()
    }
  } catch { /* fail-open: legacy meta malformed */ }
  // T92：noise=1 中非指令残句 → archived（§2.14.4⑦；先 dryRun 打印清单供审计，再执行；幂等）
  // #185：真正一次性——已迁移（meta 标记）则不再 dryRun/备份/写 diag，
  //       否则每次启动都会 copy 整个 DB 文件并追加日志（磁盘与启动 IO 无限增长）。
  {
    const store = new MemoryStore(db)
    try {
      if (store.getMeta('migrated_b_noise') !== true) {
        const dry = store.migrateNoiseToArchive({ dryRun: true })
        if (dry.residual.length + dry.archivedQuestion.length + dry.archivedOther.length) {
          // #170：迁移前备份 DB 文件（best-effort，仅真正执行迁移时一次）
          // #186-2：若已有该迁移备份则复用，避免持久失败时每次启动复制整库
          try {
            const path = store.dbLocation()
            if (path && !hasMigrationBackup(path, 'pre-batchB')) copyFileSync(path, `${path}.pre-batchB-${Date.now()}`)
          } catch { /* best-effort */ }
          diag('migrate/b-noise-dryrun', { residual: dry.residual.length, question: dry.archivedQuestion.length, other: dry.archivedOther.length, sampleIds: store.noiseSampleIds(dry.residual.concat(dry.archivedQuestion, dry.archivedOther)) })
          const applied = store.migrateNoiseToArchive({})
          if (applied.applied) diag('migrate/b-noise', { archived: applied.archivedQuestion.length + applied.archivedOther.length, noiseKept: applied.residual.length })
        } else {
          store.migrateNoiseToArchive({}) // 无 noise 行：只落一次性标记，避免下次再 dryRun
        }
      }
      return store
    } catch { /* fail-open：迁移失败不阻塞启动 */ }
  }
  return new MemoryStore(db)
}

export class MemoryStore {
  constructor(readonly db: DatabaseSync) {}

  /** Insert a memory and index it for full-text search. Returns the new id. */
  add(m: NewMemory, now = Date.now()): number {
    const info = this.db.prepare(`
      INSERT INTO memories
        (text, kind, tier, scope_type, scope_key, source_session, source_event_seq,
         anchor_file, anchor_topic, noise,
         stability, difficulty, last_review_at, reinforcement_count, lapse_count,
         value_score, valid_from, valid_to, state, origin, created_at, updated_at,
         source_snippet)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1, 0, ?, ?, NULL, 'active', ?, ?, ?, ?)
    `).run(
      m.text,                                   // 1 text
      m.kind ?? 'semantic',                     // 2 kind
      m.tier ?? ((m.kind ?? 'semantic') === 'preference' ? 'ltm' : 'mtm'),  // 3 tier
      m.scope_type ?? 'user',                   // 4 scope_type
      m.scope_key ?? '',                        // 5 scope_key
      m.source_session ?? null,                 // 6 source_session
      m.source_event_seq ?? null,               // 7 source_event_seq
      m.anchor_file ?? null,                    // 8 anchor_file
      m.anchor_topic ?? null,                   // 9 anchor_topic
      // 10 noise: SQL literal 0 (layer-1 gate blocks before write — 约束①)
      m.stability ?? 3,                         // 11 stability
      m.difficulty ?? null,                     // 12 difficulty（T91：默认 NULL=未评估）
      now,                                      // 13 last_review_at
      // 14 reinforcement_count: SQL literal 1
      // 15 lapse_count: SQL literal 0
      m.value_score ?? 0.5,                     // 16 value_score
      now,                                      // 17 valid_from
      // 18 valid_to: SQL literal NULL
      // 19 state: SQL literal 'active'
      m.origin ?? 'auto',                       // 20 origin
      now,                                      // 21 created_at
      now,                                      // 22 updated_at
      (m as { source_snippet?: string }).source_snippet ?? m.text.slice(0, 500),  // 23 source_snippet
    )
    const id = Number(info.lastInsertRowid)
    this.db.prepare('INSERT INTO memories_fts(rowid, text) VALUES (?, ?)').run(id, ftsIndexText(m.text))
    return id
  }

  /** #126：单事务批量插入（导入写入吞吐），返回 id 列表。 */
  addMany(items: NewMemory[], now = Date.now()): number[] {
    const insert = this.db.prepare(`
      INSERT INTO memories
        (text, kind, tier, scope_type, scope_key, source_session, source_event_seq,
         anchor_file, anchor_topic, noise,
         stability, difficulty, last_review_at, reinforcement_count, lapse_count,
         value_score, valid_from, valid_to, state, origin, created_at, updated_at,
         source_snippet)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1, 0, ?, ?, NULL, 'active', ?, ?, ?, ?)
    `)
    const fts = this.db.prepare('INSERT INTO memories_fts(rowid, text) VALUES (?, ?)')
    const ids: number[] = []
    this.db.exec('BEGIN')
    try {
      for (const m of items) {
        const info = insert.run(
          m.text, m.kind ?? 'semantic',
          m.tier ?? ((m.kind ?? 'semantic') === 'preference' ? 'ltm' : 'mtm'),
          m.scope_type ?? 'user', m.scope_key ?? '', m.source_session ?? null, m.source_event_seq ?? null,
          m.anchor_file ?? null, m.anchor_topic ?? null,
          m.stability ?? 3, m.difficulty ?? null, now, m.value_score ?? 0.5,
          now, m.origin ?? 'auto', now, now,
          (m as { source_snippet?: string }).source_snippet ?? m.text.slice(0, 500),
        )
        const id = Number(info.lastInsertRowid)
        fts.run(id, ftsIndexText(m.text))
        ids.push(id)
      }
      this.db.exec('COMMIT')
    } catch (err) { this.db.exec('ROLLBACK'); throw err }
    return ids
  }

  get(id: number): MemoryRow | undefined {
    return this.db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as MemoryRow | undefined
  }

  /** Soft delete: mark tombstone and close bi-temporal validity. */
  forget(id: number, now = Date.now()): boolean {
    const info = this.db.prepare(
      "UPDATE memories SET state = 'tombstone', valid_to = ?, updated_at = ? WHERE id = ? AND state != 'tombstone'"
    ).run(now, now, id)
    return info.changes > 0
  }

  /** Restore an archived or tombstoned memory (bug #37: both are recoverable). */
  restore(id: number, now = Date.now()): boolean {
    const info = this.db.prepare(
      "UPDATE memories SET state = 'active', valid_to = NULL, updated_at = ? WHERE id = ? AND state IN ('tombstone', 'archived')"
    ).run(now, id)
    return info.changes > 0
  }

  /**
   * T92（§2.14.4⑦）：一次性迁移——noise=1 中非指令残句 → archived+valid_to；残句保留 noise。
   * dryRun 返回分类清单（供日志审计），不写库。幂等（meta migrated_b_noise）。
   */
  migrateNoiseToArchive(options: { dryRun?: boolean } = {}): { residual: number[]; archivedQuestion: number[]; archivedOther: number[]; applied: boolean } {
    const done = this.getMeta('migrated_b_noise') === true
    const rows = (this.db.prepare('SELECT * FROM memories WHERE noise = 1').all() as unknown as MemoryRow[])
    const residual: number[] = []
    const archivedQuestion: number[] = []
    const archivedOther: number[] = []
    const questionRe = /[?？]|(?:吗|呢)\s*$|是否|要不要|有没有|该不该|怎样/
    for (const r of rows) {
      const t = (r.text ?? '').trim()
      if ([...t].length < 8) { residual.push(r.id); continue } // a) 残句保留 noise
      if (questionRe.test(t)) { archivedQuestion.push(r.id); continue } // b) 疑问
      archivedOther.push(r.id) // c) 其余（取代/历史）
    }
    if (options.dryRun === true || done) return { residual, archivedQuestion, archivedOther, applied: false }
    const now = Date.now()
    // b) 疑问：归档 + valid_to=created_at（时间性失效，非取代关系，但仍可标「已归档」）
    const archiveQ = this.db.prepare("UPDATE memories SET noise = 0, state = 'archived', valid_to = COALESCE(valid_to, created_at), updated_at = ? WHERE id = ?")
    for (const id of archivedQuestion) archiveQ.run(now, id)
    // c) 其余：手动归档语义（valid_to 保持 NULL → 显示「已归档」，不谎称「已被取代」）
    const archiveO = this.db.prepare("UPDATE memories SET noise = 0, state = 'archived', valid_to = NULL, updated_at = ? WHERE id = ?")
    for (const id of archivedOther) archiveO.run(now, id)
    this.setMeta('migrated_b_noise', true)
    return { residual, archivedQuestion, archivedOther, applied: true }
  }

  /** #170：DB 文件路径（用于迁移前备份）。 */
  dbLocation(): string | undefined {
    try { return this.db.location() ?? undefined } catch { return undefined }
  }

  /** #170/#177：迁移清单只记 id（diag 不记记忆原文，AGENTS 规则 8）。 */
  noiseSampleIds(ids: number[]): number[] { return ids.slice(0, 50) }

  /** T91/#167：写入难度（null=未评估）。 */
  setDifficulty(id: number, difficulty: number | null, now = Date.now()): boolean {
    const info = this.db.prepare('UPDATE memories SET difficulty = ?, updated_at = ? WHERE id = ?').run(difficulty, now, id)
    return info.changes > 0
  }

  /** #144：标记一条记忆已做层2 噪声判定（NULL=未判定，多轮覆盖全库）。 */
  markNoiseChecked(id: number, now = Date.now()): void {
    this.db.prepare('UPDATE memories SET noise_checked_at = ? WHERE id = ?').run(now, id)
  }

  /** Record that a memory was hit in a session; returns the updated row. */
  recordHitSession(id: number, sessionId: string): void {
    const row = this.get(id)
    if (!row) return
    const sessions = new Set((row.hit_sessions ?? '').split(',').filter(Boolean))
    sessions.add(sessionId)
    this.db.prepare('UPDATE memories SET hit_sessions = ?, updated_at = ? WHERE id = ?')
      .run([...sessions].join(','), Date.now(), id)
  }

  /** Set the tier of a memory (used by promotion rules). */
  setTier(id: number, tier: MemoryTier, now = Date.now()): void {
    this.db.prepare('UPDATE memories SET tier = ?, updated_at = ? WHERE id = ?').run(tier, now, id)
  }

  /** Pin a memory to long-term tier. */
  pin(id: number, now = Date.now()): boolean {
    // T40 (story #33 强证据): user-confirmed pin resets the forgetting curve
    // (last_review_at = now = "just reviewed"), preference/ltm 豁免衰减不变。
    const info = this.db.prepare(
      "UPDATE memories SET tier = 'ltm', last_review_at = ?, updated_at = ? WHERE id = ? AND state = 'active'"
    ).run(now, now, id)
    return info.changes > 0
  }

  /** Correct a memory: close the old row and insert a replacement (bi-temporal). */
  correct(id: number, text: string, now = Date.now()): number | undefined {
    const old = this.get(id)
    if (!old || old.state === 'tombstone') return undefined
    this.db.prepare('UPDATE memories SET valid_to = ?, state = ?, updated_at = ? WHERE id = ?')
      .run(now, 'archived', now, id)
    return this.add({
      text,
      kind: old.kind,
      tier: old.tier,
      scope_type: old.scope_type,
      scope_key: old.scope_key,
      source_session: old.source_session,
      source_event_seq: old.source_event_seq,
      stability: old.stability,
      difficulty: old.difficulty,
      value_score: old.value_score,
    }, now)
  }

  /** Archive a memory (soft delete, recoverable). */
  archive(id: number, now = Date.now()): boolean {
    // T92/#171（§2.14.4⑤）：手动归档**不写 valid_to**（valid_to 仅表示"被取代/失效"）；
    // 传入 supersededBy 时表示被取代。
    const info = this.db.prepare(
      "UPDATE memories SET state = 'archived', updated_at = ? WHERE id = ? AND state = 'active'"
    ).run(now, id)
    return info.changes > 0
  }

  /** T92：被取代 → archived + valid_to（+ merged_into 由调用方设置）。 */
  supersede(id: number, supersededBy: number, now = Date.now()): boolean {
    const info = this.db.prepare(
      "UPDATE memories SET state = 'archived', valid_to = ?, updated_at = ? WHERE id = ? AND state = 'active'"
    ).run(now, now, id)
    if (info.changes > 0) this.setMergedInto(id, supersededBy, now)
    return info.changes > 0
  }

  /**
   * FTS5 keyword search over active memories.
   * The raw query is tokenized and each token is quoted as an FTS5 phrase, then
   * joined with OR. Passing the raw string to MATCH breaks on punctuation such
   * as the dots in a version number ("v0.0.5" -> syntax error near "."), which
   * silently yielded empty results. OR gives loose recall; the service layer
   * re-ranks by querySim so relevance is still respected.
   */
  searchByText(query: string, limit = 50): MemoryRow[] {
    const expr = buildFtsExpression(query)
    if (!expr) return []
    const rows = this.db.prepare(`
      SELECT m.* FROM memories_fts f
      JOIN memories m ON m.id = f.rowid
      WHERE memories_fts MATCH ? AND m.state = 'active' AND m.valid_to IS NULL AND m.noise = 0
      ORDER BY bm25(memories_fts) LIMIT ?
    `).all(expr, limit) as unknown as MemoryRow[]
    return rows
  }

  /**
   * BUG #12: find an existing active memory that is textually near-identical
   * (normalized exact / substring overlap). Used to merge instead of adding a
   * duplicate on cross-turn/cross-session writes.
   */
  findDuplicate(text: string): MemoryRow | undefined {
    const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase()
    const key = norm(text)
    if (!key) return undefined
    for (const row of this.activeMemories()) {
      const nk = norm(row.text)
      if (nk === key || nk.includes(key) || key.includes(nk)) return row
    }
    return undefined
  }

  /** Reinforce a near-duplicate instead of inserting a new memory (BUG #12 merge). */
  mergeDuplicate(id: number, now = Date.now()): void {
    this.db.prepare(
      'UPDATE memories SET reinforcement_count = reinforcement_count + 1, value_score = MIN(1, value_score + 0.05), updated_at = ? WHERE id = ?'
    ).run(now, id)
  }

  /** All active memories (used by decay sweep). */
  /** #220：仅计数（缓存命中空态用，避免拉全量行）。 */
  countActive(): number {
    try {
      const r = this.db.prepare("SELECT COUNT(*) n FROM memories WHERE state = 'active' AND valid_to IS NULL AND noise = 0").get() as { n?: number } | undefined
      return Number(r?.n ?? 0)
    } catch { return 0 }
  }

  activeMemories(): MemoryRow[] {
    // T47 (SPEC §4.4 约束②): noise memories never enter recall candidates.
    return this.db.prepare("SELECT * FROM memories WHERE state = 'active' AND valid_to IS NULL AND noise = 0").all() as unknown as MemoryRow[]
  }

  /** Append a review/hit log entry. */
  logReview(memoryId: number, at: number, grade: number | null, usedInAnswer: boolean, scoreSnapshot?: string, sessionId?: string): void {
    this.db.prepare(
      'INSERT INTO reviews (memory_id, at, grade, used_in_answer, score_snapshot, session_id) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(memoryId, at, grade, usedInAnswer ? 1 : 0, scoreSnapshot ?? null, sessionId ?? null)
  }

  // ---- Read-only queries for the visualization RPC (T17) ----

  /** Paginated memory summaries, optionally filtered by kind/tier/state and text search. */
  listMemories(filter: {
    kind?: string; tier?: string; state?: string; query?: string; page?: number; pageSize?: number; includeNoise?: boolean
  } = {}): { items: MemoryRow[]; total: number; page: number; pageSize: number } {
    // T92（§2.14.4⑤）：默认列表 = active+archived 且 noise=0（归档可见、噪声隐藏）；显式 state 筛选覆盖。
    // #187（story#30 verify）：noise=1 只在「噪声」筛选中可见——该筛选不得再按 state 收窄，
    // 否则已 tombstone 的噪声行（如被测试清理/用户删除的残句）在默认/已删除/噪声三口径全部不可达。
    const includeNoise = filter.includeNoise === true
    const where: string[] = []
    const args: (string | number)[] = []
    if (filter.state) {
      where.push('state = ?')
      args.push(filter.state)
      if (!includeNoise) where.push('noise = 0') // 已删除/归档等其他口径仍隐藏噪声；噪声行只在「噪声」口径出现
    } else if (includeNoise) {
      where.push('noise = 1')
    } else {
      where.push("state IN ('active','archived')", 'noise = 0')
    }
    if (filter.kind) { where.push('kind = ?'); args.push(filter.kind) }
    if (filter.tier) { where.push('tier = ?'); args.push(filter.tier) }
    if (filter.query) {
      // #181/v0.14.62-P3：与 searchByText 同源分词（CJK 逐字），否则多字中文 query 永远查不到。
      const expr = buildFtsExpression(filter.query)
      if (!expr) where.push('1 = 0')
      else { where.push('id IN (SELECT rowid FROM memories_fts WHERE memories_fts MATCH ?)'); args.push(expr) }
    }
    const clause = where.join(' AND ')
    const total = (this.db.prepare(`SELECT COUNT(*) AS n FROM memories WHERE ${clause}`).get(...args) as { n: number }).n
    // BUG #24: the UI calls listMemories with an empty payload (bug #7 lesson:
    // non-empty payloads hang on rc.1), so return a generous default window to
    // include archived/tombstone rows instead of only the newest 50.
    const pageSize = Math.min(500, Math.max(1, filter.pageSize ?? 500))
    const page = Math.max(1, filter.page ?? 1)
    const items = this.db.prepare(
      `SELECT * FROM memories WHERE ${clause} ORDER BY updated_at DESC LIMIT ? OFFSET ?`
    ).all(...args, pageSize, (page - 1) * pageSize) as unknown as MemoryRow[]
    return { items, total, page, pageSize }
  }

  /** Hit/review history for one memory. */
  reviewsOf(memoryId: number): { id: number; memory_id: number; at: number; grade: number | null; used_in_answer: number; score_snapshot: string | null; session_id: string | null }[] {
    return this.db.prepare('SELECT * FROM reviews WHERE memory_id = ? ORDER BY at ASC').all(memoryId) as never
  }

  /** Global hit statistics. */
  stats(): {
    total: number; active: number; archived: number; tombstone: number
    totalReviews: number; usedInAnswer: number; byTier: Record<string, number>
  } {
    const total = (this.db.prepare('SELECT COUNT(*) AS n FROM memories').get() as { n: number }).n
    const byState = this.db.prepare('SELECT state, COUNT(*) AS n FROM memories GROUP BY state').all() as { state: string; n: number }[]
    const byTierRows = this.db.prepare('SELECT tier, COUNT(*) AS n FROM memories GROUP BY tier').all() as { tier: string; n: number }[]
    const reviews = this.db.prepare('SELECT COUNT(*) AS n, SUM(used_in_answer) AS used FROM reviews').get() as { n: number; used: number | null }
    const byTier: Record<string, number> = {}
    for (const r of byTierRows) byTier[r.tier] = r.n
    return {
      total,
      active: byState.find(s => s.state === 'active')?.n ?? 0,
      archived: byState.find(s => s.state === 'archived')?.n ?? 0,
      tombstone: byState.find(s => s.state === 'tombstone')?.n ?? 0,
      totalReviews: reviews.n,
      usedInAnswer: reviews.used ?? 0,
      byTier,
    }
  }

  /** Log one injected memory (for hit-rate metrics). Returns the log id. */
  logInjection(memoryId: number, sessionId: string, querySim: number, r: number, at = Date.now()): number {
    const info = this.db.prepare(
      'INSERT INTO injections (memory_id, session_id, at, query_sim, retrievability, used) VALUES (?, ?, ?, ?, ?, 0)'
    ).run(memoryId, sessionId, at, querySim, r)
    return Number(info.lastInsertRowid)
  }

  /** Mark pending injections of a memory as used (same session). Returns count changed. */
  markInjectionUsed(memoryId: number, sessionId?: string): number {
    // BUG #13: with a session, mark only that session's pending injections;
    // WITHOUT a session, mark only the single most recent pending injection —
    // never all historical rows (that inflated hit-rate across sessions).
    if (sessionId) {
      return Number(this.db.prepare(
        'UPDATE injections SET used = 1 WHERE memory_id = ? AND session_id = ? AND used = 0'
      ).run(memoryId, sessionId).changes)
    }
    return Number(this.db.prepare(`
      UPDATE injections SET used = 1 WHERE id = (
        SELECT id FROM injections WHERE memory_id = ? AND used = 0 ORDER BY at DESC LIMIT 1
      )
    `).run(memoryId).changes)
  }

  /** Hit-rate / precision / staleness metrics from the injection log (§2.3). */
  injectionMetrics(): { injected: number; used: number; hitRate: number; precision: number; stalenessRate: number } {
    const row = this.db.prepare(`
      SELECT COUNT(*) AS injected,
             SUM(CASE WHEN i.used = 1 THEN 1 ELSE 0 END) AS used,
             SUM(CASE WHEN i.query_sim >= 0.15 THEN 1 ELSE 0 END) AS relevant,
             SUM(CASE WHEN i.retrievability < 0.2 OR m.state != 'active' THEN 1 ELSE 0 END) AS stale
      FROM injections i JOIN memories m ON m.id = i.memory_id
    `).get() as { injected: number; used: number | null; relevant: number | null; stale: number | null }
    const injected = row.injected || 0
    return {
      injected,
      used: row.used ?? 0,
      hitRate: injected ? Math.round(((row.used ?? 0) / injected) * 1000) / 1000 : 0,
      precision: injected ? Math.round(((row.relevant ?? 0) / injected) * 1000) / 1000 : 0,
      stalenessRate: injected ? Math.round(((row.stale ?? 0) / injected) * 1000) / 1000 : 0,
    }
  }

  // ---- T26: audit, optimistic lock, origin isolation ----

  /** Append one audit record (before/after snapshots are JSON strings). */
  logAudit(memoryId: number, op: string, origin: MemoryOrigin, before: unknown, after: unknown, now = Date.now()): void {
    this.db.prepare(
      'INSERT INTO audit_log (memory_id, op, origin, before, after, at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(memoryId, op, origin, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), now)
  }

  /** Audit history of one memory (newest first). */
  auditOf(memoryId: number, limit = 50): { id: number; memory_id: number; op: string; origin: string; before: string | null; after: string | null; at: number }[] {
    return this.db.prepare('SELECT * FROM audit_log WHERE memory_id = ? ORDER BY at DESC LIMIT ?')
      .all(memoryId, limit) as never
  }

  /** All audit entries (newest first) — used to resolve a global audit id for rollback. */
  allAudits(limit = 1000): { id: number; memory_id: number; op: string; origin: string; before: string | null; after: string | null; at: number }[] {
    return this.db.prepare('SELECT * FROM audit_log ORDER BY at DESC LIMIT ?').all(limit) as never
  }

  /** T99：带 batch 的审计（规则采纳/回滚批次）；memory_id 存代表证据 id。 */
  logAuditBatch(memoryId: number, op: string, origin: MemoryOrigin, before: unknown, after: unknown, batchId: string, now = Date.now()): void {
    this.db.prepare(
      'INSERT INTO audit_log (memory_id, op, origin, before, after, batch_id, at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(memoryId, op, origin, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), batchId, now)
  }

  auditsByBatch(batchId: string): { id: number; memory_id: number; op: string; origin: string; before: string | null; after: string | null; batch_id: string | null; at: number }[] {
    return this.db.prepare('SELECT * FROM audit_log WHERE batch_id = ? ORDER BY id DESC').all(batchId) as never
  }

  // ---- T97~T99（story#39 R5.2）：规则提议 / denylist ----

  insertRuleProposal(p: {
    target_file: string; project_root: string; anchor_section: string; op: string; diff: string; reason: string
    evidence: number[]; evidence_count: number; session_count: number; rule_hash: string; rule_line: string; source: string
  }, now = Date.now()): number | undefined {
    try {
      const info = this.db.prepare(
        'INSERT INTO rule_proposals (target_file, project_root, anchor_section, op, diff, reason, evidence, evidence_count, session_count, status, rule_hash, rule_line, source, created_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, \'pending\', ?, ?, ?, ?)'
      ).run(p.target_file, p.project_root, p.anchor_section, p.op, p.diff, p.reason, JSON.stringify(p.evidence), p.evidence_count, p.session_count, p.rule_hash, p.rule_line, p.source, now)
      return Number(info.lastInsertRowid)
    } catch { return undefined } // 唯一索引兜底：同 hash 并发/重复不重复插入
  }

  ruleProposalById(id: number): RuleProposalRow | undefined {
    return this.db.prepare('SELECT * FROM rule_proposals WHERE id = ?').get(id) as RuleProposalRow | undefined
  }

  ruleProposalsByStatus(status = 'pending'): RuleProposalRow[] {
    return this.db.prepare('SELECT * FROM rule_proposals WHERE status = ? ORDER BY created_at DESC, id DESC').all(status) as never
  }

  ruleProposalByHash(hash: string): RuleProposalRow | undefined {
    return this.db.prepare('SELECT * FROM rule_proposals WHERE rule_hash = ? ORDER BY id DESC LIMIT 1').get(hash) as RuleProposalRow | undefined
  }

  resolveRuleProposal(id: number, status: string, batchId = '', now = Date.now()): boolean {
    return this.db.prepare('UPDATE rule_proposals SET status = ?, batch_id = ?, decided_at = ? WHERE id = ?').run(status, batchId, now, id).changes > 0
  }

  denylistRule(ruleHash: string, targetFile: string, reason: string, now = Date.now()): void {
    this.db.prepare('INSERT OR REPLACE INTO rule_denylist (rule_hash, target_file, reason, at) VALUES (?, ?, ?, ?)').run(ruleHash, targetFile, reason, now)
  }

  isRuleDenylisted(ruleHash: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM rule_denylist WHERE rule_hash = ?').get(ruleHash)
  }

  removeRuleDenylist(ruleHash: string): void {
    this.db.prepare('DELETE FROM rule_denylist WHERE rule_hash = ?').run(ruleHash)
    this.db.prepare("DELETE FROM rule_proposals WHERE rule_hash = ? AND status = 'rejected'").run(ruleHash)
  }

  ruleDenylist(): { rule_hash: string; target_file: string; reason: string; at: number }[] {
    return this.db.prepare('SELECT rule_hash, target_file, reason, at FROM rule_denylist ORDER BY at DESC').all() as never
  }

  /** Snapshot of all mutable fields, used for optimistic-lock comparison. */
  versionOf(id: number): number | undefined {
    const row = this.get(id)
    return row?.updated_at
  }

  /** Replace the text of a memory and mark it human-edited (origin isolation). */
  rewriteText(id: number, text: string, now = Date.now()): boolean {
    const info = this.db.prepare(
      "UPDATE memories SET text = ?, origin = 'human_edited', noise_checked_at = NULL, updated_at = ? WHERE id = ? AND state = 'active'"
    ).run(text, now, id)
    if (info.changes > 0) this.db.prepare('UPDATE memories_fts SET text = ? WHERE rowid = ?').run(ftsIndexText(text), id)
    return info.changes > 0
  }

  /** Restore a memory from a full audit snapshot (T28 rollback). */
  restoreSnapshot(id: number, snap: Partial<MemoryRow>, now = Date.now()): boolean {
    const row = this.get(id)
    if (!row) return false
    const fields: string[] = []
    const args: (string | number | null)[] = []
    for (const key of ['text', 'kind', 'tier', 'scope_type', 'scope_key', 'stability',
      'difficulty', 'last_review_at', 'reinforcement_count', 'lapse_count', 'value_score',
      'valid_from', 'valid_to', 'state', 'origin',
      // BUG #60: merge provenance is part of the rollback snapshot too
      'noise', 'merged_from', 'merged_into', 'source_snippet', 'anchor_file', 'anchor_topic'] as const) {
      if (key in snap && (snap as never)[key] !== undefined) {
        fields.push(`${key} = ?`)
        args.push((snap as never)[key] as string | number | null)
      }
    }
    if (!fields.length) return false
    fields.push('updated_at = ?')
    args.push(now, id)
    const ok = this.db.prepare(`UPDATE memories SET ${fields.join(', ')} WHERE id = ?`).run(...args).changes > 0
    const newRow = this.get(id)
    if (ok && newRow) this.db.prepare('UPDATE memories_fts SET text = ? WHERE rowid = ?').run(ftsIndexText(newRow.text), id)
    return ok
  }

  /** Hit trend: used-in-answer counts per UTC day from the reviews log (T27). */
  hitTrend(days = 14, now = Date.now()): { day: string; used: number; total: number }[] {
    const out: { day: string; used: number; total: number }[] = []
    const dayMs = 86_400_000
    const today = Math.floor(now / dayMs) * dayMs
    for (let i = days - 1; i >= 0; i--) {
      const start = today - i * dayMs
      const end = start + dayMs
      const row = this.db.prepare(
        'SELECT COUNT(*) AS total, SUM(used_in_answer) AS used FROM reviews WHERE at >= ? AND at < ?'
      ).get(start, end) as { total: number; used: number | null }
      out.push({ day: new Date(start).toISOString().slice(0, 10), used: row.used ?? 0, total: row.total })
    }
    return out
  }

  /** Recent memory text snippets, used by the "pick a line from a recent session" test helper (T25). */
  recentSnippets(limit = 5): { id: number; text: string; source_session: string | null }[] {
    return this.db.prepare(
      "SELECT id, text, source_session FROM memories WHERE state = 'active' ORDER BY created_at DESC LIMIT ?"
    ).all(limit) as never
  }

  /** Diagnostics: never-hit / long-unused / low-value active memories. */
  /** T47 (SPEC §4.3): mark noise + queue sample for rule tuning. */
  markNoise(id: number, now = Date.now()): boolean {
    const row = this.get(id)
    if (!row) return false
    this.db.prepare('UPDATE memories SET noise = 1, updated_at = ? WHERE id = ?').run(now, id)
    this.db.prepare('INSERT INTO noise_samples (text, at) VALUES (?, ?)').run(row.text, now)
    return true
  }

  /** T58 (SPEC §6.5.2): consolidation schedule config (persisted). */
  getConsolidationConfig(): { enabled: boolean; autoOnTurnEnd: boolean; hour: number; weekdays: number[]; switches: Record<string, boolean> } {
    const get = (key: string) => {
      const r = this.db.prepare('SELECT value FROM consolidation_config WHERE key = ?').get(key) as { value: string } | undefined
      return r ? JSON.parse(r.value) : undefined
    }
    return {
      enabled: get('enabled') ?? false,
      autoOnTurnEnd: get('autoOnTurnEnd') ?? true, // 原型 data-on="true"：默认开启自动整理
      hour: get('hour') ?? 3,
      weekdays: get('weekdays') ?? [1, 2, 3, 4, 5],
      switches: get('switches') ?? { verify: true, merge: true, anchor: true, noise: true },
    }
  }

  setConsolidationConfig(cfg: { enabled?: boolean; autoOnTurnEnd?: boolean; hour?: number; weekdays?: number[]; switches?: Record<string, boolean> }, now = Date.now()): void {
    const put = (key: string, value: unknown) =>
      this.db.prepare('INSERT INTO consolidation_config (key, value, at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, at = excluded.at')
        .run(key, JSON.stringify(value), now)
    if (cfg.enabled !== undefined) put('enabled', cfg.enabled)
    if (cfg.autoOnTurnEnd !== undefined) put('autoOnTurnEnd', cfg.autoOnTurnEnd)
    if (cfg.hour !== undefined) put('hour', cfg.hour)
    if (cfg.weekdays !== undefined) put('weekdays', cfg.weekdays)
    if (cfg.switches !== undefined) put('switches', cfg.switches)
  }

  /** R7 (DSH-19 §5): generic key/value meta (JSON). */
  getMeta(key: string): unknown {
    const r = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
    if (!r) return undefined
    try { return JSON.parse(r.value) } catch { return undefined }
  }

  removeMeta(key: string): void {
    this.db.prepare('DELETE FROM meta WHERE key = ?').run(key)
  }

  setMeta(key: string, value: unknown, now = Date.now()): void {
    this.db.prepare('INSERT INTO meta (key, value, at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, at = excluded.at')
      .run(key, JSON.stringify(value), now)
  }

  /** R7: session ids already imported (or captured live). */
  importedSessions(): string[] {
    return (this.db.prepare('SELECT session_id FROM imported_sessions ORDER BY at').all() as { session_id: string }[]).map((r) => r.session_id)
  }

  markSessionImported(sessionId: string): void {
    if (!sessionId) return
    this.db.prepare('INSERT OR IGNORE INTO imported_sessions (session_id, at) VALUES (?, ?)').run(sessionId, Date.now())
  }

  unmarkSessions(sessionIds: string[]): void {
    if (!sessionIds.length) return
    const stmt = this.db.prepare('DELETE FROM imported_sessions WHERE session_id = ?')
    for (const id of sessionIds) stmt.run(id)
  }

  /** T72（DSH-18 §2.4）: 画像描述段缓存（kind='user'|'project'，project 按 scope_key 分域）。 */
  getProfileDesc(kind: string, scopeKey = ''): { digest: string; text: string; at: number; rev?: string | null } | undefined {
    return this.db.prepare('SELECT digest, text, at, rev FROM profile_desc_cache WHERE kind = ? AND scope_key = ?')
      .get(kind, scopeKey) as { digest: string; text: string; at: number; rev?: string | null } | undefined
  }

  setProfileDesc(kind: string, scopeKey: string, digest: string, text: string, now = Date.now(), rev?: string): void {
    this.db.prepare(
      'INSERT INTO profile_desc_cache (kind, scope_key, digest, text, at, rev) VALUES (?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(kind, scope_key) DO UPDATE SET digest = excluded.digest, text = excluded.text, at = excluded.at, rev = excluded.rev'
    ).run(kind, scopeKey, digest, text, now, rev ?? null)
  }

  /** #220：画像数据版本（触发器维护；profile_rev 含 memories/ignored/override，memories_rev 仅 memories）。 */
  profileRevision(): { profile: number; memories: number } {
    try {
      const r = this.db.prepare('SELECT profile_rev, memories_rev FROM data_rev WHERE id = 1').get() as
        { profile_rev?: number; memories_rev?: number } | undefined
      return { profile: Number(r?.profile_rev ?? 0), memories: Number(r?.memories_rev ?? 0) }
    } catch { return { profile: 0, memories: 0 } }
  }

  /** bug#97: 上次自动整理时的记忆总数（持久化；自动整理按「新增条数」而非 turn 次数触发）。 */
  autoConsolidationAnchor(): number | undefined {
    const r = this.db.prepare("SELECT value FROM consolidation_config WHERE key = 'autoAnchor'").get() as { value: string } | undefined
    if (!r) return undefined
    try {
      const v: unknown = JSON.parse(r.value)
      return typeof v === 'number' && Number.isFinite(v) ? v : undefined
    } catch { return undefined }
  }

  setAutoConsolidationAnchor(n: number, now = Date.now()): void {
    this.db.prepare('INSERT INTO consolidation_config (key, value, at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, at = excluded.at')
      .run('autoAnchor', JSON.stringify(n), now)
  }

  /** T103（DSH-18 §2.16）：会话级上下文读写（单会话 1 行，覆盖写）。 */
  getSessionContext(sessionId: string): { focus: string; progress: string; updatedAt: number } | undefined {
    const sid = String(sessionId ?? '').trim()
    if (!sid) return undefined
    const r = this.db.prepare('SELECT focus, progress, updated_at FROM session_context WHERE session_id = ?').get(sid) as
      { focus: string; progress: string; updated_at: number } | undefined
    return r ? { focus: r.focus ?? '', progress: r.progress ?? '', updatedAt: r.updated_at } : undefined
  }

  setSessionContext(sessionId: string, focus: string, progress: string, now = Date.now()): void {
    const sid = String(sessionId ?? '').trim()
    if (!sid) return
    this.db.prepare(
      'INSERT INTO session_context (session_id, focus, progress, updated_at) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT(session_id) DO UPDATE SET focus = excluded.focus, progress = excluded.progress, updated_at = excluded.updated_at'
    ).run(sid, focus ?? '', progress ?? '', now)
  }

  /** T103：TTL 7 天清理（decaySweep 调用；返回清理行数）。 */
  pruneSessionContexts(maxAgeMs = 7 * 24 * 3600 * 1000, now = Date.now()): number {
    try {
      const r = this.db.prepare('DELETE FROM session_context WHERE updated_at < ?').run(now - maxAgeMs)
      return Number(r.changes ?? 0)
    } catch { return 0 }
  }

  /** T48 (SPEC §2.5): ignored profile slots. */
  /** T89：画像项缓存（kind='user'|'project'，project 按 scope_key 分域）。 */
  getProfileItemsCache(kind: string, scopeKey = ''): { digest: string; items_json: string; at: number; rev?: string | null } | undefined {
    return this.db.prepare('SELECT digest, items_json, at, rev FROM profile_items_cache WHERE kind = ? AND scope_key = ?')
      .get(kind, scopeKey) as { digest: string; items_json: string; at: number; rev?: string | null } | undefined
  }

  setProfileItemsCache(kind: string, scopeKey: string, digest: string, itemsJson: string, now = Date.now(), rev?: string): void {
    this.db.prepare(
      'INSERT INTO profile_items_cache (kind, scope_key, digest, items_json, at, rev) VALUES (?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(kind, scope_key) DO UPDATE SET digest = excluded.digest, items_json = excluded.items_json, at = excluded.at, rev = excluded.rev'
    ).run(kind, scopeKey, digest, itemsJson, now, rev ?? null)
  }

  /** #198：画像是缓存了「原始项」而非「过滤后项」；ignore/restore 时删除受影响缓存，避免污染后 restore 不回来。 */
  deleteProfileItemsCache(kind: string, scopeKey = ''): void {
    this.db.prepare('DELETE FROM profile_items_cache WHERE kind = ? AND scope_key = ?').run(kind, scopeKey)
  }

  /** #198：按 memoryId 忽略会影响 user 与所有 project 归纳输入 → 全删项目缓存。 */
  deleteAllProjectItemsCaches(): void {
    this.db.prepare("DELETE FROM profile_items_cache WHERE kind = 'project'").run()
  }

  /** T90：忽略项（按 scope+group+topic）。 */
  ignoredTopics(scopeType = 'user', scopeKey = ''): { group_key: string; topic: string }[] {
    return (this.db.prepare('SELECT group_key, topic FROM profile_ignored_v2 WHERE scope_type = ? AND scope_key = ?')
      .all(scopeType, scopeKey) as { group_key: string; topic: string }[])
  }

  ignoreTopic(groupKey: string, topic: string, scopeType = 'user', scopeKey = '', now = Date.now()): void {
    this.db.prepare('INSERT OR IGNORE INTO profile_ignored_v2 (scope_type, scope_key, group_key, topic, at) VALUES (?, ?, ?, ?, ?)')
      .run(scopeType, scopeKey, groupKey, topic, now)
  }

  restoreTopic(groupKey: string, topic: string, scopeType = 'user', scopeKey = ''): void {
    this.db.prepare('DELETE FROM profile_ignored_v2 WHERE scope_type = ? AND scope_key = ? AND group_key = ? AND topic = ?')
      .run(scopeType, scopeKey, groupKey, topic)
  }

  ignoredSlots(): string[] {
    // #169：迁移后以 v2 表为准；#181-2：只有 topic=''（整组忽略）才隐藏整槽位，
    // (group,topic) 级忽略只影响该项（画像项过滤在读取/客户端按 group+topic 处理）。
    return (this.db.prepare("SELECT group_key FROM profile_ignored_v2 WHERE scope_type = 'user' AND scope_key = '' AND topic = ''")
      .all() as { group_key: string }[]).map((r) => r.group_key)
  }

  /** v0.14.65：画像手改 override 列表（key 形如 profile_override:<group>|<topic>），按时间倒序。 */
  profileOverrides(): { group: string; topic: string; value: string; at: number }[] {
    const rows = this.db.prepare("SELECT key, value, at FROM meta WHERE key LIKE 'profile_override:%' ORDER BY at DESC")
      .all() as { key: string; value: string; at: number }[]
    return rows.filter(({ key }) => !key.startsWith('profile_override:project|')).map(({ key, value, at }) => {
      const rest = key.slice('profile_override:'.length)
      const i = rest.indexOf('|')
      let parsed: unknown = value
      try { parsed = JSON.parse(value) } catch { /* 兼容非 JSON 旧值 */ }
      return { group: i >= 0 ? rest.slice(0, i) : rest, topic: i >= 0 ? rest.slice(i + 1) : '', value: typeof parsed === 'string' ? parsed : '', at }
    }).filter((o) => o.group && o.value)
  }

  /** #219：项目画像手改 override（key 形如 profile_override:project|<scopeKey>|<group>|<topic>）。 */
  projectOverrides(scopeKey: string): { group: string; topic: string; value: string; at: number }[] {
    const prefix = `profile_override:project|${scopeKey}|`
    const rows = this.db.prepare("SELECT key, value, at FROM meta WHERE key LIKE 'profile_override:project|%' ORDER BY at DESC")
      .all() as { key: string; value: string; at: number }[]
    return rows.filter(({ key }) => key.startsWith(prefix)).map(({ key, value, at }) => {
      const rest = key.slice(prefix.length)
      const i = rest.indexOf('|')
      let parsed: unknown = value
      try { parsed = JSON.parse(value) } catch { /* 兼容非 JSON 旧值 */ }
      return { group: i >= 0 ? rest.slice(0, i) : rest, topic: i >= 0 ? rest.slice(i + 1) : '', value: typeof parsed === 'string' ? parsed : '', at }
    }).filter((o) => o.group && o.value)
  }

  /** #181-3：旧 API（按 slotKey 整组忽略）改为写 v2 表，使其真正生效；旧表仅保留给迁移读取。 */
  ignoreSlot(slotKey: string, now = Date.now()): void {
    // #196：空 key 不得写空记录（历史脏数据由 openStore 清理）
    if (!String(slotKey ?? '').trim()) return
    this.ignoreTopic(String(slotKey).trim(), '', 'user', '', now)
  }

  /** #196：按 memory id 忽略 L2 候选（meta 形式，无需新表）。 */
  ignoredMemoryIds(): number[] {
    const rows = this.db.prepare("SELECT key FROM meta WHERE key LIKE 'profile_ignored_memory:%'").all() as { key: string }[]
    return rows.map((r) => Number(r.key.slice('profile_ignored_memory:'.length)))
      .filter((n) => Number.isInteger(n) && n > 0)
  }

  ignoreMemory(id: number, now = Date.now()): void {
    const n = Number(id)
    if (!Number.isInteger(n) || n <= 0) return
    this.setMeta(`profile_ignored_memory:${n}`, true, now)
  }

  restoreMemory(id: number): void {
    const n = Number(id)
    if (!Number.isInteger(n) || n <= 0) return
    this.db.prepare('DELETE FROM meta WHERE key = ?').run(`profile_ignored_memory:${n}`)
  }

  /** T53 (SPEC §5.1): merge provenance setters. */
  setMergedFrom(id: number, fromIds: number[], now = Date.now()): void {
    this.db.prepare('UPDATE memories SET merged_from = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(fromIds), now, id)
  }

  /** T74: 合并后的最佳表述写回（保留 origin/kind/tier，仅更新 text + FTS 索引）。 */
  setMergedText(id: number, text: string, now = Date.now()): boolean {
    const info = this.db.prepare("UPDATE memories SET text = ?, noise_checked_at = NULL, updated_at = ? WHERE id = ? AND state = 'active'").run(text, now, id)
    if (info.changes > 0) this.db.prepare('UPDATE memories_fts SET text = ? WHERE rowid = ?').run(ftsIndexText(text), id)
    return info.changes > 0
  }

  setMergedInto(id: number, intoId: number, now = Date.now()): void {
    this.db.prepare('UPDATE memories SET merged_into = ?, updated_at = ? WHERE id = ?').run(intoId, now, id) // state 由 forget(tombstone) 设置，不覆盖
  }

  /** T62 (story #40 锚定补全): set anchors on an existing memory. */
  setAnchor(id: number, anchor: { file?: string | null; topic?: string | null }, now = Date.now()): boolean {
    const info = this.db.prepare(
      'UPDATE memories SET anchor_file = ?, anchor_topic = ?, updated_at = ? WHERE id = ?'
    ).run(anchor.file ?? null, anchor.topic ?? null, now, id)
    return info.changes > 0
  }

  /** T62: memories without any anchor (consolidation targets). */
  memoriesWithoutAnchor(): MemoryRow[] {
    return this.db.prepare(
      "SELECT * FROM memories WHERE state = 'active' AND noise = 0 AND anchor_file IS NULL AND anchor_topic IS NULL"
    ).all() as never
  }

  /** T41 (story #40): all active memories anchored to a file or topic. */
  memoriesByAnchor(anchor: { file?: string; topic?: string }): MemoryRow[] {
    if (anchor.file) {
      return this.db.prepare(
        "SELECT * FROM memories WHERE state = 'active' AND anchor_file = ? ORDER BY updated_at DESC"
      ).all(anchor.file) as never
    }
    if (anchor.topic) {
      return this.db.prepare(
        "SELECT * FROM memories WHERE state = 'active' AND anchor_topic = ? ORDER BY updated_at DESC"
      ).all(anchor.topic) as never
    }
    return []
  }

  /** T41 AC3: anchor size guard — over-limit means the anchor should split. */
  countByAnchor(anchorFile: string): number {
    return (this.db.prepare(
      "SELECT COUNT(*) AS n FROM memories WHERE state = 'active' AND anchor_file = ?"
    ).get(anchorFile) as { n: number }).n
  }

  /** T33: one diagnostic entry with summary fields (no client-side N+1). */
  diagnostics(now = Date.now()): {
    neverHit: DiagItem[]; longUnused: DiagItem[]; lowValue: DiagItem[]
  } {
    const active = this.activeMemories()
    const neverHit: DiagItem[] = []
    const longUnused: DiagItem[] = []
    const lowValue: DiagItem[] = []
    for (const m of active) {
      const item: DiagItem = {
        id: m.id,
        text: m.text.length > 40 ? `${m.text.slice(0, 40)}…` : m.text,
        kind: m.kind,
        updatedAt: m.updated_at,
      }
      if (m.reinforcement_count <= 1) neverHit.push(item)
      if (now - m.last_review_at > 30 * 86_400_000) longUnused.push(item)
      if (m.value_score < 0.3) lowValue.push(item)
    }
    return { neverHit, longUnused, lowValue }
  }

  close(): void {
    this.db.close()
  }
}

/**
 * Pre-segment CJK for the FTS index (bug #9 follow-up): unicode61 stores an
 * unsplit Chinese sentence as ONE token, so per-character query phrases can
 * never match. Inserting a space around every Han character makes the index
 * and the query tokenizer agree. Latin words stay intact.
 */
function ftsIndexText(text: string): string {
  return text.replace(/([\p{Script=Han}])/gu, ' $1 ').replace(/\s+/g, ' ').trim()
}

/**
 * Turn a raw user query into a safe FTS5 MATCH expression: tokenize into
 * letters/numbers/digits, quote each token as a phrase, join with OR.
 * CJK is split per-character (bug #9 follow-up): FTS5's unicode61 tokenizer
 * does not segment CJK, so an unsplit Chinese sentence becomes ONE index
 * token and a full-sentence phrase never matches stored memories — first-turn
 * recall then returned zero candidates and nothing was injected.
 * Returns undefined when the query has no searchable tokens.
 */
function buildFtsExpression(query: string): string | undefined {
  const tokens = (query.match(/[\p{Script=Han}]|[a-zA-Z0-9_]+/gu) ?? []).filter(Boolean)
  if (!tokens.length) return undefined
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"`).join(' OR ')
}
