/**
 * T72（DSH-18 §2.4，2026-11-28 变更）：画像描述段改由 LLM 生成，模板兜底。
 *
 * 只改「描述段」这段文字；6 槽位聚合、标签行、证据数、待确定交互全部不变。
 * 三条必须做：① 降级兜底（LLM 挂了退回模板，不报错）② 输出校验（长度/防编造工具名/待确认/已知陷阱）
 * ③ 缓存（source_digest 未变则复用，不重复调 LLM）。
 */
import { createHash } from 'node:crypto'
import type { GenerateOptions, RequestMessage, StreamChunk } from '@deepseek-ai/dsh-llm'
import { collectStreamText } from './llm-call.ts'
import { fabricatedTool } from './llm-guard.ts'
import type { ProfileItem } from './profile-items.ts'

// T72（DSH-18 §2.4）: 声明辅助调用 purpose（GenerateOptions.purpose），
// 与 dsh-session-title-llm / dsh-experimental-auto-review 相同的合并方式。
declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    'memory-profile': true
  }
}

/** DSH-18 §2.14.6（2026-12-06 重订）：用户画像描述段 System（输入=画像项）。 */
export const USER_DESC_SYSTEM = `你负责把「结构化画像项」写成一句自然、可读的中文描述，供 AI 助手在回答前阅读。

【规则】
1. 只使用给定画像项里的信息，禁止添加画像项之外的内容。
2. 不要把画像项机械罗列成「主题:值；主题:值」。要写成通顺的句子。
3. 标注「用户手改」的项是用户亲自确认的，必须写入描述段，且措辞要确定（不要用"可能""倾向"这类词）。
4. 标注「高可信」的项正常写入。
5. 标注「待确认」的项，句末用「（待确认）」标注。
6. 输出 1 句话，40~80 字（画像项多时可到 120 字），用「；」分隔不同主题。
7. 只输出这一句话本身，不要引号、不要解释。

【示例】
画像项：沟通语言=团队沟通用中文（用户手改）、依赖管理=pnpm（高可信）、测试规范=Vitest（高可信）
输出：团队沟通使用中文；依赖管理用 pnpm；测试用 Vitest。`

/** DSH-18 §2.4.4：项目画像描述段 System（逐字）。 */
export const PROJECT_DESC_SYSTEM = `你负责把「项目画像标签」写成一句自然、可读的中文描述，供 AI 助手了解这个项目的技术约定。

【规则】
1. 只使用给定标签里的信息，禁止添加标签之外的内容。
2. 优先顺序：技术栈 → 团队约定 → 已知陷阱。
3. 已知陷阱必须保留，不要省略（这是最容易踩坑的信息）。
4. 输出 1 句话，40~100 字，用「；」分隔。
5. 禁止复述标签名/字段名（例如「技术栈：…」），必须写成自然短句；不要照搬输入标签文本。
6. 只输出这一句话本身，不要引号、不要解释。

【示例】
标签：技术栈=SQLite,Node,Vitest；已知陷阱=FTS5 对版本号查询报错
输出：用 SQLite 存数据、Node 运行，测试用 Vitest；注意 FTS5 对版本号查询会报语法错误，需先转义。`

/** 输入标签（= 6 槽位聚合结果，不改变聚合算法）。 */
export interface ProfileLabel {
  slot_key?: string
  name: string
  value: string
  evidence: number
  confidence: 'strong' | 'weak'
}

export interface ProfileDescInput {
  kind: 'user' | 'project'
  scopeKey?: string
  labels: ProfileLabel[]
  /** 项目画像：必须保留的已知陷阱原文。 */
  pits?: string[]
  /** #205：项目记忆摘录（labels 为空时供 LLM 归纳；也参与 digest，防缓存串）。 */
  memories?: string[]
  /** #205：项目/用户记忆条数——仅当 0 条时才允许跳过 LLM。 */
  memoryCount?: number
  /** #210 重订：描述段唯一输入源=画像项列表（含手改）；用于 prompt/校验/缓存指纹。 */
  items?: ProfileItem[]
}

/** 校验长度（#217：用户/项目预算 256；下限 20）。 */
export function descLengthBounds(kind: 'user' | 'project'): [number, number] {
  return kind === 'user' ? [20, 256] : [20, 256]
}

