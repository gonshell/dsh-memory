/**
 * T46 (SPEC §4.1): layer-1 noise gate — ZERO-dependency syntactic gate applied
 * BEFORE the write (入库前拦截，约束①). Hit any rule → discard, never stored.
 * Explanations are returned for diag (可解释).
 *
 * Layer 2 (LLM semantic) and layer 3 (user feedback) live in the consolidation
 * module; this file is the gate that must never let a request/instruction
 * fragment reach the store.
 */

/** SPEC §4.1 rule 1: imperative opener. */
const NOISE_IMPERATIVE_RE = /^(请|帮我|麻烦|务必|记得|帮忙)/
// SPEC §4.1 rule 3 (BUG #73: 吗/呢 限定句尾；规则文本与 SPEC 逐字对齐).
const NOISE_QUESTION_RE = /[?？]\s*$|(?:吗|呢)[?？]?\s*$|如何|怎么|什么|为什么/
/** #143：约定陈述必须**句首锚定**（团队约定：…/项目规范：…）才豁免请求/疑问规则，
 * 不对任意位置命中的「代码规范/团队约定」放行（否则「检查代码规范是否一致」会入库）。 */
const CONVENTION_STATEMENT_RE = /^(?:团队约定|项目规范|项目约定|编码规范|代码规范|开发规范|规范要求|硬性要求|强制要求)[:：]/
/** #149：约定陈述豁免不得放行疑问句（团队约定：这样改对不对？→ 仍是问句噪声）。 */
/**
 * #151/#153：候选文本可能已剥掉句末 ？——检查**内部疑问特征**；但避免过拦：
 * - 不把裸 `?` 当疑问（URL 查询串 `?debug=1`；句末 ？ 已由 NOISE_QUESTION_RE 处理）；
 * - 不把「多少/哪里/哪个」当疑问（合法约定常见：哪个环节耗时、设为多少）。
 */
const INNER_QUESTION_RE = /(?:吗|呢|吧)\s*$|如何|怎么|什么|为什么|对不对|是不是|行不行|可不可以|能不能|是否|要不要|有没有|该不该|怎样|何时/
/**
 * #154/#155：约定豁免采用**位置 + 强疑问词**判据（不再要求证据词名单）：
 * - 锚定前缀 `团队约定：/项目规范：…` 后，body 若**以**（是否/要不要/有没有/该不该/怎样/何时）**开头** → 疑问；
 * - 强疑问词（怎么/什么/为什么/对不对/是不是/行不行/可不可以/能不能/吗/呢/吧/？）出现在任意位置 → 疑问；
 * - 其余（含「测试用 Vitest」「所有接口都要写单元测试」「是否需要鉴权由网关配置」）→ 陈述，豁免请求动词规则。
 */
const CONVENTION_PREFIX_RE = /^(?:团队约定|项目规范|项目约定|编码规范|代码规范|开发规范|规范要求|硬性要求|强制要求)[:：]\s*([\s\S]*)$/
const CONVENTION_QUESTION_START_RE = /^(?:是否|要不要|有没有|该不该|怎样|何时)/
const STRONG_QUESTION_RE = /[?？]\s*$|(?:吗|呢|吧)\s*$|对不对|是不是|行不行|可不可以|能不能/
const MID_WH_QUESTION_RE = /(?:如何|怎么|什么|为什么)/
/** #158：句中含 怎么/什么/为什么/如何 时，只有 body 同时具备**陈述证据**才视为陈述。
 * 例：「错误日志必须写明为什么失败」「文档说明怎么部署」(陈述) vs 「这个怎么配置」(疑问)。 */
const STATEMENT_EVIDENCE_RE = /(必须|一律|禁止|不得|不低于|不允许|要求|统一|采用|使用|设为|设置为|遵守|遵循|标准|覆盖|至少|上限|下限|需要|说明|解释|记录|定义|描述|日志|文档|参数|负责|由.*决定)/
function isConventionStatement(text: string): boolean {
  const m = CONVENTION_PREFIX_RE.exec(text.trim())
  if (!m) return false
  const body = m[1] ?? ''
  if (CONVENTION_QUESTION_START_RE.test(body)) return false
  // #159：强疑问特征（怎么/什么/为什么/吗/呢/？/对不对…）任意位置 → 判疑问
  if (STRONG_QUESTION_RE.test(body)) return false
  // 弱疑问词（是否/要不要/有没有/该不该/怎样/何时）：**开头**判疑问；句中且含陈述证据 → 陈述（#155）
  if (/^(?:是否|要不要|有没有|该不该|怎样|何时)/.test(body.trim())) return false
  if (/^(?:怎么|什么|为什么|如何)/.test(body.trim()) && !STATEMENT_EVIDENCE_RE.test(body)) return false
  // 强疑问词出现在「这个/该/此/它」等指代之后（这个怎么配置）→ 疑问
  // 指代 + WH 且**无陈述证据** → 疑问（「这个参数是什么」有「解释」证据 → 陈述）
  if (/(?:这个|该|此|它|其)[^，。；]{0,10}(?:怎么|为什么|如何|什么)/.test(body) && !STATEMENT_EVIDENCE_RE.test(body)) return false
  return true
}

