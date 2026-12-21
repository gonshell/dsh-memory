/**
 * dsh-memory browser half — story #17: two primary views (Library + Insights).
 * Sidebar entry + main panel via Cordis slots; native RPC on /api/dsh-memory/*.
 * React + react/jsx-runtime are host-provided externals (ModuleLoader).
 */
import React, { useRef, useSyncExternalStore, useEffect, useState } from 'react'

export const inject = ['connection']
const PANEL_ID = 'dsh-memory'
// BUG #76: derived from the single source of truth (endpoints.ts).
const GATEWAY_ENDPOINTS = new Set(GATEWAY_METHODS)
const NO_ARG_ENDPOINTS = new Set(NO_ARG_METHODS)
const LABEL = '记忆'

type RpcResult<T = any> = { ok: boolean; value?: T; error?: { message: string } }
interface MemoryItem {
  id: number; text: string; kind: string; tier: string; scope_type: string; scope_key: string
  source_session: string | null; source_event_seq: number | null; stability: number
  value_score: number; state: string; reinforcement_count: number; created_at: number
  last_review_at?: number; difficulty?: number; lapse_count?: number; origin?: string; updated_at?: number
  merged_from?: string | null; merged_into?: number | null; noise?: number
  anchor_file?: string | null; anchor_topic?: string | null
}
type View = 'profile' | 'library' | 'insights'
/** BUG #85: 状态/类型/层级/审计操作中文标签。 */
const STATE_CN: Record<string, string> = { active: '有效', archived: '已归档', tombstone: '已删除' }
/** T92（§2.14.4⑤）：archived + merged_into → 「已归档·已被取代」；其余 archived → 「已归档」。
 * #181-5：不再用 valid_to 判「已被取代」——迁移 b) 疑问行 valid_to=created_at 是时间性失效，不是被取代。 */
function stateLabel(row: any): string {
  if (!row) return '—'
  if (row.state === 'archived') return row.merged_into != null ? '已归档·已被取代' : '已归档'
  return STATE_CN[row.state] ?? row.state
}
const KIND_CN: Record<string, string> = {
  semantic: '语义', preference: '偏好', lesson: '教训', episodic: '情景', procedural: '程序', summary: '摘要',
}
const TIER_CN: Record<string, string> = { stm: '短期', mtm: '中期', ltm: '长期' }
const OP_CN: Record<string, string> = {
  add: '新增', rewrite: '修订', correct: '纠正', pin: '固定', archive: '归档',
  restore: '恢复', forget: '删除', noise: '标记噪声', rollback: '回滚',
  'consolidate:verify': '整理·原文校验', 'consolidate:merge': '整理·合并',
  'consolidate:merge-away': '整理·合并移除', 'consolidate:archive': '整理·淘汰',
}
type Mode = 'browse' | 'test'

let rpcCtx: any = null
/**
 * RPC helper（真机铁律 DSH-07）：
 * - 空参端点走精确 Fetch 路由，payload 恒 `{}`（真机验证可靠）；
 * - 带参端点由 Typert Gateway 分发，payload 必须恰为 `{ args: {...} }`
 *   （gateway remoteRequest 强校验恰好一个 args 键）；非空 payload 打到
 *   精确 Fetch 路由在真机会挂起（bugs #5/#7/#32）。
 */
import { GATEWAY_METHODS, NO_ARG_METHODS } from './endpoints.ts'
import { safeJsonArray, isUnparseableJsonArray } from './safe-json.ts'

// BUG #76: derive from the single source of truth (endpoints.ts) — hand-lists drifted.
function rpc<T = any>(endpoint: string, payload: Record<string, unknown> = {}, opts?: { keepEmpty?: boolean }): Promise<RpcResult<T>> {
  const ctx = rpcCtx
  if (!ctx?.connection?.rpc?.call) return Promise.resolve({ ok: false, error: { message: 'connection unavailable' } })
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(payload)) {
    if (v === undefined) continue
    if (v === null) continue
    if (v === '' && !opts?.keepEmpty) continue
    clean[k] = v
  }
  // all endpoints have an `input` parameter (or accept {} input) — wrap uniformly
  // endpoints with no declared parameters require exactly {args:{}}; the rest
  // take {args:{input:{...}}} (descriptor parameters[0].wire = "input")
  const wire = NO_ARG_ENDPOINTS.has(endpoint) ? { args: {} } : { args: { input: clean } }
  return ctx.connection.rpc.call('/api', `${PANEL_ID}/${endpoint}`, wire)
}

// ---- Store ----
interface StoreState {
  view: View; mode: Mode
  items: MemoryItem[]; total: number
  filter: { kind: string; tier: string; state: string; query: string }; page: number; pageSize: number
  selected: number | null; detail: any | null; detailMemory: any | null; detailLoading: boolean; detailError: string | null
  stats: any | null; diagnostics: any | null
  preview: any | null; previewQuery: string; previewLoading: boolean; previewError: string | null
  actionError: string | null; confirm: { op: string; id?: number; text?: string; auditId?: number } | null
  hitHistory: any[]; audit: any[]; editText: string; version: string | null; fromInsights: boolean
  trend: any[]; recentSnippets: any[]; profile: any | null; consolidCfg: any | null; consolidResult: any | null
  toast: { text: string; undo?: () => void } | null
  filterExtra: string; fromSay: boolean; addOpen: boolean; sayText: string; addText: string
  loading: boolean; error: string | null
}
const pageSize = 50
const initialState: StoreState = {
  view: 'profile', mode: 'browse', items: [], total: 0,
  filter: { kind: '', tier: '', state: '', query: '' }, page: 1, pageSize,
  selected: null, detail: null, detailMemory: null, detailLoading: false, detailError: null,
  stats: null, diagnostics: null, preview: null, previewQuery: '', previewLoading: false, previewError: null,
  actionError: null, confirm: null, hitHistory: [], audit: [], editText: '', version: null, fromInsights: false,
  trend: [], recentSnippets: [], loading: false, error: null, profile: null, consolidCfg: null, consolidResult: null,
  toast: null, filterExtra: '', fromSay: false, addOpen: false, sayText: '', addText: '',
}
let state = initialState
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const setState = (p: Partial<StoreState>) => { state = { ...state, ...p }; emit() }
const store = {
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } },
  getSnapshot: () => state,
}

async function loadList(extra?: { state?: string; includeNoise?: boolean }) {
  setState({ loading: true, error: null })
  const payload: Record<string, unknown> = {}
  if (extra?.state) payload.state = extra.state
  if (extra?.includeNoise) payload.includeNoise = true
  const res = await rpc<{ items: MemoryItem[]; total: number }>('listMemories', payload)
  if (!res.ok || !res.value) { setState({ loading: false, error: res.error?.message ?? '记忆服务暂不可用' }); return }
  setState({ loading: false, items: res.value.items ?? [], total: res.value.total ?? 0 })
}
/** T92/#171：筛选变化时按口径拉取（噪声=仅历史遗留；已取代/归档走默认列表） */
async function refreshForFilter(v: string) {
  if (v === 'noise') await loadList({ includeNoise: true })
  else await loadList()
}

async function loadDetail(id: number) {
  setState({ selected: id, detail: null, detailMemory: null, detailLoading: true, detailError: null, actionError: null }) // bug#92-8: 就地开抽屉，不切视图
  const res = await rpc('getMemory', { id })
  if (!res.ok || !res.value || !(res.value as any).found) {
    setState({ detailLoading: false, detailError: res?.error?.message ?? 'not found' }); return
  }
  const item = state.items.find((m) => m.id === id)
  const [hist, aud] = await Promise.all([
    rpc('getHitHistory', { id }),
    rpc('getAudit', { id }),
  ])
  const payload = res.value as any
  setState({
    detailLoading: false, detail: payload.detail,
    // #190：认知 Tab 未加载记忆库列表时，用 getMemory 返回的摘要兜底渲染抽屉
    detailMemory: payload.memory ?? null,
    editText: item?.text ?? payload.memory?.text ?? '',
    hitHistory: hist.ok ? (hist.value as any).items ?? [] : [],
    audit: aud.ok ? (aud.value as any).items ?? [] : [],
  })
}
async function loadExtras() {
  const [trend, recent] = await Promise.all([rpc('getHitTrend'), rpc('getRecentSnippets')])
  if (trend.ok) setState({ trend: (trend.value as any).items ?? [] })
  if (recent.ok) setState({ recentSnippets: (recent.value as any).items ?? [] })
}
function toast(text: string, undo?: () => void): void {
  // 原型对齐：toast 独立于数据加载（避免 loadProfile 同帧重渲染造成卡顿感）。
  setState({ toast: { text, undo } })
  window.setTimeout(() => { if (state.toast?.text === text) setState({ toast: null }) }, 10_000) // 约束4：批量操作影响多，撤销窗口 10 秒
}

async function loadProfile(force = false) {
  // #204：force=true 跳过缓存强制 LLM 重算（user + 所有有记忆项目），toast 反映真实结果
  if (force) {
    const rr = await rpc('recalcProfile')
    const rv = (rr.value ?? {}) as { ok?: boolean; count?: number }
    if (!rr.ok || !rv.ok) {
      const why = (rv as { message?: string }).message ? `（${(rv as { message?: string }).message}）` : ''
      toast(`重算失败，已保留上次结果${why}`)
    } else toast(`已重算（${rv.count ?? 0} 项）`)
  }
  const [prof, cfg] = await Promise.all([rpc('getProfile'), rpc('getConsolidationConfig')])
  const profile = prof.ok ? prof.value : null
  setState({
    profile,
    consolidCfg: cfg.ok ? cfg.value : null,
  })
  return profile
}
async function ignoreSlot(slotKey: string) {
  const r = await rpc('profileIgnoreSlot', { slotKey })
  if (r.ok) await loadProfile()
}
async function setConsolidationConfig(cfg: Record<string, unknown>) {
  const r = await rpc('setConsolidationConfig', cfg)
  if (r.ok) setState({ consolidCfg: r.value })
}
async function consolidateRun() {
  const r = await rpc('consolidate', {}) // 预演（apply 缺省 false）
  if (r.ok) {
    setState({ actionError: null, consolidResult: r.value }) // T60: report covers all four
    await loadProfile()
  } else setState({ actionError: r.error?.message ?? '整理失败' })
}
async function loadInsights() {
  setState({ loading: true, error: null })
  const [stats, diag, trend] = await Promise.all([rpc('getStats'), rpc('getDiagnostics'), rpc('getHitTrend')])
  if (!stats.ok || !stats.value) { setState({ loading: false, error: stats.error?.message ?? '记忆服务暂不可用' }); return }
  setState({ loading: false, stats: stats.value, diagnostics: diag.ok ? diag.value : null, trend: trend.ok ? (trend.value as any).items ?? [] : [] })
}
/**
 * T20~T23 (SPEC §2.8): 一个按钮两种状态 ——
 *   未预演：[预演召回] → 点击 → 预演态：[清除预演] → 点击 → 未预演
 * 清除预演：只清结果（preview=null），停留在命中测试模式，输入框内容保留。
 * 预演态下修改输入 → 自动复位（原型 onQueryChange 逻辑）。
 */
async function togglePreview() {
  if (state.mode === 'test' && state.preview) {
    setState({ preview: null }) // 清除预演：stay in test mode, keep query
    return
  }
  const q = state.previewQuery.trim()
  if (!q) { toast('请输入一句话'); return }
  setState({ previewLoading: true, previewError: null })
  const res = await rpc('previewRecall', { query: q, topK: 4 })
  if (!res.ok || !res.value) { setState({ previewLoading: false, previewError: res.error?.message ?? '记忆服务暂不可用' }); return }
  setState({ previewLoading: false, preview: res.value })
}

/** T23: 预演态下修改输入 → 自动复位（原型 onQueryChange）。 */
function onPreviewQueryChange(v: string): void {
  if (state.mode === 'test' && state.preview) setState({ preview: null })
  setState({ previewQuery: v })
}
async function doMutate(op: string, id?: number, text?: string, auditId?: number) {
  const item = id != null ? state.items.find((m) => m.id === id) : undefined
  const res = op === 'rollback'
    ? await rpc('rollback', { auditId, expected_updated_at: item?.updated_at ?? undefined })
    : await rpc('mutateMemory', {
        op, id, text,
        kind: op === 'add' ? 'semantic' : undefined,
        expected_updated_at: item?.updated_at ?? undefined,
      })
  const result = res.value as any
  if (!res.ok || (result && result.ok === false)) {
    // BUG #25: on conflict refresh list + detail so the user can retry with
    // fresh updated_at instead of closing/reopening the panel.
    setState({ actionError: result?.error?.message ?? res.error?.message ?? '操作失败', confirm: null })
    await loadList()
    if (id != null) await loadDetail(id)
    return
  }
  const keepId = op === 'rewrite' || op === 'pin' || op === 'archive' || op === 'restore' || op === 'rollback' ? id : undefined
  setState({ actionError: null, confirm: null, detail: null, selected: keepId })
  await loadList()
  if (keepId != null) await loadDetail(keepId)
  // 原型对齐：操作 toast（归档/删除带撤销）
  const label: Record<string, string> = { pin: '已固定为长期', archive: '已归档', restore: '已恢复', forget: '已删除', noise: '已标记为噪声并删除', rewrite: '已修订', correct: '已纠正', add: '已添加' }
  const undoFn = ['archive', 'forget', 'noise'].includes(op) && id != null
    ? async () => {
        await rpc('mutateMemory', { op: op === 'noise' ? 'restore' : 'restore', id })
        await loadList()
        if (keepId != null) await loadDetail(keepId)
      }
    : undefined
  // #57：改变 active 记忆集的操作后自动重算画像并提示（SPEC §7 T13）
  const affectsProfile = ['forget', 'archive', 'restore', 'noise', 'correct', 'rewrite'].includes(op)
  toast((label[op] ?? op) + (affectsProfile ? '，画像已更新' : ''), undoFn)
  if (affectsProfile) {
    await loadProfile()
    if (state.view === 'insights') await loadInsights()
  }
}

/** T35: human-readable origin labels. */
const ORIGIN_HELP: Record<string, string> = {
  auto: '自动记录（会话中自动捕获）',
  manual: '你手动添加',
  human_edited: '你编辑过（内容经人工修订）',
}

// ---- Helpers ----
function retrievability(tDays: number, stability: number): number {
  if (stability <= 0) return 0
  return Math.pow(1 + 0.2346 * (Math.max(0, tDays) / stability), -0.5)
}
/** T88 (原型 hl): 命中词内联高亮（escape 先行）。 */
/**
 * bug#95（v0.14.5 审查 A1）：命中高亮改为返回 React 片段，**不再拼 HTML 字符串**，
 * 从构造上消除「未转义文本拼 HTML 字符串」的存储型 XSS。
 */
/**
 * Bug#101（DSH-18 §2.10.2）：SVG 的 font-size/stroke-width 是 viewBox 用户单位，会随
 * 「viewBox 宽 : 容器宽」等比缩放。任何写死的 viewBox 都无法适配所有窗口，因此
 * viewBox 宽度必须**动态等于容器实际宽度**（ResizeObserver 测量），实现 1:1 渲染：
 * 字号/线宽恒为设计值；高度固定，不参与缩放；下限保护防止极窄时布局崩塌。
 */
function useChartWidth(initial: number, min: number): { ref: React.RefObject<HTMLDivElement>; width: number } {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(initial)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      setWidth(Math.max(min, Math.round(e.contentRect.width))) // 容器实际宽度
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [min])
  return { ref, width }
}

