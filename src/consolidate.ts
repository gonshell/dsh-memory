/**
 * R6 offline consolidation module (stories #42~#45, tasks T42~T45).
 * Runs ON DEMAND only (panel trigger / RPC) — never in the main loop.
 * Every change it makes is audited (audit_log, op='consolidate:<reason>')
 * and reversible via the existing rollback path (bug #45 / story #45).
 *
 * Transcript access (story #42): inject the dsh-session service, resolve each
 * memory's source_session via sessionService.get(id), read snapshotEvents and
 * compare the human prompt text against the stored memory text. Sessions that
 * no longer resolve are skipped (fail-open).
 */
import type { MemoryStore, MemoryRow } from './store.ts'
import { extractFileAnchors, deriveTopicAnchor } from './capture.ts'
import { escapeUnsafeText } from './service.ts'

/** Session lookup contract (satisfied by the dsh-session service). */
export interface SessionLookup {
  get(id: string): { snapshotEvents(fromSeq?: number, toSeqExclusive?: number): readonly {
    type: string
    seq?: number
    data?: { source?: { kind?: string }; content?: readonly { type?: string; text?: string }[]; message?: { content?: readonly { type?: string; text?: string }[] } }
  }[] } | undefined
}

export interface ConsolidateResult {
  batchId: string
  checked: number
  /** #42: memories whose text diverged from their source transcript. */
  flagged: { id: number; reason: string }[]
  /** #43: merges performed (kept id -> merged-away ids). */
  merged: { keptId: number; mergedIds: number[] }[]
  /** #44: low-value memories archived. */
  archived: number[]
  /** T62: anchor backfills (file/topic). */
  anchored: { id: number; file: string | null; topic: string | null }[]
  skipped: { id: number; reason: string }[]
}

function tokens(text: string): Set<string> {
  // CJK per-character (same convention as ftsIndexText): CJK word segmentation
  // is unavailable, so per-character tokens make "所有/全部" differ by only 2
  // characters — Jaccard stays meaningful for reworded Chinese facts.
  const chars = (text.match(/[\p{Script=Han}]/gu) ?? [])
  const words = (text.match(/[A-Za-z][A-Za-z0-9_-]+/g) ?? [])
  return new Set([...chars, ...words.map((w) => w.toLowerCase())])
}

/** Jaccard similarity over word tokens (BUG #41 convention). */
function jaccard(a: string, b: string): number {
  const sa = tokens(a); const sb = tokens(b)
  if (!sa.size || !sb.size) return 0
  let hits = 0
  for (const t of sa) if (sb.has(t)) hits++
  return hits / (sa.size + sb.size - hits)
}

