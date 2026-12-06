/**
 * T89（DSH-18 §2.14.1/§2.14.4①）：画像项由 LLM 归纳（6 固定槽位降级为兼容分组）。
 *
 * 输入：active 且 noise=0 且 valid_to IS NULL 的记忆（每条截断 200 字，最多 50 条，按 value_score 降序）
 * 输出：{"items":[{"topic","value","group","evidence_ids":[int],"confidence"}]}
 * 降级：失败 → 6 槽位正则聚合（group=槽位名，topic=''）
 * 校验：单项丢弃（不整批失败）；evidence 必须在输入集合内（防编造）；非法 group → other
 */
import { createHash } from 'node:crypto'
import { aggregateProfile } from './profile.ts'
import type { MemoryRow } from './store.ts'
import { sanitizeLlmText } from './profile-llm.ts'

export type ItemGroup = 'lang' | 'pkg_mgr' | 'test_fw' | 'formatter' | 'style' | 'avoid' | 'other'
export const ITEM_GROUPS: readonly ItemGroup[] = ['lang', 'pkg_mgr', 'test_fw', 'formatter', 'style', 'avoid', 'other']
export const PROFILE_ITEM_LIMIT = 8

/** #210（DSH-18 §2.14.6）：画像项 topic 不得为空；LLM/fallback 未给出时按 group 回填。 */
export const DEFAULT_TOPIC: Record<string, string> = {
  lang: '语言偏好', pkg_mgr: '包管理器', test_fw: '测试框架', formatter: '格式化工具',
  style: '风格', avoid: '禁忌项', other: '其他',
}
export function defaultTopic(group: string): string { return DEFAULT_TOPIC[group] ?? '其他' }

/** #204 真机：画像项 LLM 超时 = max(6s, 配置 llmTimeoutMs)——50 条记忆/8 项在慢模型上 6s 会 abort。 */
export function profileItemsTimeoutMs(configured?: number): number {
  const n = Number(configured)
  return Math.max(6000, Number.isFinite(n) && n > 0 ? n : 0)
}
export const PROFILE_BUDGET_CHARS = 600
export const PROFILE_ITEMS_MAX_INPUT = 50
export const PROFILE_ITEMS_INPUT_CHARS = 200

export interface ProfileItem {
  topic: string
  value: string
  group: ItemGroup
  evidence_ids: number[]
  confidence: 'strong' | 'weak'
  updated_at: number
  /** #210：来源（手改项标记为 manual，参与注入/排序/上限保护）。 */
  source?: 'llm' | 'manual'
}

/**
 * T95（story #63 AC8 / bug #192）：L2「其他重要认知」候选池。
 * 口径与 rpc.getProfile().other 完全一致（共享本函数）：
 * active + !noise + !valid_to + kind∈{preference,lesson,semantic} + value_score≥0.6 + 未被槽位值覆盖。
 */
export function selectOtherCandidates(rows: MemoryRow[], coveredValues: string[], limit = 5): MemoryRow[] {
  const covered = coveredValues.filter((v) => v && [...v].length >= 2)
  return rows
    .filter((r) => r.state === 'active' && !r.noise && !r.valid_to)
    .filter((r) => r.kind === 'preference' || r.kind === 'lesson' || r.kind === 'semantic')
    .filter((r) => (r.value_score ?? 0) >= 0.6)
    .filter((r) => !covered.some((v) => r.text.includes(v)))
    .sort((a, b) => b.updated_at - a.updated_at)
    .slice(0, limit)
}

/**
 * T89/T95：输入记忆（每条截断 200 字、最多 50 条、按 value_score 降序）。
 * T95：保证 L2 other 候选进入输入（若不足 limit 追加；已满则替换尾部非候选项），
 * 避免高价值长尾记忆被 50 条普通记忆挤掉；返回排序把 other 候选放后段便于阅读。
 */
