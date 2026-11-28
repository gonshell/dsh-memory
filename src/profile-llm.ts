/**
 * T72（DSH-18 §2.4，2026-11-28 变更）：画像描述段改由 LLM 生成，模板兜底。
 *
 * 只改「描述段」这段文字；6 槽位聚合、标签行、证据数、待确定交互全部不变。
 * 三条必须做：① 降级兜底（LLM 挂了退回模板，不报错）② 输出校验（长度/防编造工具名/待确认/已知陷阱）
 * ③ 缓存（source_digest 未变则复用，不重复调 LLM）。
 */
import { createHash } from 'node:crypto'
import { BlockAssembler, type GenerateOptions, type RequestMessage, type StreamChunk } from '@deepseek-ai/dsh-llm'

// T72（DSH-18 §2.4）: 声明辅助调用 purpose（GenerateOptions.purpose），
// 与 dsh-session-title-llm / dsh-experimental-auto-review 相同的合并方式。
declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    'memory-profile': true
  }
}

/** DSH-18 §2.4.3：用户画像描述段 System（逐字）。 */
export const USER_DESC_SYSTEM = `你负责把「结构化画像标签」写成一句自然、可读的中文描述，供 AI 助手在回答前阅读。

【规则】
1. 只使用给定标签里的信息，禁止添加标签之外的内容。
2. 不要把标签机械罗列成「语言:中文；包管理:pnpm」。要写成通顺的句子。
3. 没有值的槽位直接跳过，不要提。
4. confidence=weak 的槽位，句末用「（待确认）」标注。
5. 输出 1 句话，40~80 字，用「；」分隔不同主题。
6. 只输出这一句话本身，不要引号、不要解释。

【示例】
标签：语言偏好=中文, 包管理器=pnpm, 禁忌项=不要用npm, 测试框架=Vitest
输出：偏好中文回答；用 pnpm 管理依赖，不要用 npm；测试用 Vitest。`