function highlightParts(t: string, tk: string[]): { text: string; hit: boolean }[] {
  const tokens = (tk ?? []).filter((k) => typeof k === 'string' && k.length > 0).map((k) => k.toLowerCase())
  if (!tokens.length) return [{ text: t, hit: false }]
  const lower = t.toLowerCase()
  const mask: boolean[] = new Array(t.length).fill(false)
  for (const k of tokens) {
    let idx = lower.indexOf(k)
    while (idx !== -1) {
      for (let j = idx; j < idx + k.length; j++) mask[j] = true
      idx = lower.indexOf(k, idx + k.length)
    }
  }
  const parts: { text: string; hit: boolean }[] = []
  let cur = ''
  let curHit = mask[0] ?? false
  for (let j = 0; j < t.length; j++) {
    if (mask[j] === curHit) { cur += t[j]; continue }
    if (cur) parts.push({ text: cur, hit: curHit })
    cur = t[j]
    curHit = mask[j]
  }
  if (cur) parts.push({ text: cur, hit: curHit })
  return parts
}

function currentR(item: MemoryItem): number {
  const tDays = Math.max(0, (Date.now() - (item.last_review_at ?? item.created_at)) / 86_400_000)
  return Math.round(retrievability(tDays, item.stability) * 100)
}
const KIND_HELP: Record<string, string> = {
  episodic: '情景记忆：某次具体经历', semantic: '语义记忆：事实、决策',
  procedural: '程序性记忆：流程方法', preference: '偏好：用户约定（常驻不衰减）',
  lesson: '教训：经验总结', summary: '摘要：内容概括',
}
const TIER_HELP: Record<string, string> = {
  stm: 'S 短期：当前会话工作记忆', mtm: 'M 中期：情景记忆，按遗忘曲线衰减',
  ltm: 'L 长期：语义/经验记忆，偏好不衰减',
}
const SCOPE_HELP: Record<string, string> = {
  user: 'user：全局用户级', project: 'project：项目级',
  cwd: 'cwd：工作目录级', repo: 'repo：仓库级',
}
const STABILITY_HELP = '稳定性 S（FSRS）：R 从 100% 衰减到 90% 所需天数；越大衰减越慢。R% 是当前可提取概率。'
// 原型 V4 KC 色板（BUG 对齐：preference 紫、semantic 蓝、lesson 橙）
const KIND_COLORS: Record<string, string> = {
  preference: '#7357c4', semantic: '#3f74d8', lesson: '#dd8438',
  episodic: '#3b93d8', procedural: '#b95cb8', summary: '#868d98',
}

function MemoryIcon() {
  return <svg className="dsh-memory__icon" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3a7 7 0 0 0-7 7c0 2.4 1.2 4.5 3 5.7V19h8v-3.3A7 7 0 0 0 12 3Z" stroke="currentColor" strokeWidth="1.6" />
    <path d="M9 22h6M9 16h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
}

function ConfirmDialog() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  if (!s.confirm) return null
  const { op, id, text, auditId } = s.confirm
  const item = id != null ? s.items.find((m) => m.id === id) : undefined
  const isTextChange = op === 'rewrite' || op === 'add' || op === 'correct'
  const OP_LABEL: Record<string, string> = { forget: '删除', archive: '归档', restore: '恢复', noise: '标记噪声并删除', rewrite: '保存修改', correct: '纠正', add: '新增', pin: '固定为长期', rollback: '回滚', merge: '合并' }
  const opLabel = OP_LABEL[op] ?? op
  const danger = op === 'forget' || op === 'noise'
  return <div className="dsh-memory__confirm" role="alertdialog" aria-label="确认操作">
    <p>确定要<strong>{opLabel}</strong>{id != null ? ` 记忆 #${id}` : ''} 吗？</p>
    {isTextChange ? <div className="dsh-memory__diff">
      {item ? <p className="dsh-memory__diff-old"><s>旧：{item.text}</s></p> : null}
      {op === 'add' ? <textarea aria-label="新记忆内容" rows={3} value={text ?? ''}
        onChange={(e) => setState({ confirm: { ...s.confirm!, text: e.target.value } })} placeholder="输入新记忆内容…" />
        : <p className="dsh-memory__diff-new">新：<code>{text}</code></p>}
    </div> : null}
    {op === 'rollback' ? <p className="dsh-memory__diff">回滚到审计记录 #{auditId} 之前的状态，当前修改将丢失。</p> : null}
    <p className="dsh-memory__note">该操作会记入审计日志，可在详情里回滚。</p>
    <div className="dsh-memory__confirm-actions">
      <button type="button" style={danger ? { borderColor: '#cf4141', color: '#cf4141' } : undefined}
        onClick={() => void doMutate(op, id, text, auditId)}>确认{opLabel}</button>
      <button type="button" onClick={() => setState({ confirm: null })}>取消</button>
    </div>
  </div>
}

function DecayCurve({ item, history, lastReviewAt }: { item: MemoryItem; history: any[]; lastReviewAt?: number }) {
  const S = item.stability || 1
  // Bug#101（DSH-18 §2.10.2 同一原则）：衰减曲线 viewBox 宽同样动态=容器实际宽度，
  // 1:1 渲染（字号 10 / 线宽 1.6 实显即设计值）；高度固定 140+14。
  const { ref: boxRef, width } = useChartWidth(520, 260)
  const height = 140, pad = 22
  const maxT = Math.max(30, S * 3)
  const pts: string[] = []
  for (let i = 0; i <= 50; i++) {
    const t = (i / 50) * maxT
    const r = retrievability(t, S)
    pts.push(`${(pad + (t / maxT) * (width - pad * 2)).toFixed(1)},${(height - pad - r * (height - pad * 2)).toFixed(1)}`)
  }
  const base = lastReviewAt ?? item.created_at
  const marks = history.map((h) => {
    const t = Math.max(0, (h.at - base) / 86_400_000)
    const x = pad + (Math.min(t, maxT) / maxT) * (width - pad * 2)
    const y = height - pad - retrievability(t, S) * (height - pad * 2)
    return <circle key={h.id} cx={x} cy={y} r="3" fill="#e8a33d" />
  })
  // T57: 今天 R=x% 红点（当前时点）+ S 值标注
  const daysSince = Math.max(0, (Date.now() - base) / 86_400_000)
  const todayR = Math.round(retrievability(daysSince, S) * 100)
  const todayX = pad + (Math.min(daysSince, maxT) / maxT) * (width - pad * 2)
  const todayY = height - pad - retrievability(daysSince, S) * (height - pad * 2)
  const exempt = item.kind === 'preference' || item.tier === 'ltm' && item.kind === 'preference'
  // T37: titled axes, Chinese ticks, legend, hover marks — no algorithm change.
  const tick0 = 0
  const tick90 = Math.min(90, maxT)
  return <div ref={boxRef}>
    <p className="dsh-memory__note" style={{ margin: '0 0 4px' }}>衰减曲线 —— 预计记忆强度（随天数下降）</p>
    <svg className="dsh-memory__curve" viewBox={`0 0 ${width} ${height + 14}`} role="img" aria-label="衰减曲线">
      {/* horizontal gridlines at 100%/50%/0 */}
      <line x1={pad} y1={height - pad - (height - pad * 2)} x2={width - pad} y2={height - pad - (height - pad * 2)} stroke="currentColor" opacity="0.12" />
      <line x1={pad} y1={height - pad - (height - pad * 2) / 2} x2={width - pad} y2={height - pad - (height - pad * 2) / 2} stroke="currentColor" opacity="0.12" />
      <polyline points={pts.join(' ')} fill="none" stroke="#5b8def" strokeWidth="1.6" />
      {marks}
      <circle cx={todayX} cy={todayY} r="4" fill="#e05c5c" />
      <text x={Math.min(todayX, width - 120)} y={todayY - 8} fontSize="10" fill="#e05c5c">今天 R={todayR}%</text>
      <text x={pad + 4} y={14} fontSize="10" opacity="0.6">记住的概率</text>
      <text x={width - pad - 4} y={14} fontSize="10" opacity="0.6" textAnchor="end">S = {item.stability.toFixed(1)} 天{exempt ? ' · 不衰减（豁免遗忘扫描）' : ''}</text>
      <text x={pad} y={height - 5} fontSize="10" opacity="0.6">{tick0}天</text>
      <text x={width / 2} y={height - 6} fontSize="10" opacity="0.6" textAnchor="middle">距上次复习天数（0 → {maxT.toFixed(0)}）</text>
      <text x={width - pad} y={height - 5} textAnchor="end" fontSize="10" opacity="0.6">{maxT.toFixed(0)}天</text>
      <text x={pad - 4} y={height - pad - (height - pad * 2) + 3} textAnchor="end" fontSize="10" opacity="0.6">100%</text>
      <text x={pad - 4} y={height - pad - (height - pad * 2) / 2 + 3} textAnchor="end" fontSize="10" opacity="0.6">50%</text>
      <text x={pad - 4} y={height - pad + 3} textAnchor="end" fontSize="10" opacity="0.6">0%</text>
    </svg>
    <p className="dsh-memory__note" style={{ margin: '2px 0 0' }}>
      {item && item.state !== 'active'
        ? '该记忆已失效——以下为历史命中记录，曲线仅供回溯（失效后不再参与召回）。'
        : <><span style={{ color: '#5b8def' }}>━</span> 预计记忆强度（随天数下降） · <span style={{ color: '#e8a33d' }}>●</span> 实际命中（命中后曲线抬升）</>}
    </p>
  </div>
}

/** 详情抽屉 —— 严格按原型 openDetail 八区块（噪声条/合并条/内容/基本信息/来源/使用情况/衰减曲线/命中历史/相关/操作）。 */
export function DetailDrawer() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const [editing, setEditing] = useState(false)
  const [editValue, setEditValue] = useState('')
  // T83：锚点行内编辑（file/topic 各自独立，可共存、可清除）
  const [anchorEdit, setAnchorEdit] = useState<{ field: 'file' | 'topic'; value: string } | null>(null)
  if (s.selected == null) return null
  // #190：列表未加载/该行不在当前列表时，用 getMemory 的摘要兜底，避免 undefined 崩溃白屏
  const item = s.items.find((m) => m.id === s.selected)
    ?? (s.detailMemory && s.detailMemory.id === s.selected ? s.detailMemory : undefined)
  const d = s.detail
  const noise = !!(item as any)?.noise
  const mergedInto = (item as any)?.merged_into
  // bug#98: 非法 JSON 降级为空数组，绝不中断抽屉渲染
  const mergedFrom = safeJsonArray((item as any)?.merged_from)
  const mergedFromBroken = isUnparseableJsonArray((item as any)?.merged_from)
  const belongs = (s.profile?.user ?? []).filter((p: any) => (p.evidence ?? []).includes(s.selected!))
  return <aside className="dsh-memory__drawer" aria-label="记忆详情">
    <div className="dsh-memory__dh"><span>记忆详情 #{s.selected}</span>
      <button type="button" className="dsh-memory__x" onClick={() => setState({ selected: null, detail: null, detailMemory: null, audit: [], hitHistory: [] })}>×</button></div>
    <div className="dsh-memory__db">
      {noise ? <div className="dsh-memory__ban dsh-memory__ban-red"><b>噪声记忆</b><br />这是请求/指令残句，不表达偏好或事实——系统本不该记录它。噪声不参与注入、不参与画像。</div> : null}
      {mergedInto ? <div className="dsh-memory__ban">此记忆已合并到 <b>#{mergedInto}</b> <button type="button" className="dsh-memory__link" onClick={() => void loadDetail(mergedInto)}>查看</button></div> : null}
      {s.detailLoading ? <p className="dsh-memory__note">正在读取详情…</p>
        : s.detailError ? <p className="dsh-memory__error" role="alert">读取详情失败：{s.detailError} <button type="button" className="dsh-memory__link" onClick={() => { if (s.selected != null) void loadDetail(s.selected) }}>重试</button></p>
        : d ? <>
      <div className="dsh-memory__sec"><h4>内容</h4>
        <textarea className="dsh-memory__edit" value={s.editText} onChange={(e) => setState({ editText: e.target.value })} />
        <div className="dsh-memory__acts">
          <button type="button" className="dsh-memory__btn dsh-memory__btn-primary dsh-memory__btn-sm" disabled={s.editText === item?.text || !s.editText.trim()}
            onClick={() => setState({ confirm: { op: 'rewrite', id: s.selected ?? undefined, text: s.editText } })}>保存编辑</button>
          {noise ? <button type="button" className="dsh-memory__btn dsh-memory__btn-sm dsh-memory__btn-danger"
            onClick={() => setState({ confirm: { op: 'noise', id: s.selected ?? undefined } })}>确认是噪声，删除</button> : null}
        </div></div>
      <div className="dsh-memory__sec"><h4>基本信息</h4>
        <dl>
          <dt>类型</dt><dd>{KIND_CN[item?.kind ?? ''] ?? item?.kind ?? '—'}</dd>
          <dt>层级</dt><dd>{TIER_CN[item?.tier ?? ''] ?? item?.tier ?? '—'}</dd>
          <dt>记录方式</dt><dd>{ORIGIN_HELP[item?.origin ?? ''] ?? item?.origin ?? '—'}</dd>
          <dt>作用域</dt><dd>{item?.scope_type === 'user' ? '用户级（跨项目随身）' : item?.scope_type === 'project' ? `项目级（${item?.scope_key ?? ''}）` : (item?.scope_key || item?.scope_type)}</dd>
          <dt>状态</dt><dd>{stateLabel(item)}</dd>
        </dl></div>
      <div className="dsh-memory__sec"><h4>来源</h4>
        <dl>
          <dt>来源会话</dt><dd>{item?.source_session === 'manual' ? <span style={{ color: '#868d98' }}>手动操作（无会话）</span> : item?.source_session ? <code>{item.source_session.slice(0, 20)}…</code> : <span style={{ color: '#868d98' }}>来源未知（历史自动记忆，无法追溯）</span>}</dd>
          <dt>原文</dt><dd><span style={{ color: '#868d98' }}>{d?.source_snippet ? <>{d.source_snippet.slice(0, 80)}{d.source_snippet.length > 80 ? '…' : ''}</> : '当前数据未保留原文'}</span></dd>
        </dl></div>
      <div className="dsh-memory__sec"><h4>使用情况</h4>
        <dl>
          <dt>被用次数</dt><dd>{item?.reinforcement_count ?? 0} 次 <span style={{ color: '#868d98', fontSize: 11 }}>（仅实际用于回答才强化，召回不算）</span></dd>
          <dt>可提取概率</dt><dd>{item ? `R ${currentR(item)}%` : '—'}</dd>
          <dt>稳定性</dt><dd>{(item?.stability ?? 0).toFixed(1)} 天</dd>
          <dt>价值分</dt><dd>{(item?.value_score ?? 0).toFixed(2)}</dd>
          {/* T91（§2.14.2）：难度未评估时不显示数字 */}
          <dt>难度</dt><dd>{(item as any)?.difficulty == null ? <span style={{ color: '#868d98' }}>未评估</span> : (item as any).difficulty}</dd>
        </dl></div>
      <div className="dsh-memory__sec"><h4>锚点</h4>
        {(['file', 'topic'] as const).map((field) => {
          const cur = field === 'file' ? item?.anchor_file : item?.anchor_topic
          const editing = anchorEdit?.field === field
          const save = async (value: string) => {
            const r = await rpc('setMemoryAnchor', { id: s.selected ?? undefined, [field]: value }, { keepEmpty: true })
            const v = r.value as { ok?: boolean; error?: { message?: string } } | undefined
            if (r.ok && v?.ok) {
              setAnchorEdit(null)
              if (s.selected != null) await loadDetail(s.selected)
              await loadList()
              toast(value ? '锚点已更新' : '锚点已清除')
            } else setState({ actionError: v?.error?.message ?? r.error?.message ?? '锚点保存失败' })
          }
          return <div key={field} style={{ marginBottom: 6, fontSize: 12.5 }}>
            <span style={{ color: '#868d98' }}>{field === 'file' ? '文件锚点：' : '主题锚点：'}</span>
            {editing ? <>
              <input type="text" value={anchorEdit!.value} style={{ width: 220 }}
                onChange={(e) => setAnchorEdit({ field, value: e.target.value })} />
              {' '}<button type="button" className="dsh-memory__link" onClick={() => void save(anchorEdit!.value.trim())}>保存</button>
              {' '}<button type="button" className="dsh-memory__link" onClick={() => setAnchorEdit(null)}>取消</button>
              {' '}<button type="button" className="dsh-memory__link" style={{ color: '#cf4141' }} onClick={() => void save('')}>清除锚点</button>
            </> : cur ? <>
              <code>{cur}</code>
              {' '}<button type="button" className="dsh-memory__link" onClick={() => setAnchorEdit({ field, value: cur })}>编辑</button>
              {field === 'file' ? <> {' '}<button type="button" className="dsh-memory__link" onClick={() => {
                setState({ selected: null, detail: null, view: 'library', filterExtra: `anchor:${cur}` })
                void loadList()
              }}>查看该文件全部记忆</button></> : null}
            </> : <>
              未设置
              {' '}<button type="button" className="dsh-memory__link" onClick={() => setAnchorEdit({ field, value: '' })}>添加</button>
            </>}
          </div>
        })}
      </div>
      <div className="dsh-memory__sec"><h4>按批次查看</h4>
        {s.audit.length ? <ul className="dsh-memory__tl">
          {s.audit.map((a: any) => <li key={a.id}>
            <b>{new Date(a.at).toLocaleString()}</b> · {OP_CN[a.op] ?? a.op}
            {a.op !== 'rollback' ? <> · <button type="button" className="dsh-memory__link"
              onClick={() => setState({ confirm: { op: 'rollback', id: s.selected ?? undefined, auditId: a.id } })}>回滚此条</button></> : null}
          </li>)}
        </ul> : <p style={{ fontSize: 12, color: '#868d98' }}>暂无审计记录</p>}
      </div>
      <div className="dsh-memory__sec"><h4>衰减曲线 · 记住的概率随时间下降</h4>
        {item ? <DecayCurve item={item} history={s.hitHistory} lastReviewAt={d?.last_review_at} /> : <p className="dsh-memory__note">详情数据不足，无法绘制衰减曲线</p>}
        <p className="dsh-memory__note" style={{ paddingTop: 4 }}>
          {'曲线：R(t)=(1+0.2346·t/S)^(-0.5)'}。S={(item?.stability ?? 3).toFixed(1)}d。
          {item?.kind === 'preference' ? <b>偏好类记忆不衰减（豁免遗忘扫描）</b> : null}</p></div>
      <div className="dsh-memory__sec"><h4>命中历史</h4>
        {s.hitHistory.length > 0 ? <ul className="dsh-memory__tl">
          {s.hitHistory.map((h: any) => <li key={h.id} className={h.used_in_answer ? 'ok' : ''}>
            <b>{new Date(h.at).toLocaleString()}</b> · {h.used_in_answer ? '用于回答' : '仅召回'}
            {h.score_snapshot ? <> · 稳定性 {h.score_snapshot}</> : null}
          </li>)}
        </ul> : <p style={{ fontSize: 12, color: '#868d98' }}>这条记忆还没有被用到过</p>}</div>
      <div className="dsh-memory__sec"><h4>相关</h4>
        {belongs.length ? <p style={{ fontSize: 12.5 }}>属于画像：{belongs.map((p: any) =>
          <span key={p.slot_key} className="dsh-memory__pill" style={{ marginRight: 5 }}><span className="dsh-memory__pk">{p.name}</span><span className="dsh-memory__pv">{p.value}</span></span>)}</p>
          : <p style={{ fontSize: 12, color: '#868d98' }}>不属于任何画像</p>}
        {mergedFrom.length ? <p style={{ fontSize: 12.5, marginTop: 6 }}>合并自：{mergedFrom.map((x: number) => '#' + x).join('、')}</p> : null}
        {mergedFromBroken ? <p style={{ fontSize: 12, marginTop: 6, color: '#cf4141' }}>合并记录不可解析</p> : null}
      </div>
      <div className="dsh-memory__sec"><h4>操作</h4><div className="dsh-memory__acts">
        {item?.state === 'active' ? <>
          <button type="button" className="dsh-memory__btn dsh-memory__btn-sm" onClick={() => setState({ confirm: { op: 'archive', id: s.selected ?? undefined } })}>归档</button>
          <button type="button" className="dsh-memory__btn dsh-memory__btn-sm dsh-memory__btn-danger" onClick={() => setState({ confirm: { op: 'forget', id: s.selected ?? undefined } })}>删除</button>
        </> : <button type="button" className="dsh-memory__btn dsh-memory__btn-sm" onClick={() => setState({ confirm: { op: 'restore', id: s.selected ?? undefined } })}>恢复</button>}
      </div></div>
        </> : <p className="dsh-memory__empty">未找到该记忆。</p>}
    </div>
  </aside>
}

