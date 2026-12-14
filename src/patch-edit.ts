/**
 * T76：把手动 LLM 路由写入 profile patch（cordis.patch.yml）的**纯文本编辑**。
 *
 * 为什么不用 configEditor.edit：dsh-memory 是 `- insert:` 注入的 entry，实测
 * configEditor.edit(entry) 会把变更写到**下一个 top-level entry**（还新建了重复的
 * typert-gateway entry），导致 profile 损坏 + 网关重载 → dsh web 断开重连。
 * 因此这里直接按文本定位 dsh-memory 的 insert 块，只改它自己的 config，不做 loader reconcile
 * （不触发重连；下次启动由 Loader 正常读取）。
 */

/** bug#103：provider/model 白名单（YAML 安全标量，禁止空白/冒号/#/换行）。 */
export function isSafeRouteToken(v: string): boolean {
  return /^[A-Za-z0-9@/][A-Za-z0-9._@/-]{0,63}$/.test(v)
}

/** #111：patch 文本里是否存在 dsh-memory entry（不存在时 update* 不应谎报 persisted）。 */
export function hasDshMemoryEntry(text: string): boolean {
  return /^\s*-\s*id:\s*dsh-memory\s*$/m.test(text)
}

/**
 * #213 补充：bundle 安装的 profile patch 里没有 dsh-memory 条目时，创建一个顶层条目覆盖它。
 * 规则：按 id 的 patch 会**替换整个 config** → 必须带当前生效 config（含其它字段）；
 * 用 JSON flow map 作为 YAML 值，避免引入 YAML 依赖；保留原文件字节并追加。
 */
export function createDshMemoryEntryPatchText(text: string, name: string, config: Record<string, unknown>): string {
  const header = '# dsh-memory manual route (created by plugin; #213)\n'
  // 块状 config：后续 updateLlmRoute/updateLlmConsolidate 的定向文本编辑才能继续工作
  const cfgLines = Object.entries(config).map(([k, v]) => `    ${k}: ${JSON.stringify(v)}`).join('\n')
  const block = `- id: dsh-memory\n  name: ${JSON.stringify(name || 'dsh-memory')}\n  config:\n${cfgLines}\n`
  const stripped = text.replace(/#[^\n]*/g, '').trim()
  if (!stripped || stripped === '[]') return `${header}${block}`
  return `${text.replace(/\s+$/, '')}\n\n${header}${block}`
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length
}

/** 在 patch 文本中设置/清除 dsh-memory entry 的 llmProvider/llmModel（其余字节保持不变）。 */
export function updateLlmRouteInPatchText(text: string, provider: string, model: string): string {
  // bug#103：拒绝任何可能改变 YAML 结构的字符（白名单，而不是转义）
  if (provider && !isSafeRouteToken(provider)) return text
  if (model && !isSafeRouteToken(model)) return text
  if ((provider && !model) || (!provider && model)) return text
  const lines = text.split('\n')
  const start = lines.findIndex((ln) => /^\s*-\s*id:\s*dsh-memory\s*$/.test(ln))
  if (start === -1) return text
  const entryIndent = indentOf(lines[start])
  // 块结束：第一个缩进 <= entryIndent 的非空行（即外层 insert item 或下一个 top-level entry）
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    const ln = lines[i]
    if (!ln.trim()) continue
    if (indentOf(ln) <= entryIndent) { end = i; break }
  }
  // 删除已有的 llmProvider/llmModel
  const block: string[] = []
  for (let i = start; i < end; i++) {
    if (/^\s*llm(Provider|Model)\s*:/.test(lines[i])) continue
    block.push(lines[i])
  }
  if (provider && model) {
    const cfg = block.findIndex((ln) => /^\s*config\s*:\s*$/.test(ln))
    if (cfg !== -1) {
      const keyIndent = ' '.repeat(indentOf(block[cfg]) + 2)
      block.splice(cfg + 1, 0, `${keyIndent}llmProvider: ${JSON.stringify(provider)}`, `${keyIndent}llmModel: ${JSON.stringify(model)}`)
    } else {
      const nameIdx = block.findIndex((ln) => /^\s*name\s*:/.test(ln))
      const at = nameIdx === -1 ? block.length : nameIdx + 1
      const cfgIndent = ' '.repeat(entryIndent + 2)
      const keyIndent = ' '.repeat(entryIndent + 4)
      block.splice(at, 0, `${cfgIndent}config:`, `${keyIndent}llmProvider: ${JSON.stringify(provider)}`, `${keyIndent}llmModel: ${JSON.stringify(model)}`)
    }
  }
  return [...lines.slice(0, start), ...block, ...lines.slice(end)].join('\n')
}