/** Decision/preference intent words override the question/request rules. */
const INTENT_RE = /(决定|以后|总是|统一|从现在起|偏好|不要再用)/
// SPEC §4.1 rule 4 (BUG #73: 原实现过宽——限制到 SPEC 举出的残句特征).
const NOISE_DANGLE_RE = /"[^"]*$|之类"/
/**
 * T75/#136/#137/#138：高精度「委婉/口语化指令」判据（仅句首祈使/疑问式请求）。
 * #138 审查反例（可以实现零依赖部署/可以改进查询性能/你看这里有个坑/请注意…）必须 false：
 * - 疑问式动词表移除单字「修/改/实现/确认」；
 * - 「你看|您看」限定为「你看下/你看一下」；
 * - 层2 不使用 NOISE_IMPERATIVE_RE 的宽前缀（请/麻烦），改为「祈使词 + 请求动词」组合。
 */
const NOISE_POLITE_OPENER_RE = /^(?:(?:请(?!求)(?:你|您)?|帮我|帮忙|麻烦(?:你|您)?)[^\n]{0,60}?)(?:复述|说出|检查|看一下|看看|确认下|确认一下|核对|排查|试一下|处理|修复)|^(?:看下|查一下|试下|检查下)(?:这个|一下|下)?(?:报错|配置|日志|代码|文件|数据|问题|情况|命令|接口)?/
const NOISE_LOOK_AT_RE = /^(?:你看下|你看一下|您看下|您看一下)/
const NOISE_QUESTION_REQUEST_RE = /^(?:能|可以|能否|可否|能不能|可不可以)(?=[^\n]{0,80}$)(?:[^\n]{0,80}(?:帮我|帮忙|检查|看一下|看看|确认下|确认一下|核对|排查|试一下|复述|说出)[^\n]{0,80}|[^\n]{0,60}(?:吗|呢|吧|[?？]))\s*$/

/** SPEC §4.1 rule 2 的动词表（逐字）。 */
const NOISE_REQUEST_RE = /(复述|说出|明确(?:说|复述)|检查|测试|调用|保存|原样|能否|可否)/

/**
 * #160：无前缀口语祈使（看下这个报错/查一下配置/试下命令/检查下日志）——用于层1 与层2 trusted 路径。
 * 不并入 NOISE_POLITE_OPENER_RE（后者要求后接请求动词，会误伤「团队约定：文档说明…」等陈述）。
 */
const NOISE_BARE_LOOK_RE = /^(?:看下|看一下|查看下|查一下|查下|试下|试一试|检查下|检查一下|确认下|确认一下)(?:这个|一下|下)?(?:报错|配置|日志|代码|文件|数据|问题|情况|命令|接口|返回值|接口返回值)?\s*[?？]?\s*$/

export interface NoiseGateResult {
  /** true = pass (store it); false = noise (discard BEFORE write). */
  ok: boolean
  /** Human-readable reason (AC3 判据可解释). */
  reason?: string
  rule?: 'imperative' | 'request-verb' | 'question' | 'dangling-quote'
}

/**
 * T75/#136/#137/#138：层2 规则兜底——只在**高置信**句首/疑问式请求时短路（其余交 LLM 主判）。
 * 偏好/约定句（INTENT_RE）豁免；长度 >120 字视为陈述（指令通常很短）。
 */
export function looksLikeInstruction(text: string): boolean {
  const t = text.trim()
  if (!t || [...t].length > 120) return false
  if (INTENT_RE.test(t) || isConventionStatement(t)) return false
  if (NOISE_POLITE_OPENER_RE.test(t)) return true
  if (NOISE_LOOK_AT_RE.test(t)) return true
  if (NOISE_BARE_LOOK_RE.test(t)) return true
  return NOISE_QUESTION_REQUEST_RE.test(t)
}

