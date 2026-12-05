/**
 * T97~T99（story#39 R5.2）：画像→规则沉淀。
 * - 触发/证据/去重/写入：确定性硬门；
 * - LLM 仅参与「已通过硬门的候选簇」的规则措辞/理由（rule-llm.ts，校验失败回退模板）；
 * - 只写白名单 .md 的 dsh-memory 标记段内，段外字节断言；采纳/回滚入 audit_log。
 */
import { closeSync, existsSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { reconstructabilityReason } from './extract.ts'
import type { MemoryStore, RuleProposalRow } from './store.ts'
import { induceRuleLine, type RuleLlmSuggestion } from './rule-llm.ts'

export const RULE_BEGIN = '<!-- dsh-memory:begin rules -->'
export const RULE_END = '<!-- dsh-memory:end rules -->'
export const RULE_TARGETS = ['AGENTS.md', 'docs/AGENTS.md', 'docs/CONVENTIONS.md'] as const

export interface RuleTarget { root: string; rel: string; abs: string }
export interface RuleCluster { ids: number[]; texts: string[]; sessions: string[]; representative: string }
export interface PublicRuleProposal {
  id: number; target_file: string; anchor_section: string; op: string; diff: string; reason: string
  evidence: number[]; evidence_count: number; session_count: number; rule_line: string; rule_hash: string
  source: string; status: string; batch_id: string; created_at: number
}

function tokenize(text: string): Set<string> {
  const s = String(text ?? '').toLowerCase()
  const out = new Set<string>()
  for (const w of s.match(/[a-z0-9_]+/g) ?? []) out.add(w)
  for (const run of s.match(/[\u4e00-\u9fff]+/g) ?? []) {
    if (run.length === 1) out.add(run)
    else for (let i = 0; i + 1 < run.length; i++) out.add(run.slice(i, i + 2))
  }
  return out
}
export function jaccard(a: string, b: string): number {
  const A = tokenize(a), B = tokenize(b)
  if (!A.size || !B.size) return 0
  let inter = 0
  for (const x of A) if (B.has(x)) inter++
  return inter / (A.size + B.size - inter)
}

/** 规则行规范化：去常见前缀/列表符、单行化、去句末标点；超长按完整子句取；无法保证完整则 null。 */
export function normalizeRuleLine(text: string): string | null {
  let s = String(text ?? '').replace(/\s+/g, ' ').trim()
  s = s.replace(/^[-*]\s+/, '')
  s = s.replace(/^(团队约定|项目约定|约定)(（[^）]*）)?\s*[:：]\s*/, '')
  s = s.replace(/[。；;，,、\s]+$/, '').trim()
  if (!s || [...s].length < 4) return null
  if ([...s].length <= 120) return s
  const clauses = s.split(/[；;。]/).map((x) => x.trim()).filter((x) => [...x].length >= 4 && [...x].length <= 120)
  return clauses[0] ?? null
}

export function ruleHash(rel: string, line: string, projectRoot = ''): string {
  const norm = line.toLowerCase().replace(/[\s\p{P}]/gu, '')
  // P3：hash 含 project_root，避免跨项目同内容被全局去重/denylist 抑制
  return createHash('sha1').update(`${projectRoot}|${rel}|${norm}`).digest('hex')
}

/** 目标文件选择：白名单、存在、非软链、realpath 在 projectRoot 下、.md。 */
export function pickRuleTarget(projectRoot: string | undefined | null): RuleTarget | null {
  if (!projectRoot) return null
  try {
    const root0 = resolve(String(projectRoot))
    if (!existsSync(root0) || !statSync(root0).isDirectory()) return null
    const root = realpathSync(root0)
    for (const rel of RULE_TARGETS) {
      const abs0 = resolve(root, rel)
      if (!existsSync(abs0)) continue
      const st = lstatSync(abs0)
      if (st.isSymbolicLink() || !st.isFile()) continue
      if (extname(abs0).toLowerCase() !== '.md') continue
      const abs = realpathSync(abs0)
      if (!(abs === root || abs.startsWith(root + sep))) continue
      return { root, rel, abs }
    }
  } catch { /* fail-open */ }
  return null
}

export interface RuleSection { raw: string; inner: string; beginIdx: number; endIdx: number }
export function readRuleSection(abs: string): RuleSection | null {
  try {
    const raw = readFileSync(abs, 'utf8')
    const beginIdx = raw.indexOf(RULE_BEGIN)
    const endIdx = raw.indexOf(RULE_END)
    if (beginIdx < 0 || endIdx < 0 || endIdx < beginIdx) return null
    return { raw, inner: raw.slice(beginIdx + RULE_BEGIN.length, endIdx), beginIdx, endIdx }
  } catch { return null }
}

function atomicWrite(abs: string, content: string): void {
  const tmp = join(dirname(abs), `.dsh-rule-${process.pid}-${Date.now()}.tmp`)
  writeFileSync(tmp, content, 'utf8')
  const fd = openSync(tmp, 'r+')
  try { fsyncSync(fd) } finally { closeSync(fd) }
  renameSync(tmp, abs)
}

/** 确定性候选聚簇：只保留非可重建文本，Jaccard≥0.7 归簇。 */
export function clusterRuleCandidates(rows: { id: number; text: string; source_session?: string | null }[]): RuleCluster[] {
  const usable = rows.filter((r) => r.text && [...r.text].length >= 6 && reconstructabilityReason(r.text) === null)
  const clusters: { rep: string; items: typeof usable }[] = []
  for (const r of usable) {
    const hit = clusters.find((c) => jaccard(c.rep, r.text) >= 0.7)
    if (hit) hit.items.push(r)
    else clusters.push({ rep: r.text, items: [r] })
  }
  return clusters.map((c) => ({
    rep: c.rep, items: c.items,
    ids: c.items.map((r) => r.id),
    texts: c.items.map((r) => r.text),
    sessions: [...new Set(c.items.map((r) => String(r.source_session ?? '')).filter(Boolean))],
  })).map((c) => ({ ids: c.ids, texts: c.texts, sessions: c.sessions, representative: c.rep }))
}

function diffHeader(rel: string): string {
  return `--- a/${rel}\n+++ b/${rel}\n@@ ${RULE_BEGIN} @@\n`
}

function buildDiff(target: RuleTarget, line: string): { op: 'rule_add' | 'rule_modify'; diff: string; anchor: string } {
  const section = readRuleSection(target.abs)
  const existing = section
    ? section.inner.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
    : []
  const same = existing.find((x) => jaccard(x.replace(/^[-*]\s+/, ''), line) >= 0.7)
  const anchor = `${target.rel} › dsh-memory 标记段`
  if (same) {
    // P3：段内已有行可能自带 "- " 列表符，diff 只保留一个 "-"
    const oldLine = same.replace(/^[-*]\s+/, '')
    return { op: 'rule_modify', diff: `${diffHeader(target.rel)}-${oldLine}\n+${line}\n`, anchor }
  }
  return { op: 'rule_add', diff: `${diffHeader(target.rel)}+${line}\n`, anchor }
}

function reasonFor(cluster: RuleCluster): string {
  if (cluster.sessions.length >= 2) return `在 ${cluster.sessions.length} 个不同会话中一致出现，建议固化为规则。`
  return `近期重复出现 ${cluster.ids.length} 次，建议固化为规则。`
}

function publicProposal(row: RuleProposalRow): PublicRuleProposal {
  let evidence: number[] = []
  try { evidence = JSON.parse(row.evidence) as number[] } catch { evidence = [] }
  return {
    id: row.id, target_file: row.target_file, anchor_section: row.anchor_section, op: row.op,
    diff: row.diff, reason: row.reason, evidence: Array.isArray(evidence) ? evidence : [],
    evidence_count: row.evidence_count, session_count: row.session_count, rule_line: row.rule_line,
    rule_hash: row.rule_hash, source: row.source, status: row.status, batch_id: row.batch_id, created_at: row.created_at,
  }
}

export interface GenerateRuleOptions {
  projectRoot: string
  now?: number
  minEvidence?: number
  minSessions?: number
  cooldownDays?: number
  llm?: { enabled: boolean; ctx: unknown; route: { provider?: string; model?: string; timeoutMs?: number } | null }
}

export async function generateRuleProposals(store: MemoryStore, opts: GenerateRuleOptions): Promise<{ proposals: PublicRuleProposal[]; adopted: PublicRuleProposal[] }> {
  const now = opts.now ?? Date.now()
  const minEvidence = opts.minEvidence ?? 3
  const minSessions = opts.minSessions ?? 2
  const cooldownMs = (opts.cooldownDays ?? 7) * 86_400_000
  const target = pickRuleTarget(opts.projectRoot)
  if (!target) return { proposals: [], adopted: [] }
  const rows = store.activeMemories()
    .filter((m) => !m.noise && !m.valid_to && ['preference', 'lesson', 'semantic'].includes(m.kind))
    .map((m) => ({ id: m.id, text: m.text, source_session: m.source_session }))
  const clusters = clusterRuleCandidates(rows)
    .filter((c) => c.ids.length >= minEvidence && c.sessions.length >= minSessions)
    .slice(0, 10)
  const existingTargets: string[] = [...RULE_TARGETS].filter((rel) => pickRuleTargetForRel(opts.projectRoot, rel) !== null)
  for (const cluster of clusters) {
    const templateLine = normalizeRuleLine(cluster.representative)
    if (!templateLine) continue
    const hash = ruleHash(target.rel, templateLine, target.root)
    if (store.isRuleDenylisted(hash)) continue
    const prev = store.ruleProposalByHash(hash)
    if (prev && (prev.status === 'pending' || prev.status === 'adopted')) continue
    if (prev && now - prev.created_at < cooldownMs) continue
    let chosen: { line: string; target: string; reason: string; evidence: number[]; source: 'llm' | 'template' } =
      { line: templateLine, target: target.rel, reason: reasonFor(cluster), evidence: cluster.ids, source: 'template' }
    if (opts.llm?.enabled && opts.llm.route) {
      const sug: RuleLlmSuggestion | null = await induceRuleLine(opts.llm.ctx, { ids: cluster.ids, texts: cluster.texts }, existingTargets, opts.llm.route)
      // #200：LLM 选择不存在/不可用目标时回退模板（不能丢弃合格簇）
      if (sug && existingTargets.includes(sug.target)) {
        chosen = { line: sug.rule_line, target: sug.target, reason: sug.reason, evidence: sug.evidence_ids, source: 'llm' }
      }
    }
    // LLM 目标可能与模板不同 → 以实际目标文件重建 diff/hash（确保 hash 与 target 一致）
    let chosenTarget = pickRuleTargetForRel(opts.projectRoot, chosen.target)
    if (!chosenTarget) {
      // 兜底回退模板 target/line（理论上 existingTargets 已过滤，仍防御）
      chosen = { line: templateLine, target: target.rel, reason: reasonFor(cluster), evidence: cluster.ids, source: 'template' }
      chosenTarget = target
    }
    const chosenHash = ruleHash(chosenTarget.rel, chosen.line, chosenTarget.root)
    if (store.isRuleDenylisted(chosenHash)) continue
    const prev2 = store.ruleProposalByHash(chosenHash)
    if (prev2 && (prev2.status === 'pending' || prev2.status === 'adopted')) continue
    if (prev2 && now - prev2.created_at < cooldownMs) continue
    const { op, diff, anchor } = buildDiff(chosenTarget, chosen.line)
    store.insertRuleProposal({
      target_file: chosenTarget.rel, project_root: chosenTarget.root, anchor_section: anchor, op, diff,
      reason: chosen.reason, evidence: chosen.evidence, evidence_count: chosen.evidence.length,
      session_count: cluster.sessions.length, rule_hash: chosenHash, rule_line: chosen.line, source: chosen.source,
    }, now)
  }
  // 同一 projectRoot 下所有白名单文件（LLM 可能选 docs/AGENTS.md 等）都返回
  const pending = store.ruleProposalsByStatus('pending').filter((p) => p.project_root === target.root).map(publicProposal)
  const adopted = store.ruleProposalsByStatus('adopted').filter((p) => p.project_root === target.root).map(publicProposal)
  return { proposals: pending, adopted }
}

function pickRuleTargetForRel(projectRoot: string, rel: string): RuleTarget | null {
  if (!(RULE_TARGETS as readonly string[]).includes(rel)) return null
  const root = pickRuleTarget(projectRoot)
  if (!root) return null
  const abs0 = resolve(root.root, rel)
  if (!existsSync(abs0)) return null
  const st = lstatSync(abs0)
  if (st.isSymbolicLink() || !st.isFile() || extname(abs0).toLowerCase() !== '.md') return null
  const abs = realpathSync(abs0)
  if (!(abs === root.root || abs.startsWith(root.root + sep))) return null
  return { root: root.root, rel, abs }
}

export interface RuleOpResult { ok: boolean; code?: string; message?: string; batchId?: string; beforeSection?: string; afterSection?: string; alreadyRolledBack?: boolean }

export function adoptRuleProposal(store: MemoryStore, id: number, now = Date.now()): RuleOpResult {
  const row = store.ruleProposalById(Number(id))
  if (!row) return { ok: false, code: 'NOT_FOUND', message: '规则提议不存在' }
  if (row.status !== 'pending') return { ok: false, code: 'ALREADY_ADOPTED', message: '该提议已处理' }
  const target = pickRuleTargetForRel(row.project_root, row.target_file)
  if (!target) return { ok: false, code: 'BAD_TARGET', message: '目标文件不在白名单/工作区内' }
  const section = readRuleSection(target.abs)
  // AC39-4：标记段不存在 → 不创建、不追加、不写文件
  if (!section) return { ok: false, code: 'NO_MARKER', message: '请在目标文件先加入 dsh-memory 标记段后重试' }
  const adds: string[] = []
  const removals: string[] = []
  for (const line of row.diff.split(/\r?\n/)) {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) continue
    if (line.startsWith('+')) adds.push(line.slice(1).trim())
    else if (line.startsWith('-')) removals.push(line.slice(1).trim())
  }
  // #202：diff 的 - 行已去列表符（显示修复），匹配段内行时两边都规范化去列表符
  const normLine = (x: string) => x.replace(/^[-*]\s+/, '').trim()
  let lines = section.inner.split(/\r?\n/)
  if (removals.length) lines = lines.filter((l) => !removals.includes(normLine(l)))
  let inner = lines.join('\n')
  if (inner && !inner.endsWith('\n')) inner += '\n'
  for (const a of adds) if (a && !inner.split(/\r?\n/).map(normLine).includes(normLine(a))) inner += `${a}\n`
  const newRaw = section.raw.slice(0, section.beginIdx + RULE_BEGIN.length) + inner + section.raw.slice(section.endIdx)
  const headLen = section.beginIdx + RULE_BEGIN.length
  if (newRaw.slice(0, headLen) !== section.raw.slice(0, headLen) || newRaw.slice(-(section.raw.length - section.endIdx)) !== section.raw.slice(section.endIdx)) {
    return { ok: false, code: 'OUTSIDE_CHANGED', message: '段外字节校验失败，已取消写入' }
  }
  try {
    atomicWrite(target.abs, newRaw)
  } catch (err) {
    return { ok: false, code: 'WRITE_FAILED', message: err instanceof Error ? err.message : String(err) }
  }
  const batchId = `rule-${now}-${row.id}`
  const evidence = (() => { try { return JSON.parse(row.evidence) as number[] } catch { return [] } })()
  store.logAuditBatch(evidence[0] ?? 0, 'rule_adopt', 'manual',
    { file: row.target_file, section: section.inner }, { file: row.target_file, section: inner }, batchId, now)
  store.resolveRuleProposal(row.id, 'adopted', batchId, now)
  return { ok: true, batchId, beforeSection: section.inner, afterSection: inner }
}

