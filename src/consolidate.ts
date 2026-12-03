/**
 * R6 offline consolidation module (stories #42~#45；LLM 能力 T62/T73/T74/T75).
 * Runs ON DEMAND only (panel trigger / RPC) — never in the main loop.
 * Every change it makes is audited (audit_log, op='consolidate:<reason>')
 * and reversible via the existing rollback path (bug #45 / story #45).
 *
 * DSH-18 §2.11 LLM 使用点（本文件内 4 处）：
 *   3) 原文校验   purpose='memory-verify'  maxTokens 300  降级=规则近似
 *   4) 语义合并   purpose='memory-merge'   maxTokens 200  降级=Jaccard 规则
 *   5) 锚定主题   purpose='memory-anchor'  maxTokens 80   降级=不生成 topic
 *   6) 噪声层2    purpose='memory-noise'   maxTokens 60   降级=不标记
 * 统一 5s 超时 / JSON 校验 / 防编造 / 能力开关关闭时**不发生** LLM 调用（成本控制）。
 */
import type { MemoryStore, MemoryRow } from './store.ts'
import { extractFileAnchors } from './capture.ts'
import type { LlmCaller } from './llm-call.ts'
import { charLen, fabricatedTool } from './llm-guard.ts'
import { looksLikeInstruction, looksLikeStatement, looksLikeQuestion } from './noise.ts'
import {
  VERIFY_SYSTEM, MERGE_SYSTEM, ANCHOR_SYSTEM, NOISE_SYSTEM,
  buildVerifyInput, buildMergeInput, buildAnchorInput, buildNoiseInput,
} from './llm-prompts.ts'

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
  /** #42/T73: memories whose text diverged from their source transcript. */
  flagged: { id: number; reason: string }[]
  /** #43/T74: merges performed (kept id -> merged-away ids). */
  merged: { keptId: number; mergedIds: number[]; mergedText?: string }[]
  /** #44: low-value memories archived. */
  archived: number[]
  /** T62: anchor backfills (file/topic). */
  anchored: { id: number; file: string | null; topic: string | null }[]
  /** T75（§4.2 层2）: memories the LLM judged to be instruction/request noise. */
  noiseMarked: number[]
  /** #144：本轮实际完成层2 判定的条数 / 仍待判定条数（游标覆盖）。 */
  noiseChecked?: number
  noisePending?: number
  skipped: { id: number; reason: string }[]
}

/** 单批 LLM 调用上限（成本控制；开关关闭时整段不发生调用）。 */
const VERIFY_LLM_CAP = 20
const NOISE_LLM_CAP = 20
const MERGE_LLM_PAIR_CAP = 10
const ANCHOR_LLM_CAP = 20
/** §5.2：Jaccard 仅作候选预筛（0.3 起步，最终由 LLM 判断）；无 LLM 时退回 0.7。 */
const JACCARD_PREFILTER = 0.3
const JACCARD_FALLBACK = 0.7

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

/* ---------------- LLM 输出校验（结构 + 防编造） ---------------- */

interface VerifyVerdict { problem: '说错' | '漂移' | '过度概括' | '无'; suggested: string; reason: string }
function validateVerify(memoryText: string, transcript: string) {
  return (obj: Record<string, unknown>): VerifyVerdict | null => {
    const problem = String(obj['problem'] ?? '')
    if (!['说错', '漂移', '过度概括', '无'].includes(problem)) return null
    const suggested = typeof obj['suggested'] === 'string' ? obj['suggested'].trim() : ''
    const reason = typeof obj['reason'] === 'string' ? obj['reason'].trim() : ''
    if (problem === '无') return { problem: '无', suggested: '', reason: reason || '与原文一致' }
    if (!suggested || charLen(suggested) > 200 || !reason) return null
    if (fabricatedTool(`${suggested} ${reason}`, `${memoryText}\n${transcript}`)) return null
    return { problem: problem as VerifyVerdict['problem'], suggested, reason }
  }
}

interface MergeVerdict { isSame: boolean; merged: string }
function validateMerge(a: string, b: string) {
  return (obj: Record<string, unknown>): MergeVerdict | null => {
    const isSame = obj['isSame'] === true
    const merged = typeof obj['merged'] === 'string' ? obj['merged'].trim() : ''
    if (!isSame) return { isSame: false, merged: '' }
    if (!merged || charLen(merged) < 5 || charLen(merged) > 200) return null
    if (fabricatedTool(merged, `${a}\n${b}`)) return null
    return { isSame: true, merged }
  }
}

