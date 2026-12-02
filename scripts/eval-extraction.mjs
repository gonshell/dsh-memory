/**
 * T87（DSH-18 §2.13）真实语料评估：从历史会话抽取用户消息，跑「规则版」baseline 统计，
 * 并输出可直接喂给模型抽取的会话样本（人工/真机 LLM 评测用）。
 * 用法：node scripts/eval-extraction.mjs [sessionsRoot] [--json]
 */
import { readFileSync, readdirSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { extractCandidates, noiseGate } = require('../dist/index.mjs')

const root = process.argv.find((a) => !a.startsWith('-') && a !== process.argv[0] && a !== process.argv[1]) ?? join(homedir(), '.dsh', 'sessions')
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
const decompress = (buf) => {
  const offs = []
  let at = 0
  while ((at = buf.indexOf(MAGIC, at)) !== -1) { offs.push(at); at += 4 }
  if (offs.length <= 1) return zstdDecompressSync(buf).toString('utf8')
  let out = ''
  for (let i = 0; i < offs.length; i++) {
    const end = i + 1 < offs.length ? offs[i + 1] : buf.length
    try { out += zstdDecompressSync(buf.subarray(offs[i], end)).toString('utf8') } catch {}
  }
  return out
}
const files = []
const walk = (d) => { try { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.zstd') || e.name.endsWith('.jsonl')) files.push(p) } } catch {} }
walk(root)

let sessions = 0, turns = 0, userMsgs = 0
const stats = { candidateHits: 0, noiseBlocked: 0, dup: 0, passed: 0, fragments: [], samples: [] }
for (const file of files) {
  let text = ''
  try { const raw = readFileSync(file); text = file.endsWith('.zstd') ? decompress(raw) : raw.toString('utf8') } catch { continue }
  const events = text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  if (!events.length) continue
  sessions++
  let human = ''
  for (const e of events) {
    if (e.type !== 'user/message' || e.data?.source?.kind !== 'user') continue
    const t = (e.data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n')
    if (t.trim()) { userMsgs++; human += (human ? '\n' : '') + t }
    if (e.type === 'turn/end') { /* completed turns only would need turn grouping; 简化：按用户消息累计 */ }
  }
  if (!human) continue
  turns++
  const counters = { filtered: 0 }
  const candidates = extractCandidates({ sessionId: file, turn: 0, human, assistant: '', capturedAt: Date.now() }, 0.3, counters)
  stats.noiseBlocked += counters.filtered ?? 0
  stats.candidateHits += candidates.length
  for (const c of candidates) {
    const gate = noiseGate(c.text)
    if (!gate.ok) { stats.noiseBlocked++; stats.fragments.push(c.text.slice(0, 40)); continue }
    stats.passed++
  }
  if (stats.samples.length < 5) stats.samples.push({ file: file.replace(root, '~/.dsh/sessions'), chars: human.length, preview: human.slice(0, 300) })
}
const out = { root, sessions, sessionsWithUserText: turns, userMessages: userMsgs, ...stats }
console.log(JSON.stringify(out, null, 2))
