import { apply, MemoryRemote } from '../dist/index.mjs'
// 1. 原型 marker
const DESC = '@deepseek-ai/dsh-typert-protocol/remote-methods'
const marker = Object.getOwnPropertyDescriptor(MemoryRemote.prototype, DESC)?.value
console.log('marker:', marker?.version, '|', marker?.methods?.map(m => m.method).join(','))
// 2. 走 apply → provide 捕获实例 → binding
let captured = null
const ctx = { tools:{register:()=>{}}, on:()=>()=>true, effect:(f)=>{f();return()=>{}}, provide:(k,v)=>{ if(k==='memoryRemote') captured=v; return ()=>{} }, typert:{remotes:{register:()=>()=>{}}}, connection:{fetch:{register:()=>()=>{}}} }
apply(ctx, {})
const b = captured?.typertRemote
console.log('binding:', b ? { serviceKey: b.serviceKey, namespace: b.namespace, serviceIsSelf: b.service === captured } : 'MISSING')
// 3. gateway readBinding 等价校验：service===实例 && namespace==='memory'
console.log('readBinding would pass:', !!b && b.service === captured && b.namespace === 'memory')
