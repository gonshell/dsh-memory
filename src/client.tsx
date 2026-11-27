/**
 * dsh-memory browser half — story #17: two primary views (Library + Insights).
 * Sidebar entry + main panel via Cordis slots; native RPC on /api/dsh-memory/*.
 * React + react/jsx-runtime are host-provided externals (ModuleLoader).
 */
import React, { useSyncExternalStore, useEffect, useState } from 'react'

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
}
type View = 'profile' | 'library' | 'insights'
/** BUG #85: 状态/类型/层级/审计操作中文标签。 */
const STATE_CN: Record<string, string> = { active: '有效', archived: '已归档', tombstone: '已删除' }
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

/** T88 (escapeUnsafeText): 与 service.ts 同一转义规则（client 侧独立副本，避免拉入后端依赖树）。 */
function escapeUnsafeClient(t: string): string {
  return t.replace(/\\/g, '\\\\').replace(/</g, '\\u003c')
}
// BUG #76: derive from the single source of truth (endpoints.ts) — hand-lists drifted.
function rpc<T = any>(endpoint: string, payload: Record<string, unknown> = {}): Promise<RpcResult<T>> {
  const ctx = rpcCtx
  if (!ctx?.connection?.rpc?.call) return Promise.resolve({ ok: false, error: { message: 'connection unavailable' } })
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(payload)) if (v !== undefined && v !== null && v !== '') clean[k] = v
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
  selected: number | null; detail: any | null; detailLoading: boolean; detailError: string | null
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
  selected: null, detail: null, detailLoading: false, detailError: null,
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