/** T88 (原型 V4 renderList): 浏览表 + 命中测试表（同一结构双模式）。导出仅供渲染回归测试使用。 */
export function MemoryTable({ rows, mode, preview, selected }: { rows: MemoryItem[]; mode: Mode; preview: any | null; selected: number | null }) {
  const isT = mode === 'test' && !!preview
  return <table className="dsh-memory__table">
    <thead><tr>
      {isT ? <><th>得分</th><th>命中词</th></> : null}
      <th>内容</th><th>类型</th><th>层级</th><th>稳定性</th><th>状态</th>
      {!isT ? <th>操作</th> : null}
    </tr></thead>
    <tbody>{rows.map((it: any) => {
      const m = isT ? it.m : it
      // bug#95: 浏览模式纯文本（React children 自动转义）；命中测试模式用 React 片段高亮
      const txt = isT ? null : (m.text.length > 56 ? m.text.slice(0, 56) + '…' : m.text)
      return <tr key={m.id} className={selected === m.id ? 'dsh-memory__sel' : ''} onClick={() => void loadDetail(m.id)}>
        {isT ? <><td className="dsh-memory__sc"><b>{it.sc.toFixed(2)}</b><br />{it.inj ? <span className="dsh-memory__inj">会注入</span> : <span className="dsh-memory__out">topK外</span>}</td>
        <td className="dsh-memory__sc">{it.tk.join('·') || '—'}</td></> : null}
        <td className="dsh-memory__text" title={m.text}>
          {isT
            ? highlightParts(m.text, it.tk).map((p, pi) => p.hit ? <mark key={pi}>{p.text}</mark> : <span key={pi}>{p.text}</span>)
            : <span>{txt}</span>}
          {m.noise ? <span className="dsh-memory__nf">噪声</span> : null}
          {m.merged_into ? <span className="dsh-memory__mf">已合并到 #{m.merged_into}</span> : null}
          {m.merged_from ? <span className="dsh-memory__mf">合并产物</span> : null}
        </td>
        <td><span className="dsh-memory__kind" style={{ color: KIND_COLORS[m.kind] ?? '#8a94a6', borderColor: `${KIND_COLORS[m.kind] ?? '#8a94a6'}55` }} title={KIND_HELP[m.kind] ?? m.kind}>{KIND_CN[m.kind] ?? m.kind}</span></td>
        <td><span className={`dsh-memory__tir dsh-memory__tir-${m.tier}`} title={TIER_HELP[m.tier] ?? m.tier}>{TIER_CN[m.tier] ?? m.tier}</span></td>
        <td><span className="dsh-memory__sc">{(m.stability || 0).toFixed(1)}d<br />R {currentR(m)}%</span></td>
        <td><span className={`dsh-memory__sta dsh-memory__sta-${m.state}`}>{stateLabel(m)}</span></td>
        {!isT ? <td style={{ whiteSpace: 'nowrap' }}>
          <button type="button" className="dsh-memory__link" onClick={(e) => { e.stopPropagation(); void loadDetail(m.id) }}>详情</button>
        </td> : null}
      </tr>
    })}</tbody>
  </table>
}

function TestBar() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const p = s.preview
  return <div className="dsh-memory__tbar">
    <textarea aria-label="测试查询" placeholder="输入一句用户可能说的话，例如「包管理器用的是什么？」"
      value={s.previewQuery} onChange={(e) => onPreviewQueryChange(e.target.value)} rows={2} />
    <div className="dsh-memory__tbar-r">
      <button type="button" className="dsh-memory__btn dsh-memory__btn-primary"
        onClick={() => void togglePreview()}>{s.mode === 'test' && s.preview ? '清除预演' : '预演召回'}</button>
      {/* 原型 V4: 示例按钮只填入查询语句（不自动执行预演） */}
      <button type="button" className="dsh-memory__btn dsh-memory__btn-sm"
        onClick={() => onPreviewQueryChange('包管理器用的是什么？')}>示例</button>
      <span className="dsh-memory__tbar-h">只读预演 · 不写日志 · 不强化 · 噪声不参与</span>
    </div>
    {s.previewError ? <p className="dsh-memory__error" role="alert">{s.previewError}</p> : null}
    {s.previewLoading ? <p>正在预演…</p> : null}
  </div>
}

function LibraryView() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  // R7 (DSH-19)：历史回填状态（首次提示/工具栏入口/预览/进度/结果/撤销）
  const [imp, setImp] = useState<any | null>(null)
  const [impPreview, setImpPreview] = useState<any | null>(null)
  const [impResult, setImpResult] = useState<any | null>(null)
  const [impBusy, setImpBusy] = useState(false)
  const [impScanned, setImpScanned] = useState(0)
  const [impWritten, setImpWritten] = useState(0)
  async function loadImportStatus() {
    const r = await rpc('getImportStatus')
    if (r.ok && r.value) {
      setImp(r.value)
      const p = (r.value as any).progress
      if (p?.scanned != null) setImpScanned(p.scanned)
      if (p?.written != null) setImpWritten(p.written)
    }
  }
  async function startImportPreview() {
    setImpBusy(true); setImpResult(null)
    const r = await rpc('previewImport')
    setImpBusy(false)
    if (r.ok && r.value) setImpPreview(r.value)
    else setState({ actionError: '生成导入预览失败' })
  }
  async function confirmImport() {
    setImpBusy(true); setImpPreview(null); setImpScanned(0); setImpWritten(0)
    const poll = window.setInterval(() => { void loadImportStatus() }, 600)
    const r = await rpc('runImport')
    window.clearInterval(poll)
    setImpBusy(false)
    if (r.ok && r.value) {
      setImpResult(r.value)
      await loadList(); await loadImportStatus()
    } else setState({ actionError: '导入失败，请重试' })
  }
  async function undoImportRun() {
    if (!impResult) return
    const r = await rpc('undoImport', { batchId: impResult.batchId })
    if (r.ok && (r.value as any)?.ok) {
      toast(`已撤销本次导入（${(r.value as any).removed} 条）`)
      setImpResult(null)
      await loadList(); await loadImportStatus()
    } else setState({ actionError: '撤销导入失败' })
  }
  async function dismissImportBanner() {
    await rpc('dismissImport')
    await loadImportStatus()
  }
  useEffect(() => {
    void loadList()
    void loadExtras()
    void loadImportStatus()
  }, [])

  const f = s.filter
  const rows = s.items.filter((m) =>
    (!f.kind || m.kind === f.kind) && (!f.tier || m.tier === f.tier) &&
    (!f.state || m.state === f.state) && (!f.query || m.text.includes(f.query))
  )
  // T55/原型对齐: 整理筛选（仅噪声/已合并/隐藏噪声）
  const anchors = [...new Set(s.items.map((m) => m.anchor_file || m.anchor_topic).filter(Boolean))] as string[]
  const filteredRows = rows.filter((r) => {
    if (s.filterExtra === 'noise') return (r as any).noise
    if (s.filterExtra === 'merged') return !!(r as any).merged_into || !!(r as any).merged_from
    if (s.filterExtra === 'clean') return !(r as any).noise
    if (s.filterExtra.startsWith('anchor:')) return (r.anchor_file || r.anchor_topic) === s.filterExtra.slice(7)
    return true
  })
  const pageRows = filteredRows.slice((s.page - 1) * s.pageSize, s.page * s.pageSize)
  const pages = Math.max(1, Math.ceil(filteredRows.length / s.pageSize))
  return <div className="dsh-memory__library">
    {s.fromInsights ? <p style={{ margin: '0 0 6px' }}>
      <button type="button" className="dsh-memory__link" onClick={() => { setState({ view: 'insights', fromInsights: false }); void loadInsights() }}>←返回全局洞察</button>
    </p> : null}
    {imp?.unimported > 0 && (s.items.length === 0 && imp.dismissed !== true) ? <div className="dsh-memory__card" style={{ marginBottom: 12 }}>
      <div className="dsh-memory__card-b">
        <p style={{ margin: '0 0 8px' }}><b>检测到 {imp.unimported} 个历史会话</b>，可以导入生成记忆，不用从零积累。</p>
        <div className="dsh-memory__acts">
          <button type="button" className="dsh-memory__btn dsh-memory__btn-primary dsh-memory__btn-sm" disabled={impBusy} onClick={() => void startImportPreview()}>导入</button>
          <button type="button" className="dsh-memory__btn dsh-memory__btn-sm" onClick={() => void dismissImportBanner()}>以后再说</button>
        </div>
      </div>
    </div> : null}
    <div className="dsh-memory__toolbar">
      {/* 原型 V4: .ms 按钮组始终显示（browse/test 两态都在 toolbar），data-on 驱动选中样式；筛选下拉同样始终显示（原型 renderList 两态共用） */}
      <div className="dsh-memory__ms" role="tablist">
        <button type="button" data-on={s.mode === 'browse'} aria-selected={s.mode === 'browse'}
          onClick={() => setState({ mode: 'browse', preview: null })}>浏览</button>
        <button type="button" data-on={s.mode === 'test'} aria-selected={s.mode === 'test'}
          onClick={() => { setState({ mode: 'test', preview: null }); void loadExtras() }}>命中测试</button>
      </div>
      <select aria-label="类型筛选" value={f.kind} onChange={(e) => setState({ filter: { ...f, kind: e.target.value }, page: 1 })}>
        <option value="">全部类型</option>
        <option value="preference">偏好</option><option value="semantic">语义</option><option value="lesson">教训</option>
      </select>
      <select aria-label="状态筛选" value={f.state} onChange={(e) => {
        const v = e.target.value
        // v0.14.62-P3：在「仅噪声」口径下切状态 → 退出仅噪声（避免服务端返回 7 行但客户端再按 state 过滤成 0 行）
        if (s.filterExtra === 'noise') { setState({ filter: { ...f, state: v }, filterExtra: '', page: 1 }); void loadList({ state: v }) }
        else { setState({ filter: { ...f, state: v }, page: 1 }); void loadList({ state: v }) }
      }}>
        <option value="">全部状态</option><option value="active">有效</option><option value="archived">已归档</option><option value="tombstone">已删除</option>
      </select>
      <select aria-label="锚点筛选" value={s.filterExtra.startsWith('anchor:') ? s.filterExtra : ''}
        onChange={(e) => { setState({ filterExtra: e.target.value, page: 1 }) }}>
        <option value="">全部锚点</option>
        {anchors.map((a) => <option key={a} value={`anchor:${a}`}>{a}</option>)}
      </select>
      <select aria-label="整理筛选" value={s.filterExtra.startsWith('anchor:') ? '' : s.filterExtra}
        onChange={(e) => {
          const v = e.target.value
          // v0.14.62-P3：「仅噪声」不得叠加非空状态筛选（服务端已返回全部 noise=1，含 tombstone）
          if (v === 'noise') { setState({ filterExtra: v, filter: { ...f, state: '' }, page: 1 }); void loadList({ includeNoise: true }) }
          else { setState({ filterExtra: v, page: 1 }); void refreshForFilter(v) }
        }}>
        <option value="">全部记忆</option><option value="noise">仅噪声</option><option value="merged">已合并</option><option value="clean">隐藏噪声</option>
      </select>
      <input type="text" aria-label="搜索记忆" placeholder="搜索…" value={f.query} onChange={(e) => setState({ filter: { ...f, query: e.target.value }, page: 1 })} />
      {imp?.unimported > 0 ? <button type="button" className="dsh-memory__btn dsh-memory__btn-sm" disabled={impBusy}
        onClick={() => void startImportPreview()}>从历史会话导入（{imp.unimported}）</button> : null}
    </div>
    {impPreview ? <div className="dsh-memory__card" style={{ marginBottom: 12 }}>
      <div className="dsh-memory__card-b">
        <p style={{ margin: '0 0 8px' }}>将扫描 <b>{impPreview.sessions}</b> 个会话 · 预计新增 <b>{impPreview.candidates}</b> 条 · <b>{impPreview.filtered}</b> 条会被噪声过滤
          {impPreview.duplicates > 0 ? ` · ${impPreview.duplicates} 条重复已跳过` : ''}。</p>
        <div className="dsh-memory__acts">
          <button type="button" className="dsh-memory__btn dsh-memory__btn-primary dsh-memory__btn-sm" onClick={() => void confirmImport()}>确认导入</button>
          <button type="button" className="dsh-memory__btn dsh-memory__btn-sm" onClick={() => setImpPreview(null)}>取消</button>
        </div>
      </div>
    </div> : null}
    {impBusy ? <div className="dsh-memory__note">{impWritten > 0 ? `正在写入… ${impWritten} 条` : `正在扫描… ${impScanned}/${imp?.unimported ?? 0}`}
      <span style={{ display: 'inline-block', width: 160, height: 6, marginLeft: 8, background: '#e4e6eb', borderRadius: 3, verticalAlign: 'middle' }}>
        <span style={{ display: 'block', height: 6, borderRadius: 3, background: '#3f74d8', width: `${Math.min(100, imp?.unimported ? (impScanned / imp.unimported) * 100 : 0)}%` }} />
      </span>
    </div> : null}
    {impResult ? <div className="dsh-memory__card" style={{ marginBottom: 12 }}>
      <div className="dsh-memory__card-b">
        <p style={{ margin: '0 0 8px' }}>扫描 <b>{impResult.sessions}</b> 个会话 · 新增 <b>{impResult.added}</b> 条 · 过滤 <b>{impResult.filtered}</b> 条{impResult.duplicates ? ` · 重复跳过 ${impResult.duplicates} 条` : ''}。</p>
        <div className="dsh-memory__acts">
          <button type="button" className="dsh-memory__btn dsh-memory__btn-sm" onClick={() => setImpResult(null)}>查看记忆库</button>
          <button type="button" className="dsh-memory__btn dsh-memory__btn-sm dsh-memory__btn-danger" onClick={() => void undoImportRun()}>撤销本次导入</button>
        </div>
      </div>
    </div> : null}
    {s.error ? <p className="dsh-memory__error" role="alert">记忆服务暂不可用：{s.error} <button type="button" className="dsh-memory__link" onClick={() => void loadList()}>重试</button></p> : null}
    {s.mode === 'test' ? <TestBar /> : <>
      {s.loading ? <p>正在读取记忆…</p> : null}
      {!s.loading && s.items.length === 0 && !s.error ? <p className="dsh-memory__empty">还没有记忆，去会话里试试 memory_add。</p> : null}
      {!s.loading && s.items.length > 0 && pageRows.length === 0 ? <p className="dsh-memory__empty">当前筛选下没有匹配的记忆。 <button type="button" className="dsh-memory__link" onClick={() => setState({ filter: { kind: '', tier: '', state: '', query: '' }, filterExtra: '', page: 1 })}>清除筛选</button></p> : null}
    {/* BUG #54 note: body scrolls (CSS overflow-y:auto) — 50 rows stay reachable */}
    {s.filterExtra === 'noise' ? <p className="dsh-memory__note">噪声行会显示「噪声」标记（噪声不参与注入/画像/整理）。</p> : null}
    </>}
    <MemoryTable
      rows={s.mode === 'test' && s.preview
        ? s.preview.results.map((r: any) => ({ m: { ...(s.items.find((x) => x.id === r.id) ?? r), ...r.m }, sc: r.score, tk: r.highlights ?? [], inj: r.inTopK }))
        : pageRows}
      mode={s.mode as Mode}
      preview={s.mode === 'test' ? s.preview : null}
      selected={s.selected} />
    {s.mode === 'test' && s.preview ? <p className="dsh-memory__note">
      共 {s.preview.results.length} 候选 · 会注入 <b>{s.preview.results.filter((r: any) => r.inTopK).length}</b> 条（topK=4）· <b>噪声已排除</b>不参与召回
    </p> : <p className="dsh-memory__note">共 {filteredRows.length} 条 · 噪声 {s.items.filter((r: any) => r.state === 'active' && r.noise).length} 条 · 已合并 {s.items.filter((r: any) => r.merged_into).length} 条</p>}
    {s.mode === 'browse' && filteredRows.length > s.pageSize ? <div className="dsh-memory__pager">
      <button type="button" disabled={s.page <= 1} onClick={() => setState({ page: s.page - 1 })}>上一页</button>
      <span>{s.page} / {pages}（共 {filteredRows.length} 条）</span>
      <button type="button" disabled={s.page >= pages} onClick={() => setState({ page: s.page + 1 })}>下一页</button>
    </div> : null}
  </div>
}

