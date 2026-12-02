/**
 * DSH-18 §2.11 / §4.2 / §5.2 / §6.5.1：四个整理能力 LLM 用途的 System 提示词与输入模板。
 * 输出统一为 JSON（调用方结构校验 + 防编造），失败由调用方降级。
 */

/** T73 原文校验（§6.5.1）：判断 说错/漂移/过度概括。 */
export const VERIFY_SYSTEM = `你负责核对一条「记忆」与其「来源会话原文」是否一致。只依据给定的来源原文判断，不得引入原文之外的工具名、文件或事实。
问题类型定义：
- 说错：与原文事实相反，或数值/对象错误
- 漂移：原文没有、记忆添加或改动了含义
- 过度概括：把个别情况写成普遍结论
- 无：一致（允许合理同义改写）
只输出一个 JSON 对象，不要解释、不要代码块：
{"problem":"说错|漂移|过度概括|无","suggested":"修正后的记忆文本（problem=无 时为空字符串）","reason":"一句话理由"}`

/** T74 语义合并（§5.2）：判断是否同一事实并给出合并表述。 */
export const MERGE_SYSTEM = `你负责判断两条「记忆」是否在说同一件事，并在是同一件事时给出合并后的最佳表述。
规则：只依据给定两条记忆，不得引入之外的工具名或事实；若两条信息互补，合并后必须保留全部互补信息，不得丢失。
只输出一个 JSON 对象，不要解释、不要代码块：
{"isSame":true|false,"merged":"合并后的完整表述（isSame=false 时为空字符串）"}`

/** T62 锚定主题抽取（§6.5.1 / #46）：2~12 字主题词。 */
export const ANCHOR_SYSTEM = `你负责从一条记忆文本中抽取一个能代表其主题的中文主题词。
规则：只依据文本内容，不得引入文本之外的内容；主题词 2~12 个字，不含标点与空格；抽不出主题时输出空字符串。
只输出一个 JSON 对象，不要解释、不要代码块：
{"topic":"主题词或空字符串"}`

/** T75 噪声层 2 语义判定（§4.2）：判断陈述 vs 指令。 */
export const NOISE_SYSTEM = `你负责判断一条已经入库的「记忆」文本是陈述事实/偏好，还是向助手下达的指令/请求。
规则：只依据文本判断。**任何要求助手执行动作的句子**（含疑问式/委婉请求）→ isInstruction=true，例如「检查一下这个」「帮我看看」「把 A 改成 B」「能检查一下这个配置吗」「可以帮我看看这段代码吗」「麻烦确认下这个接口」「你看下这个报错」「有没有问题」。陈述事实或偏好/约定 → isInstruction=false。
注意：关于用户偏好或项目约定的陈述（例如「回答风格保持简洁」「统一使用 pnpm 管理依赖」「不要再用 Jest」）即使含动词，也是偏好陈述，**不是**指令。
只输出一个 JSON 对象，不要解释、不要代码块：
{"isInstruction":true|false,"reason":"一句话理由"}`

export function buildVerifyInput(memoryText: string, transcript: string): string {
  return `【记忆】\n${memoryText}\n\n【来源会话原文】\n${transcript.slice(0, 3000)}`
}

export function buildMergeInput(a: string, b: string): string {
  return `【记忆A】\n${a}\n\n【记忆B】\n${b}`
}

export function buildAnchorInput(text: string): string {
  return `【记忆】\n${text}`
}

export function buildNoiseInput(text: string): string {
  return `【记忆】\n${text}`
}