function validateAnchor(text: string) {
  return (obj: Record<string, unknown>): { topic: string | null } | null => {
    const topic = typeof obj['topic'] === 'string' ? obj['topic'].trim() : ''
    if (!topic) return { topic: null }
    if (charLen(topic) < 2 || charLen(topic) > 12) return null
    if (/[\s，。；、！？,.!?;:]/.test(topic)) return null
    if (fabricatedTool(topic, text)) return null
    return { topic }
  }
}

function validateNoise(text: string) {
  return (obj: Record<string, unknown>): { isInstruction: boolean; reason: string } | null => {
    if (typeof obj['isInstruction'] !== 'boolean') return null
    const reason = typeof obj['reason'] === 'string' ? obj['reason'].trim() : ''
    if (!reason) return null
    if (fabricatedTool(reason, text)) return null
    return { isInstruction: obj['isInstruction'], reason }
  }
}

/**
 * Run one consolidation batch（async：4 个能力可能各调 LLM，均 5s 超时 + 失败降级）。
 * @param caller 插件内 LLM 调用器；undefined = LLM 未启用/无路由 → 全部走规则降级
 */
export async function runConsolidation(
  store: MemoryStore,
  sessions: SessionLookup | undefined,
  now = Date.now(),
  apply = false,
  caller?: LlmCaller,
): Promise<ConsolidateResult> {
  const writing = apply
  const batchId = `consolidate-${now}`
  const result: ConsolidateResult = { batchId, checked: 0, flagged: [], merged: [], archived: [], anchored: [], noiseMarked: [], skipped: [] }
  const audit = (id: number, action: string, reason: string, before: unknown, after: unknown) => {
    if (writing) store.logAudit(id, `consolidate:${action}`, 'auto', before, after, now)
  }
  // bug#96 / §6.5.1 / §2.11.2：能力开关在后端生效；关闭的能力整段跳过（含 LLM 调用不发生）
  const switches = store.getConsolidationConfig().switches ?? {}
  const capOn = (key: string) => switches[key] !== false

  const active = store.activeMemories()

  // ---- #42 / T73 (R6.1): 原文校验——LLM 语义比对，失败退回规则近似 ----
  if (capOn('verify')) {
    let llmCalls = 0
    for (const m of active) {
      result.checked++
      if (!m.source_session) continue
      const session = sessions?.get(m.source_session)
      if (!session) { result.skipped.push({ id: m.id, reason: `来源会话 ${m.source_session.slice(0, 8)} 已不可读取` }); continue }
      const transcript = humanTextOf(session.snapshotEvents())
      if (!transcript) { result.skipped.push({ id: m.id, reason: '来源会话无人类消息' }); continue }
      if (caller && llmCalls < VERIFY_LLM_CAP) {
        llmCalls++
        const verdict = await caller.json({
          purpose: 'memory-verify', system: VERIFY_SYSTEM,
          input: buildVerifyInput(m.text, transcript), maxTokens: 300, temperature: 0.3,
        }, validateVerify(m.text, transcript))
        if (verdict) {
          if (verdict.problem !== '无') {
            const reason = `${verdict.problem}：${verdict.reason}（建议：${verdict.suggested}）`
            audit(m.id, 'verify', reason, m.text, { problem: verdict.problem, suggested: verdict.suggested })
            result.flagged.push({ id: m.id, reason })
          }
          continue
        }
        // LLM 失败 → 落到规则近似（T73 降级）
      }
      const sim = jaccard(m.text, transcript)
      if (sim < 0.15) {
        const reason = `与来源会话原文 token 重叠率 ${(sim * 100).toFixed(0)}%（<15%），疑似漂移或从一开始就错`
        audit(m.id, 'verify', reason, m.text, m.text)
        result.flagged.push({ id: m.id, reason })
      }
    }
  }

  // ---- T75 (§4.2 层2): 噪声语义判定——#144 只判定「未判定过」的条目（多轮覆盖全库） ----
  if (capOn('noise') && caller) {
    let calls = 0
    let checked = 0
    // 偏好/约定陈述豁免；noise_checked_at 非空表示已判定过（不重复消耗 LLM）
    const candidates = active.filter((m) => m.kind !== 'preference' && m.noise_checked_at == null)
    for (const m of candidates) {
      if (calls >= NOISE_LLM_CAP) break
      // #139/#140：能力陈述/约束禁忌（能改造…/请注意…/请勿…/可以处理…）不是指令，跳过并记已判定
      if (looksLikeStatement(m.text)) {
        if (writing) store.markNoiseChecked(m.id, now)
        checked++
        continue
      }
      // #136：委婉/口语化指令的规则兜底——LLM 漏判时仍按指令处理（如「能检查一下这个配置吗」）
      if (looksLikeInstruction(m.text)) {
        const before = store.get(m.id)
        const ok = writing ? store.markNoise(m.id, now) : true
        if (ok) {
          audit(m.id, 'noise', '规则兜底：委婉/口语化指令句式（层2）', before, store.get(m.id))
          result.noiseMarked.push(m.id)
          if (writing) store.markNoiseChecked(m.id, now)
          checked++
        }
        continue
      }
      // #175：纯疑问（**整句**为疑问且非指令）→ 归档（L2），不标噪声（§2.14.3②）
      if (looksLikeQuestion(m.text)) {
        const before = store.get(m.id)
        const ok = writing ? store.archive(m.id, now) : true
        if (ok) {
          audit(m.id, 'archive', '疑问句归档（L2，不计入噪声）', before, store.get(m.id))
          result.archived.push(m.id)
          if (writing) store.markNoiseChecked(m.id, now)
          checked++
        }
        continue
      }
      const judged = await caller.json({
        purpose: 'memory-noise', system: NOISE_SYSTEM,
        input: buildNoiseInput(m.text), maxTokens: 60, temperature: 0.2,
      }, validateNoise(m.text))
      calls++
      if (!judged) continue // LLM 失败：不记已判定，下轮重试
      if (writing) store.markNoiseChecked(m.id, now)
      checked++
      if (!judged.isInstruction) continue
      const before = store.get(m.id)
      const ok = writing ? store.markNoise(m.id, now) : true
      if (!ok) continue
      audit(m.id, 'noise', `语义判定为指令/请求（层2）：${judged.reason}`, before, store.get(m.id))
      result.noiseMarked.push(m.id)
    }
    result.noiseChecked = checked
    result.noisePending = Math.max(0, candidates.length - checked)
  }

  // 层2 判定为噪声的条目不参与后续合并/锚定/淘汰（§4.4 噪声三不）
  const afterNoise = store.activeMemories()
  const flaggedIds = new Set(result.flagged.map((f) => f.id))
  const noiseIds = new Set(result.noiseMarked)
  const pool = afterNoise.filter((m) => !noiseIds.has(m.id))

  // ---- #43 / T74 (R6.2): 语义合并——Jaccard 仅预筛，LLM 判断同一事实 + 合并表述 ----
  if (capOn('merge')) {
    const consumed = new Set<number>()
    const mergeable = (m: MemoryRow) => !consumed.has(m.id) && !flaggedIds.has(m.id) && !noiseIds.has(m.id)
    const pairs: { a: MemoryRow; b: MemoryRow; sim: number }[] = []
    for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        const sim = jaccard(pool[i].text, pool[j].text)
        if (sim >= JACCARD_PREFILTER) pairs.push({ a: pool[i], b: pool[j], sim })
      }
    }
    pairs.sort((x, y) => y.sim - x.sim)
    let llmPairs = 0
    for (const pair of pairs) {
      const a = store.get(pair.a.id); const b = store.get(pair.b.id)
      if (!a || !b || !mergeable(a) || !mergeable(b)) continue
      const applyMerge = (keep: MemoryRow, away: MemoryRow, mergedText: string, reason: string) => {
        const beforeKeep = store.get(keep.id)
        const beforeAway = store.get(away.id)
        if (writing && mergedText && mergedText !== keep.text) store.setMergedText(keep.id, mergedText, now)
        audit(keep.id, 'merge', reason, beforeKeep, { mergedFrom: away.id, text: away.text })
        // T92（§2.14.4⑥）：被取代 → archived + valid_to（不是 noise，也不是 tombstone）
        audit(away.id, 'merge-away', `已被 #${keep.id} 取代（归档，非噪声）`, beforeAway, { mergedInto: keep.id, supersededBy: keep.id })
        if (writing) { store.supersede(away.id, keep.id, now); store.setMergedFrom(keep.id, [away.id], now) }
        result.merged.push({ keptId: keep.id, mergedIds: [away.id], ...(mergedText ? { mergedText } : {}) })
        consumed.add(away.id)
      }
      if (caller && llmPairs < MERGE_LLM_PAIR_CAP) {
        llmPairs++
        const judged = await caller.json({
          purpose: 'memory-merge', system: MERGE_SYSTEM,
          input: buildMergeInput(a.text, b.text), maxTokens: 200, temperature: 0.2,
        }, validateMerge(a.text, b.text))
        if (judged) {
          if (judged.isSame) {
            const keep = a.text.length >= b.text.length ? a : b
            const away = keep.id === a.id ? b : a
            applyMerge(keep, away, judged.merged, `LLM 判定为同一事实（Jaccard=${pair.sim.toFixed(2)} 仅作预筛）：${judged.merged}`)
          }
          continue // LLM 明确判定不同 → 不合并
        }
        // LLM 失败 → 落到规则版（T74 降级）
      }
      if (pair.sim < JACCARD_FALLBACK) continue
      const keep = a.text.length >= b.text.length ? a : b
      const away = keep.id === a.id ? b : a
      applyMerge(keep, away, '', `合并重复记忆 #${away.id}（同一事实的不同表述，Jaccard≥0.7；来源链保留于本审计）`)
    }
  }

  // ---- T62 (story #46 锚定补全): 文件/符号用正则；主题用 LLM（失败=不生成 topic）----
  if (capOn('anchor')) {
    let anchorCalls = 0
    for (const m of store.memoriesWithoutAnchor()) {
      const files = extractFileAnchors(m.text)
      let topic: string | null = null
      if (caller && anchorCalls < ANCHOR_LLM_CAP) {
        anchorCalls++
        const judged = await caller.json({
          purpose: 'memory-anchor', system: ANCHOR_SYSTEM,
          input: buildAnchorInput(m.text), maxTokens: 80, temperature: 0.2,
        }, validateAnchor(m.text))
        topic = judged?.topic ?? null
      }
      if (!files.length && !topic) continue
      if (writing) store.setAnchor(m.id, { file: files[0] ?? null, topic })
      result.anchored.push({ id: m.id, file: files[0] ?? null, topic })
    }
  }

  // ---- #44 (R6.3): archive low-value by CONTENT quality (not time — decaySweep's lane) ----
  if (capOn('noise')) for (const m of active) {
    if (noiseIds.has(m.id)) continue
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
 * review = 原文校验项（登记核对结论，不自动改写正文）
 * archive = 低价值：软删除（store.archive）
 * noise = 语义噪声（T75）：标记 noise=1
 * merge = 语义合并组：保留 keptId，其余 tombstone + merged_into
 * anchor = 锚定补全：setAnchor
 */
export interface ConsolidateSelection {
  review?: number[]
  archive?: number[]
  noise?: number[]
  merge?: { keptId: number; mergedIds: number[]; mergedText?: string }[]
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

  // ④ 低价值：软删除（可由 rollback 恢复 state）
  if (capOn('noise')) for (const raw of sel.archive ?? []) {
    const row = store.get(Number(raw))
    if (!row || row.state !== 'active') continue
    const before = { ...row }
    if (!store.archive(row.id, now)) continue
    log(row.id, 'archive', before, store.get(row.id))
    applied++
  }

  // ④ 语义噪声（层2）：标记 noise=1（不参与注入/画像/整理）
  if (capOn('noise')) for (const raw of sel.noise ?? []) {
    const row = store.get(Number(raw))
    if (!row || row.state !== 'active') continue
    const before = { ...row }
    if (!store.markNoise(row.id, now)) continue
    log(row.id, 'noise', before, store.get(row.id))
    applied++
  }

  // ② 语义合并：保留 keptId，其余并入（tombstone 软删除，merged_into 留痕）
  if (capOn('merge')) for (const g of sel.merge ?? []) {
    const kept = store.get(Number(g.keptId))
    if (!kept || kept.state !== 'active') continue
    const beforeKept = { ...kept }
    // bug#105：面板路径也必须写回 LLM 合并表述（与自动整理一致）
    if (g.mergedText && g.mergedText !== kept.text) store.setMergedText(kept.id, g.mergedText, now)
    const fromIds: number[] = []
    for (const raw of g.mergedIds ?? []) {
      const away = store.get(Number(raw))
      if (!away || away.state !== 'active' || away.id === kept.id) continue
      const beforeAway = { ...away }
      // T92（§2.14.4⑥）：被取代 → archived + valid_to（不是 noise），并记 superseded-by
      store.supersede(away.id, kept.id, now)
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