/** 原型 .met：label(小) + value(19px) + sub(小字副行，bug#92 必须可见) */
function MetricCard({ label, value, sub, warn }: { label: string; value: string; sub: string; warn?: boolean }) {
  return <div className={`dsh-memory__met${warn ? ' dsh-memory__met-warn' : ''}`}>
    <div className="dsh-memory__l">{label}</div>
    <div className="dsh-memory__v" style={warn ? { color: '#cf4141' } : undefined}>{value}</div>
    <div className="dsh-memory__s">{sub}</div>
  </div>
}


/** bug#87/#92 + 提示2 + bug#101（DSH-18 §2.10）: 图表规范——
 * viewBox≈实际渲染宽度（1000×210，1:1 不放大）、无 preserveAspectRatio=none、
 * Y轴0/25/50/75/100 右对齐、X轴每2天+末位「今天」、5条网格（.07/基线.16）、
 * 命中率线1.6/召回虚线1.2、数据点 r=2 白底蓝边1.3、面积 .05、图例 10.5、刻度10。 */
function TrendChart({ trend }: { trend: Array<{ day: string; used: number; total: number }> }) {
  // Bug#101（DSH-18 §2.10.2）：viewBox 宽度 = 容器实际宽度（ResizeObserver 动态测量），
  // 1:1 渲染 → 字号 10/线宽 1.6 实显即设计值，不随窗口缩放；高度固定 210 不参与缩放。
  const { ref: boxRef, width: W } = useChartWidth(600, 320)
  const H = 210
  const padL = 46, padR = 14, padT = 26, padB = 30
  const plotW = W - padL - padR
  const plotH = H - padT - padB
  const days = Math.max(1, trend.length)
  const volMax = Math.max(1, ...trend.map((t) => t.total))
  const els: React.JSX.Element[] = []
  // Y 轴网格：5 条（0/25/50/75/100%），opacity .07、基线 .16、线宽 1（§2.10.3）
  for (const f of [0, 0.25, 0.5, 0.75, 1]) {
    const y = padT + (1 - f) * plotH
    els.push(<line key={`g${f}`} x1={padL} y1={y} x2={W - padR} y2={y} stroke="currentColor" strokeWidth={1} opacity={f === 0 ? 0.16 : 0.07} />)
    // 刻度只标 0%/50%/100%（§2.10.3；网格仍有 5 条）
    if (f === 0 || f === 0.5 || f === 1) {
      els.push(<text key={`t${f}`} x={padL - 6} y={y + 3.5} fontSize={10} fillOpacity={0.5} textAnchor="end">{Math.round(f * 100)}%</text>)
    }
  }
  const pts: string[] = []
  const upts: string[] = []
  const dots: React.JSX.Element[] = []
  const xlabels: React.JSX.Element[] = []
  trend.forEach((t, i) => {
    const x = padL + (i / Math.max(1, days - 1)) * plotW
    const ratio = t.total ? Math.min(1, t.used / t.total) : 0
    pts.push(`${x.toFixed(1)},${(padT + (1 - ratio) * plotH).toFixed(1)}`)
    upts.push(`${x.toFixed(1)},${(padT + (1 - t.total / volMax) * plotH).toFixed(1)}`)
    // X 轴：每 2 天一个，末位「今天」（字号 10、fill-opacity .45）
    if (i % 2 === 0 || i === trend.length - 1) {
      const label = i === trend.length - 1 ? '今天' : `${i + 1}天前`
      xlabels.push(<text key={`x${i}`} x={x} y={H - 8} fontSize={10} fillOpacity={0.45} textAnchor="middle">{label}</text>)
    }
    // 数据点：r=2 白底蓝边 1.3
    dots.push(<circle key={`d${i}`} cx={x.toFixed(1)} cy={(padT + (1 - ratio) * plotH).toFixed(1)} r={2}
      fill="var(--dsh-panel-bg, #fff)" stroke="#3f74d8" strokeWidth={1.3} />)
  })
  // 面积填充（fill-opacity .05）
  const area = `${padL},${H - padB} ${pts.join(' ')} ${padL + plotW},${H - padB}`
  return <div ref={boxRef}>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="近 14 天命中率趋势">
    {els}
    <polygon points={area} fill="#3f74d8" fillOpacity={0.05} />
    {/* 虚线=召回量级（灰 dash 4 3、opacity .22、宽 1.2） */}
    <polyline points={upts.join(' ')} fill="none" stroke="currentColor" strokeWidth={1.2} strokeDasharray="4 3" opacity={0.22} />
    {/* 实线=命中率（蓝 1.6 圆角） */}
    <polyline points={pts.join(' ')} fill="none" stroke="#3f74d8" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    {dots}
    {xlabels}
    {/* 图例：顶部左侧（字号 10.5、opacity .6） */}
    <g>
      <line x1={padL + 2} y1={12} x2={padL + 26} y2={12} stroke="#3f74d8" strokeWidth={1.6} />
      <text x={padL + 30} y={15} fontSize={10.5} opacity={0.6}>命中率</text>
      <line x1={padL + 96} y1={12} x2={padL + 120} y2={12} stroke="currentColor" strokeWidth={1.2} strokeDasharray="4 3" opacity={0.22} />
      <text x={padL + 124} y={15} fontSize={10.5} opacity={0.6}>召回量级</text>
      </g>
    </svg>
  </div>
}

async function diagAction(op: 'archive' | 'pin', id: number, _group?: string) {
  const r = await rpc('mutateMemory', { op, id })
  if (r.ok && (r.value as any)?.ok) {
    // remove row from local diagnostics view (T34: row disappears)
    const dg = store.getSnapshot().diagnostics
    if (dg) {
      setState({ diagnostics: {
        neverHit: dg.neverHit.filter((d: any) => d.id !== id),
        longUnused: dg.longUnused.filter((d: any) => d.id !== id),
        lowValue: dg.lowValue.filter((d: any) => d.id !== id),
      } })
      setState({ actionError: null })
    }
  } else {
    setState({ actionError: (r as any).error?.message ?? '操作失败' })
  }
}

/** T34: batch-archive a whole diagnostic group with confirmation. */
async function diagBatchArchive(key: string, op: string = 'archive') {
  const dg = store.getSnapshot().diagnostics
  const items = (dg as any)?.[key] ?? []
  for (const it of items) {
    const r = await rpc('mutateMemory', { op, id: it.id })
    if (!(r.ok && (r.value as any)?.ok)) break
  }
  toast(`已${op === 'forget' ? '删除' : '归档'} ${items.length} 条`, async () => {
    for (const it of items) await rpc('mutateMemory', { op: 'restore', id: it.id })
    await loadInsights()
  })
  await loadInsights()
}