export function selectProfileItemInput(
  rows: MemoryRow[],
  limit = PROFILE_ITEMS_MAX_INPUT,
  coveredValues?: string[],
): MemoryRow[] {
  const active = rows.filter((r) => r.state === 'active' && !r.noise && !r.valid_to)
  const normal = [...active]
    .sort((a, b) => (b.value_score ?? 0) - (a.value_score ?? 0) || b.updated_at - a.updated_at)
    .slice(0, limit)
  // coveredValues 未提供时按 6 槽位现算（与 UI 同源；rpc 调用会显式传入）
  const covered = coveredValues ?? aggregateProfile(active, () => false).user
    .map((s) => s.value).filter((v) => v && [...v].length >= 2)
  const others = selectOtherCandidates(active, covered, 5)
  const otherIds = new Set(others.map((r) => r.id))
  const chosen = new Map<number, MemoryRow>(normal.map((r) => [r.id, r]))
  for (const o of others) {
    if (chosen.has(o.id)) continue
    if (chosen.size < limit) { chosen.set(o.id, o); continue }
    // 已满：从尾部替换一个非 other 候选项（确定性）
    for (let i = normal.length - 1; i >= 0; i--) {
      const victim = normal[i]
      if (!otherIds.has(victim.id) && chosen.has(victim.id)) { chosen.delete(victim.id); chosen.set(o.id, o); break }
    }
  }
  return [...chosen.values()]
    .sort((a, b) => (otherIds.has(a.id) ? 1 : 0) - (otherIds.has(b.id) ? 1 : 0)
      || (b.value_score ?? 0) - (a.value_score ?? 0) || b.updated_at - a.updated_at)
    .slice(0, limit)
}

/** 输入文本（供 LLM 与防编造比对）。 */
export function buildProfileItemsInput(rows: MemoryRow[]): string {
  const lines = rows.map((r) => `- [${r.id}] ${[...r.text].slice(0, PROFILE_ITEMS_INPUT_CHARS).join('')}`)
  return `【记忆清单】\n${lines.join('\n')}\n\n请归纳出画像项（最多 ${PROFILE_ITEM_LIMIT} 项）。`
}

/** source_digest：记忆集合指纹（id+updated_at+nose 排序哈希）+ prompt 版本 + 上限。 */
export function profileItemsDigest(rows: MemoryRow[], kind: string, scopeKey = ''): string {
  const ids = rows.map((r) => `${r.id}:${r.updated_at}`).sort()
  return createHash('sha256')
    .update(JSON.stringify({ kind, scopeKey, ids, v: PROFILE_ITEMS_PROMPT_VERSION, limit: PROFILE_ITEM_LIMIT }))
    .digest('hex').slice(0, 16)
}

export const PROFILE_ITEMS_PROMPT_VERSION = 4

export const PROFILE_ITEMS_SYSTEM = `你负责从「记忆清单」提炼出用户/项目画像项，供 AI 助手在回答前阅读。

【核心原则】提炼优于归纳，归纳优于精简。
- 提炼：从具体事件中抽出可复用的抽象结论（如多次提到 pnpm → 提炼为"偏好 pnpm"）。
- 归纳：把多条同类记忆合成一个画像项（如"用 pnpm"与"别用 npm"合并为一项）。
- 精简：只在确实重复或完全无信息量时才裁剪，不要为了"看起来干净"而主动少归纳。
- 清单里的每一条稳定偏好、决策、约定、环境信息都应落到某个画像项上。
- 请认真区别内容，不是画像的内容不要归纳。

【规则】
1. 只使用清单里的信息，禁止添加清单之外的内容。
2. 每项给出：topic（主题词 2~12 字）、value（值 1~60 字）、group（分组）、evidence_ids（支撑记忆 id）、confidence。
3. group 只能取：lang / pkg_mgr / test_fw / formatter / style / avoid / other（都不合适就用 other）。
4. evidence_ids 必须是清单里真实存在的 id，至少 1 个；不要把不存在的 id 写进来。
5. 重复主题合并成一项；同一主题以最新/证据最多的为准。
6. 清单中不属于 6 个兼容分组的主题，若值得长期记住，可归入 group=other，topic 用 2~12 字自定义词（如「API约定」「数据库操作」）；不要因为不在固定分组就丢弃。
7. 只有当清单里确实没有任何关于用户的稳定信息时，才输出空数组；有一条相关内容就要归纳。
8. 提炼优于归纳，归纳优于精简：清单里的每一条稳定偏好、决策、约定、环境信息都应落到某个画像项上。
9. 请认真区别内容，不是画像的内容不要归纳。
   典型不是画像的内容：一次性请求（"帮我改第3行"）、问句试探（"这个能用吗"）、过程叙述（"我先试了A又试了B"）、工具原始输出与凭据、对助手的临时指令（"现在开始做X"）。
10. 只输出 JSON，不要解释、不要代码块：
{"items":[{"topic":"主数据库","value":"PostgreSQL","group":"other","evidence_ids":[12,18],"confidence":"strong"}]}
最多 ${PROFILE_ITEM_LIMIT} 项（与注入预算一致），但在这个上限内应尽量填满：有 10 条可归纳的记忆，就应该产出 5~8 项，而不是 2 项。`