/** T76/#109：设置/清除 dsh-memory 的 llmConsolidate（布尔写入为 true/false 字面量）。 */
export function updateLlmConsolidateInPatchText(text: string, enabled: boolean): string {
  const lines = text.split('\n')
  const start = lines.findIndex((ln) => /^\s*-\s*id:\s*dsh-memory\s*$/.test(ln))
  if (start === -1) return text
  const entryIndent = indentOf(lines[start])
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    const ln = lines[i]
    if (!ln.trim()) continue
    if (indentOf(ln) <= entryIndent) { end = i; break }
  }
  const block: string[] = []
  for (let i = start; i < end; i++) {
    if (/^\s*llmConsolidate\s*:/.test(lines[i])) continue
    block.push(lines[i])
  }
  const cfg = block.findIndex((ln) => /^\s*config\s*:\s*$/.test(ln))
  const keyIndent = cfg !== -1 ? ' '.repeat(indentOf(block[cfg]) + 2) : ' '.repeat(entryIndent + 4)
  if (cfg !== -1) block.splice(cfg + 1, 0, `${keyIndent}llmConsolidate: ${enabled ? 'true' : 'false'}`)
  else {
    const nameIdx = block.findIndex((ln) => /^\s*name\s*:/.test(ln))
    const at = nameIdx === -1 ? block.length : nameIdx + 1
    block.splice(at, 0, `${' '.repeat(entryIndent + 2)}config:`, `${keyIndent}llmConsolidate: ${enabled ? 'true' : 'false'}`)
  }
  return [...lines.slice(0, start), ...block, ...lines.slice(end)].join('\n')
}

/** T88/#130：把抽取方式写回 profile patch（dsh-memory block 的 config.extractMode）。 */
export function updateExtractModeInPatchText(text: string, mode: 'llm' | 'regex'): string {
  const lines = text.split('\n')
  const start = lines.findIndex((ln) => /^\s*-\s*id:\s*dsh-memory\s*$/.test(ln))
  if (start === -1) return text
  const entryIndent = indentOf(lines[start])
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    const ln = lines[i]
    if (!ln.trim()) continue
    if (indentOf(ln) <= entryIndent) { end = i; break }
  }
  const block: string[] = []
  for (let i = start; i < end; i++) {
    if (/^\s*extractMode\s*:/.test(lines[i])) continue
    block.push(lines[i])
  }
  const cfg = block.findIndex((ln) => /^\s*config\s*:\s*$/.test(ln))
  const keyIndent = cfg !== -1 ? ' '.repeat(indentOf(block[cfg]) + 2) : ' '.repeat(entryIndent + 4)
  const line = `${keyIndent}extractMode: ${mode}`
  if (cfg !== -1) block.splice(cfg + 1, 0, line)
  else {
    const nameIdx = block.findIndex((ln) => /^\s*name\s*:/.test(ln))
    const at = nameIdx === -1 ? block.length : nameIdx + 1
    block.splice(at, 0, `${' '.repeat(entryIndent + 2)}config:`, line)
  }
  return [...lines.slice(0, start), ...block, ...lines.slice(end)].join('\n')
}