/** T50/T64/T51/T52: 认知 Tab —— 严格按原型 V4 renderCog 结构实现。 */
function ProfileView() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const [openWeakSlot, setOpenWeakSlot] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  // T72（DSH-18 §2.4）：描述段由 LLM 生成——首屏先用模板/缓存（s.profile），
  // 打开认知 Tab 后惰性请求；失败静默保留模板，不出现任何「生成失败」提示。
  const [userDesc, setUserDesc] = useState<string | null>(null)
  const [projDesc, setProjDesc] = useState<Record<string, string>>({})
  // T76（DSH-18 §2.11.2）：AI 模型设置——两个来源（手动指定 > DSH 默认），不跟随会话
  const [projOpen, setProjOpen] = useState(false) // #77: 最近 2 个项目默认展开，>2 可展开全部
  // T89/T90：LLM 归纳的画像项（分组展示）
  const [items, setItems] = useState<any | null>(null)
  const [itemEdit, setItemEdit] = useState<{ kind: 'user' | 'project'; scopeKey?: string; group: string; topic: string; value: string } | null>(null)
  const [itemsExpanded, setItemsExpanded] = useState(false)
  const [ignoredOpen, setIgnoredOpen] = useState(false)
  const [ignoredList, setIgnoredList] = useState<{ group_key: string; topic: string }[]>([])
  // #196：按 memoryId 忽略的 L2 候选（其他重要认知）
  const [ignoredMemories, setIgnoredMemories] = useState<{ id: number; text: string }[]>([])
  // T97~T100：规则提议（story#39 R5.2）
  const [rules, setRules] = useState<any | null>(null)
  const [rulesOpen, setRulesOpen] = useState(false)
  // #204：刷新强制重算 loading；#205：项目画像项
  const [refreshing, setRefreshing] = useState(false)
  const [projectItems, setProjectItems] = useState<Record<string, any>>({})
  // #219：项目画像已忽略项（按 scopeKey）+ 折叠状态
  const [projectIgnored, setProjectIgnored] = useState<Record<string, { group_key: string; topic: string }[]>>({})
  const [projIgnoredOpen, setProjIgnoredOpen] = useState<Set<string>>(new Set())
  // #210：高可信标签行点击展开编辑（T104 改为分组折叠后保留状态兼容）
  const [strongEdit, setStrongEdit] = useState<{ group: string; topic: string; value: string } | null>(null)
  // T104（DSH-18 §2.17）：4/5 类分组默认折叠；当前上下文卡片
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set())
  const [projGroupsOpen, setProjGroupsOpen] = useState<Set<string>>(new Set())
  const [ctx, setCtx] = useState<{ sessionId: string | null; focus: string; progress: string; updatedAt: number | null } | null>(null)
  const [ctxEditing, setCtxEditing] = useState(false)
  const [ctxFocus, setCtxFocus] = useState('')
  const [ctxProgress, setCtxProgress] = useState('')
  async function loadItems() {
    const r = await rpc('getProfileItems', { kind: 'user' })
    if (r.ok && r.value) setItems(r.value)
  }
  async function loadIgnored() {
    const r = await rpc('getIgnoredProfileItems', {})
    if (r.ok && r.value) {
      setIgnoredList((r.value as any).items ?? [])
      setIgnoredMemories((r.value as any).memories ?? []) // #196
    }
  }
  // #219：用户/项目画像统一修改/忽略/恢复（项目带 kind=project + scopeKey）
  async function saveItem(group: string, topic: string, value: string, kind: 'user' | 'project' = 'user', scopeKey = '') {
    const r = await rpc('profileEdit', { slotKey: group, value, topic, kind, scopeKey })
    if (r.ok && (r.value as any)?.ok) {
      setItemEdit(null)
      if (kind === 'project') {
        const cur = (state.profile ?? null) as any
        if (cur?.projects) await loadProjectItems(cur.projects)
        await loadProfile()
        await loadProjectDescs([{ scopeKey }])
      } else { await loadItems(); await loadProfile(); await loadUserDesc() }
      toast('画像项已更新')
    } else setState({ actionError: (r.value as any)?.error?.message ?? r.error?.message ?? '保存画像项失败' })
  }
  async function ignoreItem(group: string, topic: string, kind: 'user' | 'project' = 'user', scopeKey = '') {
    await rpc('ignoreProfileItem', { group, topic, kind, scopeKey })
    if (kind === 'project') {
      const cur = (state.profile ?? null) as any
      if (cur?.projects) await loadProjectItems(cur.projects)
      await loadProjectDescs([{ scopeKey }])
    } else { await loadItems(); await loadIgnored(); await loadUserDesc() }
  }
  async function restoreItem(group: string, topic: string, kind: 'user' | 'project' = 'user', scopeKey = '') {
    await rpc('restoreProfileItem', { group, topic, kind, scopeKey })
    if (kind === 'project') {
      const cur = (state.profile ?? null) as any
      if (cur?.projects) await loadProjectItems(cur.projects)
      await loadProjectDescs([{ scopeKey }])
    } else { await loadItems(); await loadIgnored(); await loadUserDesc() }
  }
  // #196：按 memoryId 忽略/恢复「其他重要认知」候选
  async function ignoreCandidate(memoryId: number) {
    await rpc('ignoreProfileItem', { memoryId })
    await loadItems(); await loadProfile(); await loadIgnored(); await loadUserDesc()
  }
  async function restoreMemory(id: number) {
    await rpc('restoreProfileItem', { memoryId: id })
    await loadItems(); await loadProfile(); await loadIgnored(); await loadUserDesc()
  }
  // T97~T100：规则提议加载/采纳/忽略/不再提议/回滚（写文件前必须用户确认）
  async function loadRules() {
    const path = (s.profile as any)?.currentWorkspace?.path as string | undefined
    if (!path) { setRules(null); return }
    const r = await rpc('getRuleProposals', { projectRoot: path })
    if (r.ok && r.value) setRules(r.value)
  }
  // #205：项目画像项（每个有记忆项目单独拉取，触发 LLM 归纳并写 profile_items_cache）
  // #210：group 默认 topic（与后端 DEFAULT_TOPIC 一致）
  const DEFAULT_TOPIC: Record<string, string> = {
    lang: '语言偏好', pkg_mgr: '包管理器', test_fw: '测试框架', formatter: '格式化工具', style: '风格', avoid: '禁忌项', other: '其他',
    tone: '沟通风格', deliverable: '交付要求', workflow: '协作规则', tooling: '工具偏好',
    build: '搭建与测试', standard: '编码标准', arch: '架构决策', convention: '约定与集成', pitfall: '已知陷阱',
  }
  const defaultTopic = (g: string) => DEFAULT_TOPIC[g] ?? '其他'
  // T102/T104：4 类 / 5 类分组（与后端 profile-items 一致）
  const USER_GROUPS: [string, string][] = [['tone', '沟通风格'], ['deliverable', '交付要求'], ['workflow', '协作规则'], ['tooling', '工具偏好']]
  const PROJECT_GROUPS: [string, string][] = [['build', '搭建与测试'], ['standard', '编码标准'], ['arch', '架构决策'], ['convention', '约定与集成'], ['pitfall', '已知陷阱']]
  const SLOT_GROUP_MAP: Record<string, string> = { lang: 'tone', style: 'tone', avoid: 'tone', pkg_mgr: 'tooling', test_fw: 'tooling', formatter: 'tooling', other: 'deliverable' }
  const userGroupOf = (g: string) => USER_GROUPS.some(([k]) => k === g) ? g : (SLOT_GROUP_MAP[g] ?? 'deliverable')
  const projectGroupOf = (g: string) => PROJECT_GROUPS.some(([k]) => k === g) ? g : (g === 'tech_stack' ? 'arch' : g === 'known_pit' ? 'pitfall' : 'arch')
  const toggleGroup = (key: string, setter: (fn: (prev: Set<string>) => Set<string>) => void) => setter((prev) => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })
  async function loadContext() {
    const r = await rpc('getSessionContext')
    if (r.ok && r.value) setCtx(r.value as any)
  }
  async function saveContext() {
    const r = await rpc('setSessionContext', { focus: ctxFocus, progress: ctxProgress })
    if (r.ok && (r.value as any)?.ok) {
      setCtx(r.value as any); setCtxEditing(false); toast('已保存当前上下文（新会话自动重置）')
    } else setState({ actionError: (r.value as any)?.error?.message ?? r.error?.message ?? '保存当前上下文失败' })
  }
  async function loadProjectItems(projects: { scopeKey: string; memories?: number }[]) {
    const next: Record<string, any> = {}
    const nextIgnored: Record<string, { group_key: string; topic: string }[]> = {}
    for (const p of projects) {
      if (!p.scopeKey || !(p.memories ?? 0)) continue
      const r = await rpc('getProfileItems', { kind: 'project', scopeKey: p.scopeKey })
      if (r.ok && r.value) {
        next[p.scopeKey] = r.value
        // #220：ignored 随 getProfileItems 返回（省 1 次 RPC）
        nextIgnored[p.scopeKey] = (((r.value as any).ignored ?? []) as { group_key: string; topic: string }[])
      }
    }
    setProjectItems(next)
    setProjectIgnored(nextIgnored)
  }
  async function refreshProfile() {
    if (refreshing) return
    setRefreshing(true)
    try {
      await loadProfile(true)
      const current = (state.profile ?? null) as any
      await loadItems() // #208：刷新后用户画像项列表也必须更新
      await loadContext() // T104：刷新时同步当前上下文
      if (current?.projects) await Promise.all([loadProjectItems(current.projects), loadAllDescriptions(current)])
    } finally { setRefreshing(false) }
  }

  async function adoptRule(id: number) {
    if (!window.confirm('采纳后会写入 AGENTS.md 的 dsh-memory 标记段（段外不动，可回滚）。继续？')) return
    const r = await rpc('adoptRuleProposal', { id })
    const v = (r.value ?? {}) as any
    if (r.ok && v.ok) { toast('规则已采纳，可在「已采纳」中回滚'); await loadRules(); await loadProfile() }
    else setState({ actionError: v.message ?? (r.error?.message ?? '采纳失败') })
  }
  async function rejectRule(id: number, deny: boolean) {
    if (!window.confirm(deny ? '忽略并「不再提议」同类规则？' : '忽略这条规则提议？')) return
    const r = await rpc('rejectRuleProposal', { id, deny })
    if (r.ok) { await loadRules() } else setState({ actionError: '忽略失败' })
  }
  async function rollbackRule(batchId: string) {
    if (!window.confirm('回滚只会还原标记段内内容，段外不变。继续？')) return
    const r = await rpc('rollbackRuleAdopt', { batchId })
    if (r.ok) { toast('已回滚该规则采纳'); await loadRules(); await loadProfile() }
    else setState({ actionError: '回滚失败' })
  }
  // #220：认知 Tab 打开只初始化一次（合并原 4 个 useEffect；不再因 profile 对象变化重复拉取/生成）
  const workspacePath = (s.profile as any)?.currentWorkspace?.path as string | undefined
  useEffect(() => { void loadRules() }, [workspacePath])
  async function loadUserDesc() {
    const u = await rpc('generateProfileParagraph', { kind: 'user' })
    if (u.ok && u.value) setUserDesc(String((u.value as { paragraph?: string }).paragraph ?? ''))
  }
  async function loadProjectDescs(projects: { scopeKey: string }[]) {
    await Promise.all(projects.map(async (proj) => {
      const r = await rpc('generateProfileParagraph', { kind: 'project', scopeKey: proj.scopeKey })
      if (r.ok && r.value) setProjDesc((prev) => ({ ...prev, [proj.scopeKey]: String((r.value as { paragraph?: string }).paragraph ?? '') }))
    }))
  }
  async function loadAllDescriptions(prof: any) {
    await Promise.all([loadUserDesc(), loadProjectDescs((prof?.projects ?? []) as { scopeKey: string }[])])
  }
  useEffect(() => {
    let alive = true
    void (async () => {
      const prof = await loadProfile()
      if (!alive) return
      await Promise.all([loadItems(), loadIgnored(), loadLlm(), loadContext()])
      if (!alive || !prof) return
      const projects = ((prof as any).projects ?? []) as { scopeKey: string; memories?: number }[]
      // #220：项目 items + 描述并行走，不再因 s.profile 变化重复触发；每个项目 1 次 RPC（ignored 随 getProfileItems 返回）
      await Promise.all([loadProjectItems(projects), loadAllDescriptions(prof)])
    })()
    return () => { alive = false }
  }, [])
  const [llm, setLlm] = useState<any | null>(null)
  const [llmOpen, setLlmOpen] = useState(false)
  const [llmManual, setLlmManual] = useState<{ provider: string; model: string } | null>(null)
  // 本地选择态（radio 先选中再保存，保存失败时回退；避免「点了没反应」）
  const [llmSource, setLlmSource] = useState<'default' | 'manual'>('default')
  // #214：AI 模型错误必须是本单元局部错误——不写入全局 actionError，避免只在洞察页出现/成功后残留
  const [llmError, setLlmError] = useState<string | null>(null)
  async function loadLlm() {
    const r = await rpc('getLlmOptions')
    if (!r.ok || !r.value) { setLlmError('读取 AI 模型设置失败（getLlmOptions）'); return }
    const v = r.value as any
    setLlmError(null)
    setLlm(v)
    setLlmSource(v.source === 'manual' ? 'manual' : 'default')
    // #213：初始候选必须跳过 models=0 的 provider；优先已保存手动值 → 第一个有模型的 provider → DSH 默认
    const firstUsable = (v.providers ?? []).find((p: any) => Array.isArray(p.models) && p.models.length > 0)
    setLlmManual(v.custom ?? (firstUsable
      ? { provider: firstUsable.id, model: firstUsable.models[0] }
      : v.defaultRoute ? { provider: v.defaultRoute.provider, model: v.defaultRoute.model } : null))
  }
  const prof = s.profile
  async function chooseLlm(sel: { provider: string; model: string } | null) {
    if (sel && (!sel.provider || !sel.model)) {
      // #213：区分「没有 provider」与「该 provider 没有模型」；不再用旧的无 provider/model 文案误导
      const badProvider = sel.provider
      const p = (llm?.providers ?? []).find((x: any) => x.id === badProvider)
      const msg = badProvider && (!p || !Array.isArray(p.models) || p.models.length === 0)
        ? `所选 provider（${badProvider}）未配置模型，请选择其他 provider`
        : '请选择 provider 与 model'
      setLlmError(msg)
      return
    }
    const prev: 'default' | 'manual' = llmSource
    setLlmSource(sel ? 'manual' : 'default') // 先反馈选中，再保存
    const r = await rpc('setLlmRoute', sel ? { provider: sel.provider, model: sel.model } : { provider: null, model: null })
    const value = (r.value ?? {}) as { ok?: boolean; persisted?: boolean; error?: { message?: string } }
    if (r.ok && value.ok) {
      await loadLlm()
      // bug#108：仅内存生效时必须如实提示（重启会回退）；#213 不得静默回退
      if (value.persisted === false) {
        setLlmError('保存失败：未能写入 cordis.patch.yml；已保存到本机配置库（重启后插件仍使用该模型，但 DSH 设置页不会同步）')
      } else {
        setLlmError(null)
        toast(sel ? `已手动指定 ${sel.provider} / ${sel.model}` : '已恢复使用 DSH 默认模型')
      }
    } else {
      setLlmSource(prev) // 保存失败回退
      const detail = value.error?.message ?? r.error?.message
      await loadLlm() // 保留/恢复上次已保存值，避免 UI 与真实配置不一致
      setLlmError(detail ? (detail.startsWith('保存失败：') ? detail : `保存失败：${detail}`) : '保存失败：宿主未提供 settings 或写入被拒绝') // 成功 load 会清空，故失败错误最后写
    }
  }
  const slots = prof?.user ?? []
  // T104：头部计数与分组列表同源（LLM items，而非 6 槽位）
  const userItemsAll = (((items as any)?.items ?? []) as any[]).filter((p) => !ignoredList.some((ig) => userGroupOf(ig.group_key) === userGroupOf(p.group) && (ig.topic === '' || ig.topic === p.topic)))
  const strongCount = userItemsAll.length ? userItemsAll.filter((p: any) => p.confidence === 'strong').length : slots.filter((p: any) => p.confidence === 'strong').length
  const weakCount = userItemsAll.length ? userItemsAll.filter((p: any) => p.confidence === 'weak').length : slots.filter((p: any) => p.confidence === 'weak').length
  const manualCount = userItemsAll.filter((p: any) => p.source === 'manual').length
  const totalEvidence = userItemsAll.length ? userItemsAll.reduce((n: number, p: any) => n + (p.evidence_ids ?? []).length, 0) : slots.reduce((n: number, p: any) => n + p.evidence.length, 0)
  async function confirmSlot(slotKey: string, action: 'keep' | 'switch' | 'ignore', value?: string) {
    if (action === 'ignore') { await ignoreSlot(slotKey) }
    else {
      const r = await rpc('profileConfirmSlot', { slotKey, action, value })
      if (r.ok) await loadProfile()
    }
    setOpenWeakSlot(null)
  }
  async function editSlot(slotKey: string, value: string) {
    const r = await rpc('profileEdit', { slotKey, value })
    if (r.ok) { setEditing(null); await loadProfile() }
  }
  return <div className="dsh-memory__cogv">
    <div className="dsh-memory__card">
      <div className="dsh-memory__card-h">用户画像 <span className="dsh-memory__tag">跨项目随身</span>
        <span className="dsh-memory__meta">基于 {totalEvidence} 条记忆 · {strongCount} 项高可信{weakCount ? ` · ${weakCount} 项待确认` : ''}{manualCount ? ` · ${manualCount} 项手改` : ''}</span>
        <button type="button" className="dsh-memory__link" disabled={refreshing} style={{ marginLeft: 8 }}
          title="强制重新归纳画像" onClick={() => void refreshProfile()}>{refreshing ? '计算中…' : '刷新'}</button></div>
      <div className="dsh-memory__card-b">
        <div className="dsh-memory__desc"><div className="dsh-memory__lb">描述段 · 注入给模型</div>
          <div className="dsh-memory__tx">{userDesc ?? prof?.paragraph ?? '—'}</div></div>
        {(() => {
          // T102/T104（DSH-18 §2.15/§2.17）：用户画像 4 类分组，默认折叠，空组不显示；每项只出现一次（无标签行重复）
          const all = userItemsAll
          if (!all.length) return <p className="dsh-memory__note">暂无画像项</p>
          return USER_GROUPS.map(([g, label]) => {
            const list = all.filter((it) => userGroupOf(it.group) === g)
            if (!list.length) return null
            const open = openGroups.has(g)
            return <div key={g}>
              <div className="dsh-memory__pgroup" style={{ cursor: 'pointer' }} onClick={() => toggleGroup(g, setOpenGroups)}>
                {open ? '▾' : '▸'} {label}（{list.length} 项）
              </div>
              {open ? list.map((p) => <div key={`${p.group}:${p.topic}:${p.value}`} className="dsh-memory__slotrow">
                <span className="dsh-memory__sk">{p.topic || defaultTopic(p.group)}</span>
                {itemEdit && itemEdit.kind !== 'project' && itemEdit.group === p.group && itemEdit.topic === p.topic
                  ? <><input type="text" value={itemEdit.value} onChange={(e) => setItemEdit({ ...itemEdit, value: e.target.value })} />
                    <button type="button" className="dsh-memory__link" onClick={() => void saveItem(p.group, p.topic, itemEdit.value)}>确认</button>
                    <button type="button" className="dsh-memory__link" onClick={() => setItemEdit(null)}>取消</button></>
                  : <><span className={`dsh-memory__sv${p.confidence === 'weak' ? ' dsh-memory__sv-weak' : ''}`}>{p.value}</span>
                    <span className="dsh-memory__cst">{p.source === 'manual' ? '[手改]' : p.confidence === 'strong' ? '[高可信]' : '[待确认]'}</span>
                    <span className="dsh-memory__ev">证据 {(p.evidence_ids ?? []).length} 条</span>
                    <button type="button" className="dsh-memory__link" onClick={() => setItemEdit({ kind: 'user', group: p.group, topic: p.topic, value: p.value })}>修改</button>
                    {p.confidence === 'weak' && p.source !== 'manual' ? <button type="button" className="dsh-memory__link" onClick={() => void ignoreItem(p.group, p.topic)}>忽略</button> : null}</>}
              </div>) : null}
            </div>
          })
        })()}
          {(ignoredList.length + ignoredMemories.length) ? <p style={{ margin: '6px 0' }}><button type="button" className="dsh-memory__link" onClick={() => setIgnoredOpen(!ignoredOpen)}>已忽略 {ignoredList.length + ignoredMemories.length} 项 {ignoredOpen ? '收起' : '恢复'}</button>
            {ignoredOpen ? <>{ignoredList.map((ig) => <span key={`${ig.group_key}:${ig.topic}`} style={{ marginLeft: 8 }}>
              <button type="button" className="dsh-memory__link" onClick={() => void restoreItem(ig.group_key, ig.topic)}>恢复 {ig.topic || ig.group_key}</button></span>)}
              {ignoredMemories.map((im) => <span key={`mem:${im.id}`} style={{ marginLeft: 8 }}>
                <button type="button" className="dsh-memory__link" onClick={() => void restoreMemory(im.id)}>恢复 {im.text ? [...im.text].slice(0, 12).join('') + (im.text.length > 12 ? '…' : '') : '#' + im.id}</button></span>)}</> : null}</p> : null}
        </div>
      </div>
    {/* #142B：其他重要认知——未被 6 槽位覆盖的高价值记忆，让用户感知画像随记忆更新 */}
    {((prof as any)?.other ?? []).length ? <div className="dsh-memory__card">
      <div className="dsh-memory__card-h">其他重要认知
        <span className="dsh-memory__meta">未被画像槽位覆盖的高价值记忆（最近 {((prof as any)?.other ?? []).length} 条）</span></div>
      <div className="dsh-memory__card-b">
        {((prof as any)?.other ?? []).map((o: any) => <div key={o.id} className="dsh-memory__slotrow">
          <span className="dsh-memory__sv" style={{ flex: 1 }}>{o.text}</span>
          <span className="dsh-memory__cst">{o.kind}</span>
          <button type="button" className="dsh-memory__link" onClick={() => { setState({ selected: o.id }); void loadDetail(o.id) }}>详情</button>
          <button type="button" className="dsh-memory__link" onClick={() => void ignoreCandidate(o.id)}>忽略</button>
        </div>)}
      </div>
    </div> : null}
    {/* T97~T100（story#39 R5.2）：规则提议——人确认才写 AGENTS.md 标记段 */}
    {rules && (((rules.proposals ?? []).length) || ((rules.adopted ?? []).length)) ? <div className="dsh-memory__card">
      <div className="dsh-memory__card-h">规则提议
        <span className="dsh-memory__meta">反复出现的约定可沉淀为可复用规则（只写 AGENTS.md 标记段，需确认）</span></div>
      <div className="dsh-memory__card-b">
        {(rules.proposals ?? []).map((p: any) => <div key={p.id} style={{ marginBottom: 8 }}>
          <div className="dsh-memory__slotrow">
            <span className="dsh-memory__sk">{p.target_file}</span>
            <span className="dsh-memory__cst">{p.op === 'rule_modify' ? '修改' : '新增'}</span>
            <span className="dsh-memory__ev">证据 {p.evidence_count} 条 / {p.session_count} 会话{p.source === 'llm' ? ' · LLM' : ''}</span>
            <button type="button" className="dsh-memory__link" onClick={() => void adoptRule(p.id)}>采纳</button>
            <button type="button" className="dsh-memory__link" onClick={() => void rejectRule(p.id, false)}>忽略</button>
            <button type="button" className="dsh-memory__link" onClick={() => void rejectRule(p.id, true)}>不再提议</button>
          </div>
          <pre className="dsh-memory__note" style={{ whiteSpace: 'pre-wrap', margin: '2px 0' }}>{p.diff}</pre>
          <div className="dsh-memory__note">理由：{p.reason} · 证据 #{((p.evidence ?? []) as number[]).join(' #')}</div>
        </div>)}
        {(rules.adopted ?? []).length ? <div>
          <button type="button" className="dsh-memory__link" onClick={() => setRulesOpen(!rulesOpen)}>已采纳 {rules.adopted.length} 条 {rulesOpen ? '收起' : '展开/回滚'}</button>
          {rulesOpen ? (rules.adopted ?? []).map((p: any) => <div key={p.id} className="dsh-memory__slotrow">
            <span className="dsh-memory__sv" style={{ flex: 1 }}>{p.rule_line}</span>
            <button type="button" className="dsh-memory__link" onClick={() => void rollbackRule(p.batch_id)}>回滚</button>
          </div>) : null}
        </div> : null}
      </div>
    </div> : null}
    <div className="dsh-memory__cogv">
      {(() => {
        const workspaces = ((prof as any)?.workspaces ?? []) as { path: string; name: string; memories: number }[]
        const projByKey = new Map<string, any>(((prof?.projects ?? []) as any[]).map((p) => [p.scopeKey, p]))
        const withMem = workspaces.filter((w) => w.memories > 0).length
        const visible = workspaces.slice(0, projOpen ? undefined : 2)
        return <>
          <div className="dsh-memory__card-h">项目画像
            <span className="dsh-memory__meta">{workspaces.length ? `共 ${workspaces.length} 个工作区 · ${withMem} 个有记忆` : '（当前没有工作区）'}</span></div>
          {visible.map((w) => {
            const p = projByKey.get(w.path)
            if (!p || w.memories === 0) {
              return <div key={w.path} className="dsh-memory__card">
                <div className="dsh-memory__card-h">项目画像 · {w.name}
                  <span className="dsh-memory__meta">{w.path} · 0 条记忆</span></div>
                <div className="dsh-memory__card-b">
                  <div className="dsh-memory__desc"><div className="dsh-memory__lb">描述段 · 注入给模型</div>
                    <div className="dsh-memory__tx">（该项目暂无记忆。在此工作区的会话中产生的偏好、决策与经验，将自动归入本项目画像。）</div></div>
                </div>
              </div>
            }
            const items = (projectItems[w.path]?.items ?? []) as any[]
            return <div key={w.path} className="dsh-memory__card">
              <div className="dsh-memory__card-h">项目画像 · {p.name}
                <span className="dsh-memory__meta">{p.scopeKey} · {w.memories} 条记忆{p.anchoredFiles ? ` · ${p.anchoredFiles} 条锚定` : ''}</span></div>
              <div className="dsh-memory__card-b">
                <div className="dsh-memory__desc"><div className="dsh-memory__lb">描述段 · 注入给模型</div>
                  <div className="dsh-memory__tx">{projDesc[p.scopeKey] ?? (p as { desc?: string }).desc ?? '（该项目暂无足够记忆形成描述）'}</div></div>
                {p.slots?.map((sl: any, idx: number) => <p key={idx} className="dsh-memory__note">{Object.entries(sl).map(([k2, v2]) => `${k2}：${v2}`).join('；')}</p>)}
                {/* T102/T104：项目画像 5 类分组，默认折叠，空组不显示 */}
                {(() => {
                  if (!items.length) return <p className="dsh-memory__note">暂无画像项（项目记忆过少或 LLM 不可用）</p>
                  return PROJECT_GROUPS.map(([g, label]) => {
                    const list = items.filter((it) => projectGroupOf(it.group) === g)
                    if (!list.length) return null
                    const key = `${w.path}:${g}`
                    const open = projGroupsOpen.has(key)
                    return <div key={g}>
                      <div className="dsh-memory__pgroup" style={{ cursor: 'pointer' }} onClick={() => toggleGroup(key, setProjGroupsOpen)}>
                        {open ? '▾' : '▸'} {label}（{list.length} 项）
                      </div>
                      {open ? list.map((it, idx) => <div key={`${it.group}:${it.topic}:${idx}`} className="dsh-memory__slotrow">
                        <span className="dsh-memory__sk">{it.topic || it.group}</span>
                        {itemEdit && itemEdit.kind === 'project' && itemEdit.scopeKey === w.path && itemEdit.group === it.group && itemEdit.topic === it.topic
                          ? <><input type="text" value={itemEdit.value} onChange={(e) => setItemEdit({ ...itemEdit, value: e.target.value })} />
                            <button type="button" className="dsh-memory__link" onClick={() => void saveItem(it.group, it.topic, itemEdit.value, 'project', w.path)}>确认</button>
                            <button type="button" className="dsh-memory__link" onClick={() => setItemEdit(null)}>取消</button></>
                          : <><span className={`dsh-memory__sv${it.confidence === 'weak' ? ' dsh-memory__sv-weak' : ''}`}>{it.value}</span>
                            <span className="dsh-memory__cst">{it.source === 'manual' ? '[手改]' : it.confidence === 'strong' ? '[高可信]' : '[待确认]'}</span>
                            <span className="dsh-memory__ev">证据 {(it.evidence_ids ?? []).length} 条</span>
                            <button type="button" className="dsh-memory__link" onClick={() => setItemEdit({ kind: 'project', scopeKey: w.path, group: it.group, topic: it.topic, value: it.value })}>修改</button>
                            {it.confidence === 'weak' && it.source !== 'manual' ? <button type="button" className="dsh-memory__link" onClick={() => void ignoreItem(it.group, it.topic, 'project', w.path)}>忽略</button> : null}</>}
                      </div>) : null}
                    </div>
                  })
                })()}
                {(projectIgnored[w.path]?.length ?? 0) ? <p style={{ margin: '6px 0' }}>
                  <button type="button" className="dsh-memory__link" onClick={() => toggleGroup(w.path, setProjIgnoredOpen)}>已忽略 {projectIgnored[w.path].length} 项 {projIgnoredOpen.has(w.path) ? '收起' : '恢复'}</button>
                  {projIgnoredOpen.has(w.path) ? projectIgnored[w.path].map((ig) => <span key={`${ig.group_key}:${ig.topic}`} style={{ marginLeft: 8 }}>
                    <button type="button" className="dsh-memory__link" onClick={() => void restoreItem(ig.group_key, ig.topic, 'project', w.path)}>恢复 {ig.topic || ig.group_key}</button></span>) : null}
                </p> : null}
              </div>
            </div>
          })}
          {workspaces.length > 2 ? <p style={{ padding: '0 0 8px' }}>
            <button type="button" className="dsh-memory__link" onClick={() => setProjOpen(!projOpen)}>
              {projOpen ? '收起项目' : `展开全部 ${workspaces.length} 个工作区`}
            </button></p> : null}
          {!workspaces.length ? <p className="dsh-memory__empty">当前还没有工作区记忆。当你在项目目录下使用 DSH 时，系统会自动把记忆归到该项目。</p> : null}
        </>
      })()}
      {/* T76（DSH-18 §2.11.2）：AI 模型折叠单元——默认收起，收起态显示当前模型；下拉数据来自 DSH */}
      <div className="dsh-memory__card">
        <div className="dsh-memory__card-h" style={{ cursor: 'pointer' }} onClick={() => setLlmOpen(!llmOpen)}>
          <span>AI 模型 <span className="dsh-memory__tag">{llm?.source === 'manual' ? '手动指定' : llm?.source === 'default' ? 'DSH 默认模型' : '未配置'}</span></span>
          <span className="dsh-memory__meta" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>{llm?.current ? `${llm.current.provider} / ${llm.current.model}` : '未配置（LLM 全部降级）'}</span>
            <span style={{ fontSize: 12, color: '#868d98' }}>{llmOpen ? '收起 ▾' : '更改 ▸'}</span>
          </span>
        </div>
        {llmError ? <p className="dsh-memory__error" role="alert" style={{ margin: '6px 0' }}>{llmError}</p> : null}
        {!llmOpen ? null : <div className="dsh-memory__card-b">
          <p className="dsh-memory__note" style={{ padding: '0 0 10px' }}>记忆插件调用大模型时使用的模型</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
              <input type="radio" name="dsh-llm-src" checked={llmSource === 'default'} onChange={() => void chooseLlm(null)} />
              <span><b>使用 DSH 默认模型</b><br />
                <span style={{ fontSize: 12, color: '#868d98' }}>当前：{llm?.defaultRoute ? `${llm.defaultRoute.provider} / ${llm.defaultRoute.model}` : '未配置'}</span></span>
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
              <input type="radio" name="dsh-llm-src" checked={llmSource === 'manual'} onChange={() => {
                if (llmManual && llmManual.provider && llmManual.model) void chooseLlm(llmManual)
                else setLlmError('无法手动指定：宿主没有返回任何已配置模型的 provider，请先在 DSH 中配置模型')
              }} />
              <span><b>手动指定</b></span>
            </label>
            {llmSource === 'manual' && llmManual ? <div style={{ display: 'flex', gap: 8, paddingLeft: 24, flexWrap: 'wrap' }}>
              <select value={llmManual.provider}
                onChange={(e) => {
                  const p = (llm?.providers ?? []).find((x: any) => x.id === e.target.value)
                  const m = { provider: e.target.value, model: p?.models?.[0] ?? '' }
                  setLlmManual(m); void chooseLlm(m)
                }} style={{ fontSize: 13, padding: '5px 8px' }}>
                {((llm?.providers ?? []).filter((p: any) => Array.isArray(p.models) && p.models.length > 0)).map((p: any) => <option key={p.id} value={p.id}>{p.id}</option>)}
              </select>
              <select value={llmManual.model}
                onChange={(e) => { const m = { provider: llmManual.provider, model: e.target.value }; setLlmManual(m); void chooseLlm(m) }}
                style={{ fontSize: 13, padding: '5px 8px' }}>
                {((llm?.providers ?? []).find((x: any) => x.id === llmManual.provider)?.models ?? []).map((mm: string) => <option key={mm} value={mm}>{mm}</option>)}
              </select>
            </div> : null}
          </div>
          <p className="dsh-memory__note" style={{ padding: '12px 0 0' }}>影响范围：画像描述段 · 原文校验 · 语义合并 · 锚定补全 · 噪声识别</p>
        </div>}
      </div>
      {/* T104（DSH-18 §2.17.3）：当前上下文（仅当前会话）——认知 Tab 最底部；空则整个卡片不显示 */}
      {ctx && (ctx.focus || ctx.progress) ? <div className="dsh-memory__card">
        <div className="dsh-memory__card-h">当前上下文（仅当前会话）
          <span className="dsh-memory__meta">{ctx.updatedAt ? `更新于 ${new Date(ctx.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : ''}</span></div>
        <div className="dsh-memory__card-b">
          {ctxEditing
            ? <div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                <span className="dsh-memory__sk" style={{ width: 44 }}>关注</span>
                <input type="text" value={ctxFocus} maxLength={120} onChange={(e) => setCtxFocus(e.target.value)} style={{ flex: 1 }} />
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span className="dsh-memory__sk" style={{ width: 44 }}>进展</span>
                <input type="text" value={ctxProgress} maxLength={120} onChange={(e) => setCtxProgress(e.target.value)} style={{ flex: 1 }} />
              </div>
              <div className="dsh-memory__acts">
                <button type="button" className="dsh-memory__link" onClick={() => void saveContext()}>保存</button>
                <button type="button" className="dsh-memory__link" onClick={() => setCtxEditing(false)}>取消</button>
              </div>
            </div>
            : <>
              <div className="dsh-memory__slotrow"><span className="dsh-memory__sk" style={{ width: 44 }}>关注</span><span className="dsh-memory__sv" style={{ fontWeight: 400 }}>{ctx.focus}</span></div>
              <div className="dsh-memory__slotrow"><span className="dsh-memory__sk" style={{ width: 44 }}>进展</span><span className="dsh-memory__sv" style={{ fontWeight: 400 }}>{ctx.progress}</span></div>
              <div className="dsh-memory__acts"><button type="button" className="dsh-memory__link" onClick={() => { setCtxFocus(ctx.focus); setCtxProgress(ctx.progress); setCtxEditing(true) }}>编辑</button></div>
            </>}
        </div>
      </div> : null}
    </div>
    <p className="dsh-memory__note">画像由记忆自动聚合（按 4/5 类分组，点击分组标题展开）。当前上下文仅当前会话，新会话自动重置。</p>
  </div>
}

/** bug#94（原型 renderInteg/previewInteg/applyInteg 逐字）+ 提示1: 两步整理（只读清单 → 勾选执行） */
function ConsolidationSection() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const [integOpen, setIntegOpen] = useState(false)
  const [preview, setPreview] = useState<any | null>(null)   // 预演结果（未勾选执行前不写库）
  const [busy, setBusy] = useState(false)
  const [checked, setChecked] = useState<Set<string>>(new Set()) // 勾选键：`review:id` / `merge:keptId` / `anchor:id` / `archive:id`
  // #109：LLM 整理开关（整理能力 LLM 化；默认关，避免后台静默调用）
  const [llmCfg, setLlmCfg] = useState<any | null>(null)
  async function loadLlmCfg() {
    const r = await rpc('getLlmOptions')
    if (r.ok && r.value) setLlmCfg(r.value)
  }
  async function toggleLlmConsolidate() {
    const next = !(llmCfg?.consolidate ?? false)
    const r = await rpc('setLlmConsolidate', { enabled: next })
    const value = (r.value ?? {}) as { ok?: boolean; persisted?: boolean; error?: { message?: string } }
    if (r.ok && value.ok) {
      await loadLlmCfg()
      toast(value.persisted === false ? '保存失败：未能写入配置，仅本机生效（重启后会回退）' : `LLM 整理已${next ? '开启' : '关闭'}`)
    } else setState({ actionError: value.error?.message ?? r.error?.message ?? '保存 LLM 整理开关失败' })
  }
  // T88：清理旧版低价值/碎片记忆（软归档，可回滚）
  async function cleanupLegacy() {
    const dry = await rpc('cleanupLegacyMemories', { dryRun: true })
    const n = Number((dry.value as { candidates?: number } | undefined)?.candidates ?? 0)
    if (!n) { toast('没有可清理的旧低价值记忆'); return }
    if (!window.confirm(`将归档 ${n} 条低价值旧记忆（可回滚），继续？`)) return
    const r = await rpc('cleanupLegacyMemories', {})
    const v = r.value as { archived?: number; ids?: number[] } | undefined
    if (r.ok && v) {
      const ids = v.ids ?? []
      await loadList()
      toast(`已归档 ${v.archived ?? 0} 条旧记忆`, ids.length ? async () => {
        for (const id of ids) await rpc('mutateMemory', { op: 'restore', id })
        await loadList()
        toast('已恢复本次清理')
      } : undefined)
    } else setState({ actionError: '清理旧记忆失败' })
  }
  // T88/#130：抽取方式开关（llm | regex，写回 patch，运行中立即生效）
  async function toggleExtractMode() {
    const next = llmCfg?.extractMode === 'regex' ? 'llm' : 'regex'
    const r = await rpc('setExtractMode', { mode: next })
    const value = (r.value ?? {}) as { ok?: boolean; persisted?: boolean; error?: { message?: string } }
    if (r.ok && value.ok) {
      await loadLlmCfg()
      toast(value.persisted === false ? '保存失败：未能写入配置，仅本机生效（重启后会回退）' : `抽取方式已切换为${next === 'llm' ? 'LLM' : '规则'}`)
    } else setState({ actionError: value.error?.message ?? r.error?.message ?? '切换抽取方式失败' })
  }
  useEffect(() => { void loadProfile(); void loadLlmCfg() }, [])
  const cfg = s.consolidCfg
  const capOn = (key: string) => ((cfg?.switches ?? {}) as Record<string, boolean>)[key] !== false
  async function setCfg(c: Record<string, unknown>) {
    const r = await rpc('setConsolidationConfig', c)
    if (r.ok) setState({ consolidCfg: r.value })
  }
  /** 原型 previewInteg: 默认勾选全部可执行项（能力开关关闭的组不勾选） */
  function defaultKeys(p: any): Set<string> {
    const keys: string[] = []
    if (capOn('verify')) (p.flagged ?? []).forEach((v: any) => keys.push(`review:${v.id}`))
    if (capOn('merge')) (p.merged ?? []).forEach((g: any) => keys.push(`merge:${g.keptId}`))
    if (capOn('anchor')) (p.anchored ?? []).forEach((a: any) => keys.push(`anchor:${a.id}`))
    if (capOn('noise')) (p.archived ?? []).forEach((id: number) => keys.push(`archive:${id}`))
    if (capOn('noise')) (p.noiseMarked ?? []).forEach((id: number) => keys.push(`noise:${id}`))
    return new Set(keys)
  }
  /** 提示1 ①: 查看整理清单——只读 consolidate（不写任何改动） */
  async function runIntegPreview() {
    setBusy(true)
    setPreview(null)
    setChecked(new Set())
    const r = await rpc('consolidate', {}) // 预演（apply 缺省 false）
    setBusy(false)
    if (!r.ok) { setState({ actionError: r.error?.message ?? '生成整理清单失败' }); return }
    setPreview(r.value)
    setChecked(defaultKeys(r.value))
  }
  /** 提示1 ②: 执行整理——只执行勾选项，写库后 toast 10 秒撤销 */
  const selectedCount = checked.size
  async function applySelected() {
    if (!preview || checked.size === 0) return
    setBusy(true)
    const sel: { review: number[]; archive: number[]; noise: number[]; merge: any[]; anchor: any[] } = { review: [], archive: [], noise: [], merge: [], anchor: [] }
    for (const key of checked) {
      const [op, idStr] = key.split(':')
      const id = Number(idStr)
      if (op === 'review') sel.review.push(id)
      else if (op === 'archive') sel.archive.push(id)
      else if (op === 'noise') sel.noise.push(id)
      else if (op === 'merge') { const g = (preview.merged ?? []).find((x: any) => x.keptId === id); if (g) sel.merge.push(g) }
      else if (op === 'anchor') { const a = (preview.anchored ?? []).find((x: any) => x.id === id); if (a) sel.anchor.push({ id: a.id, file: a.file ?? null, topic: a.topic ?? null }) }
    }
    const r = await rpc('applyConsolidate', sel as unknown as Record<string, unknown>)
    setBusy(false)
    if (!r.ok || !r.value) { setState({ actionError: r.error?.message ?? '执行整理失败' }); return }
    const res = r.value as { applied: number; auditIds: number[] }
    setChecked(new Set())
    setPreview(null)
    toast(`已执行整理：${res.applied} 项（10 秒内可撤销）`, async () => {
      for (const auditId of [...res.auditIds].reverse()) await rpc('rollback', { auditId })
      await loadProfile(); await loadInsights()
    })
    await loadProfile()
    await loadInsights()
  }
  function toggleChecked(key: string): void {
    const next = new Set(checked)
    if (next.has(key)) next.delete(key); else next.add(key)
    setChecked(next)
  }
  /** 原型 .integChk：清单项左侧勾选框 */
  function chk(key: string, off = false) {
    return <input type="checkbox" className="dsh-memory__integ-chk" disabled={off}
      checked={!off && checked.has(key)} onChange={() => toggleChecked(key)} />
  }
  const CAPS: [string, string, string][] = [
    ['verify', '原文校验', '用大模型对比记忆与来源原文，发现说错/漂移/过度概括'],
    ['merge', '语义合并', '用大模型判断同一事实的多条记忆并合并'],
    ['anchor', '锚定补全', '补全记忆与文件/符号/主题的关联'],
    ['noise', '噪声识别', '识别请求/指令残句（不参与注入）'],
  ]
  const timeOpts = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
  const dnames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
  const lastRun = (s as any).lastConsolidation
  return <div className="dsh-memory__integ">
    <div className="dsh-memory__ih" onClick={() => setIntegOpen(!integOpen)}>
      <strong>记忆整理</strong>
      <span className="dsh-memory__cn">{lastRun ? `上次：${lastRun.at} · 改动 ${lastRun.count} 条` : '尚未运行'}</span>
      <span style={{ fontSize: 12, color: '#868d98' }}>{integOpen ? '▾' : '▸'}</span>
    </div>
    {!integOpen ? null : <div className="dsh-memory__ib">
      {!cfg ? <p className="dsh-memory__dge">正在加载配置…</p> : <>
        {/* 自动整理 */}
        <div className="dsh-memory__setting">
          <div className="dsh-memory__st-lb">自动整理<div className="dsh-memory__st-ds">会话结束后或累积 30 条新记忆时后台运行（不打断你）</div></div>
          <div className="dsh-memory__sw" data-on={cfg.autoOnTurnEnd ?? false}
            onClick={() => void setCfg({ autoOnTurnEnd: !(cfg.autoOnTurnEnd ?? false) })} />
        </div>
        {/* #109: LLM 整理开关 */}
        <div className="dsh-memory__setting">
          <div className="dsh-memory__st-lb">LLM 整理（实验）<div className="dsh-memory__st-ds">原文校验/语义合并/锚定主题/噪声语义改由模型判断；关闭时仅规则（清单预演不调用模型）</div></div>
          <div className="dsh-memory__sw" data-on={llmCfg?.consolidate === true} onClick={() => void toggleLlmConsolidate()} />
        </div>
        {/* T86/T88/#130: 抽取方式开关（llm|regex）+ 旧低价值记忆清理入口 */}
        <div className="dsh-memory__setting">
          <div className="dsh-memory__st-lb">LLM 抽取
            <div className="dsh-memory__st-ds">{llmCfg?.extractMode === 'regex' ? '规则（正则）' : 'LLM（失败时自动降级规则）'}</div>
          </div>
          <div className="dsh-memory__sw" data-on={llmCfg?.extractMode !== 'regex'} onClick={() => void toggleExtractMode()} />
        </div>
        <div className="dsh-memory__setting">
          <div className="dsh-memory__st-lb">旧记忆清理<div className="dsh-memory__st-ds">归档低价值/碎片记忆（不含 pin/偏好，可回滚）</div></div>
          <button type="button" className="dsh-memory__link" onClick={() => void cleanupLegacy()}>清理</button>
        </div>
                {/* 定时整理 */}
        <div className="dsh-memory__setting">
          <div className="dsh-memory__st-lb">定时整理
            <div className="dsh-memory__st-ds">{cfg.enabled ? `下次运行：明天 ${String(cfg.hour).padStart(2, '0')}:00` : '关闭时不定期运行'}</div>
          </div>
          <div className="dsh-memory__sw" data-on={cfg.enabled} onClick={() => void setCfg({ enabled: !cfg.enabled })} />
        </div>
        {cfg.enabled ? <div style={{ padding: '11px 13px', borderBottom: '1px solid #e4e6eb', background: '#f5f6f8' }}>
          <div style={{ fontSize: 12, marginBottom: 7 }}>每天 <select value={`${String(cfg.hour).padStart(2, '0')}:00`}
            onChange={(e) => void setCfg({ hour: Number(e.target.value.split(':')[0]) })} style={{ padding: '3px 6px' }}>
            {timeOpts.map((t) => <option key={t} value={t}>{t}</option>)}
          </select> 运行</div>
          <div style={{ fontSize: 12 }}>运行日 {dnames.map((n, idx) => <label key={n} style={{ marginRight: 8, cursor: 'pointer' }}>
            <input type="checkbox" checked={cfg.weekdays.includes(idx === 6 ? 0 : idx + 1)}
              onChange={(e) => {
                const w = idx === 6 ? 0 : idx + 1
                void setCfg({ weekdays: e.target.checked ? [...cfg.weekdays, w] : cfg.weekdays.filter((x: number) => x !== w) })
              }} /> {n}</label>)}</div>
        </div> : null}
        {/* 整理能力 */}
        <div className="dsh-memory__setting" style={{ borderBottom: 0 }}>
          <div className="dsh-memory__st-lb" style={{ fontWeight: 600 }}>整理能力</div>
          <div className="dsh-memory__st-ds">每项可单独关闭</div>
        </div>
        {CAPS.map(([key, cn, ds]) => <div key={key} className="dsh-memory__setting">
          <div className="dsh-memory__st-lb">{cn}<div className="dsh-memory__st-ds">{ds}</div></div>
          <div className="dsh-memory__sw" data-on={(cfg.switches ?? {})[key] ?? true}
            onClick={() => {
              const next = !((cfg.switches ?? {})[key] ?? true)
              void setCfg({ switches: { ...(cfg.switches ?? {}), [key]: next } })
            }} />
        </div>)}
        <div style={{ padding: '12px 13px' }}>
          <button type="button" className="dsh-memory__btn dsh-memory__btn-primary" disabled={busy}
            onClick={() => void runIntegPreview()}>查看整理清单</button>
          <span className="dsh-memory__note" style={{ marginLeft: 8 }}>只查看，不改动任何记忆</span>
        </div>
        <div style={{ padding: '0 13px 13px' }}>
          {busy ? <div className="dsh-memory__note">正在生成整理清单…（规则预演，不调用模型；不改动任何记忆）</div> : null}
          {s.actionError ? <p className="dsh-memory__error" role="alert">{s.actionError}</p> : null}
          {preview ? <div className="dsh-memory__report">
            <div className="dsh-memory__rtitle"><b>整理清单</b>（预览，尚未执行）
              <span className="dsh-memory__note" style={{ marginLeft: 8 }}>勾选要执行的项目，然后点下方按钮</span></div>
            <div className="dsh-memory__rstat">
              <span>共改动 <b>{preview.flagged.length + preview.merged.length + preview.archived.length + (preview.noiseMarked?.length ?? 0) + preview.anchored.length}</b> 项</span>
              {[['verify', '原文校验', '#3f74d8', preview.flagged.length], ['merge', '语义合并', '#7357c4', preview.merged.length],
                ['anchor', '锚定补全', '#3b93d8', preview.anchored.length], ['noise', '噪声识别（指令残句）', '#cf4141', preview.archived.length + (preview.noiseMarked?.length ?? 0)]]
                .filter(([k, , , n]: any) => (cfg.switches ?? {})[k as string] !== false && (n as number) > 0)
                .map(([k, cn, color, n]: any) => <span key={k} style={{ color }}>{cn} <b>{n}</b></span>)}
            </div>
            {(() => {
              const off = CAPS.filter(([k]) => (cfg.switches ?? {})[k] === false).map(([, cn]) => cn)
              return off.length ? <div className="dsh-memory__note">已跳过（开关关闭）：{off.join('、')}</div> : null
            })()}
            {preview.flagged.length ? <div className="dsh-memory__grp">
              <div className="dsh-memory__gh"><b>① 原文校验</b><span className="dsh-memory__n">{preview.flagged.length} 条 · 与原文不符</span></div>
              <div className="dsh-memory__gbody">{preview.flagged.map((v: any) => <div key={v.id} className="dsh-memory__rc dsh-memory__rc-corr">
                <div><label className="dsh-memory__integ-lb">{chk(`review:${v.id}`, !capOn('verify'))} <b>#{v.id}</b> 与来源原文不符</label></div>
                <div className="dsh-memory__rr">{v.reason}</div>
              </div>)}</div></div> : null}
            {preview.merged.length ? <div className="dsh-memory__grp">
              <div className="dsh-memory__gh"><b>② 语义合并</b><span className="dsh-memory__n">{preview.merged.length} 组</span></div>
              <div className="dsh-memory__gbody">{preview.merged.map((g: any) => <div key={g.keptId} className="dsh-memory__rc dsh-memory__rc-merge">
                <div><label className="dsh-memory__integ-lb">{chk(`merge:${g.keptId}`, !capOn('merge'))} {'#' + g.mergedIds.join(' + #')} → 合并为一条 #{g.keptId}</label></div>
                <div className="dsh-memory__rr">理由：语义相同，保留完整表述；旧记忆标记「已合并到 #{g.keptId}」，可回溯可回滚</div>
              </div>)}</div></div> : null}
            {preview.anchored.length ? <div className="dsh-memory__grp">
              <div className="dsh-memory__gh"><b>③ 锚定补全</b><span className="dsh-memory__n">{preview.anchored.length} 条 · 新增锚点</span></div>
              <div className="dsh-memory__gbody">{preview.anchored.map((a: any) => <div key={a.id} className="dsh-memory__rc" style={{ borderLeftColor: '#3b93d8' }}>
                <div><label className="dsh-memory__integ-lb">{chk(`anchor:${a.id}`, !capOn('anchor'))} <b>#{a.id}</b> 新增锚定 <code>{a.file ?? a.topic}</code></label></div>
                <div className="dsh-memory__rr">类型：{a.file ? '文件（正则提取）' : '主题（大模型抽取）'}</div>
              </div>)}</div></div> : null}
            {preview.archived.length || (preview.noiseMarked?.length ?? 0) ? <div className="dsh-memory__grp">
              <div className="dsh-memory__gh"><b>④ 噪声识别（指令残句）</b><span className="dsh-memory__n">{preview.archived.length + (preview.noiseMarked?.length ?? 0)} 条 · 建议删除 · 不参与注入；已被取代的旧决策归入归档，不算噪声</span></div>
              <div className="dsh-memory__gbody">
                {(preview.noiseMarked ?? []).map((id: number) => <div key={`n${id}`} className="dsh-memory__rc dsh-memory__rc-noise">
                  <div><label className="dsh-memory__integ-lb">{chk(`noise:${id}`, !capOn('noise'))} <b>#{id}</b> 语义判定：指令/请求残句</label></div>
                  <div className="dsh-memory__rr">理由：LLM 层2 判定为向助手下达的指令/请求（非偏好或事实），标记后不参与注入/画像</div>
                </div>)}
                {preview.archived.map((id: number) => <div key={`a${id}`} className="dsh-memory__rc dsh-memory__rc-noise">
                  <div><label className="dsh-memory__integ-lb">{chk(`archive:${id}`, !capOn('noise'))} <b>#{id}</b> 低价值/噪声记忆</label></div>
                  <div className="dsh-memory__rr">理由：请求/指令残句或价值不足，非偏好陈述</div>
                </div>)}
                <div className="dsh-memory__note">共 {preview.archived.length + (preview.noiseMarked?.length ?? 0)} 条，只执行勾选项（可回滚）</div>
              </div></div> : null}
            {(() => {
              const pend = preview.flagged.filter((f: any) => f.reason?.includes('疑似') || f.reason?.includes('矛盾'))
              return pend.length ? <div className="dsh-memory__grp">
                <div className="dsh-memory__gh"><b>⑤ 待你确认</b><span className="dsh-memory__n">{pend.length} 条</span></div>
                <div className="dsh-memory__gbody">{pend.map((p: any) => <div key={p.id} className="dsh-memory__rc dsh-memory__rc-pend">
                  <div><b>#{p.id}</b> {p.reason}</div>
                  <div className="dsh-memory__rr">需你手动确认（自动改写正文属人工判断，不在此处执行）</div>
                </div>)}</div></div> : null
            })()}
            <div className="dsh-memory__acts">
              <button type="button" className="dsh-memory__btn dsh-memory__btn-primary" disabled={busy || selectedCount === 0}
                onClick={() => void applySelected()}>执行整理</button>
              <button type="button" className="dsh-memory__btn" onClick={() => setPreview(null)}>取消</button>
            </div>
            <p className="dsh-memory__note">清单只是预览（规则层，不调用模型），现在还没有改动任何记忆；执行后 10 秒内可整批撤销。LLM 整理在开启上方开关后于自动整理执行。</p>
          </div> : null}
        </div>
      </>}
    </div>}
  </div>
}

function InsightsView() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const [batchConfirm, setBatchConfirm] = React.useState<string | null>(null)
  useEffect(() => { void loadInsights() }, [])
  const st = s.stats
  const dg = s.diagnostics
  // bug#87/#92（原型 renderIns 口径）: active/noise/merged/used 统计
  const active = s.items.filter((r) => r.state === 'active').length
  const noiseCount = s.items.filter((r: any) => r.state === 'active' && r.noise).length
  const mergedCount = s.items.filter((r: any) => r.merged_into).length
  const usedCount = s.items.reduce((n: number, r: any) => n + ((r.state === 'active' ? r.reinforcement_count : 0) ?? 0), 0)
    // BUG #87 + 说明§4.3: 诊断三组 = 噪声 / 从未被用 / 已合并。
  // 显示条件：组空默认隐藏；噪声组例外（空也显示，正面反馈"健康"）。
  const diagGroups = [
    { key: 'noise', title: '噪声记忆（本不该记录）', items: s.items.filter((r: any) => r.noise),
      meaning: '请求/指令残句，被误抽取成偏好，不参与注入与画像。', advice: '建议：批量删除。根因是抽取规则把祈使句当陈述句。',
      showWhenEmpty: true, batch: { label: '批量删除', op: 'forget' } },
    { key: 'never', title: '从未被用', items: s.items.filter((r: any) => r.state === 'active' && (r.reinforcement_count ?? 0) <= 1 && !r.noise),
      meaning: '写入后还没在回答中真正用到（强化 ≤1）。', advice: '建议：没价值归档；有价值的多用几次。',
      showWhenEmpty: false, batch: { label: '批量归档', op: 'archive' } },
    { key: 'merged', title: '已合并（可追溯）', items: s.items.filter((r: any) => r.merged_into),
      meaning: '这些记忆已合并到其他记忆，保留痕迹可回滚。', advice: '无需操作，仅供追溯。',
      showWhenEmpty: false, batch: null },
  ].filter((g) => g.items.length > 0 || g.showWhenEmpty)
  return <div className="dsh-memory__insights">
    {s.error ? <p className="dsh-memory__error" role="alert">记忆服务暂不可用：{s.error} <button type="button" className="dsh-memory__link" onClick={() => void loadInsights()}>重试</button></p> : null}
    {st && st.injected === 0 ? <p className="dsh-memory__empty dsh-memory__zero-hint">
      尚未发生首轮记忆注入，因此命中统计为空（数字为 0 是正确的）。命中率基于「注入 → 用于回答」闭环，将在带记忆的新会话首轮后产生。
    </p> : null}
    <div className="dsh-memory__metrics">
      <MetricCard label="有效记忆" value={String(active)} sub={`共 ${s.items.length} 条`} />
      <MetricCard label="噪声待清" value={String(noiseCount)} sub="不参与注入" warn={noiseCount > 0} />
      <MetricCard label="可注入" value={String(active - noiseCount)} sub="干净记忆" />
      <MetricCard label="已合并" value={String(mergedCount)} sub="可追溯" />
      <MetricCard label="已用次数" value={String(usedCount)} sub="用于回答" />
    </div>
    <div className="dsh-memory__chart">
      <h4>命中趋势（近 14 天 · 用于回答 / 总召回）</h4>
      {s.trend.length === 0 ? <p className="dsh-memory__empty">暂无趋势数据，完成一轮带记忆的会话后会生成。 <button type="button" className="dsh-memory__link" onClick={() => void loadInsights()}>刷新</button></p> : <TrendChart trend={s.trend} />}
    </div>
    <div className="dsh-memory__diag">
      {diagGroups.map((g) => (
        <div key={g.key} className="dsh-memory__dg">
          <div className="dsh-memory__dgh">
            <strong>{g.title}</strong>
            <span className="dsh-memory__cn">{g.items.length} 条</span>
            {g.batch && g.items.length > 2 ? (
              <button type="button" className="dsh-memory__bt"
                onClick={() => setBatchConfirm(g.key)}>批量{g.batch.label.replace('批量', '')}</button>
            ) : null}
          </div>
          <div className="dsh-memory__dgn">{g.meaning}<br />{g.advice}</div>
          {g.items.length ? (
            <div>
              {g.items.slice(0, 6).map((d: any) => (
                <div key={d.id} className="dsh-memory__dgr">
                  <span className="dsh-memory__tt">#{d.id} {d.text}</span>
                  <button type="button" className="dsh-memory__btn dsh-memory__btn-sm"
                    onClick={() => void loadDetail(d.id)}>查看</button>
                  {g.batch ? (
                    <button type="button" className={`dsh-memory__btn dsh-memory__btn-sm${g.batch.op === 'forget' ? ' dsh-memory__btn-danger' : ''}`}
                      onClick={() => void diagAction(g.batch!.op as 'archive' | 'pin', d.id, g.key)}>
                      {g.batch.label.replace('批量', '')}
                    </button>
                  ) : null}
                </div>
              ))}
              {batchConfirm === g.key ? (
                <div className="dsh-memory__dgr">
                  <span className="dsh-memory__tt">确认{g.batch?.label} {g.items.length} 条？</span>
                  <button type="button" className="dsh-memory__btn dsh-memory__btn-sm dsh-memory__btn-primary"
                    onClick={() => { setBatchConfirm(null); void diagBatchArchive(g.key as string, g.batch?.op) }}>确认</button>
                  <button type="button" className="dsh-memory__btn dsh-memory__btn-sm"
                    onClick={() => setBatchConfirm(null)}>取消</button>
                </div>
              ) : null}
            </div>
          ) : <div className="dsh-memory__dge">无此类记忆</div>}
        </div>
      ))}
    </div>
    {s.actionError ? <p className="dsh-memory__error" role="alert">{s.actionError}</p> : null}
    <p className="dsh-memory__note">诊断项支持就地归档/固定（操作后行消失）；点「查看」就地打开详情抽屉，不切换视图。</p>
    <ConsolidationSection />
  </div>
}

function MemoryPanel() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  // T31: load plugin version once; fail-open to 版本未知.
  useEffect(() => {
    rpc<{ version: string }>('getVersion').then((r) => {
      if (r.ok && r.value) setState({ version: r.value.version })
    }).catch(() => {})
  }, [])
  return <div className="dsh-memory__panel">
    <header className="dsh-memory__head">
      <span className="dsh-memory__head-icon"><MemoryIcon /></span>
      <strong>记忆</strong>
      <span className="dsh-memory__subtitle">认知 · 记忆库 · 全局洞察</span>
      <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
        <button type="button" className="dsh-memory__link" onClick={() => setState({ fromSay: true, sayText: '' })}>说一句纠正</button>
        <button type="button" className="dsh-memory__link" onClick={() => setState({ addOpen: true, addText: '' })}>+ 新增记忆</button>
      </span>
    </header>
    {/* 说一句纠正（原型 openSay/parseSay）：解析「把 A 改成 B」→ correct */}
    {s.fromSay ? <div className="dsh-memory__saybox">
      <input type="text" value={s.sayText} placeholder="例如：把「决定改用 pnpm」改成「决定改用 bun」" style={{ flex: 1 }}
        onChange={(e) => setState({ sayText: e.target.value })} />
      <button type="button" className="dsh-memory__link" onClick={async () => {
        const m = s.sayText.match(/把\s*[「「]?([^」」]+)[」」]?\s*改成\s*[「「]?([^」」]+)[」」]?/)
        if (!m) { setState({ actionError: '格式：把「A」改成「B」' }); return }
        const src = state.items.find((x) => x.text.includes(m[1]))
        if (!src) { setState({ actionError: `未找到包含「${m[1]}」的记忆` }); return }
        const r = await rpc('mutateMemory', { op: 'correct', id: src.id, text: m[2] })
        if (r.ok && (r.value as any)?.ok) { toast(`已纠正 #${src.id}`); setState({ fromSay: false, sayText: '' }); void loadList() }
        else setState({ actionError: (r as any).error?.message ?? '纠正失败' })
      }}>纠正</button>
      <button type="button" className="dsh-memory__link" onClick={() => setState({ fromSay: false })}>取消</button>
    </div> : null}
    {/* + 新增记忆（原型 openAdd/doAdd） */}
    {s.addOpen ? <div className="dsh-memory__saybox">
      <input type="text" value={s.addText} placeholder="记忆内容（脱敏事实陈述）" style={{ flex: 1 }}
        onChange={(e) => setState({ addText: e.target.value })} />
      <button type="button" className="dsh-memory__link" onClick={async () => {
        if (!s.addText.trim()) { setState({ actionError: '不能为空' }); return }
        const r = await rpc('mutateMemory', { op: 'add', text: s.addText, origin: 'manual' })
        if (r.ok && (r.value as any)?.ok) { toast(`已添加 #${(r.value as any).id}`); setState({ addOpen: false, addText: '' }); void loadList() }
        else setState({ actionError: (r as any).error?.message ?? '添加失败' })
      }}>添加</button>
      <button type="button" className="dsh-memory__link" onClick={() => setState({ addOpen: false })}>取消</button>
    </div> : null}
    <nav className="dsh-memory__tabs" role="tablist" aria-label="一级视图">
      <button type="button" role="tab" aria-selected={s.view === 'profile'} data-active={s.view === 'profile'}
        className="dsh-memory__tab" onClick={() => { setState({ view: 'profile', error: null }) }}>
        认知</button>
      <button type="button" role="tab" aria-selected={s.view === 'library'} data-active={s.view === 'library'}
        className="dsh-memory__tab" onClick={() => { setState({ view: 'library', error: null }); void loadList() }}>记忆库</button>
      <button type="button" role="tab" aria-selected={s.view === 'insights'} data-active={s.view === 'insights'}
        className="dsh-memory__tab" onClick={() => { setState({ view: 'insights', error: null }); void loadInsights() }}>
        全局洞察</button>
    </nav>
    <div className="dsh-memory__body" role="status" aria-live="polite">
      {s.view === 'profile' ? <ProfileView /> : s.view === 'library' ? <LibraryView /> : <InsightsView />}
    </div>
    {/* bug#92-8: 抽屉与确认框挂在面板级（position:fixed），任意视图「查看」都就地打开 */}
    <DetailDrawer />
    <ConfirmDialog />
    {s.toast ? <div className="dsh-memory__toast" role="status">
      {s.toast.text}
      {s.toast.undo ? <span className="dsh-memory__toast-u" onClick={() => { s.toast!.undo?.(); setState({ toast: null }) }}>撤销</span> : null}
    </div> : null}
    <footer className="dsh-memory__foot"><span>dsh-memory · 记忆面板</span><span className="dsh-memory__version">{s.version ?? '版本未知'}</span></footer>
  </div>
}

/** 仅供渲染回归测试注入面板状态快照（不用于生产逻辑）。 */
export function __setTestState(patch: Record<string, unknown>): void {
  setState(patch as Partial<StoreState>)
}

export function apply(ctx: any) {
  rpcCtx = ctx
  if (typeof document !== 'undefined') {
    const css = (globalThis as any).__DSH_MEMORY_CSS__
    if (typeof css === 'string') {
      const style = document.createElement('style')
      style.dataset.dshMemory = ''
      style.textContent = css
      document.head.append(style)
      if (typeof ctx.effect === 'function') ctx.effect(() => () => style.remove(), 'dsh-memory: stylesheet')
    }
  }
  const mount = (ui: any) => {
    ui.slots.inject('sidebar.panellist', () => ui.slots.register({
      name: 'sidebar.panellist', id: PANEL_ID, label: LABEL, order: 25, inject: () => ({}),
    }, MemoryIcon))
    ui.slots.inject('main', () => ui.slots.register({
      name: 'main', id: PANEL_ID, key: PANEL_ID, order: 60, inject: () => ({}),
    }, MemoryPanel))
  }
  if (typeof ctx.inject === 'function') ctx.inject(['slots'], mount)
  else mount(ctx)
}
