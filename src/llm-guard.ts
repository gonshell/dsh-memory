/**
 * T73~T75/T62（DSH-18 §2.11.2）：插件内 LLM 调用的输出校验原语。
 * 结构（JSON/长度/枚举）+ 防编造（输出不得出现输入之外的工具名）。
 */

/** 已知工具名词表（防编造：输出出现但输入未出现 → 判不合格）。 */
export const KNOWN_TOOLS = ['pnpm', 'npm', 'yarn', 'cargo', 'pip', 'poetry', 'vitest', 'jest', 'pytest', 'mocha',
  'biome', 'prettier', 'eslint', 'ruff', 'black', 'sqlite', 'fts5', 'node', 'react', 'vite', 'typescript',
  'esbuild', 'cordis', 'bun', 'deno', 'python', 'rust', 'java', 'docker']

export function asciiTokens(text: string): string[] {
  return text.match(/[A-Za-z][A-Za-z0-9_.+#-]*/g) ?? []
}

/** 返回第一个「输入里没有的工具名」；无则 null。 */
export function fabricatedTool(output: string, allowedText: string): string | null {
  const allowed = allowedText.toLowerCase()
  for (const tok of asciiTokens(output)) {
    const low = tok.toLowerCase()
    if (KNOWN_TOOLS.includes(low) && !allowed.includes(low)) return tok
  }
  return null
}

/** 去掉 Markdown 代码围栏（模型常输出 ```json ... ```）。 */
export function stripCodeFence(text: string): string {
  let s = String(text ?? '').trim()
  const fence = s.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (fence) s = fence[1].trim()
  return s
}

/** 从模型输出中提取第一个 JSON 对象；失败返回 null。 */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  const s = stripCodeFence(text)
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    const v: unknown = JSON.parse(s.slice(start, end + 1))
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
  } catch { return null }
}

/** 按字符计长度（中文按字）。 */
export function charLen(s: string): number {
  return [...s].length
}