/** DSH-18 §2.4.4：项目画像描述段 System（逐字）。 */
export const PROJECT_DESC_SYSTEM = `你负责把「项目画像标签」写成一句自然、可读的中文描述，供 AI 助手了解这个项目的技术约定。

【规则】
1. 只使用给定标签里的信息，禁止添加标签之外的内容。
2. 优先顺序：技术栈 → 团队约定 → 已知陷阱。
3. 已知陷阱必须保留，不要省略（这是最容易踩坑的信息）。
4. 输出 1 句话，40~100 字，用「；」分隔。
5. 只输出这一句话本身，不要引号、不要解释。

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
}

/** 校验长度（提示词目标 40~80/40~100；用户要求校验按 20~120/20~150）。 */
export function descLengthBounds(kind: 'user' | 'project'): [number, number] {
  return kind === 'user' ? [20, 120] : [20, 150]
}

/** 工具名词表（防编造：输出里出现、但输入标签里没有的工具名 → 判不合格）。 */
const KNOWN_TOOLS = ['pnpm', 'npm', 'yarn', 'cargo', 'pip', 'poetry', 'vitest', 'jest', 'pytest', 'mocha',
  'biome', 'prettier', 'eslint', 'ruff', 'black', 'sqlite', 'fts5', 'node', 'react', 'vite', 'typescript',
  'esbuild', 'cordis', 'bun', 'deno', 'python', 'rust', 'java', 'docker']

function asciiTokens(text: string): string[] {
  return text.match(/[A-Za-z][A-Za-z0-9_.+#-]*/g) ?? []
}

/** 输入文本（标签 + 陷阱），供防编造比对。 */
function allowedText(input: ProfileDescInput): string {
  const parts = input.labels.map((l) => `${l.name}:${l.value}`)
  if (input.kind === 'project' && input.scopeKey) parts.push(input.scopeKey)
  for (const p of input.pits ?? []) parts.push(p)
  return parts.join('\n').toLowerCase()
}

/** source_digest（标签指纹）：槽位值/证据/可信度/陷阱排序后哈希，未变则复用缓存。 */
export function profileDigest(input: ProfileDescInput): string {
  const labels = [...input.labels]
    .map((l) => `${l.slot_key ?? l.name}=${l.value}|${l.evidence}|${l.confidence}`)
    .sort()
  const pits = [...(input.pits ?? [])].sort()
  const raw = JSON.stringify({ kind: input.kind, scopeKey: input.scopeKey ?? '', labels, pits })
  return createHash('sha256').update(raw).digest('hex').slice(0, 16)
}

/** DSH-18 §2.4.3 User 数据模板。 */
export function buildUserInput(labels: ProfileLabel[]): string {
  const lines = labels.map((l) => `- ${l.name}：${l.value}（证据 ${l.evidence} 条，${l.confidence === 'strong' ? '高可信' : '待确定'}）`)
  return `【用户画像标签】\n${lines.join('\n')}\n\n请写成一句描述。`
}

/** DSH-18 §2.4.4 User 数据模板。 */
export function buildProjectInput(labels: ProfileLabel[], project: { name: string; path: string }, pits: string[]): string {
  const lines = labels.filter((l) => l.name !== '已知陷阱')
    .map((l) => `- ${l.name}：${l.value}（证据 ${l.evidence} 条）`)
  if (pits.length) lines.push(`- 已知陷阱：${pits.join('；')}（证据 ${pits.length} 条，高可信）`)
  return `【项目】${project.name}（${project.path}）\n【项目画像标签】\n${lines.join('\n')}\n\n请写成一句描述。`
}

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
  const text = normalizeDesc(raw)
  if (!text) return { ok: false, text: '', reason: 'empty' }
  const [min, max] = descLengthBounds(input.kind)
  const len = [...text].length
  if (len < min || len > max) return { ok: false, text, reason: `length ${len} not in ${min}~${max}` }
  const allowed = allowedText(input)
  for (const tok of asciiTokens(text)) {
    const low = tok.toLowerCase()
    if (KNOWN_TOOLS.includes(low) && !allowed.includes(low)) return { ok: false, text, reason: `fabricated tool: ${tok}` }
  }
  if (input.kind === 'user' && input.labels.some((l) => l.confidence === 'weak') && !text.includes('待确认')) {
    return { ok: false, text, reason: 'weak slot without 待确认' }
  }
  if (input.kind === 'project' && (input.pits ?? []).length) {
    const terms = (p: string) => [...(p.toLowerCase().match(/[a-z]{2,}|[\u4e00-\u9fa5]{2}/g) ?? [])]
    const hit = (input.pits ?? []).some((p) => terms(p).some((t) => text.toLowerCase().includes(t)))
    if (!hit) return { ok: false, text, reason: 'known pit not preserved' }
  }
  return { ok: true, text }
}

/** 模型流 → 文本（只取 text 块；finish 为 error/aborted 视为失败）。 */
export async function collectStreamText(stream: AsyncIterable<StreamChunk>): Promise<string> {
  const assembler = new BlockAssembler()
  let finished = false
  for await (const chunk of stream) {
    assembler.push(chunk)
    if (chunk.type === 'finish') {
      finished = true
      if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
        throw new Error(`llm finish ${chunk.reason.kind}`)
      }
    }
  }
  if (!finished) throw new Error('llm stream ended without finish')
  const blocks = assembler.blocks()
  return blocks.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('').trim()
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
  const timeoutMs = opts.timeoutMs ?? 5000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref?.()
  try {
    const system = opts.input.kind === 'user' ? USER_DESC_SYSTEM : PROJECT_DESC_SYSTEM
    const userText = opts.input.kind === 'user'
      ? buildUserInput(opts.input.labels)
      : buildProjectInput(opts.input.labels, opts.project ?? { name: '', path: opts.input.scopeKey ?? '' }, opts.input.pits ?? [])
    const messages: RequestMessage[] = [{ role: 'user', content: [{ type: 'text', text: userText }] }]
    const options: GenerateOptions = {
      provider: opts.route.provider, model: opts.route.model,
      system, messages, temperature: 0.3, maxTokens: 200,
      purpose: 'memory-profile', signal: controller.signal,
    }
    const raw = await collectStreamText(opts.streamFn(options))
    const checked = validateProfileParagraph(raw, opts.input)
    if (!checked.ok) throw new Error(`invalid profile paragraph: ${checked.reason}`)
    return checked.text
  } finally {
    clearTimeout(timer)
  }
}