export function rollbackRuleAdopt(store: MemoryStore, batchId: string, now = Date.now()): RuleOpResult {
  const audits = store.auditsByBatch(batchId).filter((a) => a.op === 'rule_adopt')
  if (!audits.length) return { ok: false, code: 'NOT_FOUND', message: '未找到该批次的采纳记录' }
  const adopt = audits[0]
  let before: { file?: string; section?: string } = {}
  try { before = JSON.parse(adopt.before ?? '{}') as { file?: string; section?: string } } catch { /* ignore */ }
  const fileRel = String(before.file ?? '')
  const prop = store.ruleProposalsByStatus('adopted').find((p) => p.batch_id === batchId)
  const projectRoot = prop?.project_root ?? ''
  const target = pickRuleTargetForRel(projectRoot, fileRel)
  if (!target) return { ok: false, code: 'BAD_TARGET', message: '目标文件不可用' }
  const section = readRuleSection(target.abs)
  if (!section) return { ok: false, code: 'NO_MARKER', message: '目标文件标记段不存在' }
  const targetInner = String(before.section ?? '')
  if (section.inner === targetInner) return { ok: true, alreadyRolledBack: true }
  const newRaw = section.raw.slice(0, section.beginIdx + RULE_BEGIN.length) + targetInner + section.raw.slice(section.endIdx)
  const headLen = section.beginIdx + RULE_BEGIN.length
  if (newRaw.slice(0, headLen) !== section.raw.slice(0, headLen) || newRaw.slice(-(section.raw.length - section.endIdx)) !== section.raw.slice(section.endIdx)) {
    return { ok: false, code: 'OUTSIDE_CHANGED', message: '段外字节校验失败，已取消写入' }
  }
  try { atomicWrite(target.abs, newRaw) } catch (err) {
    return { ok: false, code: 'WRITE_FAILED', message: err instanceof Error ? err.message : String(err) }
  }
  store.logAuditBatch(adopt.memory_id, 'rollback', 'manual',
    { file: fileRel, section: section.inner }, { file: fileRel, section: targetInner }, batchId, now)
  return { ok: true, batchId, beforeSection: section.inner, afterSection: targetInner }
}

