/**
 * R7 (DSH-19 §五) 历史会话读取：T77 验证结论为「路径A 平台 sessionPersistence 优先，
 * 路径B node:zlib zstd 兜底」。本模块只读、fail-open，不写库。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'
import { diag } from './diag.ts'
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

/**
 * #118：会话文件是**多帧** zstd（追加写，一帧一事件块）；zstdDecompressSync 只解首帧。
 * 按 magic 偏移逐帧解压后拼接，恢复完整 JSONL。
 */
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
export function decompressZstdFrames(buf: Buffer): { text: string; frames: number; failed: number } {
  const offsets: number[] = []
  let at = 0
  while ((at = buf.indexOf(ZSTD_MAGIC, at)) !== -1) { offsets.push(at); at += 4 }
  if (offsets.length <= 1) {
    const text = zstdDecompressSync(buf).toString('utf8')
    // #128：截断/空帧可能返回空而不抛错 → 空内容一律视为不可读
    if (!text.trim()) throw new Error('zstd decode produced empty text')
    return { text, frames: Math.max(1, offsets.length), failed: 0 }
  }
  const parts: string[] = []
  let failed = 0
  for (let i = 0; i < offsets.length; i++) {
    const end = i + 1 < offsets.length ? offsets[i + 1] : buf.length
    try {
      const text = zstdDecompressSync(buf.subarray(offsets[i], end)).toString('utf8')
      // #128：截断帧可能返回空字符串而不抛错 → 计为坏帧（真实会话帧不会为空）
      if (!text.trim()) failed++
      else parts.push(text)
    } catch { failed++ }
  }
  // #128 sanity：非空文本为空或全部帧失败 → 视为不可读（避免静默把 header 当全部事件）
  const text = parts.join('')
  if (!text.trim() || failed === offsets.length) {
    throw new Error(`zstd multi-frame decode failed (${offsets.length} frames, ${failed} failed)`)
  }
  if (failed) diag('history/zstd-frames-partial', { frames: offsets.length, failed })
  return { text, frames: offsets.length, failed }
}

/** #124：只读会话头（id/cwd），不读事件——getImportStatus 用它算未导入数。 */
export async function listSessionHeaders(
  ctx: Context,
  options: { root?: string } = {},
): Promise<{ headers: { id: string; cwd: string | null }[]; source: 'platform' | 'zstd' | 'none' }> {
  const get = (ctx as unknown as { get?: (n: string) => unknown }).get
  const persistence = (typeof get === 'function' ? get.call(ctx, 'sessionPersistence') : undefined) as PersistenceLike | undefined
  if (persistence && typeof persistence.list === 'function') {
    try {
      const snaps = await persistence.list()
      // #127：与导入同口径——只统计「可读（open 成功）」的会话，避免 status 永远清不掉。
      // 只 open/close、不 read 事件（保持 #124 的轻量性）。
      const headers: { id: string; cwd: string | null }[] = []
      if (typeof persistence.open === 'function') {
        for (const snap of snaps) {
          try {
            const h = await persistence.open(snap.header.id, 'read')
            // 审查观察（窄化版 #127）：open 成功但 read 抛错也应视为不可读，与导入口径一致
            await h.read(0, 1)
            await h.close()
            headers.push({ id: snap.header.id, cwd: snap.header.cwd ?? null })
          } catch { /* unreadable → 不计入（与导入一致） */ }
        }
        return { headers, source: 'platform' }
      }
      return { headers: snaps.map((x) => ({ id: x.header.id, cwd: x.header.cwd ?? null })), source: 'platform' }
    } catch { /* fall through */ }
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
  const headers: { id: string; cwd: string | null }[] = []
  for (const file of files) {
    try {
      const raw = readFileSync(file)
      if (!file.endsWith('.zstd')) {
        const first = raw.toString('utf8').split('\n')[0]
        const h = JSON.parse(first) as { id?: string; cwd?: string }
        headers.push({ id: String(h.id ?? file.split('/').slice(-2, -1)[0] ?? file), cwd: h.cwd ?? null })
        continue
      }
      // 只解首帧（header 帧）拿到 id/cwd；避免全量解压（#124）
      let second = raw.indexOf(ZSTD_MAGIC, 4)
      const firstFrame = raw.subarray(0, second === -1 ? raw.length : second)
      const h = JSON.parse(zstdDecompressSync(firstFrame).toString('utf8').split('\n')[0]) as { id?: string; cwd?: string }
      headers.push({ id: String(h.id ?? file.split('/').slice(-2, -1)[0] ?? file), cwd: h.cwd ?? null })
    } catch { /* skip */ }
  }
  return { headers, source: headers.length ? 'zstd' : 'none' }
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
      const raw = readFileSync(file)
      const buf = file.endsWith('.zstd') ? Buffer.from(decompressZstdFrames(raw).text, 'utf8') : raw
      const events = buf.toString('utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) as HistoryEvent & { id?: string; cwd?: string; createdAt?: number; version?: number } } catch { return null } }).filter(Boolean) as (HistoryEvent & { id?: string; cwd?: string; createdAt?: number })[]
      const header = events[0] ?? {}
      const id = String(header.id ?? file.split('/').slice(-2, -1)[0] ?? file)
      sessions.push({ id, cwd: header.cwd ?? null, createdAt: header.createdAt, events })
    } catch { /* skip unreadable file */ }
  }
  return { sessions, source: sessions.length ? 'zstd' : 'none' }
}
