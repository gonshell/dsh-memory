/**
 * dsh-memory — Cordis plugin skeleton.
 * Delivers short/mid/long-term memory with forgetting-curve decay.
 * See AGENTS.md for development rules and NOTES.md for ZenTao/Obsidian links.
 */
import type { Context } from '@deepseek-ai/cordis'

export interface MemoryConfig {
  enabled?: boolean
  topK?: number
  injectBudgetChars?: number
  forgetThreshold?: number
}

export default function apply(ctx: Context, config: MemoryConfig = {}) {
  const options = {
    enabled: config.enabled ?? true,
    topK: config.topK ?? 4,
    injectBudgetChars: config.injectBudgetChars ?? 4000,
    forgetThreshold: config.forgetThreshold ?? 0.2,
  }

  // TODO(T15): plugin service + SQLite store + FTS5
  // TODO(T16): register into profile via cordis.patch.yml; verify dump-config
  // Hook points (verified present in dsh 0.2.2-rc.1):
  //   system-prompt/assemble (waterfall) -> first-turn recall injection
  //   session/event (sync)              -> enqueue completed turns (async extract)
  //   ctx.tools.register(defineTool())  -> memory_add/search/forget/pin/correct/explain

  // Listeners registered via ctx.on() are disposed automatically with the
  // plugin fiber, so no explicit unmount hook is needed here.
  return { options }
}
