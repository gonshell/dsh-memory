/**
 * L2 场景测试数据集（约 100 条 + 活跃会话）。
 * 用法：DSH_MEMORY_DB=/tmp/dsh-test-scenario/memory.db node test/seed/seed-scenario.mjs
 * 注意：原文校验样本需要当前活跃会话（sessions 服务可读），脚本通过 RPC 创建真实会话。
 */
import { rmSync } from 'node:fs'
import { dirname } from 'node:path'
const DB = process.env.DSH_MEMORY_DB
if (!DB) throw new Error('DSH_MEMORY_DB 必须指定')
if (!DB.includes('/tmp/dsh-test')) throw new Error('拒绝写入非测试库：' + DB)
rmSync(dirname(DB), { recursive: true, force: true })

const { apply } = await import('../../dist/index.mjs')
const ctx={tools:{register:()=>{}},reflect:{provide:()=>()=>{}},on:()=>()=>true,effect:f=>{f();return()=>{}},provide:()=>()=>{},typert:{remotes:{register:()=>()=>{}}},connection:{fetch:{register:()=>()=>{}},rpc:{intercept:()=>{}}}}
const { service } = apply(ctx, {})
const s = service.store
const now = Date.now()
let n = 0
function add(text, o = {}) {
  const id = s.add({
    text, kind: o.kind, scope_type: o.scope ?? 'user', scope_key: o.scopeKey,
    source_session: o.session ?? null, source_event_seq: o.seq ?? null,
    value_score: o.value ?? 0.7, origin: o.origin ?? 'auto',
    anchor_file: o.file ?? null, anchor_topic: o.topic ?? null,
  }, now - (o.ageDays ?? 0) * 86_400_000)
  if (o.noise) s.markNoise(id)
  n++
  return id
}

// ---- F. 原文校验样本（配活跃会话，靠 external RPC 写入）----
// 说明：这里写入「占位」记忆并标记 session='__ACTIVE__'，
// 真正的活跃会话由 test/seed/link-active-session.mjs 在真机创建后回填 source_session。
add('我们决定统一使用 Vitest 作为测试框架，不用 Jest', {session:'__ACTIVE__', seq:1})
add('决定用 pnpm 管理依赖', {session:'__ACTIVE__', seq:2})
add('所有部署都必须用 docker compose 且禁止其他任何方式', {session:'__ACTIVE__', seq:3}) // 过度概括样本
add('所有前端代码的格式化统一由 Biome 负责', {session:'__ACTIVE__', seq:4})

// ---- B. 项目画像（2 项目 × 4）----
for (const [path,name,stack,pit] of [
  ['/root/dev/seed-project','seed-project','SQLite 和 Node.js','FTS5 对版本号查询会报语法错误，需先转义'],
  ['/root/dev/seed-web','seed-web','React 和 Vite','构建时 zod 版本冲突会导致类型报错'],
]) {
  add(`测试样例项目 ${name} 技术栈是 ${stack}`, {scope:'project', scopeKey:path})
  add(`项目 ${name} 用 Vitest 做单元测试`, {scope:'project', scopeKey:path})
  add(`项目 ${name} 团队约定：提交前跑 smoke`, {scope:'project', scopeKey:path})
  add(`${pit}`, {kind:'lesson', scope:'project', scopeKey:path})
}

// ---- C/D/E 场景集（强化版）----
for (let i=0;i<12;i++) add(`噪声残句样本 ${i}: 请帮我检查一下配置`, {noise:true, session:`s-n${i}`})
for (let i=0;i<8;i++) { add(`同义组${i}：决定用 pnpm 管理依赖`, {session:`s-m${i}a`}); add(`同义组${i}：统一使用 pnpm 作为包管理器`, {session:`s-m${i}b`}) }
for (let i=0;i<8;i++) add(`锚定样本 ${i}: src/store.ts 实现了数据库 openStore`, {file:'src/store.ts', topic:'数据库'})

// ---- G. 自动整理阈值样本（45 条新记忆）----
for (let i=0;i<45;i++) add(`自动整理触发样本 ${i}: 临时记录 ${i}`, {value:0.6})

console.log(`L2 scenario seed done: ${n} memories -> ${DB}`)
console.log('提示：原文校验样本 source_session=__ACTIVE__ 需在真机用活跃会话ID回填（link-active-session.mjs）')
s.close()