/** 校验（单项丢弃）：返回合法项列表（非法项直接跳过）。 */
export function validateProfileItems(obj: Record<string, unknown>, inputIds: ReadonlySet<number>): ProfileItem[] | null {
  const list = obj.items
  if (!Array.isArray(list)) return null
  const out: ProfileItem[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const m = raw as Record<string, unknown>
    // #188：LLM 泄漏的 think/控制标签先剥离；清洗后仍含标签或为空则丢弃该项
    const value = sanitizeLlmText(typeof m.value === 'string' ? m.value : '').trim()
    if ([...value].length < 1 || [...value].length > 60) continue // value 1~60 字
    const groupRaw = typeof m.group === 'string' ? m.group : ''
    const group: ItemGroup = (ITEM_GROUPS as readonly string[]).includes(groupRaw) ? groupRaw as ItemGroup : 'other'
    // #210：topic 可缺失/为空；非法长度也回填默认名，不再丢整项
    const rawTopic = sanitizeLlmText(typeof m.topic === 'string' ? m.topic : '').trim().replace(/\s+/g, ' ')
    const topic = (() => {
      const n = [...rawTopic].length
      return n >= 2 && n <= 12 ? rawTopic : defaultTopic(group)
    })()
    const idsRaw = Array.isArray(m.evidence_ids) ? m.evidence_ids : []
    const ids = idsRaw.map((x) => Number(x)).filter((x) => Number.isInteger(x) && inputIds.has(x))
    if (!ids.length || ids.length !== idsRaw.length) continue // 防编造：任一 id 不在输入集合内 → 整项丢
    const confRaw = m.confidence === 'strong' ? 'strong' : 'weak'
    out.push({ topic, value, group, evidence_ids: [...new Set(ids)], confidence: confRaw, updated_at: Date.now() })
  }
  return out
}

/** 合并同 (group, topic)：evidence 并集、confidence 取高、value 取更长（信息更多）。 */
/** #188-P3-2 / v0.14.63-P3：缓存命中或读路径统一清洗（旧 items 缓存可能含 LLM 泄漏标签）。 */
export function sanitizeProfileItems(items: ProfileItem[]): ProfileItem[] {
  return items.map((it) => {
    const group = (ITEM_GROUPS as readonly string[]).includes(String(it.group ?? '')) ? it.group : 'other'
    const rawTopic = sanitizeLlmText(it.topic ?? '').replace(/\s+/g, ' ').trim()
    const n = [...rawTopic].length
    return {
      ...it,
      group,
      // #210：topic 不得为空；空/非法长度按 group 默认名回填
      topic: n >= 2 && n <= 12 ? rawTopic : defaultTopic(group),
      value: sanitizeLlmText(it.value ?? '').replace(/\s+/g, ' ').trim(),
    }
  }).filter((it) => {
    const valueLen = [...it.value].length
    return valueLen >= 1 && valueLen <= 60
  })
}

export function mergeProfileItems(items: ProfileItem[]): ProfileItem[] {
  const map = new Map<string, ProfileItem>()
  for (const it of items) {
    const key = `${it.group}|${it.topic}`
    const cur = map.get(key)
    if (!cur) { map.set(key, { ...it }) ; continue }
    cur.evidence_ids = [...new Set([...cur.evidence_ids, ...it.evidence_ids])]
    if (it.confidence === 'strong') cur.confidence = 'strong'
    if ([...it.value].length > [...cur.value].length) cur.value = it.value
    cur.updated_at = Math.max(cur.updated_at, it.updated_at)
  }
  return [...map.values()]
}

/**
 * #210（DSH-18 §2.14.6 重订）：合并模型——LLM 归纳 ∪ 用户手改，无独立分区。
 * - 精确 (group,topic) 命中 → 替换值/标 manual/strong；
 * - 旧空 topic override 兼容默认 topic 项；
 * - 找不到画像项 → 新建 manual 项（topic 用 override topic 或 group 默认名），不飘在外面；
 * - 手改项永远不被 LLM 覆盖（merge 在 LLM 结果之后执行）。
 */