/**
 * #217：超长描述段截断降级——在句号/分号/叹号/问号处截到上限内，绝不切半句。
 * 找不到可截断的完整句尾时返回 ''（由调用方决定回退模板）。
 */
export function truncateProfileParagraph(raw: string, max: number): string {
  const text = normalizeDesc(sanitizeLlmText(raw))
  if ([...text].length <= max) return text
  const chars = [...text]
  const head = chars.slice(0, max)
  for (let i = head.length - 1; i >= 0; i--) {
    if (/[。！？；]/.test(head[i])) return head.slice(0, i + 1).join('').trim()
  }
  return ''
}

/** 输入文本（标签 + 陷阱），供防编造比对。 */
function allowedText(input: ProfileDescInput): string {
  const parts = input.labels.map((l) => `${l.name}:${l.value}`)
  for (const it of input.items ?? []) parts.push(`${it.topic}:${it.value}`)
  for (const m of input.memories ?? []) parts.push(m)
  if (input.kind === 'project' && input.scopeKey) parts.push(input.scopeKey)
  for (const p of input.pits ?? []) parts.push(p)
  return parts.join('\n').toLowerCase()
}

/** #142：prompt 版本号——变更后 digest 自动失效旧缓存（防止模板风格文本永久命中）。
 * #188：升到 3，使旧缓存中「LLM 泄漏 think 标签/占位句」的文本失效重算。 */
export const PROFILE_DESC_PROMPT_VERSION = 4

/** source_digest（标签指纹）：槽位值/证据/可信度/陷阱排序后哈希，未变则复用缓存。 */
export function profileDigest(input: ProfileDescInput): string {
  const labels = [...input.labels]
    .map((l) => `${l.slot_key ?? l.name}=${l.value}|${l.evidence}|${l.confidence}`)
    .sort()
  const pits = [...(input.pits ?? [])].sort()
  const mems = [...(input.memories ?? [])].map((m) => m.slice(0, 80)).sort()
  // #210 重订：画像项指纹（topic+value+source+confidence 有序）——画像项/手改变化必然换 digest
  const items = [...(input.items ?? [])]
    .map((it) => `${it.topic}|${it.value}|${it.source ?? 'llm'}|${it.confidence}`)
    .sort()
  const raw = JSON.stringify({ kind: input.kind, scopeKey: input.scopeKey ?? '', labels, pits, mems, items, promptVersion: PROFILE_DESC_PROMPT_VERSION })
  return createHash('sha256').update(raw).digest('hex').slice(0, 16)
}

/** DSH-18 §2.4.3 旧模板（保留兼容/测试；描述段已改用 buildUserItemsInput）。 */
export function buildUserInput(labels: ProfileLabel[]): string {
  const lines = labels.map((l) => `- ${l.name}：${l.value}（证据 ${l.evidence} 条，${l.confidence === 'strong' ? '高可信' : '可信度较低'}）`)
  return `【用户画像标签】\n${lines.join('\n')}\n\n请写成一句描述。`
}

/** #210 重订：画像项 → 描述段输入模板（手改/高可信/待确认）。 */
export function buildUserItemsInput(items: ProfileItem[]): string {
  const lines = items.map((it) => {
    const tag = it.source === 'manual' ? '用户手改' : it.confidence === 'strong' ? '高可信' : '待确认'
    const ev = it.source === 'manual' && !it.evidence_ids.length ? tag : `证据 ${it.evidence_ids.length} 条，${tag}`
    return `- ${it.topic}：${it.value}（${ev}）`
  })
  return `【用户画像项】\n${lines.join('\n')}\n\n请写成一句描述。`
}

/** DSH-18 §2.4.4 User 数据模板。 */
export function buildProjectInput(labels: ProfileLabel[], project: { name: string; path: string }, pits: string[], memories: string[] = []): string {
  const lines = labels.filter((l) => l.name !== '已知陷阱')
    .map((l) => `- ${l.name}：${l.value}（证据 ${l.evidence} 条）`)
  if (pits.length) lines.push(`- 已知陷阱：${pits.join('；')}（证据 ${pits.length} 条，高可信）`)
  if (memories.length) lines.push(`- 项目记忆摘录：${memories.join('；')}`)
  return `【项目】${project.name}（${project.path}）\n【项目画像标签】\n${lines.join('\n')}\n\n请写成一句描述。`
}

