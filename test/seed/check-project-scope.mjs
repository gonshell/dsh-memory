#!/usr/bin/env node
/**
 * bug #58 B 部分：真机证据检查脚本。
 *
 * 用法（在 dsh-harness-test 上，用户已在项目/workspace 目录发起过一次会话后运行）：
 *   node test/seed/check-project-scope.mjs
 *
 * 输出：最近 10 条记忆的 scope_type / scope_key / source_session / 文本摘要，
 *      并判定是否存在 capture 链路产生的 project scope 记忆。
 */
import { DatabaseSync } from 'node:sqlite'

const DB = process.env.DSH_MEMORY_DB || '/root/.dsh/memory/memory.db'
const db = new DatabaseSync(DB, { readOnly: true })

const rows = db.prepare(`
  SELECT id, scope_type, scope_key, source_session, substr(text,1,60) AS t, created_at
  FROM memories
  WHERE state = 'active'
  ORDER BY id DESC LIMIT 10
`).all()

console.log('=== 最近 10 条 active 记忆 ===')
for (const r of rows) {
  console.log(
    `#${r.id} scope_type=${r.scope_type} scope_key=${JSON.stringify(r.scope_key)} ` +
    `session=${r.source_session ?? 'null'} | ${r.t}`
  )
}

const projRows = db.prepare(`
  SELECT id, scope_key, source_session, substr(text,1,60) AS t
  FROM memories
  WHERE state = 'active' AND scope_type = 'project'
  ORDER BY id DESC LIMIT 5
`).all()

console.log('\n=== project scope 记忆 ===')
if (projRows.length === 0) {
  console.log('无 project scope 记忆 —— 尚未在项目/workspace 目录产生记忆，B 部分未达成')
  process.exitCode = 1
} else {
  for (const r of projRows) {
    console.log(`#${r.id} scope_key=${r.scope_key} session=${r.source_session ?? 'null'} | ${r.t}`)
  }
  const withSession = projRows.filter((r) => r.source_session)
  console.log(
    `\n判定：找到 ${projRows.length} 条 project scope 记忆，其中 ${withSession.length} 条有 source_session` +
    (withSession.length > 0 ? ' → B 部分达成（capture 链路写入）' : ' → 但均无 source_session，可能是手工 seed')
  )
  process.exitCode = withSession.length > 0 ? 0 : 1
}

db.close()