export function mergeManualOverrides(
  items: ProfileItem[],
  overrides: { group: string; topic: string; value: string; at?: number }[],
): ProfileItem[] {
  const out: ProfileItem[] = items.map((it) => ({ ...it, source: it.source ?? 'llm' }))
  for (const ov of overrides) {
    const group: ItemGroup = (ITEM_GROUPS as readonly string[]).includes(ov.group) ? ov.group as ItemGroup : 'other'
    const topic = (ov.topic || defaultTopic(group)).trim()
    let idx = out.findIndex((it) => it.group === group && it.topic === topic)
    if (idx < 0 && !ov.topic) idx = out.findIndex((it) => it.group === group && it.topic === defaultTopic(group))
    if (idx >= 0) {
      out[idx] = { ...out[idx], value: ov.value, confidence: 'strong', source: 'manual', updated_at: Math.max(out[idx].updated_at, ov.at ?? Date.now()) }
    } else {
      out.push({
        topic, value: ov.value, group, evidence_ids: [], confidence: 'strong',
        updated_at: ov.at ?? Date.now(), source: 'manual',
      })
    }
  }
  return out
}

/** T89：confidence 由系统计算（evidence≥2 且跨会话 → strong），不信任 LLM 自报。 */
export function computeConfidence(items: ProfileItem[], rows: MemoryRow[]): ProfileItem[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  return items.map((it) => {
    const sessions = new Set(it.evidence_ids.map((id) => byId.get(id)?.source_session).filter(Boolean))
    const strong = it.evidence_ids.length >= 2 && sessions.size >= 2
    return { ...it, confidence: strong ? 'strong' as const : 'weak' as const }
  })
}

/** 排序 + 上限 8 + 预算 600：confidence → evidence → 新鲜度；超预算先压 value 再减条数。 */
export function rankAndCapProfileItems(items: ProfileItem[], limit = PROFILE_ITEM_LIMIT, budgetChars = PROFILE_BUDGET_CHARS): ProfileItem[] {
  const manual = items.filter((it) => it.source === 'manual')
  const llm = items.filter((it) => it.source !== 'manual').sort((a, b) =>
    (a.confidence === 'strong' ? 0 : 1) - (b.confidence === 'strong' ? 0 : 1)
    || b.evidence_ids.length - a.evidence_ids.length
    || b.updated_at - a.updated_at)
  // #210：手改项不被上限截断；LLM 项占剩余名额（manual 超限时也全保留）
  let kept = [...manual, ...llm.slice(0, Math.max(0, limit - manual.length))]
  if (!kept.length) kept = [...items]
  const size = (arr: ProfileItem[]) => arr.reduce((n, it) => n + [...(it.topic + it.value)].length + 12, 0)
  // 预算不足时只压缩/丢弃 LLM 项，不动 manual
  if (size(kept) > budgetChars) kept = kept.map((it) => it.source === 'manual' ? it : ({ ...it, value: [...it.value].slice(0, 30).join('') }))
  while (size(kept) > budgetChars && kept.some((it) => it.source !== 'manual')) {
    const i = kept.map((it) => it.source === 'manual').lastIndexOf(false)
    if (i < 0) break
    kept.splice(i, 1)
  }
  return kept
}

/** 降级：6 槽位正则聚合 → items（group=槽位名，topic=''）。 */
export function fallbackItemsFromSlots(rows: MemoryRow[], ignored: (slotKey: string) => boolean): ProfileItem[] {
  const profile = aggregateProfile(rows, ignored)
  return profile.user.map((slot) => ({
    topic: defaultTopic(slot.slot_key),
    value: slot.value,
    group: slot.slot_key as ItemGroup,
    evidence_ids: slot.evidence,
    confidence: slot.confidence,
    updated_at: slot.latestAt,
  }))
}

/** 空态判定（§2.14.4②）。 */
export function profileItemsEmptyState(totalMemories: number, items: ProfileItem[]): string | null {
  if (items.length) return null
  if (totalMemories < 3) return '还没有形成画像（记忆满 3 条后开始归纳）'
  return '暂无画像项'
}