/** bug#113：缓存文本也必须满足当前标签的校验（防止旧缓存绕过 weak「待确认」要求）。 */
export function profileDescCacheValid(text: string, input: ProfileDescInput, template?: string): boolean {
  if (!validateProfileParagraph(text, input).ok) return false
  // #142：缓存文本不得与模板高度相似（旧缓存被模板风格文本污染时会永久命中）
  if (template && isTemplateLikeProfileText(text, template)) return false
  return true
}

/** #142：字符 bigram Dice 相似度（0~1，去标点/空白/大小写）。 */
export function templateSimilarity(a: string, b: string): number {
  const norm = (s: string) => (s ?? '').toLowerCase().replace(/[\s，。；、：:,.;!?！？（）()“”"'「」]/g, '')
  const x = norm(a), y = norm(b)
  if (!x || !y) return 0
  const grams = (s: string) => { const m = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) ?? 0) + 1) } return m }
  const gx = grams(x), gy = grams(y)
  let inter = 0, total = 0
  for (const [g, n] of gx) { total += n; inter += Math.min(n, gy.get(g) ?? 0) }
  for (const n of gy.values()) total += n
  return total === 0 ? 0 : (2 * inter) / total
}

/** #142：LLM 输出与模板高度重复（>0.8）视为不合格（复述标签/模板句式）。 */
export function isTemplateLikeProfileText(text: string, template: string): boolean {
  return templateSimilarity(text, template) > 0.8
}

/** #188：统一清洗 LLM 文本——剥离推理/控制标签（如 `</think:6124c78e>`、`<|im_end|>`）与残留 HTML 标签。
 * 真机事实：workbuddy/hy4flash-free 等模型会把思考结束标签泄漏进可见输出，若不剥离会直接展示给用户。 */
export function sanitizeLlmText(raw: string): string {
  let s = String(raw ?? '')
  s = s.replace(/<\/?think[^>]*>/gi, ' ') // </think:6124c78e>、</think>、<think ...>
  s = s.replace(/<\|[^|>]*\|>/g, ' ') // <|im_end|> 等控制 token
  s = s.replace(/<\/?[a-zA-Z][^>]*>/g, ' ') // 其余残留标签（HTML/XML 片段）
  // #188-P3-3：流被截断在标签中途（无 '>'）时清理尾缀
  s = s.replace(/(<\/?think[^>]*|<\|[^|>]*)$/i, ' ')
  // #188-P3-6：保留换行（normalizeDesc 会把换行转「；」），只压缩行内空白
  return s.split(/\r?\n/).map((l) => l.replace(/[ \t]{2,}/g, ' ').trim()).join('\n').trim()
}

/** #188：占位/无内容句黑名单（空画像或模型拒答时常见），不得缓存/展示。 */
const LLM_PLACEHOLDER_RE = /(暂无可用画像|没有足够的信息|暂无足够信息|建议继续使用后再生成|无法生成画像|暂时无法生成|^暂无|^没有可用|^无可用|^无法生成|^无法归纳|^无画像|^N\/A|^抱歉[，,]\s*(我)?(目前|当前)?\s*(无法|不能|没有|暂无))/i

