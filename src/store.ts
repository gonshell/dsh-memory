/**
 * Memory store backed by node:sqlite (T5 + T6).
 * - $DSH_HOME/memory/memory.db, created 0600, owner-only
 * - memories table + FTS5 virtual table + reviews log
 * - bi-temporal (valid_from / valid_to), lifecycle states, soft delete
 * Design source: DSH-04 §5.2 / §6.3, zenTao story #7.
 */
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { chmodSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

export type MemoryKind = 'episodic' | 'semantic' | 'procedural' | 'preference' | 'lesson' | 'summary'
export type MemoryTier = 'stm' | 'mtm' | 'ltm'
export type ScopeType = 'user' | 'project' | 'cwd' | 'repo'
export type MemoryState = 'active' | 'archived' | 'tombstone'

export interface MemoryRow {
  id: number
  text: string
  kind: MemoryKind
  tier: MemoryTier
  scope_type: ScopeType
  scope_key: string
  source_session: string | null
  source_event_seq: number | null
  stability: number
  difficulty: number
  last_review_at: number
  reinforcement_count: number
  lapse_count: number
  value_score: number
  valid_from: number
  valid_to: number | null
  state: MemoryState
  hit_sessions: string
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
  stability?: number
  difficulty?: number
  value_score?: number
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
  stability REAL NOT NULL,
  difficulty REAL NOT NULL DEFAULT 5,
  last_review_at INTEGER NOT NULL,
  reinforcement_count INTEGER DEFAULT 1,
  lapse_count INTEGER DEFAULT 0,
  value_score REAL NOT NULL,
  valid_from INTEGER NOT NULL,
  valid_to INTEGER,
  state TEXT NOT NULL DEFAULT 'active',
  hit_sessions TEXT NOT NULL DEFAULT '',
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
CREATE INDEX IF NOT EXISTS idx_memories_state ON memories(state);
CREATE INDEX IF NOT EXISTS idx_memories_scope ON memories(scope_type, scope_key);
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
export function openStore(path: string = defaultDbPath()): MemoryStore {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  // Restrict file permissions even if the file already existed with wider perms.
  if (existsSync(path)) chmodSync(path, 0o600)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA busy_timeout = 5000;')
  db.exec(SCHEMA)
  // Migration: older DBs lack hit_sessions (T7 cross-session promotion).
  const cols = db.prepare('PRAGMA table_info(memories)').all() as { name: string }[]
  if (!cols.some((c) => c.name === 'hit_sessions')) {
    db.exec("ALTER TABLE memories ADD COLUMN hit_sessions TEXT NOT NULL DEFAULT ''")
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
         stability, difficulty, last_review_at, reinforcement_count, lapse_count,
         value_score, valid_from, valid_to, state, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, NULL, 'active', ?, ?)
    `).run(
      m.text,
      m.kind ?? 'semantic',
      m.tier ?? ((m.kind ?? 'semantic') === 'preference' ? 'ltm' : 'mtm'),
      m.scope_type ?? 'user',
      m.scope_key ?? '',
      m.source_session ?? null,
      m.source_event_seq ?? null,
      m.stability ?? 3,
      m.difficulty ?? 5,
      now,
      m.value_score ?? 0.5,
      now,  // valid_from
      now,  // created_at
      now,  // updated_at
    )
    const id = Number(info.lastInsertRowid)
    this.db.prepare('INSERT INTO memories_fts(rowid, text) VALUES (?, ?)').run(id, m.text)
    return id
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

  /** Restore a tombstoned memory (soft-delete recovery). */
  restore(id: number, now = Date.now()): boolean {
    const info = this.db.prepare(
      "UPDATE memories SET state = 'active', valid_to = NULL, updated_at = ? WHERE id = ? AND state = 'tombstone'"
    ).run(now, id)
    return info.changes > 0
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
    const info = this.db.prepare(
      "UPDATE memories SET tier = 'ltm', updated_at = ? WHERE id = ? AND state = 'active'"
    ).run(now, id)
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
    const info = this.db.prepare(
      "UPDATE memories SET state = 'archived', updated_at = ? WHERE id = ? AND state = 'active'"
    ).run(now, id)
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
      WHERE memories_fts MATCH ? AND m.state = 'active' AND m.valid_to IS NULL
      ORDER BY bm25(memories_fts) LIMIT ?
    `).all(expr, limit) as unknown as MemoryRow[]
    return rows
  }

  /** All active memories (used by decay sweep). */
  activeMemories(): MemoryRow[] {
    return this.db.prepare("SELECT * FROM memories WHERE state = 'active' AND valid_to IS NULL").all() as unknown as MemoryRow[]
  }

  /** Append a review/hit log entry. */
  logReview(memoryId: number, at: number, grade: number | null, usedInAnswer: boolean, scoreSnapshot?: string): void {
    this.db.prepare(
      'INSERT INTO reviews (memory_id, at, grade, used_in_answer, score_snapshot) VALUES (?, ?, ?, ?, ?)'
    ).run(memoryId, at, grade, usedInAnswer ? 1 : 0, scoreSnapshot ?? null)
  }

  // ---- Read-only queries for the visualization RPC (T17) ----

  /** Paginated memory summaries, optionally filtered by kind/tier/state and text search. */
  listMemories(filter: {
    kind?: string; tier?: string; state?: string; query?: string; page?: number; pageSize?: number
  } = {}): { items: MemoryRow[]; total: number; page: number; pageSize: number } {
    const where: string[] = ['1=1']
    const args: (string | number)[] = []
    if (filter.kind) { where.push('kind = ?'); args.push(filter.kind) }
    if (filter.tier) { where.push('tier = ?'); args.push(filter.tier) }
    if (filter.state) { where.push('state = ?'); args.push(filter.state) }
    if (filter.query) {
      where.push('id IN (SELECT rowid FROM memories_fts WHERE memories_fts MATCH ?)')
      const tokens = (filter.query.match(/[\p{L}\p{N}_]+/gu) ?? []).map(t => `"${t}"`).join(' OR ')
      args.push(tokens || filter.query)
    }
    const clause = where.join(' AND ')
    const total = (this.db.prepare(`SELECT COUNT(*) AS n FROM memories WHERE ${clause}`).get(...args) as { n: number }).n
    const pageSize = Math.min(200, Math.max(1, filter.pageSize ?? 50))
    const page = Math.max(1, filter.page ?? 1)
    const items = this.db.prepare(
      `SELECT * FROM memories WHERE ${clause} ORDER BY updated_at DESC LIMIT ? OFFSET ?`
    ).all(...args, pageSize, (page - 1) * pageSize) as unknown as MemoryRow[]
    return { items, total, page, pageSize }
  }

  /** Hit/review history for one memory. */
  reviewsOf(memoryId: number): { id: number; memory_id: number; at: number; grade: number | null; used_in_answer: number; score_snapshot: string | null }[] {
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

  close(): void {
    this.db.close()
  }
}

/**
 * Turn a raw user query into a safe FTS5 MATCH expression: tokenize into
 * letters/numbers/digits, quote each token as a phrase, join with OR.
 * Returns undefined when the query has no searchable tokens.
 */
function buildFtsExpression(query: string): string | undefined {
  const tokens = (query.match(/[\p{L}\p{N}_]+/gu) ?? []).filter(Boolean)
  if (!tokens.length) return undefined
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"`).join(' OR ')
}
