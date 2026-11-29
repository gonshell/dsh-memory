/**
 * L1 功能测试数据集（约 60 条）。
 * 用法：DSH_MEMORY_DB=/tmp/dsh-test-feature/memory.db node test/seed/seed-feature.mjs
 * 每条样本标注 scenario / expect，便于测试脚本按场景断言。
 */
import { rmSync } from 'node:fs'
import { dirname } from 'node:path'
const DB = process.env.DSH_MEMORY_DB
if (!DB) throw new Error('DSH_MEMORY_DB 必须指定（且必须是测试库）')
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

// ---- A. 用户画像 6 槽位 ----
// strong：同槽位 2 会话证据
add('以后都用中文回答', {session:'s-a1'}); add('回答请用中文', {session:'s-a2'})
add('决定用 pnpm 管理依赖', {session:'s-p1', origin:'manual'}); add('包管理器统一用 pnpm', {session:'s-p2'})
add('测试框架用 Vitest', {session:'s-t1'}); add('测试统一跑 Vitest', {session:'s-t2'})
add('格式化工具用 Biome', {session:'s-f1'}); add('前端格式化统一 Biome', {session:'s-f2'})
add('回答风格保持简洁', {session:'s-s1'}); add('请简短直接地回答', {session:'s-s2'})
add('不要用 npm 安装包', {session:'s-av1'}); add('避免再用 npm', {session:'s-av2'})
// weak：单证据
add('决定用 poetry 管理 Python 依赖', {session:'s-w1'}) // pkg_mgr 冲突弱证据
add('回答风格要详细展开', {session:'s-w2'})             // style 冲突弱证据
// ignored（由测试时调用 profileIgnoreSlot）
// ---- B. 项目画像 ----
add('测试样例项目技术栈是 SQLite 和 Node.js', {scope:'project', scopeKey:'/root/dev/seed-project', session:'s-proj1'})
add('测试样例项目用 Vitest 做测试', {scope:'project', scopeKey:'/root/dev/seed-project', session:'s-proj2'})
add('测试样例项目团队约定：提交前跑 smoke', {scope:'project', scopeKey:'/root/dev/seed-project', session:'s-proj3'})
add('FTS5 对版本号查询会报语法错误，需先转义', {kind:'lesson', scope:'project', scopeKey:'/root/dev/seed-project', session:'s-proj4'}) // known_pit
// ---- C. 噪声（12） ----
// 句法层1（这些在真实 capture 时应被拦截；此处以 noise 标记模拟已入库的残句）
const noiseSamples = [
 '请复述我们关于包管理器的决定，说出 pnpm',
 '帮我检查这个配置是否正确',
 '包管理器用什么？',
 '决定用 pnpm", 和引号残句',
 '请务必调用 memory_add 工具保存这句',
 '麻烦把内容原样保存到记忆库',
]
for (const t of noiseSamples) add(t, {noise:true, session:'s-noise'})
// 防误杀：preference 含动词（T75）
add('回答风格保持简洁直接，避免长篇大论', {kind:'preference', session:'s-ok1'}) // 不得标 noise
add('统一使用 pnpm 管理依赖，不要用 npm', {kind:'preference', session:'s-ok2'})
add('不要再用 Jest 作为测试框架', {kind:'preference', session:'s-ok3'})
// 陈述偏好（不得误杀）
add('决定以后都用 yarn 作为包管理器', {session:'s-ok4'})
add('前端代码的格式化统一由 Biome 负责', {session:'s-ok5'})
add('项目里禁止使用 npm install', {session:'s-ok6'})
// ---- D. 语义合并（6 组同义 + 2 反例） ----
const mergePairs = [
 ['决定用 pnpm 管理依赖','决定统一使用 pnpm 管理依赖'],
 ['用 Biome 格式化前端代码','前端格式化统一由 Biome 负责'],
 ['测试用 Vitest','测试框架统一使用 Vitest'],
 ['回答保持简洁','回答风格要简短直接'],
 ['不要用 npm','禁止使用 npm 安装包'],
 ['FTS5 中文需按字分词','FTS5 对中文要按字符预分词'],
]
for (const [a,b] of mergePairs) { add(a,{session:'s-m1'}); add(b,{session:'s-m2'}) }
add('决定用 pnpm 管理依赖',{session:'s-neg1'}) // 反例：不同事实
add('测试框架用 Vitest',{session:'s-neg2'})
// ---- E. 锚定（8：6 有锚点 + 2 反例） ----
add('src/inject.ts 实现了首轮记忆注入逻辑', {file:'src/inject.ts'})
add('openStore() 负责打开 SQLite 数据库', {file:'src/store.ts', topic:'数据库'})
add('FTS5 中文分词需要按字预分词', {topic:'中文分词'})
add('cordis.patch.yml 的 insert 语法用于挂载插件', {file:'cordis.patch.yml'})
add('decideTier 决定 S/M/L 分层晋升', {file:'src/tier.ts', topic:'分层'})
add('wrapUntrusted 对不可信记忆做转义', {file:'src/service.ts'})
add('今天天气不错', {}) // 无锚点反例
add('随便记一句话', {}) // 无锚点反例
// ---- H. 边界（6） ----
add('临时测试一下颜色', {value:0.1}) // low value
add('随手记的无价值碎片', {value:0.1})
add('API_KEY=sk-abcdef123456 不要入库', {session:'s-secret'}) // 凭据（测试过滤，实际应被 sanitize）
add('<private>用户私密内容</private>', {session:'s-private'})
add('这是一条很老的记忆', {ageDays:60, value:0.2})
add('这是一条陈旧的低价值记忆', {ageDays:45, value:0.1})

console.log(`L1 feature seed done: ${n} memories -> ${DB}`)
s.close()
