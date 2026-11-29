/**
 * R7 (DSH-19 §五) 历史会话读取：T77 验证结论为「路径A 平台 sessionPersistence 优先，
 * 路径B node:zlib zstd 兜底」。本模块只读、fail-open，不写库。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'
import { join } from 'node:path'
import { homedir } from 'node:os'
import type { Context } from '@deepseek-ai/cordis'

export interface HistoryEvent { type?: string; data?: { source?: { kind?: string }; content?: { type?: string; text?: string }[]; message?: { content?: { type?: string; text?: string }[] } } }
export interface HistorySession { id: string; cwd: string | null; createdAt?: number; events: HistoryEvent[] }

interface PersistenceSnapshot { header: { id: string; cwd?: string; createdAt?: number } }
interface PersistenceHandle { header: { id: string; cwd?: string; createdAt?: number }; read(offset?: number, length?: number): Promise<{ events: readonly HistoryEvent[] }>; close(): Promise<void> }
export interface PersistenceLike {
  list(options?: unknown): Promise<readonly PersistenceSnapshot[]>
  open(id: unknown, access: 'read', options?: unknown): Promise<PersistenceHandle>
}

export function sessionsRoot(): string {
  return process.env.DSH_MEMORY_SESSIONS_ROOT ?? join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'sessions')
}

/** 与实时链路口径一致：只取人类 user/message 的 text 块。 */
export function userTextOf(events: readonly HistoryEvent[]): string {
  let out = ''
  for (const e of events) {
    if (e.type !== 'user/message') continue
    if (e.data?.source?.kind !== 'user') continue
    const text = (e.data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n')
    if (text) out += (out ? '\n' : '') + text
  }
  return out
}

/** 读取全部历史会话：优先平台服务（T77 路径A），否则 zstd 直读（路径B）。 */
export async function listHistorySessions(
  ctx: Context,
  options: { root?: string } = {},
): Promise<{ sessions: HistorySession[]; source: 'platform' | 'zstd' | 'none' }> {
  const get = (ctx as unknown as { get?: (n: string) => unknown }).get
  const persistence = (typeof get === 'function' ? get.call(ctx, 'sessionPersistence') : undefined) as PersistenceLike | undefined
  if (persistence && typeof persistence.list === 'function' && typeof persistence.open === 'function') {
    try {
      const snapshots = await persistence.list()
      const sessions: HistorySession[] = []
      for (const snap of snapshots) {
        try {
          const handle = await persistence.open(snap.header.id, 'read')
          const slice = await handle.read(0)
          sessions.push({ id: snap.header.id, cwd: snap.header.cwd ?? null, createdAt: snap.header.createdAt, events: [...slice.events] })
          await handle.close()
        } catch { /* fail-open: skip unreadable session */ }
      }
      if (sessions.length) return { sessions, source: 'platform' }
    } catch { /* fall through to zstd */ }
  }
  const root = options.root ?? sessionsRoot()
  const files: string[] = []
  const walk = (dir: string) => {
    let entries: { name: string; isDirectory(): boolean }[]
    try { entries = readdirSync(dir, { withFileTypes: true }) as unknown as { name: string; isDirectory(): boolean }[] } catch { return }
    for (const e of entries) {
      const p = join(dir, e.name)
      try { if (e.isDirectory()) walk(p); else if (e.name.endsWith('.zstd') || e.name.endsWith('.jsonl')) files.push(p) } catch { /* skip */ }
    }
  }
  walk(root)
  const sessions: HistorySession[] = []
  for (const file of files) {
    try {
      const buf = file.endsWith('.zstd') ? zstdDecompressSync(readFileSync(file)) : readFileSync(file)
      const events = buf.toString('utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) as HistoryEvent & { id?: string; cwd?: string; createdAt?: number; version?: number } } catch { return null } }).filter(Boolean) as (HistoryEvent & { id?: string; cwd?: string; createdAt?: number })[]
      const header = events[0] ?? {}
      const id = String(header.id ?? file.split('/').slice(-2, -1)[0] ?? file)
      sessions.push({ id, cwd: header.cwd ?? null, createdAt: header.createdAt, events })
    } catch { /* skip unreadable file */ }
  }
  return { sessions, source: sessions.length ? 'zstd' : 'none' }
}
