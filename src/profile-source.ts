/**
 * T93/T95（story #63）：画像数据源共享层。
 *
 * 目的：UI（rpc.getProfile / getProfileItems）、注入（profile-injection.ts）、
 * 候选池（profile-items.ts）对「6 槽位/项目槽位」必须使用同一口径，避免
 * 「UI 显示的候选」与「归纳/注入用的候选」是两批数据。
 */
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import type { MemoryRow } from './store.ts'
import type { ProfileLabel } from './profile-llm.ts'
import { renderProjectParagraph } from './profile.ts'

export interface ProfileOverrideRow { group: string; topic: string; value: string }

/** #194（用户 2026-12-05 决策）：同 scope_key 的 project/cwd/repo 视为同一项目。 */
export const PROFILE_PROJECT_SCOPES: readonly string[] = ['project', 'cwd', 'repo']

/** 归一化工作区路径（去尾 /，保留根）。 */
export function normalizeWorkspaceKey(path: string | undefined | null): string | undefined {
  if (!path) return undefined
  const p = String(path).trim()
  if (!p) return undefined
  let q = p.replace(/\/+$/, '') || '/'
  // #215：绝对路径 → 去尾斜杠 → 词法归一 → 解析符号链接（同一目录多种写法合并）
  if (q.startsWith('/')) {
    try { q = resolve(q) } catch { /* keep trimmed */ }
    try { q = realpathSync(q) } catch { /* 不存在/无权限：保留词法归一结果 */ }
    q = q.replace(/\/+$/, '') || '/'
  }
  return q
}

/** 判断单行是否属于指定项目（同 scope_key 的 project/cwd/repo）。 */
export function isProjectRow(row: { scope_type?: string; scope_key?: string | null }, scopeKey: string | undefined | null): boolean {
  const key = normalizeWorkspaceKey(scopeKey)
  if (!key || !row.scope_key) return false
  return PROFILE_PROJECT_SCOPES.includes(String(row.scope_type ?? '')) && normalizeWorkspaceKey(row.scope_key) === key
}

/** #207：画像描述/注入共用的记忆摘录（必须与 rpc 的 digest 完全同源）。 */
export function profileMemorySnippets<T extends { text: string; updated_at: number }>(rows: T[], limit = 3): string[] {
  return rows
    .slice()
    .sort((a, b) => b.updated_at - a.updated_at)
    .slice(0, limit)
    .map((r) => r.text.slice(0, 120))
}

/** 过滤出属于指定项目（同 scope_key 的 project/cwd/repo）的记忆行。 */
export function projectRowsForKey<T extends { scope_type?: string; scope_key?: string | null }>(rows: T[], scopeKey: string | undefined | null): T[] {
  const key = normalizeWorkspaceKey(scopeKey)
  if (!key) return []
  return rows.filter((r) => !!r.scope_key && PROFILE_PROJECT_SCOPES.includes(String(r.scope_type ?? '')) && normalizeWorkspaceKey(r.scope_key) === key)
}

export interface ProjectProfileSource {
  labels: ProfileLabel[]
  pits: string[]
  /** label → 真实来源记忆 id（技术栈按命中 token 并集；团队约定=包/测试/格式化命中行；已知陷阱=lesson 行） */
  labelEvidence: Record<string, number[]>
  /** 模板描述段（已按 120 字整句截断） */
  template: string
}

/** 手改 override 应用到「项目降级槽位」：topic/组名匹配（v0.14.65 语义，保持）。 */
function applyProjectLabelOverrides(labels: ProfileLabel[], overrides: ProfileOverrideRow[]): void {
  if (!overrides.length) return
  for (const l of labels) {
    const hit = overrides.find((o) => o.topic === l.name)
      ?? overrides.find((o) => o.group === l.name)
    if (hit) { l.value = hit.value; l.confidence = 'strong' }
  }
}

/**
 * 从项目级 active 记忆计算项目画像源（技术栈/团队约定/已知陷阱 + 真实证据 id）。
 * 纯同步、无 IO 之外依赖；rpc.projectDescSource 与注入共用。
 */
