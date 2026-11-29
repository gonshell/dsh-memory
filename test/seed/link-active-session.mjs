/**
 * 在测试环境创建真实会话，产生可读 transcript 的记忆，并把 L2 占位样本
 * (source_session='__ACTIVE__') 回填为该活跃会话 ID。
 * 用法（在 dsh-harness-test 上）：DSH_MEMORY_DB=<lib> node link-active-session.mjs
 */
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
const DB = process.env.DSH_MEMORY_DB
const cookie = readFileSync('/tmp/dsh_cookie.txt','utf8').trim()
async function call(m,args,full=false){const payload=full?{args}:{args:{input:args}};const body=JSON.stringify({type:'client-request',rpcId:'q'+Math.random().toString(36).slice(2),method:m,payload});const r=await fetch('http://127.0.0.1:3079/api/'+m,{method:'POST',headers:{'Content-Type':'application/json','Cookie':cookie},body});return (await r.json()).result}

// 1) 真实会话（transcript 说 pnpm / Vitest / 仅前端 Biome）
const c=await call('session/create',{request:{}},true)
const SID=c.value.sessionId
const prompt='我们决定统一使用 Vitest 作为测试框架，不用 Jest；包管理器用 pnpm；前端代码格式化统一由 Biome 负责。'
await call('session/prompt',{request:{requestId:'seed-'+Date.now(),sessionId:SID,mode:'queue',content:[{type:'text',text:prompt}]}},true)
for(let i=0;i<40;i++){
  const s=(await call('session/list',{_request:{}},true)).value?.items?.find(x=>x.sessionId===SID)
  if(s&&!s.running&&s.projections?.values?.sessionListMetadata?.lastPromptAt)break
  await new Promise(r=>setTimeout(r,3000))
}
console.log('ACTIVE SESSION:',SID)

// 2) 回填占位样本
const db=new DatabaseSync(DB,{readWrite:true})
const r=db.prepare("UPDATE memories SET source_session=?, source_event_seq=CASE WHEN source_event_seq IS NULL THEN 1 ELSE source_event_seq END WHERE source_session='__ACTIVE__'").run(SID)
console.log('LINKED rows:',r.changes)
db.close()
