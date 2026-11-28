/**
 * bug#98（v0.14.5 审查 A4）：merged_from 等 TEXT 列可能被历史数据/人工改库
 * 写成非法 JSON。解析失败必须降级（空数组），不得在渲染期抛异常中断抽屉。
 */
export function safeJsonArray(raw: unknown): number[] {
  if (raw == null) return []
  if (Array.isArray(raw)) return raw.filter((n): n is number => typeof n === 'number')
  const text = String(raw).trim()
  if (!text) return []
  try {
    const parsed: unknown = JSON.parse(text)
    return Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === 'number') : []
  } catch {
    return []
  }
}

/** true = 字段存在但无法解析为数组（UI 可提示「合并记录不可解析」）。 */
export function isUnparseableJsonArray(raw: unknown): boolean {
  if (raw == null || Array.isArray(raw)) return false
  const text = String(raw).trim()
  if (!text) return false
  try {
    const parsed: unknown = JSON.parse(text)
    return !Array.isArray(parsed)
  } catch {
    return true
  }
}