export function computeProjectProfile(rows: MemoryRow[], overrides: ProfileOverrideRow[] = []): ProjectProfileSource {
  const tech = new Map<string, number>()
  const pkgs = new Map<string, number>()
  const tests = new Map<string, number>()
  const fmts = new Map<string, number>()
  const pits: string[] = []
  const techIds = new Map<string, Set<number>>()
  const convIds = new Set<number>()
  const pitIds: number[] = []
  const pushTech = (token: string, id: number) => {
    const key = token.toLowerCase()
    const set = techIds.get(key) ?? new Set<number>()
    set.add(id); techIds.set(key, set)
    const canonical = [...tech.keys()].find((k) => k.toLowerCase() === key) ?? token
    tech.set(canonical, (tech.get(canonical) ?? 0) + 1)
  }
  for (const r of rows) {
    for (const m of r.text.matchAll(/(SQLite|FTS5|Node(?:\.js)?|React|Vite|TypeScript|esbuild|Cordis)/gi)) pushTech(m[1], r.id)
    const pkg = r.text.match(/(pnpm|yarn|npm|cargo|pip|poetry)/i); if (pkg) { pkgs.set(pkg[1], (pkgs.get(pkg[1]) ?? 0) + 1); convIds.add(r.id) }
    const tf = r.text.match(/(vitest|jest|pytest|mocha)/i); if (tf) { tests.set(tf[1], (tests.get(tf[1]) ?? 0) + 1); convIds.add(r.id) }
    const fmt = r.text.match(/(biome|prettier|eslint|ruff|black)/i); if (fmt) { fmts.set(fmt[1], (fmts.get(fmt[1]) ?? 0) + 1); convIds.add(r.id) }
    if (r.kind === 'lesson') { pits.push(r.text.slice(0, 120)); pitIds.push(r.id) }
  }
  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0)
  const labels: ProfileLabel[] = []
  if (tech.size) labels.push({ name: '技术栈', value: [...tech.keys()].join('、'), evidence: sum(tech), confidence: 'strong' })
  const conv: string[] = []
  if (pkgs.size) conv.push(`包管理用 ${[...pkgs.keys()].join('、')}`)
  if (tests.size) conv.push(`测试用 ${[...tests.keys()].join('、')}`)
  if (fmts.size) conv.push(`格式化用 ${[...fmts.keys()].join('、')}`)
  // #194：cwd/repo 团队约定类记忆（无 tech/pkg/test/fmt 关键词）也进入「团队约定」槽位/描述/注入
  const CONVENTION_RE = /(必须|不得|一律|统一|禁止|不允许|约定|提交前|每次|确保|要求|规范)/
  const convTexts: string[] = []
  for (const r of rows) {
    if (r.kind === 'lesson') continue // 已知陷阱走 pits
    // 已被 pkg/test/fmt 关键词覆盖的行不重复计入「约定：…」文本
    if (/(pnpm|yarn|npm|cargo|pip|poetry)/i.test(r.text) || /(vitest|jest|pytest|mocha)/i.test(r.text) || /(biome|prettier|eslint|ruff|black)/i.test(r.text)) continue
    if (!CONVENTION_RE.test(r.text)) continue
    // #199：按「；/。/」取完整子句，禁止按字符硬切（残句会进入 desc/注入，破坏 #193 整句保证）
    const clauses = r.text.split(/[；;。]/).map((x) => x.trim()).filter((x) => [...x].length >= 6)
    const complete = clauses.find((x) => [...x].length <= 60)
    if (!complete) continue
    convTexts.push(complete)
    convIds.add(r.id)
  }
  if (convTexts.length) conv.push(`约定：${[...new Set(convTexts)].slice(0, 2).join('；')}`)
  if (conv.length) labels.push({
    name: '团队约定', value: conv.join('、'),
    evidence: Math.max(1, sum(pkgs) + sum(tests) + sum(fmts) + convIds.size), confidence: 'strong',
  })
  if (pits.length) labels.push({ name: '已知陷阱', value: pits[0], evidence: pits.length, confidence: 'strong' })

  const labelEvidence: Record<string, number[]> = {}
  labelEvidence['技术栈'] = [...new Set([...tech.keys()].flatMap((t) => [...(techIds.get(t.toLowerCase()) ?? [])]))]
  labelEvidence['团队约定'] = [...convIds]
  labelEvidence['已知陷阱'] = [...new Set(pitIds)]
  applyProjectLabelOverrides(labels, overrides)
  return { labels, pits, labelEvidence, template: renderProjectParagraph(labels, pits) }
}
