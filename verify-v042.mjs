/**
 * dsh-memory v0.4.2 真机验证脚本（只读，不修改数据）。
 * 用法（在 proxy 上）：
 *   node verify-v042.mjs [db路径]
 * 默认路径：$DSH_MEMORY_DB 或 ~/.dsh/memory/memory.db
 *
 * 输出 4 个验证点的当前状态：
 *   1) 自动捕获（memories 中是否有带 source_session 的条目）
 *   2) 首轮注入（injections 表是否有行）
 *   3) 回答引用强化（reviews 表 used_in_answer=1 + reinforcement_count>1）
 *   4) 写操作审计与回滚（audit_log 表是否有行）
 */
import { DatabaseSync } from 'node:sqlite'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'

const dbPath = process.argv[2] || process.env.DSH_MEMORY_DB || join(homedir(), '.dsh', 'memory', 'memory.db')
console.log('数据库路径:', dbPath)
if (!existsSync(dbPath)) {
  console.error('✗ 数据库不存在。请确认路径；可传参: node verify-v042.mjs /path/to/memory.db')
  process.exit(1)
}
const db = new DatabaseSync(dbPath, { readOnly: true })
const q = (sql, ...args) => { try { return db.prepare(sql).all(...args) } catch (e) { return [{ __error: e.message }] } }

const ok = (b) => b ? '✓ 通过' : '✗ 未通过'
let pass = 0
const check = (label, condition, detail) => {
  console.log(`\n${ok(condition)} ${label}`)
  if (detail) console.log('   ', detail)
  if (condition) pass++
}

// ---- 1. 自动捕获 ----
console.log('\n===== 1. 自动捕获（bug #31/#8）=====')
const captured = q("SELECT id, substr(text,1,50) AS text, kind, source_session, created_at FROM memories WHERE source_session IS NOT NULL AND source_session != '' ORDER BY created_at DESC LIMIT 10")
const autoCount = captured.filter(r => !r.__error).length
check('存在自动捕获的记忆（source_session 非空）', autoCount > 0,
  autoCount ? captured.slice(0,5).map(r => `#${r.id} [${r.kind}] ${r.text} ← ${r.source_session}`).join('\n    ') : '无。说明 turn/end 捕获未生效——在 dsh web 新会话说一句"决定以后都用 XXX"，等回答完成后重跑本脚本。')
const total = q('SELECT COUNT(*) AS n FROM memories')[0]?.n ?? 0
const manual = q("SELECT COUNT(*) AS n FROM memories WHERE source_session IS NULL")[0]?.n ?? 0
console.log(`    统计：总记忆 ${total} 条，其中手动/无来源 ${manual} 条，自动捕获 ${autoCount} 条`)

// ---- 2. 首轮注入 ----
console.log('\n===== 2. 首轮注入（bug #9）=====')
const inj = q("SELECT id, memory_id, session_id, at, query_sim, retrievability, used FROM injections ORDER BY at DESC LIMIT 10")
const injCount = inj.filter(r => !r.__error).length
check('injections 表有注入记录', injCount > 0,
  injCount ? inj.slice(0,5).map(r => `#${r.id} mem#${r.memory_id} sess=${r.session_id} sim=${r.query_sim} used=${r.used}`).join('\n    ') : '无。说明 agent/pre-step 首轮注入未触发——新开一个会话，发一条与已有记忆相关的消息后重跑。')
const usedCount = q('SELECT COUNT(*) AS n FROM injections WHERE used = 1')[0]?.n ?? 0
console.log(`    注入总数 ${injCount}，已标记 used=${usedCount}`)

// ---- 3. 回答引用强化 ----
console.log('\n===== 3. 回答引用强化（bug #10）=====')
const reviews = q("SELECT memory_id, at, grade, used_in_answer FROM reviews ORDER BY at DESC LIMIT 10")
const reviewCount = reviews.filter(r => !r.__error).length
const usedReviews = reviews.filter(r => r.used_in_answer === 1).length
check('reviews 表有 used_in_answer=1 的记录（注入被用于回答）', usedReviews > 0,
  usedReviews ? reviews.slice(0,5).map(r => `mem#${r.memory_id} grade=${r.grade} used=${r.used_in_answer}`).join('\n    ') : '无。说明注入的记忆没有被判定为"用于回答"——在会话里问"之前决定用什么？"让模型引用记忆后重跑。')
const reinforced = q('SELECT COUNT(*) AS n FROM memories WHERE reinforcement_count > 1')[0]?.n ?? 0
console.log(`    强化过的记忆(reinforcement_count>1)：${reinforced} 条`)

// ---- 4. 审计与回滚 ----
console.log('\n===== 4. 写操作审计与回滚（story #17）=====')
const audits = q("SELECT id, memory_id, op, origin, at FROM audit_log ORDER BY at DESC LIMIT 10")
const auditCount = audits.filter(r => !r.__error).length
check('audit_log 表有写操作记录', auditCount > 0,
  auditCount ? audits.slice(0,5).map(r => `#${r.id} mem#${r.memory_id} op=${r.op} origin=${r.origin}`).join('\n    ') : '无。说明面板写操作（编辑/固定/归档/删除/新增）未走到 mutateMemory——在面板里做一次写操作后重跑。')
const rollbackCount = q("SELECT COUNT(*) AS n FROM audit_log WHERE op = 'rollback'")[0]?.n ?? 0
console.log(`    审计记录 ${auditCount}，其中回滚操作 ${rollbackCount}`)

console.log(`\n===== 结果：${pass}/4 项通过 =====`)
if (pass < 4) {
  console.log('提示：每项通过后需要在 dsh web 里先产生对应的真实行为（对话/写操作），再重跑本脚本。')
  console.log('本地 smoke 通过不等于真机验证通过——必须以本脚本的实测数据为准。')
}
db.close()
