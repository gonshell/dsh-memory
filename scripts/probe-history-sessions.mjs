/**
 * T77 验证脚本（DSH-19 §五）：统计历史会话数量，并用 node:zlib zstd 解压抽样。
 * 用法：node scripts/probe-history-sessions.mjs [sessionsRoot]
 * 只读取、不写库；用于确认「路径B（零新依赖解压）」可行性与事件结构。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'
import { join } from 'node:path'
import { homedir } from 'node:os'

const root = process.argv[2] ?? join(homedir(), '.dsh', 'sessions')
const files = []
const walk = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith('.zstd')) files.push(p)
  }
}
walk(root)
const decode = (f) => {
  const raw = zstdDecompressSync(readFileSync(f))
  const lines = raw.toString('utf8').split('\n').filter(Boolean)
  return { bytes: raw.length, events: lines.map((l) => JSON.parse(l)) }
}
let totalEvents = 0
let userMessages = 0
const byType = {}
const samples = []
for (const f of files) {
  try {
    const { events } = decode(f)
    totalEvents += events.length
    for (const e of events) {
      byType[e.type] = (byType[e.type] ?? 0) + 1
      if (e.type === 'user/message') userMessages++
    }
    if (!samples.length) samples.push({ file: f, header: events[0] })
  } catch (err) { console.error('decode-fail', f, err.message) }
}
console.log(JSON.stringify({ sessions: files.length, totalEvents, userMessages, sampleHeader: samples[0]?.header, types: byType }, null, 1))