/**
 * #139/#140：能力陈述 / 约束禁忌豁免——不是「向助手发起的指令」。
 * 例：能改造现有实现以支持增量同步 / 请注意并发安全 / 请勿删除该文件 / 可以处理十万级数据。
 */
const CAPABILITY_STATEMENT_RE = /^(?:能|可以|能够|可)(?:改造|改进|处理|修复|复用|确认|实现|修改|提升|支持|承载|满足)/
const CONSTRAINT_STATEMENT_RE = /^(?:请注意|请勿|请确保|请记得|请不要|请务必|麻烦的是)/
/** T92/#168/#175：纯疑问 = **整句疑问**（句末 ？/吗/呢，或以 是否/要不要/有没有/该不该/怎样/何时/如何/怎么/什么/为什么 开头），
 * 且不含强陈述证据（因为/由于/必须先/决定/需要转义 等）。含疑问词但陈述的教训不得判定为疑问。 */
export function looksLikeQuestion(text: string): boolean {
  const t = (text ?? '').trim()
  if (!t) return false
  if (INTENT_RE.test(t) || isConventionStatement(t)) return false
  // #175：祈使/请求句不算「纯疑问」（如「能检查一下这个配置吗」是指令）
  if (NOISE_IMPERATIVE_RE.test(t) || NOISE_POLITE_OPENER_RE.test(t) || NOISE_LOOK_AT_RE.test(t) || NOISE_BARE_LOOK_RE.test(t)) return false
  if (/因为|由于|所以|因此|必须先|需要|避免|否则|导致|原因是|解决办法/.test(t)) return false
  if (/[?？]\s*$|(?:吗|呢|吧)\s*$/.test(t)) return true
  return /^(?:是否|要不要|有没有|该不该|怎样|何时|如何|怎么|什么|为什么|能否|可否|能不能|可不可以)/.test(t) && /[?？]|吗|呢|\s*$/u.test(t) && !/[。；]/.test(t)
}

export function looksLikeStatement(text: string): boolean {
  const t = (text ?? '').trim()
  if (!t) return false
  if (!CAPABILITY_STATEMENT_RE.test(t) && !CONSTRAINT_STATEMENT_RE.test(t)) return false
  // 带请求语气（吗/呢/吧/？，或「帮我」）则仍可能是指令，不豁免
  if (/[?？]\s*$|(?:吗|呢|吧)\s*$/.test(t)) return false
  return true
}

/**
 * T46/#156: gate one candidate text. Pure function, no IO.
 * opts.skipRequestVerb：**仅用于 LLM 已判定价值的内容**（source=llm）——跳过请求动词表，
 * 但仍保留 imperative/疑问/残句/凭据检查（正则兜底路径必须严格）。
 */
const NOISE_TRUSTED_IMPERATIVE = [NOISE_POLITE_OPENER_RE, NOISE_LOOK_AT_RE, NOISE_BARE_LOOK_RE] // #160：与常规门禁统一，避免词表漂移
export function noiseGate(text: string, opts?: { skipRequestVerb?: boolean }): NoiseGateResult {
  const imperative = NOISE_IMPERATIVE_RE.test(text)
    || (opts?.skipRequestVerb === true ? NOISE_TRUSTED_IMPERATIVE.some((re) => re.test(text)) : NOISE_BARE_LOOK_RE.test(text))
  if (imperative) return { ok: false, reason: '祈使开头（请求/指令句式）', rule: 'imperative' }
  // 意图豁免：决策/偏好句里的同名词（"测试框架"）不触发请求动词/疑问句规则。
  if (!INTENT_RE.test(text) && !isConventionStatement(text)) {
    if (!opts?.skipRequestVerb && NOISE_REQUEST_RE.test(text)) return { ok: false, reason: '含请求动词（复述/检查/调用等）', rule: 'request-verb' }
    // #151：候选可能被抽取规则剥掉句末 ？，需检查候选内部疑问特征（对不对/怎么/…）
    if (INNER_QUESTION_RE.test(text) || NOISE_QUESTION_RE.test(text)) return { ok: false, reason: '疑问句（不含决定/偏好意图）', rule: 'question' }
  }
  if (NOISE_DANGLE_RE.test(text)) return { ok: false, reason: '残句（未闭合引号特征）', rule: 'dangling-quote' }
  return { ok: true }
}
