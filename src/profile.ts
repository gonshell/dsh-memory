/**
 * T48 (SPEC §2.2~§2.5): user/project profile aggregation.
 * SIX fixed slots (不可自由扩展，新增槽位必须改 SPEC 并评审)。
 * 约束②：noise 记忆不参与画像聚合。
 */
import type { MemoryRow } from './store.ts'

export interface SlotDef {
  slot_key: string
  name: string
  re: RegExp
  /** 从匹配中提取值（默认取第一个捕获组或整段匹配）。 */
  extract?: (m: RegExpMatchArray) => string
}

/** SPEC §2.2 固定槽位（正则与文档逐字一致）。 */
export const SLOTS: SlotDef[] = [
  { slot_key: 'lang', name: '语言偏好', re: /(中文|英文|English|Chinese)/i },
  { slot_key: 'pkg_mgr', name: '包管理器', re: /(pnpm|yarn|npm|cargo|pip|poetry)/i },
  { slot_key: 'test_fw', name: '测试框架', re: /(vitest|jest|pytest|mocha)/i },
  { slot_key: 'formatter', name: '格式化工具', re: /(biome|prettier|eslint|ruff|black)/i },
  { slot_key: 'style', name: '回答风格', re: /(简洁|详细|简短|展开|直接)/ },
  { slot_key: 'avoid', name: '禁忌项', re: /(?:不要|别用|禁止|避免)[^\n。；]{1,30}/ },
]

/** SPEC §3.3: project-only slots（在 6 槽位基础上） */
export const PROJECT_SLOTS: SlotDef[] = [
  { slot_key: 'tech_stack', name: '技术栈', re: /(SQLite|Node(?:\\.js)?|React|Vite|TypeScript|esbuild|pnpm|Vitest)/i },
  { slot_key: 'known_pit', name: '已知陷阱', re: /.*/ }, // kind='lesson' 的记忆
]

export interface ProfileSlot {
  slot_key: string
  name: string
  value: string
  evidence: number[]
  sessionCount: number
  latestAt: number
  confidence: 'strong' | 'weak'
  conflicts: string[]
}

export interface Profile {
  user: ProfileSlot[]
  projects: { scopeKey: string; name: string; slots: Record<string, string>[]; memories: number; anchoredFiles: number }[]
}

const IGNORED_KEY = 'profile_ignored'

/** SPEC §2.3: aggregate preference memories into the 6 fixed slots. */
export function aggregateProfile(
  rows: MemoryRow[],
  ignored: (slotKey: string) => boolean,
): Profile {
  const bySlot = new Map<string, Map<string, { evidence: Set<number>; sessions: Set<string>; latestAt: number }>>()
  for (const m of rows) {
    if (m.state !== 'active' || (m as { noise?: number }).noise) continue // 约束②：噪声不参与画像
    for (const slot of SLOTS) {
      if (ignored(slot.slot_key)) continue
      const match = m.text.match(slot.re)
      if (!match) continue
      const value = (slot.extract ? slot.extract(match) : match[1] ?? match[0]).trim()
      const values = bySlot.get(slot.slot_key) ?? new Map()
      const cur = values.get(value) ?? { evidence: new Set<number>(), sessions: new Set<string>(), latestAt: 0 }
      cur.evidence.add(m.id)
      if (m.source_session) cur.sessions.add(m.source_session)
      cur.latestAt = Math.max(cur.latestAt, m.updated_at)
      values.set(value, cur)
      bySlot.set(slot.slot_key, values)
    }
  }

  const user: ProfileSlot[] = []
  for (const slot of SLOTS) {
    if (ignored(slot.slot_key)) continue
    const values = bySlot.get(slot.slot_key)
    if (!values || values.size === 0) continue // SPEC §2.3.4：无值不显示
    const entries = [...values.entries()].map(([value, v]) => ({ value, ...v, sessionCount: v.sessions.size }))
    // SPEC §2.3.3：session_count>=2 → strong；多值矛盾取 latest；单值单会话 → weak
    entries.sort((a, b) => (b.sessionCount - a.sessionCount) || (b.latestAt - a.latestAt))
    const top = entries[0]
    const conflicts = entries.slice(1).filter((e) => e.sessionCount >= 2).map((e) => e.value)
    // BUG #61: 两个值都各在 2 个会话出现 = 真矛盾 → weak（触发待确定抽屉），
    // 不能取 latest 标 strong（用户会以为已确定）。
    const topConflict = conflicts.length >= 1
    const strong = top.sessionCount >= 2 && !topConflict
    user.push({
      slot_key: slot.slot_key, name: slot.name, value: top.value,
      evidence: [...top.evidence], sessionCount: top.sessionCount, latestAt: top.latestAt,
      confidence: strong ? 'strong' : 'weak',
      conflicts: conflicts.length ? conflicts : entries.length > 1 ? entries.slice(1).map((e) => e.value) : [],
    })
  }
  return { user, projects: [] }
}