async function loadList() {
  setState({ loading: true, error: null })
  const res = await rpc<{ items: MemoryItem[]; total: number }>('listMemories')
  if (!res.ok || !res.value) { setState({ loading: false, error: res.error?.message ?? 'unavailable' }); return }
  setState({ loading: false, items: res.value.items ?? [], total: res.value.total ?? 0 })
}
async function loadDetail(id: number) {
  setState({ selected: id, detail: null, detailLoading: true, detailError: null, view: 'library', actionError: null })
  const res = await rpc('getMemory', { id })
  if (!res.ok || !res.value || !(res.value as any).found) {
    setState({ detailLoading: false, detailError: res?.error?.message ?? 'not found' }); return
  }
  const item = state.items.find((m) => m.id === id)
  const [hist, aud] = await Promise.all([
    rpc('getHitHistory', { id }),
    rpc('getAudit', { id }),
  ])
  setState({
    detailLoading: false, detail: (res.value as any).detail,
    editText: item?.text ?? '',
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
  window.setTimeout(() => { if (state.toast?.text === text) setState({ toast: null }) }, 1600)
}

async function loadProfile() {
  const [prof, cfg] = await Promise.all([rpc('getProfile'), rpc('getConsolidationConfig')])
  setState({
    profile: prof.ok ? prof.value : null,
    consolidCfg: cfg.ok ? cfg.value : null,
  })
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
  const r = await rpc('consolidate')
  if (r.ok) {
    setState({ actionError: null, consolidResult: r.value }) // T60: report covers all four
    await loadProfile()
  } else setState({ actionError: r.error?.message ?? '整理失败' })
}
async function loadInsights() {
  setState({ loading: true, error: null })
  const [stats, diag, trend] = await Promise.all([rpc('getStats'), rpc('getDiagnostics'), rpc('getHitTrend')])
  if (!stats.ok || !stats.value) { setState({ loading: false, error: stats.error?.message ?? 'unavailable' }); return }
  setState({ loading: false, stats: stats.value, diagnostics: diag.ok ? diag.value : null, trend: trend.ok ? (trend.value as any).items ?? [] : [] })
}
async function runPreview() {
  setState({ previewLoading: true, previewError: null })
  const res = await rpc('previewRecall', { query: state.previewQuery, topK: 4 })
  if (!res.ok || !res.value) { setState({ previewLoading: false, previewError: res.error?.message ?? 'unavailable' }); return }
  setState({ previewLoading: false, preview: res.value })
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
    setState({ actionError: result?.error?.message ?? res.error?.message ?? 'action failed', confirm: null })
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
  toast(label[op] ?? op, undoFn)
}
function openFromDiagnostics(id: number) {
  setState({ view: 'library', mode: 'browse', fromInsights: true })
  void loadDetail(id)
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
function hl(t: string, tk: string[]): string {
  let out = escapeUnsafeClient(t)
  for (const k of tk) {
    if (k) out = out.replace(new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (mm: string) => `<mark>${mm}</mark>`)
  }
  return out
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
  return <div className="dsh-memory__confirm" role="alertdialog" aria-label="确认操作">
    <p>确定要 <strong>{op}</strong>{id != null ? ` 记忆 #${id}` : ''} 吗？</p>
    {isTextChange ? <div className="dsh-memory__diff">
      {item ? <p className="dsh-memory__diff-old"><s>旧：{item.text}</s></p> : null}
      {op === 'add' ? <textarea aria-label="新记忆内容" rows={3} value={text ?? ''}
        onChange={(e) => setState({ confirm: { ...s.confirm!, text: e.target.value } })} placeholder="输入新记忆内容…" />
        : <p className="dsh-memory__diff-new">新：<code>{text}</code></p>}
    </div> : null}
    {op === 'rollback' ? <p className="dsh-memory__diff">回滚到审计记录 #{auditId} 之前的状态，当前修改将丢失。</p> : null}
    <p className="dsh-memory__note">该操作会记入审计日志，可在详情里回滚。</p>
    <div className="dsh-memory__confirm-actions">
      <button type="button" onClick={() => void doMutate(op, id, text, auditId)}>确认</button>
      <button type="button" onClick={() => setState({ confirm: null })}>取消</button>
    </div>
  </div>
}

function DecayCurve({ item, history, lastReviewAt }: { item: MemoryItem; history: any[]; lastReviewAt?: number }) {
  const S = item.stability || 1
  const width = 400, height = 140, pad = 22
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
  return <div>
    <p className="dsh-memory__note" style={{ margin: '0 0 4px' }}>衰减曲线 —— 预计记忆强度（随天数下降）</p>
    <svg className="dsh-memory__curve" viewBox={`0 0 ${width} ${height + 14}`} role="img" aria-label="衰减曲线">
      {/* horizontal gridlines at 100%/50%/0 */}
      <line x1={pad} y1={height - pad - (height - pad * 2)} x2={width - pad} y2={height - pad - (height - pad * 2)} stroke="currentColor" opacity="0.12" />
      <line x1={pad} y1={height - pad - (height - pad * 2) / 2} x2={width - pad} y2={height - pad - (height - pad * 2) / 2} stroke="currentColor" opacity="0.12" />
      <polyline points={pts.join(' ')} fill="none" stroke="#5b8def" strokeWidth="2" />
      {marks}
      <circle cx={todayX} cy={todayY} r="4" fill="#e05c5c" />
      <text x={Math.min(todayX, width - 120)} y={todayY - 8} fontSize="10" fill="#e05c5c">今天 R={todayR}%</text>
      <text x={pad + 4} y={pad - 6} fontSize="10" opacity="0.7">S = {item.stability.toFixed(1)} 天{exempt ? ' · 不衰减（豁免遗忘扫描）' : ''}</text>
      <text x={pad} y={height - 5} fontSize="10" opacity="0.6">{tick0}天</text>
      <text x={width / 2 - 30} y={height + 10} fontSize="10" opacity="0.7">距上次复习的天数</text>
      <text x={width - pad} y={height - 5} textAnchor="end" fontSize="10" opacity="0.6">{maxT.toFixed(0)}天</text>
      <text x={pad - 4} y={height - pad - (height - pad * 2) + 3} textAnchor="end" fontSize="9" opacity="0.6">100%</text>
      <text x={pad - 4} y={height - pad - (height - pad * 2) / 2 + 3} textAnchor="end" fontSize="9" opacity="0.6">50%</text>
      <text x={pad - 4} y={height - pad + 3} textAnchor="end" fontSize="9" opacity="0.6">0%</text>
      <text x={width - pad - 40} y={height + 10} fontSize="10" opacity="0.7">记住的概率→</text>
    </svg>
    <p className="dsh-memory__note" style={{ margin: '2px 0 0' }}>
      {item && item.state !== 'active'
        ? '该记忆已失效——以下为历史命中记录，曲线仅供回溯（失效后不再参与召回）。'
        : <><span style={{ color: '#5b8def' }}>━</span> 预计记忆强度（随天数下降） · <span style={{ color: '#e8a33d' }}>●</span> 实际命中（命中后曲线抬升）</>}
    </p>
  </div>
}

function DetailDrawer() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  if (s.selected == null) return null
  const item = s.items.find((m) => m.id === s.selected)
  const d = s.detail
  return <aside className="dsh-memory__drawer" aria-label="记忆详情">
    <header className="dsh-memory__dh">
      <strong>记忆详情 #{s.selected}</strong>
      <button type="button" aria-label="关闭详情" onClick={() => setState({ selected: null, detail: null, audit: [], hitHistory: [] })}>×</button>
    </header>
    {s.actionError ? <p className="dsh-memory__error" role="alert">操作失败：{s.actionError}（若是冲突提示，请关闭详情重新打开后再试）</p> : null}
    {/* T55 (SPEC §5.3): merge provenance banners */}
    {item && (item as any).merged_into ? <p className="dsh-memory__note" style={{ background: 'color-mix(in srgb, #d9a441 12%, transparent)', padding: '4px 8px' }}>
      此记忆已合并到 #{item.merged_into} <button type="button" className="dsh-memory__link" onClick={() => void loadDetail((item as any).merged_into!)}>查看</button>
    </p> : null}
    {item && (item as any).merged_from ? <p className="dsh-memory__note" style={{ background: 'color-mix(in srgb, #5b8def 10%, transparent)', padding: '4px 8px' }}>
      合并自 {JSON.parse((item as any).merged_from).map((x: number) => `#${x}`).join('、')}（展开审计历史可看原文）
    </p> : null}
    {s.detailLoading ? <p>正在读取详情…</p> : s.detailError ? <p className="dsh-memory__error" role="alert">读取详情失败：{s.detailError}</p> : d ? <>
      <div className="dsh-memory__sec">
        <label htmlFor="dsh-memory-edit-text">编辑内容：</label>
        <textarea id="dsh-memory-edit-text" rows={3} value={s.editText}
          onChange={(e) => setState({ editText: e.target.value })} />
        <button type="button" disabled={s.editText === item?.text || !s.editText.trim()}
          onClick={() => setState({ confirm: { op: 'rewrite', id: s.selected ?? undefined, text: s.editText } })}>保存编辑</button>
      </div>
      <dl>
        <dt>来源会话 / 事件</dt><dd>
          {item?.source_session ? <>会话 <code>{item.source_session.slice(0, 8)}</code>
            {item.source_event_seq != null ? <> · 第 {item.source_event_seq} 轮</> : null}
            · {new Date(item.created_at).toLocaleDateString()}
            <span className="dsh-memory__note">（原文见下方片段）</span></>
            : '手动添加（无会话来源）'}
        </dd>
        <dt>有效期</dt><dd>
          {d.valid_to
            ? <>已失效（{new Date(d.valid_to).toLocaleDateString()} 起，{item?.state === 'archived' ? '因归档' : item?.state === 'tombstone' ? '因软删除' : '因过期'}）</>
            : <>当前有效（自 {d.valid_from ? new Date(d.valid_from).toLocaleDateString() : '—'} 起）</>}
        </dd>
        <dt>被使用</dt><dd>{item?.reinforcement_count ?? 0} 次（跨 {(d.hit_sessions || '').split(',').filter(Boolean).length || 0} 个不同会话）</dd>
        <dt>会话明细</dt><dd>{d.hit_sessions ? `${(d.hit_sessions.split(',').filter(Boolean)).length ? d.hit_sessions.split(',').filter(Boolean).map((s: string, i: number) => `会话${i + 1}（${s.slice(0, 8)}…）`).join('、') : '暂无记录'}` : '暂无记录'}</dd>
        <dt>记录方式</dt><dd title="自动记录：会话中自动捕获；你手动添加：面板新增；你编辑过：人工修订">{ORIGIN_HELP[item?.origin ?? d.origin ?? ''] ?? item?.origin ?? d.origin ?? '—'}</dd>
      </dl>
      <details className="dsh-memory__sec">
        <summary>高级 · 算法参数</summary>
        <dl>
          <dt>记忆难度</dt><dd>{d.difficulty ?? '—'}（1~10，越大越难记）</dd>
          <dt>失误次数</dt><dd>{d.lapse_count ?? '—'}</dd>
        </dl>
      </details>
      <h4>原文片段（已脱敏）</h4>
      <pre className="dsh-memory__dbx">{d.source_snippet ?? '—'}</pre>
      <h4>命中历史</h4>
      {/* BUG #43: archived/tombstoned memories stop being recalled — make the
          history explicitly historical instead of implying ongoing usage. */}
      {item && item.state !== 'active' ? <p className="dsh-memory__note">
        该记忆已{item.state === 'archived' ? '归档' : '软删除'}——自{new Date(d?.valid_to ?? Date.now()).toLocaleDateString()}起不再进入召回，以下为历史记录。
      </p> : null}
      {s.hitHistory.length === 0 ? <p className="dsh-memory__empty">还没被用过——这条记忆尚未在任何会话中被召回。</p> :
        <ul className="dsh-memory__tl">
          {/* BUG #39: prepend the synthetic 创建 entry (T36 result type). */}
          <li>{item ? new Date(item.created_at).toLocaleString() : ''} · 创建
            {item?.origin === 'manual' ? '（你手动添加）' : item?.origin === 'human_edited' ? '（自动捕获，后经人工修订）' : '（会话中自动捕获）'}</li>
          {s.hitHistory.map((h) => <li key={h.id}>
            {new Date(h.at).toLocaleString()} · 会话 {h.sessionId ? <code>{h.sessionId.slice(0, 8)}</code> : '—'} · {h.used_in_answer ? '用于回答' : '仅召回'}
            {h.score_snapshot ? <>（稳定性变化 {h.score_snapshot}）</> : null}
          </li>)}
        </ul>}
      {item ? <><h4>衰减曲线</h4><DecayCurve item={item} history={s.hitHistory} lastReviewAt={d.last_review_at} /></> : null}
      <h4>审计历史（可回滚）</h4>
      {s.audit.length === 0 ? <p className="dsh-memory__empty">暂无写操作记录。</p> :
        <ul className="dsh-memory__tl">{s.audit.map((a) => <li key={a.id}>
          {new Date(a.at).toLocaleString()} · {OP_CN[a.op] ?? a.op} · {ORIGIN_HELP[a.origin] ?? a.origin}
          {a.op !== 'rollback' && a.before ? <button type="button" className="dsh-memory__link"
            onClick={() => setState({ confirm: { op: 'rollback', id: s.selected ?? undefined, auditId: a.id } })}>回滚至此</button> : null}
        </li>)}</ul>}
      {/* A12/#71 (SPEC §6.8): 相关区块 —— 所属画像槽位 + 合并关系 */}
      <h4>相关</h4>
      <dl>
        <dt>所属画像</dt><dd>{(() => {
          const prof = state.profile?.user ?? []
          const hit = prof.filter((p: any) => p.evidence.includes(s.selected ?? -1))
          return hit.length ? hit.map((p: any) => `${p.name}=${p.value}`).join('、') : '不属于任何画像槽位'
        })()}</dd>
        <dt>合并关系</dt><dd>
          {(item as any)?.merged_into ? <>已合并到 #{(item as any).merged_into}</> : null}
          {(item as any)?.merged_from ? <>合并自 {JSON.parse((item as any).merged_from).map((x: number) => `#${x}`).join('、')}</> : null}
          {!(item as any)?.merged_into && !(item as any)?.merged_from ? '无合并记录' : null}
        </dd>
        <dt>锚点</dt><dd>{(item as any)?.anchor_file ? `文件 ${(item as any).anchor_file}` : (item as any)?.anchor_topic ? `主题 ${(item as any).anchor_topic}` : '未锚定'}</dd>
      </dl>
      <h4>操作</h4>
      <div className="dsh-memory__acts">
        {/* BUG #35: buttons reflect current tier/state instead of showing unconditionally */}
        {item && item.tier !== 'ltm' ? (
          <button type="button" onClick={() => setState({ confirm: { op: 'pin', id: s.selected ?? undefined } })}>固定为长期</button>
        ) : <span className="dsh-memory__note">已固定为长期</span>}
        {item && item.state === 'active' ? (
          <button type="button" onClick={() => setState({ confirm: { op: 'archive', id: s.selected ?? undefined } })}>归档</button>
        ) : null}
        {item && (item.state === 'archived' || item.state === 'tombstone') ? (
          <button type="button" onClick={() => setState({ confirm: { op: 'restore', id: s.selected ?? undefined } })}>恢复</button>
        ) : null}
        {item && item.state === 'active' ? (
          <button type="button" onClick={() => setState({ confirm: { op: 'forget', id: s.selected ?? undefined } })}>软删除</button>
        ) : null}
        {item && item.state === 'active' ? (
          <button type="button" onClick={() => setState({ confirm: { op: 'noise', id: s.selected ?? undefined } })}>这条是噪声</button>
        ) : null}
      </div>
    </> : <p>未找到该记忆。</p>}
  </aside>
}

/** T88 (原型 V4 renderList): 浏览表 + 命中测试表（同一结构双模式）。 */
function MemoryTable({ rows, mode, preview, selected }: { rows: MemoryItem[]; mode: Mode; preview: any | null; selected: number | null }) {
  const isT = mode === 'test' && !!preview
  return <table className="dsh-memory__table">
    <thead><tr>
      {isT ? <><th>得分</th><th>命中词</th></> : null}
      <th>内容</th><th>类型</th><th>层级</th><th>稳定性</th><th>状态</th>
      {!isT ? <th>操作</th> : null}
    </tr></thead>
    <tbody>{rows.map((it: any) => {
      const m = isT ? it.m : it
      const txt = isT ? hl(m.text, it.tk) : (m.text.length > 56 ? m.text.slice(0, 56) + '…' : m.text)
      return <tr key={m.id} className={selected === m.id ? 'dsh-memory__sel' : ''} onClick={() => void loadDetail(m.id)}>
        {isT ? <><td className="dsh-memory__sc"><b>{it.sc.toFixed(2)}</b><br />{it.inj ? <span className="dsh-memory__inj">会注入</span> : <span className="dsh-memory__out">topK外</span>}</td>
        <td className="dsh-memory__sc">{it.tk.join('·') || '—'}</td></> : null}
        <td className="dsh-memory__text" title={m.text}>{txt}
          {m.noise ? <span className="dsh-memory__nf">噪声</span> : null}
          {m.merged_into ? <span className="dsh-memory__mf">已合并到 #{m.merged_into}</span> : null}
          {m.merged_from ? <span className="dsh-memory__mf">合并产物</span> : null}</td>
        <td><span className="dsh-memory__kind" style={{ color: KIND_COLORS[m.kind] ?? '#8a94a6', borderColor: `${KIND_COLORS[m.kind] ?? '#8a94a6'}55` }} title={KIND_HELP[m.kind] ?? m.kind}>{KIND_CN[m.kind] ?? m.kind}</span></td>
        <td><span className={`dsh-memory__tir dsh-memory__tir-${m.tier}`} title={TIER_HELP[m.tier] ?? m.tier}>{TIER_CN[m.tier] ?? m.tier}</span></td>
        <td><span className="dsh-memory__sc">{(m.stability || 0).toFixed(1)}d<br />R {currentR(m)}%</span></td>
        <td><span className={`dsh-memory__sta dsh-memory__sta-${m.state}`}>{STATE_CN[m.state] ?? m.state}</span></td>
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
    {s.recentSnippets.length > 0 ? <div className="dsh-memory__recent">
      <span className="dsh-memory__note">最近记录的一句（来自记忆库；非会话原文）：</span>
      {s.recentSnippets.map((r: any) => <button key={r.id} type="button" className="dsh-memory__link"
        title={r.source_session ?? ''} onClick={() => setState({ previewQuery: r.text })}>
        {r.text.length > 24 ? r.text.slice(0, 24) + '…' : r.text}
      </button>)}
    </div> : null}
    <div className="dsh-memory__tbar-input">
      <textarea aria-label="测试查询" placeholder="输入一句用户可能说的话，例如「包管理器用的是什么？」"
        value={s.previewQuery} onChange={(e) => setState({ previewQuery: e.target.value })} rows={2} />
      <button type="button" onClick={() => void runPreview()}>预演召回</button>
    </div>
    {s.previewError ? <p className="dsh-memory__error" role="alert">{s.previewError}</p> : null}
    {s.previewLoading ? <p>正在预演…</p> : null}
    {p ? <>
      <p className="dsh-memory__note">只读预演：不写注入日志、不强化；实际首轮注入 topK={p.topK}。</p>
      <h4>命中（会进入首轮注入）</h4>
      {p.results.length === 0 ? <p className="dsh-memory__empty">没有达到阈值的记忆。</p> : null}
      {p.results.map((r: any) => <div key={r.id} className="dsh-memory__dgr">
        <span className="dsh-memory__badge">✓ 注入</span>
        <strong>#{r.id}</strong> {r.text.slice(0, 50)}
        <span className="dsh-memory__sc">sim {r.querySim} × R {r.retrievability} × 价值 {r.valueScore} = <b>{r.score}</b></span>
        {r.highlights?.length ? <span className="dsh-memory__tbar-h">命中词：{r.highlights.join('、')}</span> : null}
      </div>)}
      <h4>未进入 topK 的候选</h4>
      {p.candidates.length === 0 ? <p className="dsh-memory__empty">无其它候选。</p> : null}
      {p.candidates.map((r: any) => <div key={r.id} className="dsh-memory__dgr dsh-memory__dgr">
        <strong>#{r.id}</strong> {r.text.slice(0, 50)}
        <span className="dsh-memory__sc">sim {r.querySim} × R {r.retrievability} × 价值 {r.valueScore} = <b>{r.score}</b></span>
      </div>)}
    </> : null}
  </div>
}

function LibraryView() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  useEffect(() => {
    void loadList()
    void loadExtras()
  }, [])

  const f = s.filter
  const rows = s.items.filter((m) =>
    (!f.kind || m.kind === f.kind) && (!f.tier || m.tier === f.tier) &&
    (!f.state || m.state === f.state) && (!f.query || m.text.includes(f.query))
  )
  // T55/原型对齐: 整理筛选（仅噪声/已合并/隐藏噪声）
  const filteredRows = rows.filter((r) => {
    if (s.filterExtra === 'noise') return (r as any).noise
    if (s.filterExtra === 'merged') return !!(r as any).merged_into || !!(r as any).merged_from
    if (s.filterExtra === 'clean') return !(r as any).noise
    return true
  })
  const pageRows = filteredRows.slice((s.page - 1) * s.pageSize, s.page * s.pageSize)
  const pages = Math.max(1, Math.ceil(filteredRows.length / s.pageSize))
  return <div className="dsh-memory__library">
    {s.fromInsights ? <p style={{ margin: '0 0 6px' }}>
      <button type="button" className="dsh-memory__link" onClick={() => { setState({ view: 'insights', fromInsights: false }); void loadInsights() }}>←返回全局洞察</button>
    </p> : null}
    <div className="dsh-memory__toolbar">
      <div className="dsh-memory__ms" role="tablist">
        <button type="button" role="tab" aria-selected={s.mode === 'browse'} data-active={s.mode === 'browse'}
          onClick={() => setState({ mode: 'browse' })}>浏览</button>
        <button type="button" role="tab" aria-selected={s.mode === 'test'} data-active={s.mode === 'test'}
          onClick={() => { setState({ mode: 'test' }); void loadExtras() }}>命中测试</button>
      </div>
      {s.mode === 'browse' ? <>
        <select aria-label="类型筛选" value={f.kind} onChange={(e) => setState({ filter: { ...f, kind: e.target.value }, page: 1 })}>
          <option value="">全部类型</option>
          <option value="preference">偏好</option><option value="semantic">语义</option><option value="lesson">教训</option>
        </select>
        <select aria-label="状态筛选" value={f.state} onChange={(e) => setState({ filter: { ...f, state: e.target.value }, page: 1 })}>
          <option value="">全部状态</option><option value="active">有效</option><option value="archived">已归档</option><option value="tombstone">已删除</option>
        </select>
        <select aria-label="整理筛选" value={s.filterExtra} onChange={(e) => setState({ filterExtra: e.target.value })}>
          <option value="">全部记忆</option><option value="noise">仅噪声</option><option value="merged">已合并</option><option value="clean">隐藏噪声</option>
        </select>
        <input aria-label="搜索记忆" placeholder="搜索…" value={f.query} onChange={(e) => setState({ filter: { ...f, query: e.target.value }, page: 1 })} />
        <button type="button" onClick={() => void loadList()}>刷新</button>
      </> : null}
    </div>
    {s.error ? <p className="dsh-memory__error" role="alert">记忆服务暂不可用（{s.error}）</p> : null}
    {s.mode === 'test' ? <TestBar /> : <>
      {s.loading ? <p>正在读取记忆…</p> : null}
      {!s.loading && s.items.length === 0 && !s.error ? <p className="dsh-memory__empty">还没有记忆，去会话里试试 memory_add。</p> : null}
      {!s.loading && s.items.length > 0 && pageRows.length === 0 ? <p className="dsh-memory__empty">当前筛选下没有匹配的记忆。</p> : null}
      {!s.loading ? <p className="dsh-memory__note">共 {filteredRows.length} 条 · 噪声 {s.items.filter((r: any) => r.state === 'active' && r.noise).length} 条 · 已合并 {s.items.filter((r: any) => r.merged_into).length} 条</p> : null}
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
    <DetailDrawer />
    <ConfirmDialog />
  </div>
}

function MetricCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return <div className="dsh-memory__metric" title={hint}>
    <span className="dsh-memory__metric-label">{label}</span>
    <strong className="dsh-memory__metric-value">{value}</strong>
  </div>
}


/** T32: 14-day hit trend as SVG line + area fill, responsive label density. */
function TrendChart({ trend }: { trend: Array<{ day: string; used: number; total: number }> }) {
  const wrapRef = React.useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = React.useState(720)
  const [hover, setHover] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (!wrapRef.current) return
    const el = wrapRef.current
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) setWidth(Math.max(280, Math.round(e.contentRect.width)))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const H = Math.min(220, Math.max(120, Math.round(window.innerHeight * 0.22)))
  const PAD = { l: 28, r: 10, t: 10, b: 24 }
  const W = width, innerW = W - PAD.l - PAD.r, innerH = H - PAD.t - PAD.b
  const max = Math.max(1, ...trend.map((t) => t.total))
  const n = trend.length
  const x = (i: number) => PAD.l + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW)
  const y = (v: number) => PAD.t + innerH - (v / max) * innerH
  const pts = trend.map((t, i) => `${x(i)},${y(t.total)}`).join(' ')
  const area = `${PAD.l},${PAD.t + innerH} ${pts} ${PAD.l + innerW},${PAD.t + innerH}`
  const usedPts = trend.map((t, i) => `${x(i)},${y(t.used)}`).join(' ')
  // label density: narrow → every 3rd, else every day
  const step = width < 420 ? 3 : width < 640 ? 2 : 1
  return (
    <div ref={wrapRef} style={{ width: '100%', maxWidth: 720, margin: '0 auto' }}>
      <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="命中趋势折线图">
        <polygon points={area} fill="currentColor" opacity="0.08" />
        <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" opacity="0.75" />
        <polyline points={usedPts} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" opacity="0.55" />
        {trend.map((t, i) => (
          <g key={t.day} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <circle cx={x(i)} cy={y(t.total)} r={hover === i ? 4 : 2.5} fill="currentColor" />
            <rect x={x(i) - innerW / (2 * Math.max(1, n - 1))} y={PAD.t} width={innerW / Math.max(1, n - 1)} height={innerH} fill="transparent" />
          </g>
        ))}
        {trend.map((t, i) => (i % step === 0
          ? <text key={`x${t.day}`} x={x(i)} y={H - 6} textAnchor="middle" fontSize="9" opacity="0.6">{t.day.slice(5)}</text>
          : null))}
        <text x={2} y={PAD.t + 8} fontSize="9" opacity="0.6">{max}</text>
        <text x={2} y={PAD.t + innerH} fontSize="9" opacity="0.6">0</text>
      </svg>
      {hover !== null && trend[hover] ? (
        <p className="dsh-memory__note" style={{ margin: '4px 0 0' }}>
          {trend[hover].day}：用于回答 {trend[hover].used} / 总召回 {trend[hover].total}
          {trend[hover].total > 0 ? `（${Math.round((trend[hover].used / trend[hover].total) * 100)}%）` : ''}
        </p>
      ) : <p className="dsh-memory__note" style={{ margin: '4px 0 0' }}>实线=总召回，虚线=用于回答；悬浮查看数值。</p>}
    </div>
  )
}

/** T33: semantic copy per diagnostic group (aligned with store.diagnostics()). */
const DIAG_GROUPS = [
  { key: 'neverHit', title: '从未被用', meaning: '记忆注入后从未被用于回答（强化次数 ≤1）', advice: '若内容已过时可归档；仍相关则保留，会在后续会话中有机会被引用。' },
  { key: 'longUnused', title: '久未复习', meaning: '超过 30 天没有被召回或复习', advice: '衰减引擎会自动降低其召回优先级；确定无用的可归档。' },
  { key: 'lowValue', title: '低价值', meaning: '价值评分低于 0.3（内容偏临时性）', advice: '通常是临时任务细节，过期即可归档清理。' },
] as const

/** T34: archive/pin a diagnostic row in place via mutateMemory. */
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
async function diagBatchArchive(key: string) {
  const dg = store.getSnapshot().diagnostics
  const items = (dg as any)?.[key] ?? []
  for (const it of items) {
    const r = await rpc('mutateMemory', { op: 'archive', id: it.id })
    if (!(r.ok && (r.value as any)?.ok)) break
  }
  await loadInsights()
}


/** T50/T64/T51/T52: 认知 Tab —— 严格按原型 V4 renderCog 结构实现。 */
function ProfileView() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const [openWeakSlot, setOpenWeakSlot] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  useEffect(() => { void loadProfile() }, [])
  const prof = s.profile
  const slots = prof?.user ?? []
  const strongCount = slots.filter((p: any) => p.confidence === 'strong').length
  const weakCount = slots.filter((p: any) => p.confidence === 'weak').length
  const totalEvidence = slots.reduce((n: number, p: any) => n + p.evidence.length, 0)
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
      <div className="dsh-memory__card-h">👤 用户画像 <span className="dsh-memory__tag">跨项目随身</span>
        <span className="dsh-memory__meta">基于 {totalEvidence} 条记忆 · {strongCount} 项高可信{weakCount ? ` · ${weakCount} 项待确定` : ''}</span>
        <button type="button" className="dsh-memory__link" style={{ marginLeft: 8 }} title="重新聚合画像"
          onClick={() => { void loadProfile(); toast('画像已重新计算') }}>刷新</button></div>
      <div className="dsh-memory__card-b">
        <div className="dsh-memory__desc"><div className="dsh-memory__lb">描述段 · 注入给模型</div>
          <div className="dsh-memory__tx">{prof?.paragraph ?? '—'}</div></div>
        <div className="dsh-memory__tagrow">
          {slots.length === 0 ? <span className="dsh-memory__note">暂无标签</span> : slots.map((p: any) =>
            <span key={p.slot_key} className={`dsh-memory__pill${p.confidence === 'weak' ? ' dsh-memory__pill-weak' : ''}`}>
              <span className="dsh-memory__pk">{p.name}</span><span className="dsh-memory__pv">{p.value}</span>
              {p.confidence === 'weak' ? <span className="dsh-memory__wt" onClick={() => setOpenWeakSlot(openWeakSlot === p.slot_key ? null : p.slot_key)}>待确定</span> : null}
            </span>)}
        </div>
        <div className="dsh-memory__slotlist">
          {slots.length === 0 ? <div className="dsh-memory__note">还没有足够证据形成画像</div> : slots.map((p: any) =>
            <div key={p.slot_key} className="dsh-memory__slotrow">
              <span className="dsh-memory__sk">{p.name}</span>
              <span className={`dsh-memory__sv${p.confidence === 'weak' ? ' dsh-memory__sv-weak' : ''}`}>{p.value}</span>
              <span className={`dsh-memory__cst ${p.confidence}`}>{p.confidence === 'strong' ? '高可信' : '待确定'}</span>
              <span className="dsh-memory__ev" onClick={() => setOpenWeakSlot(openWeakSlot === p.slot_key ? null : p.slot_key)}>证据 {p.evidence.length} 条</span>
              {editing === p.slot_key ? <>
                <input type="text" value={editValue} onChange={(e) => setEditValue(e.target.value)} placeholder="新值" />
                <button type="button" className="dsh-memory__link" onClick={() => void editSlot(p.slot_key, editValue)}>确认</button>
                <button type="button" className="dsh-memory__link" onClick={() => setEditing(null)}>取消</button>
              </> : <button type="button" className="dsh-memory__link" onClick={() => { setEditing(p.slot_key); setEditValue(p.value) }}>修改</button>}
              {openWeakSlot === p.slot_key ? <div className="dsh-memory__cfbar dsh-memory__cfbar-amber">
                证据：{p.evidence.map((e: number) => `#${e}`).join(' ')}
                {p.conflicts.length ? <> ⚠ 矛盾：{p.conflicts.join('、')}</> : null}
                <div className="dsh-memory__acts">
                  <button type="button" className="dsh-memory__link" onClick={() => void confirmSlot(p.slot_key, 'keep')}>这是对的</button>
                  {p.conflicts.map((c: string) => <button key={c} type="button" className="dsh-memory__link" onClick={() => void confirmSlot(p.slot_key, 'switch', c)}>改用 {c}</button>)}
                  <button type="button" className="dsh-memory__link" onClick={() => void confirmSlot(p.slot_key, 'ignore')}>都不对，忽略此画像</button>
                </div>
              </div> : null}
            </div>)}
        </div>
      </div>
    </div>
    <div className="dsh-memory__cogv">
      <div className="dsh-memory__card-h">项目画像
        <span className="dsh-memory__meta">{(prof?.projects ?? []).length ? `共 ${(prof?.projects ?? []).length} 个项目` : prof?.currentWorkspace ? '（当前工作区 · 0 条项目记忆）' : ''}</span></div>
      {(prof?.projects ?? []).length ? (prof?.projects ?? []).map((p: any) => <div key={p.scopeKey} className="dsh-memory__card">
        <div className="dsh-memory__card-h">项目画像 · {p.name}
          <span className="dsh-memory__meta">{p.scopeKey} · {p.memories} 条记忆{p.anchoredFiles ? ` · ${p.anchoredFiles} 条锚定` : ''}</span></div>
        <div className="dsh-memory__card-b">
          {p.slots?.map((sl: any, idx: number) => <p key={idx} className="dsh-memory__note">{Object.entries(sl).map(([k2, v2]) => `${k2}：${v2}`).join('；')}</p>)}
        </div>
      </div>) : <>
        {prof?.currentWorkspace ? <div className="dsh-memory__card">
          <div className="dsh-memory__card-h">项目画像 · {prof.currentWorkspace.name}
            <span className="dsh-memory__meta">{prof.currentWorkspace.path} · 0 条记忆</span></div>
          <div className="dsh-memory__card-b">
            <div className="dsh-memory__desc"><div className="dsh-memory__lb">描述段 · 注入给模型</div>
              <div className="dsh-memory__tx">（该项目还没有记忆。在此工作区的会话中产生的偏好、决策与经验，将自动归入本项目画像。）</div></div>
          </div>
        </div> : <p className="dsh-memory__empty">
          当前还没有项目级记忆。当你在项目目录下使用 DSH 时，系统会自动把记忆归到该项目。
        </p>}
        <p className="dsh-memory__note">项目 = DSH 工作区（Workspace），不是会话；支持多项目并列。</p>
      </>}
    </div>
    <p className="dsh-memory__note">画像由记忆自动聚合（6 个固定槽位）。「待确定」表示只有单条证据或有矛盾，点击可确认。</p>
  </div>
}

/** T58/T59/T60: 记忆整理区（全局洞察底部，SPEC §6.5）——自含配置加载/开关/报告。 */
function ConsolidationSection() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const [integOpen, setIntegOpen] = useState(false)
  useEffect(() => { void loadProfile() }, [])
  const cfg = s.consolidCfg
  async function setCfg(c: Record<string, unknown>) {
    const r = await rpc('setConsolidationConfig', c)
    if (r.ok) setState({ consolidCfg: r.value })
  }
  async function consolidateRun() {
    const r = await rpc('consolidate')
    if (r.ok) { setState({ actionError: null, consolidResult: r.value }); await loadProfile() }
    else setState({ actionError: r.error?.message ?? '整理失败' })
  }
  return <>
    <h4 style={{ cursor: 'pointer' }} onClick={() => setIntegOpen(!integOpen)}>
      记忆整理 <span className="dsh-memory__note">{integOpen ? '▾' : '▸'}（点击展开/折叠）</span>
    </h4>
    {integOpen && cfg ? <>
      <label className="dsh-memory__row"><input type="checkbox" checked={cfg.enabled}
        onChange={(e) => void setCfg({ enabled: e.target.checked })} /> 定时整理</label>
      {cfg.enabled ? <>
        <label className="dsh-memory__row">每天
          <select value={cfg.hour} onChange={(e) => void setCfg({ hour: Number(e.target.value) })}>
            {Array.from({ length: 48 }, (_, i) => <option key={i} value={i / 2}>{`${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`}</option>)}
          </select>
          <span className="dsh-memory__note">（30 分钟一档）</span>
        </label>
        <label className="dsh-memory__row">星期：
          {[1, 2, 3, 4, 5, 6, 0].map((w) => <span key={w} className="dsh-memory__weekday">
            <input type="checkbox" checked={cfg.weekdays.includes(w)}
              onChange={(e) => void setCfg({ weekdays: e.target.checked ? [...cfg.weekdays, w] : cfg.weekdays.filter((x: number) => x !== w) })} />
            {['日', '一', '二', '三', '四', '五', '六'][w]}</span>)}
        </label>
        <p className="dsh-memory__note">下次运行：下一个选定的星期 {cfg.hour}:00</p>
      </> : null}
      <h4>整理能力</h4>
      {[['verify', '原文校验', '用大模型对比记忆与原文，发现说错的'],
        ['merge', '语义合并', '用大模型判断同一事实并合并'],
        ['anchor', '锚定补全', '补全记忆与文件/符号/主题的关联'],
        ['noise', '噪声识别', '识别请求/指令残句（不参与注入）']].map(([key, label, desc]) => (
        <label key={key} className="dsh-memory__row">
          <input type="checkbox" checked={cfg.switches[key] ?? true}
            onChange={(e) => void setCfg({ switches: { ...cfg.switches, [key]: e.target.checked } })} />
          {label} <span className="dsh-memory__note">{desc}</span>
        </label>))}
      <button type="button" className="dsh-memory__link" onClick={() => void consolidateRun()}>立即整理</button>
      {s.actionError ? <p className="dsh-memory__error" role="alert">{s.actionError}</p> : null}
      {s.consolidResult ? <div className="dsh-memory__report">
        <strong>整理报告（批次 {s.consolidResult.batchId.replace('consolidate-', '')}）</strong>
        <p className="dsh-memory__note">共检查 {s.consolidResult.checked} 条 · 改动 {s.consolidResult.flagged.length + s.consolidResult.merged.length + s.consolidResult.archived.length} 条
          · 校验 {s.consolidResult.flagged.length} · 合并 {s.consolidResult.merged.length} 组 · 锚定补全 {s.consolidResult.anchored.length} · 淘汰 {s.consolidResult.archived.length}</p>
        {s.consolidResult.flagged.length ? <>
          <h4>① 原文校验（{s.consolidResult.flagged.length} 条）</h4>
          {s.consolidResult.flagged.map((f: any) => <p key={f.id} className="dsh-memory__note">#{f.id} {f.reason}</p>)}
        </> : null}
        {s.consolidResult.merged.length ? <>
          <h4>② 语义合并（{s.consolidResult.merged.length} 组）</h4>
          {s.consolidResult.merged.map((m: any) => <p key={m.keptId} className="dsh-memory__note">#{m.mergedIds.join(' + #')} → 保留 #{m.keptId}</p>)}
        </> : null}
        {s.consolidResult.anchored.length ? <>
          <h4>③ 锚定补全（{s.consolidResult.anchored.length} 条）</h4>
          {s.consolidResult.anchored.map((a: any) => <p key={a.id} className="dsh-memory__note">#{a.id} 锚定：{a.file ?? a.topic}</p>)}
        </> : null}
        {s.consolidResult.archived.length ? <>
          <h4>④ 淘汰（{s.consolidResult.archived.length} 条）</h4>
          <p className="dsh-memory__note">已归档（可从审计回滚恢复）：#{s.consolidResult.archived.join(' #')}</p>
        </> : null}
      </div> : null}
    </> : <p className="dsh-memory__empty">配置加载中…</p>}
  </>
}

function InsightsView() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const [batchConfirm, setBatchConfirm] = React.useState<string | null>(null)
  useEffect(() => { void loadInsights() }, [])
  const st = s.stats
  const dg = s.diagnostics
    // BUG #87 (原型 V4): 诊断三组 = 噪声记忆 / 从未被用 / 已合并（可追溯）。
  const items = s.items
  const diagGroups = [
    { key: 'noise', title: '噪声记忆（本不该记录）', items: items.filter((r: any) => r.noise),
      meaning: '请求/指令残句，被误抽取成偏好，不参与注入与画像。', advice: '建议：批量删除。根因是抽取规则把祈使句当陈述句。' },
    { key: 'never', title: '从未被用', items: items.filter((r: any) => r.state === 'active' && (r.reinforcement_count ?? 0) <= 1 && !r.noise),
      meaning: '写入后还没在回答中真正用到（强化 ≤1）。', advice: '建议：没价值归档；有价值的多用几次。' },
    { key: 'merged', title: '已合并（可追溯）', items: items.filter((r: any) => r.merged_into),
      meaning: '这些记忆已合并到其他记忆，保留痕迹可回滚。', advice: '无需操作，仅供追溯。' },
  ]
  return <div className="dsh-memory__insights">
    {s.error ? <p className="dsh-memory__error" role="alert">记忆服务暂不可用（{s.error}）</p> : null}
    {st && st.injected === 0 ? <p className="dsh-memory__empty dsh-memory__zero-hint">
      尚未发生首轮记忆注入，因此命中统计为空（数字为 0 是正确的）。命中率基于「注入 → 用于回答」闭环，将在带记忆的新会话首轮后产生。
    </p> : null}
    <div className="dsh-memory__metrics">
      <MetricCard label="有效记忆" value={String(s.items.filter((r) => r.state === 'active' && !r.noise).length)} hint={`共 ${s.items.length} 条`} />
      <MetricCard label="噪声待清" value={String(s.items.filter((r) => r.noise).length)} hint="不参与注入/画像/整理" />
      <MetricCard label="可注入" value={String(s.items.filter((r) => r.state === 'active' && !r.noise).length)} hint="干净记忆" />
      <MetricCard label="已合并" value={String(s.items.filter((r) => r.merged_into).length)} hint="可追溯" />
      <MetricCard label="已用次数" value={String(s.items.reduce((n: number, r) => n + (r.reinforcement_count ?? 0), 0))} hint="用于回答" />
    </div>
    <h4>命中趋势（近 14 天，用于回答 / 总召回）</h4>
    {s.trend.length === 0 ? <p className="dsh-memory__empty">暂无趋势数据。</p> : <TrendChart trend={s.trend} />}
    <h4>诊断清单</h4>
    {diagGroups.map((g) => <div key={g.key} className="dsh-memory__dg">
      <strong>{g.title}</strong>
      <p className="dsh-memory__note" style={{ margin: '2px 0 6px' }}>{g.meaning}。{g.advice}</p>
      {g.items.length === 0 ? <p className="dsh-memory__empty">无此类记忆</p> : (
        <table className="dsh-memory__diag-table">
          <thead><tr><th>ID</th><th>内容摘要</th><th>类型</th><th>更新时间</th><th>操作</th></tr></thead>
          <tbody>
            {g.items.slice(0, 30).map((d: any) => <tr key={d.id}>
              <td>{d.id}</td>
              <td>{d.text}</td>
              <td>{d.kind}</td>
              <td>{new Date(d.updatedAt).toLocaleDateString()}</td>
              <td>
                <button type="button" className="dsh-memory__link" onClick={() => openFromDiagnostics(d.id)}>查看详情→</button>{' '}
                {g.key !== 'merged' ? <>
                  <button type="button" className="dsh-memory__link" onClick={() => void diagAction('archive', d.id, g.key)}>归档</button>{' '}
                  <button type="button" className="dsh-memory__link" onClick={() => void diagAction('pin', d.id, g.key)}>固定</button>
                </> : null}
              </td>
            </tr>)}
          </tbody>
        </table>
      )}
      {g.items.length > 0 ? (
        batchConfirm === g.key
          ? <span> 确认批量归档 {g.items.length} 条？ <button type="button" className="dsh-memory__link" onClick={() => { setBatchConfirm(null); void diagBatchArchive(g.key as string) }}>确认</button> <button type="button" className="dsh-memory__link" onClick={() => setBatchConfirm(null)}>取消</button></span>
          : <button type="button" className="dsh-memory__link" onClick={() => setBatchConfirm(g.key)}>批量归档（确认）</button>
      ) : null}
    </div>)}
    {s.actionError ? <p className="dsh-memory__error" role="alert">{s.actionError}</p> : null}
    <p className="dsh-memory__note">诊断项支持就地归档/固定（操作后行消失）；「查看详情→」跳转记忆库抽屉，可从顶部返回本页。</p>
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
        className="dsh-memory__tab" onClick={() => { setState({ view: 'profile', error: null }); void loadProfile() }}>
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
    {s.toast ? <div className="dsh-memory__toast" role="status">
      {s.toast.text}
      {s.toast.undo ? <span className="dsh-memory__toast-u" onClick={() => { s.toast!.undo?.(); setState({ toast: null }) }}>撤销</span> : null}
    </div> : null}
    <footer className="dsh-memory__foot"><span>dsh-memory · 记忆面板</span><span className="dsh-memory__version">{s.version ?? '版本未知'}</span></footer>
  </div>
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