export function rejectRuleProposal(store: MemoryStore, id: number, deny = false, now = Date.now()): RuleOpResult {
  const row = store.ruleProposalById(Number(id))
  if (!row) return { ok: false, code: 'NOT_FOUND', message: '规则提议不存在' }
  if (row.status !== 'pending') return { ok: false, code: 'ALREADY_DECIDED', message: '该提议已处理' }
  store.resolveRuleProposal(row.id, 'rejected', '', now)
  if (deny) {
    store.denylistRule(row.rule_hash, row.target_file, row.reason, now)
    const evidence = (() => { try { return JSON.parse(row.evidence) as number[] } catch { return [] } })()
    store.logAuditBatch(evidence[0] ?? 0, 'rule_denylist', 'manual', null, { rule_hash: row.rule_hash, target: row.target_file }, `rule-deny-${now}-${row.id}`, now)
  }
  return { ok: true }
}

export function revokeRuleDenylist(store: MemoryStore, hash: string, now = Date.now()): RuleOpResult {
  if (!store.isRuleDenylisted(hash)) return { ok: false, code: 'NOT_FOUND', message: '该记录不在 denylist' }
  store.removeRuleDenylist(hash)
  store.logAuditBatch(0, 'rule_denylist_revoke', 'manual', { rule_hash: hash }, null, `rule-revoke-${now}`, now)
  return { ok: true }
}

export function listRuleDenylist(store: MemoryStore) {
  return { items: store.ruleDenylist() }
}