/**
 * #114（审查 v0.14.22）：weak 槽位必须标注「（待确认）」；模板兜底也必须能过
 * validateProfileParagraph（长度 20~120 / 防编造 / 含待确认）——否则 LLM 关闭时 AC 不满足。
 */
function ensureMinLen(text: string, min: number, filler: string): string {
  let out = text.trim()
  if ([...out].length < min) out = out ? `${out}${filler}` : filler
  return out
}

/**
 * T94（story #63 AC2/AC4，治 bug #193）：按「；」整句拼接，超预算就丢弃整句，
 * 绝不按字符 slice —— 模型读到断头话比少一句更糟。
 */
export function joinCompleteSentences(parts: string[], budget: number): string {
  let out = ''
  for (const p of parts) {
    if (!p) continue
    const cand = out ? `${out}；${p}` : p
    if ([...cand].length <= budget) out = cand
    else break
  }
  return out
}

/** T94：不足 20 字时追加完整兜底句（仍受预算约束）；返回不超过 budget 的完整句。 */
function completeMinLen(text: string, budget: number, filler: string, min = 20): string {
  let out = text.trim()
  if (!out) return ''
  if ([...out].length < min) {
    const cand = `${out}；${filler}`
    if ([...cand].length <= budget) out = cand
  }
  return [...out].length <= budget ? out : ''
}

/** 用户画像空态（完整句，≥20 字；#115）。 */
export const EMPTY_USER_PROFILE_TEXT = '还没有足够证据形成用户画像，继续使用后会逐步补充偏好信息。'
/** 项目画像空态（完整句，≥20 字；#115）。 */
export const EMPTY_PROJECT_PROFILE_TEXT = '项目画像暂无足够记忆，后续使用中会自动补充技术栈与团队约定。'

/** T64/T94: 用户画像描述段（默认预算 120 字；整句截断）。 */
export function renderProfileParagraph(profile: ProfileSlot[], budget = 120): string {
  const parts: string[] = []
  const byKey = new Map(profile.map((p) => [p.slot_key, p]))
  const pkg = byKey.get('pkg_mgr')
  const avoid = byKey.get('avoid')
  // bug #203：模板兜底与 LLM 输出同一规则——weak 用「可能/倾向」自然措辞，禁止注释/括号
  const weak = (slot?: ProfileSlot) => slot?.confidence === 'weak'
  if (byKey.get('lang')) {
    const l = byKey.get('lang')!
    parts.push(`${weak(l) ? '可能' : ''}偏好${l.value}回答`)
  }
  if (pkg) {
    const avoidTxt = avoid?.value.match(/(npm|yarn|pnpm|cargo|pip)/i)?.[1]
    const pkgText = avoidTxt && pkg.value.toLowerCase() !== avoidTxt.toLowerCase()
      ? `用 ${pkg.value}，不要用 ${avoidTxt}`
      : `用 ${pkg.value} 管理依赖`
    parts.push(`${weak(pkg) ? '可能' : ''}${pkgText}`)
  }
  if (byKey.get('test_fw')) parts.push(`${weak(byKey.get('test_fw')) ? '可能' : ''}测试用 ${byKey.get('test_fw')!.value}`)
  if (byKey.get('formatter')) parts.push(`${weak(byKey.get('formatter')) ? '可能' : ''}格式化用 ${byKey.get('formatter')!.value}`)
  if (byKey.get('style')) parts.push(`${weak(byKey.get('style')) ? '回答风格可能偏向：' : '回答风格：'}${byKey.get('style')!.value}`)

  // #115：空画像不得以「；」开头/低于 20 字——给一句完整、可过校验的空态文案
  if (!parts.length) return EMPTY_USER_PROFILE_TEXT
  const text = joinCompleteSentences(parts, budget)
  return completeMinLen(text, budget, '其余偏好尚待更多证据确认')
}