function humanTextOf(events: readonly { type: string; data?: { source?: { kind?: string }; content?: readonly { type?: string; text?: string }[]; message?: { content?: readonly { type?: string; text?: string }[] } } }[]): string {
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
 * Run one consolidation batch. Every mutation is audited with
 * op='consolidate:<action>' and a reason — rollback via the existing
 * audit-rollback path (story #45 AC).
 */
export function runConsolidation(store: MemoryStore, sessions: SessionLookup | undefined, now = Date.now(), apply = false): ConsolidateResult {
  // bug#94（原型 runInteg）：apply=false 是「预演」——只产报告不写任何改动；
  // apply=true 才真正执行（forget/archive/setAnchor/setMerged*）。
  const writing = apply
  const batchId = `consolidate-${now}`
  const result: ConsolidateResult = { batchId, checked: 0, flagged: [], merged: [], archived: [], anchored: [], skipped: [] }
  const audit = (id: number, action: string, reason: string, before: unknown, after: unknown) => {
    if (writing) store.logAudit(id, `consolidate:${action}`, 'auto', before, after, now)
  }

  const active = store.activeMemories()
  // bug#96（v0.14.5 审查 A2 / SPEC §6.5.4）：整理能力开关必须在**后端**生效，
  // 自动整理与手动整理共用同一判定（关闭的能力整段跳过，绝不写库）。
  const switches = store.getConsolidationConfig().switches ?? {}
  const capOn = (key: string) => switches[key] !== false

  // ---- #42 (R6.1): verify each memory against its source transcript ----
  if (capOn('verify')) for (const m of active) {
    result.checked++
    if (!m.source_session) continue
    const session = sessions?.get(m.source_session)
    if (!session) { result.skipped.push({ id: m.id, reason: `来源会话 ${m.source_session.slice(0, 8)} 已不可读取` }); continue }
    const transcript = humanTextOf(session.snapshotEvents())
    if (!transcript) { result.skipped.push({ id: m.id, reason: '来源会话无人类消息' }); continue }
    const sim = jaccard(m.text, transcript)
    if (sim < 0.15) {
      // Mark only (story #42 AC1) — fixing is a human decision (panel rewrite).
      const reason = `与来源会话原文 token 重叠率 ${(sim * 100).toFixed(0)}%（<15%），疑似漂移或从一开始就错`
      audit(m.id, 'verify', reason, m.text, m.text)
      result.flagged.push({ id: m.id, reason })
    }
  }

  // ---- #43 (R6.2): merge near-duplicates (keep richest, tombstone rest) ----
  // findDuplicate uses substring containment — too narrow for reworded facts.
  // Consolidation uses token Jaccard >= 0.7 (story #43: "不同措辞说同一件事").
  const JACCARD_MERGE_THRESHOLD = 0.7
  const consumed = new Set<number>() // ids already merged away in this batch
  if (capOn('merge')) for (let i = 0; i < active.length; i++) {
    const a = active[i]
    if (consumed.has(a.id) || result.flagged.some((f) => f.id === a.id)) continue
    for (let j = i + 1; j < active.length; j++) {
      const b = active[j]
      if (consumed.has(b.id) || result.flagged.some((f) => f.id === b.id)) continue
      if (jaccard(a.text, b.text) < JACCARD_MERGE_THRESHOLD) continue
      // keep the richer one (longer text = more complete statement)
      const keep = a.text.length >= b.text.length ? a : b
      const away = a.text.length >= b.text.length ? b : a
      audit(keep.id, 'merge', `合并重复记忆 #${away.id}（同一事实的不同表述，Jaccard≥0.7；来源链保留于本审计）`, store.get(keep.id), { mergedFrom: away.id, text: away.text })
      audit(away.id, 'merge-away', `内容并入 #${keep.id}，按规则 7 软删除（tombstone 非物理删除）`, store.get(away.id), { mergedInto: keep.id })
      if (writing) store.forget(away.id, now) // tombstone (soft delete, rule 7)
      // T53 (SPEC §5.1): provenance columns — kept.merged_from=[away], away.merged_into=kept
      if (writing) { store.setMergedFrom(keep.id, [away.id], now); store.setMergedInto(away.id, keep.id, now) }
      result.merged.push({ keptId: keep.id, mergedIds: [away.id] })
      consumed.add(away.id)
      break // a is settled; move to next a
    }
  }

  // ---- T62 (story #40 锚定补全): backfill anchors on unanchored memories ----
  if (capOn('anchor')) for (const m of store.memoriesWithoutAnchor()) {
    const files = extractFileAnchors(m.text)
    const topic = deriveTopicAnchor(m.text)
    if (files.length || topic) {
      if (writing) store.setAnchor(m.id, { file: files[0] ?? null, topic })
      result.anchored.push({ id: m.id, file: files[0] ?? null, topic })
    }
  }

  // ---- #44 (R6.3): archive low-value by CONTENT quality (not time — decaySweep's lane) ----
  if (capOn('noise')) for (const m of active) {
    if (m.kind === 'preference') continue // 偏好永不衰减/淘汰（story #33）
    if (m.tier === 'ltm') continue // 已晋升长期的不按质量淘汰
    if (m.value_score < 0.3 && m.reinforcement_count <= 1) {
      const before = store.get(m.id)
      const ok = writing ? store.archive(m.id, now) : true
      if (ok) {
        audit(m.id, 'archive', `低价值淘汰：value_score=${m.value_score} 且强化≤1（story #44 按内容质量判断，与 decaySweep 的时间维度不重叠）`, before, store.get(m.id))
        result.archived.push(m.id)
      }
    }
  }

  return result
}

/**
 * 提示1 ②: 用户勾选的整理项（只执行勾选项）。
 * review = 原文校验项（只登记核对结论，不自动改写正文——改错属人工判断）
 * archive = 低价值/噪声：软删除（store.archive）
 * merge = 语义合并组：保留 keptId，其余 tombstone + merged_into
 * anchor = 锚定补全：setAnchor
 */
export interface ConsolidateSelection {
  review?: number[]
  archive?: number[]
  merge?: { keptId: number; mergedIds: number[] }[]
  anchor?: { id: number; file: string | null; topic: string | null }[]
}

/**
 * 提示1 ②: 执行用户勾选的整理项。每项都写 audit（op='consolidate:*'），
 * 返回 auditIds 供客户端 toast「撤销」逐个 rollback（10 秒窗口）。
 */
export function applyConsolidationSelection(
  store: MemoryStore,
  sel: ConsolidateSelection,
  now = Date.now(),
): { applied: number; auditIds: number[] } {
  let applied = 0
  const auditIds: number[] = []
  // bug#96: 开关关闭的能力即使被勾选也不执行（前端置灰只是提示，后端必须兜底）
  const switches = store.getConsolidationConfig().switches ?? {}
  const capOn = (key: string) => switches[key] !== false
  const log = (id: number, action: string, before: unknown, after: unknown) => {
    store.logAudit(id, `consolidate:${action}`, 'auto', before, after, now)
    const latest = store.auditOf(id, 1)[0]
    if (latest) auditIds.push(latest.id)
  }

  // ① 原文校验：记录核对结论（不自动改写正文，正文修改走人工编辑）
  if (capOn('verify')) for (const raw of sel.review ?? []) {
    const row = store.get(Number(raw))
    if (!row) continue
    log(row.id, 'verify', { text: row.text }, { reviewed: true })
    applied++
  }

  // ④ 低价值/噪声：软删除（可由 rollback 恢复 state）
  if (capOn('noise')) for (const raw of sel.archive ?? []) {
    const row = store.get(Number(raw))
    if (!row || row.state !== 'active') continue
    const before = { ...row }
    if (!store.archive(row.id, now)) continue
    log(row.id, 'archive', before, store.get(row.id))
    applied++
  }

  // ② 语义合并：保留 keptId，其余并入（tombstone 软删除，merged_into 留痕）
  if (capOn('merge')) for (const g of sel.merge ?? []) {
    const kept = store.get(Number(g.keptId))
    if (!kept || kept.state !== 'active') continue
    const beforeKept = { ...kept }
    const fromIds: number[] = []
    for (const raw of g.mergedIds ?? []) {
      const away = store.get(Number(raw))
      if (!away || away.state !== 'active' || away.id === kept.id) continue
      const beforeAway = { ...away }
      store.forget(away.id, now)
      store.setMergedInto(away.id, kept.id, now)
      log(kept.id, 'merge', beforeKept, { mergedFrom: away.id, text: away.text })
      log(away.id, 'merge-away', beforeAway, { mergedInto: kept.id })
      fromIds.push(away.id)
    }
    if (!fromIds.length) continue
    store.setMergedFrom(kept.id, fromIds, now)
    applied++
  }

  // ③ 锚定补全：写入文件/主题锚点（rollback 用 before 快照还原为无锚点）
  if (capOn('anchor')) for (const a of sel.anchor ?? []) {
    const row = store.get(Number(a.id))
    if (!row) continue
    const before = { ...row }
    if (!store.setAnchor(row.id, { file: a.file ?? null, topic: a.topic ?? null }, now)) continue
    log(row.id, 'anchor', before, store.get(row.id))
    applied++
  }

  return { applied, auditIds }
}
