/**
 * bug#95 渲染回归（v0.14.5 审查 A1）：真实 React 渲染，断言记忆原文不会被当成 HTML。
 * 用 esbuild 把 src/client.tsx 的 MemoryTable 打进临时 ESM，再用 react-dom/server 渲染。
 */
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// 输出必须落在仓库内，Node 才能按 package.json 解析 react/react-dom（外部依赖）
const dir = mkdtempSync(join(process.cwd(), '.tmp-render-'))
const entry = join(dir, 'entry.tsx')
const outfile = join(dir, 'bundle.mjs')
const clientPath = new URL('../src/client.tsx', import.meta.url).pathname
writeFileSync(entry, `export { MemoryTable, DetailDrawer, __setTestState } from ${JSON.stringify(clientPath)}\n`)

await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'error',
})
const { MemoryTable, DetailDrawer, __setTestState } = await import(pathToFileURL(outfile).href)
const React = (await import('react')).default
const { renderToStaticMarkup } = await import('react-dom/server')

const evil = '<img src=x onerror="window.__x=1">恶意内容'
const base = { id: 7, kind: 'semantic', tier: 'stm', stability: 3, state: 'active', reinforcement_count: 1, value_score: 0.5 }

// 1) 浏览模式：纯文本 + React children 自动转义
const browse = renderToStaticMarkup(React.createElement(MemoryTable, {
  rows: [{ ...base, text: evil }], mode: 'browse', preview: null, selected: null,
}))
assert.ok(!/<img[\s>]/i.test(browse), 'browse mode does NOT emit an img element (bug#95 XSS)')
assert.ok(browse.includes('&lt;img'), 'browse mode renders the literal escaped text')
assert.ok(!/onerror=/i.test(browse.replace(/&quot;/g, '"')) || browse.includes('&lt;'), 'attribute injection neutralized')

// 2) 命中测试模式：高亮片段也是 React 元素（mark），不拼 HTML
const test = renderToStaticMarkup(React.createElement(MemoryTable, {
  rows: [{ m: { ...base, text: evil }, sc: 0.9, tk: ['img'], inj: true }], mode: 'test', preview: {}, selected: null,
}))
assert.ok(!/<img[\s>]/i.test(test), 'test mode does NOT emit an img element (bug#95 XSS)')
assert.ok(test.includes('<mark>img</mark>'), 'test mode highlights via a real mark element')
assert.ok(test.includes('&lt;'), 'test mode keeps the rest of the text escaped')

// 3) 噪声/合并标记以独立元素渲染，而不是字符串拼接
const marks = renderToStaticMarkup(React.createElement(MemoryTable, {
  rows: [{ ...base, text: '普通内容', noise: 1, merged_from: '[3]' }], mode: 'browse', preview: null, selected: null,
}))
assert.ok(marks.includes('dsh-memory__nf') && marks.includes('dsh-memory__mf'), 'noise/merged badges are separate elements (bug#95)')

// 4) #190：认知 Tab「其他重要认知」点详情时 s.items 为空 → 抽屉必须用 detailMemory 兜底，不得白屏
__setTestState({
  selected: 42,
  detail: { source_snippet: '团队约定：所有接口必须写单元测试，覆盖率不低于 80%。'.repeat(1) },
  detailMemory: { ...base, id: 42, text: '团队约定：所有接口必须写单元测试', last_review_at: Date.now(), created_at: Date.now() - 86_400_000 },
  items: [],
  profile: null,
  hitHistory: [],
  audit: [],
})
let drawer
try {
  drawer = renderToStaticMarkup(React.createElement(DetailDrawer))
} catch (err) {
  throw new Error(`#190: 空 items + detailMemory 渲染抽屉不得抛错（旧实现 currentR/DecayCurve 对 undefined 取值崩溃）：${err?.message || err}`)
}
assert.ok(drawer.includes('记忆详情 #42'), '#190: 抽屉以 detailMemory 兜底渲染')
assert.ok(drawer.includes('单元测试'), '#190: 抽屉展示记忆内容')
assert.ok(drawer.includes('可提取概率'), '#190: 使用情况区块渲染')
__setTestState({ selected: null, detail: null, detailMemory: null })

rmSync(dir, { recursive: true, force: true })
console.log('render-xss: PASS（浏览/命中测试两种模式均无裸 HTML 注入；#190 空列表详情抽屉不白屏）')