/** 归一化模型输出：去引号/空白/换行。 */
export function normalizeDesc(text: string): string {
  let s = String(text ?? '').trim()
  s = s.replace(/^[\s"'“”「『]+|[\s"'“”」』]+$/g, '')
  s = s.replace(/\s*\n+\s*/g, '；')
  return s.trim()
}

export interface DescValidation {
  ok: boolean
  text: string
  reason?: string
}

/**
 * 输出校验（DSH-18 §2.4.6）：
 * 1) 长度（用户 20~120 / 项目 20~150）；
 * 2) 不含标签之外的工具名（防编造）；
 * 3) 有待确定槽位时必须标注「待确认」；
 * 4) 项目画像的已知陷阱必须保留（至少命中陷阱原文的一个特征词）。
 */
export function validateProfileParagraph(raw: string, input: ProfileDescInput): DescValidation {
  // #188：先剥离 LLM 泄漏的 think/控制标签，再做长度/防编造/占位句校验
  const text = normalizeDesc(sanitizeLlmText(raw))
  if (!text) return { ok: false, text: '', reason: 'empty' }
  if (LLM_PLACEHOLDER_RE.test(text)) return { ok: false, text, reason: 'placeholder/no-content' }
  const [min, max] = descLengthBounds(input.kind)
  const len = [...text].length
  if (len < min || len > max) return { ok: false, text, reason: `length ${len} not in ${min}~${max}` }
  const bad = fabricatedTool(text, allowedText(input))
  if (bad) return { ok: false, text, reason: `fabricated tool: ${bad}` }
  // #210 重订：描述段必须包含全部 source=手改 的 value，且手改措辞确定（不含可能/倾向）
  const manual = (input.items ?? []).filter((it) => it.source === 'manual' && it.value)
  if (manual.length) {
    if (/可能|倾向|也许/.test(text)) return { ok: false, text, reason: 'manual item must be deterministic (可能/倾向)' }
    for (const it of manual) {
      if (!text.includes(it.value)) return { ok: false, text, reason: `manual item missing: ${it.topic}` }
    }
  }
  if (input.kind === 'project' && (input.pits ?? []).length) {
    const terms = (p: string) => [...(p.toLowerCase().match(/[a-z]{2,}|[\u4e00-\u9fa5]{2}/g) ?? [])]
    const hit = (input.pits ?? []).some((p) => terms(p).some((t) => text.toLowerCase().includes(t)))
    if (!hit) return { ok: false, text, reason: 'known pit not preserved' }
  }
  return { ok: true, text }
}

/**
 * 生成一次描述段：5 秒超时 + 输出校验。失败抛错（调用方静默退回模板）。
 * `streamFn` 注入用于单测（生产传 ctx.llm.stream.bind(ctx.llm)）。
 */
export async function generateProfileDesc(opts: {
  input: ProfileDescInput
  project?: { name: string; path: string }
  route: { provider: string; model: string }
  streamFn: (options: GenerateOptions) => AsyncIterable<StreamChunk>
  timeoutMs?: number
}): Promise<string> {
  // #205：仅当输入记忆为 0 条（且无标签/陷阱）时才跳过 LLM；有记忆就必须归纳。
  const memoryCount = opts.input.memoryCount ?? (opts.input.memories ?? []).length
  if (!opts.input.labels.length && !(opts.input.pits ?? []).length && memoryCount === 0) {
    throw new Error('no profile labels: skip llm')
  }
  const timeoutMs = opts.timeoutMs ?? 30000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref?.()
  try {
    const system = opts.input.kind === 'user' ? USER_DESC_SYSTEM : PROJECT_DESC_SYSTEM
    const userText = opts.input.kind === 'user'
      ? ((opts.input.items ?? []).length ? buildUserItemsInput(opts.input.items!) : buildUserInput(opts.input.labels))
      : buildProjectInput(opts.input.labels, opts.project ?? { name: '', path: opts.input.scopeKey ?? '' }, opts.input.pits ?? [], opts.input.memories ?? [])
    const messages: RequestMessage[] = [{ role: 'user', content: [{ type: 'text', text: userText }] }]
    const options: GenerateOptions = {
      provider: opts.route.provider, model: opts.route.model,
      system, messages, temperature: 0.3, maxTokens: 200,
      purpose: 'memory-profile', signal: controller.signal,
    }
    const raw = await collectStreamText(opts.streamFn(options))
    let checked = validateProfileParagraph(raw, opts.input)
    // #217：超长不拒绝——在句号/分号处截断降级后重新校验（不切半句；仍失败才回退模板）
    if (!checked.ok && /^length /.test(checked.reason ?? '')) {
      const max = descLengthBounds(opts.input.kind)[1]
      const cut = truncateProfileParagraph(raw, max)
      if (cut) {
        const again = validateProfileParagraph(cut, opts.input)
        if (again.ok) checked = again
      }
    }
    if (!checked.ok) throw new Error(`invalid profile paragraph: ${checked.reason}`)
    return checked.text
  } finally {
    clearTimeout(timer)
  }
}
