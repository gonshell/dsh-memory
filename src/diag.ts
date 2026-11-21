/**
 * Diagnostic sink (bug #9 / #33 field debugging).
 * Writes timestamped lines to $DSH_HOME/memory/diag.log so真机 failures that
 * were silently swallowed by fail-open onError() become visible over SSH.
 * Best-effort: never throws.
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

let sinkPath: string | null = null

function resolveSink(): string {
  if (sinkPath) return sinkPath
  const home = process.env.DSH_MEMORY_DB
    ? dirname(process.env.DSH_MEMORY_DB)
    : join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'memory')
  sinkPath = join(home, 'diag.log')
  try { mkdirSync(dirname(sinkPath), { recursive: true }) } catch { /* ignore */ }
  return sinkPath
}

/** Append one diagnostic line. Best-effort; never throws. */
export function diag(event: string, detail?: unknown): void {
  const line = `${new Date().toISOString()} [${event}] ${
    detail === undefined ? '' : typeof detail === 'string' ? detail : JSON.stringify(detail)
  }\n`
  try {
    appendFileSync(resolveSink(), line, { mode: 0o600 })
  } catch (err) {
    try { process.stderr.write(`[diag-FAIL ${event}] ${err instanceof Error ? err.message : err}\n`) } catch {}
  }
  // Fixed /tmp mirror — immune to HOME/env path variables (field debugging).
  try { appendFileSync('/tmp/dsh-memory-diag.log', line) } catch {}
}