/** #210 重订：画像项列表 → 描述段兜底（含手改值，整句截断；手改优先保留）。 */
export function renderItemsParagraph(items: { topic: string; value: string; source?: string }[], budget = 120): string {
  const manual = items.filter((it) => it.source === 'manual' && it.value).map((it) => it.value)
  const rest = items.filter((it) => it.source !== 'manual' && it.value).map((it) => it.value)
  const parts = [...new Set([...manual, ...rest])]
  const text = joinCompleteSentences(parts, budget)
  return completeMinLen(text, budget, '其余画像项尚待更多证据确认')
}

/** T72/T94（DSH-18 §2.4.4）: 项目画像描述段——默认 120 字、整句截断；已知陷阱优先保留。 */
export function renderProjectParagraph(labels: { name: string; value: string }[], pits: string[], budget = 120): string {
  const by = new Map(labels.map((l) => [l.name, l.value]))
  const parts: string[] = []
  const stack = by.get('技术栈')
  if (stack) parts.push(`项目用 ${stack}`)
  const conv = by.get('团队约定')
  if (conv) parts.push(conv)
  const pitPart = pits.length ? `注意：${pits[0]}` : ''
  if (pitPart) parts.push(pitPart)
  // #115：空项目画像同样给完整合规文案（≥20 字、不以「；」开头）
  if (!parts.length) return EMPTY_PROJECT_PROFILE_TEXT

  let picked = parts
  let text = joinCompleteSentences(picked, budget)
  // DSH-18 §2.4.4：已知陷阱必须保留 → 预算不够时先丢「团队约定」整句，再丢其它，最后至少保留陷阱
  if (pitPart && !text.includes(pitPart)) {
    picked = parts.filter((p) => p !== conv)
    text = joinCompleteSentences(picked, budget)
    if (!text.includes(pitPart) && [...pitPart].length <= budget) text = pitPart
  }
  return completeMinLen(text, budget, '该项目其它约定尚待更多记忆补充')
}

/** T93（bug #189 后共用）：把手改 override 应用到 6 槽位（human_edited → strong）。 */
export function applySlotOverrides(
  slots: ProfileSlot[],
  overrides: { group: string; topic: string; value: string }[],
): ProfileSlot[] {
  if (!overrides.length) return slots
  return slots.map((slot) => {
    const hit = overrides.find((o) => o.group === slot.slot_key && o.topic === '')
      ?? overrides.find((o) => o.group === slot.slot_key)
    return hit ? { ...slot, value: hit.value, confidence: 'strong' as const } : slot
  })
}

/** profile_ignored 表（SPEC §2.5 忽略操作）的内存态 helper（表在 store 建）。 */
export function ignoredFilter(rows: { slot_key: string }[]): (slotKey: string) => boolean {
  const set = new Set(rows.map((r) => r.slot_key))
  return (slotKey: string) => set.has(slotKey)
}

export { IGNORED_KEY }
