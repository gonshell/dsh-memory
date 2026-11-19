/**
 * dsh-memory browser half (T19).
 * Sidebar entry + main panel with three tabs (list / source / stats), using the
 * native RPC channel (ctx.connection.rpc.call) — see Obsidian DSH-05/DSH-06.
 * React and react/jsx-runtime are provided by the host ModuleLoader (external).
 */
import React, { useSyncExternalStore, useEffect, useState } from 'react'

export const inject = ['connection']

const PANEL_ID = 'dsh-memory'
const LABEL = '记忆'

type RpcResult<T = any> = { ok: boolean; value?: T; error?: { message: string } }
interface MemoryItem {
  id: number; text: string; kind: string; tier: string; scope_type: string; scope_key: string
  source_session: string | null; source_event_seq: number | null; stability: number
  value_score: number; state: string; reinforcement_count: number; created_at: number
}

let rpcCtx: any = null
function rpc<T = any>(endpoint: string, payload: Record<string, unknown> = {}): Promise<RpcResult<T>> {
  const ctx = rpcCtx
  if (!ctx?.connection?.rpc?.call) return Promise.resolve({ ok: false, error: { message: 'connection unavailable' } })
  const controller = new AbortController()
  return ctx.connection.rpc.call('/api', `${PANEL_ID}/${endpoint}`, payload, controller.signal)
}

// ---- Minimal external store (useSyncExternalStore) ----
type Tab = 'list' | 'source' | 'stats'
interface StoreState {
  tab: Tab
  items: MemoryItem[]
  total: number
  page: number
  pageSize: number
  filter: { kind: string; tier: string; state: string; query: string }
  selected: number | null
  detail: any | null
  stats: any | null
  hitHistory: any[]
  loading: boolean
  error: string | null
}
const initialState: StoreState = {
  tab: 'list', items: [], total: 0, page: 1, pageSize: 50,
  filter: { kind: '', tier: '', state: '', query: '' },
  selected: null, detail: null, stats: null, hitHistory: [], loading: false, error: null,
}
let state: StoreState = initialState
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const setState = (patch: Partial<StoreState>) => { state = { ...state, ...patch }; emit() }
const store = {
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } },
  getSnapshot: () => state,
}

async function loadList() {
  setState({ loading: true, error: null })
  try {
    const res = await rpc<{ items: MemoryItem[]; total: number }>('listMemories', {
      kind: state.filter.kind || undefined, tier: state.filter.tier || undefined,
      state: state.filter.state || undefined, query: state.filter.query || undefined,
      page: state.page, pageSize: state.pageSize,
    })
    if (!res.ok || !res.value) { setState({ loading: false, error: res.error?.message ?? 'unavailable' }); return }
    setState({ loading: false, items: res.value.items ?? [], total: res.value.total ?? 0 })
  } catch { setState({ loading: false, error: 'unavailable' }) }
}

async function loadDetail(id: number) {
  setState({ selected: id, detail: null, loading: true, error: null })
  try {
    const res = await rpc('getMemory', { id })
    if (!res.ok || !res.value || !(res.value as any).found) { setState({ loading: false, error: 'not found' }); return }
    setState({ loading: false, detail: (res.value as any).detail })
  } catch { setState({ loading: false, error: 'unavailable' }) }
}

async function loadStats() {
  setState({ loading: true, error: null })
  try {
    const res = await rpc('getStats')
    if (!res.ok || !res.value) { setState({ loading: false, error: res.error?.message ?? 'unavailable' }); return }
    setState({ loading: false, stats: res.value })
  } catch { setState({ loading: false, error: 'unavailable' }) }
}

async function loadHitHistory(id: number) {
  try {
    const res = await rpc('getHitHistory', { id })
    if (res.ok && res.value) setState({ hitHistory: (res.value as any).items ?? [] })
  } catch { /* fail-open: keep previous history */ }
}

/** Retrievability R(t) = (1 + FACTOR * t / S)^(-DECAY), DECAY=0.5, FACTOR≈0.2346. */
function retrievability(tDays: number, stability: number): number {
  if (stability <= 0) return 0
  return Math.pow(1 + 0.2346 * (Math.max(0, tDays) / stability), -0.5)
}

function MemoryIcon() {
  return (
    <svg className="dsh-memory__icon" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3a7 7 0 0 0-7 7c0 2.4 1.2 4.5 3 5.7V19h8v-3.3A7 7 0 0 0 12 3Z" stroke="currentColor" strokeWidth="1.6" />
      <path d="M9 22h6M9 16h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

const KIND_COLORS: Record<string, string> = {
  preference: '#7c5cff', lesson: '#e8a33d', semantic: '#3c9d7a',
  episodic: '#5b8def', procedural: '#c05fc0', summary: '#8a94a6',
}
const TIER_LABEL: Record<string, string> = { stm: 'S', mtm: 'M', ltm: 'L' }

function ListView() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  useEffect(() => { void loadList() }, [s.filter.kind, s.filter.tier, s.filter.state, s.filter.query, s.page])
  const f = s.filter
  const pages = Math.max(1, Math.ceil(s.total / s.pageSize))
  return (
    <div className="dsh-memory__list">
      <div className="dsh-memory__filters">
        <select aria-label="类型筛选" value={f.kind} onChange={(e) => setState({ filter: { ...f, kind: e.target.value }, page: 1 })}>
          <option value="">全部类型</option>
          {['semantic', 'preference', 'lesson', 'episodic', 'procedural', 'summary'].map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <select aria-label="层级筛选" value={f.tier} onChange={(e) => setState({ filter: { ...f, tier: e.target.value }, page: 1 })}>
          <option value="">全部层级</option>
          <option value="stm">S 短期</option><option value="mtm">M 中期</option><option value="ltm">L 长期</option>
        </select>
        <select aria-label="状态筛选" value={f.state} onChange={(e) => setState({ filter: { ...f, state: e.target.value }, page: 1 })}>
          <option value="">全部状态</option>
          <option value="active">active</option><option value="archived">archived</option><option value="tombstone">tombstone</option>
        </select>
        <input aria-label="搜索记忆" placeholder="搜索内容…" value={f.query}
          onChange={(e) => setState({ filter: { ...f, query: e.target.value }, page: 1 })} />
        <button type="button" onClick={() => void loadList()}>刷新</button>
      </div>
      {s.error ? <p className="dsh-memory__error" role="alert">记忆服务暂不可用（{s.error}）</p> : null}
      {s.loading ? <p>正在读取记忆…</p> : null}
      {!s.loading && s.items.length === 0 && !s.error ? <p className="dsh-memory__empty">还没有记忆，去会话里试试 memory_add。</p> : null}
      <table className="dsh-memory__table">
        <thead><tr><th>内容</th><th>类型</th><th>层级</th><th>作用域</th><th>来源</th><th>稳定性</th><th>价值</th><th>状态</th></tr></thead>
        <tbody>
          {s.items.map((m) => (
            <tr key={m.id}>
              <td className="dsh-memory__text" title={m.text}>{m.text.length > 60 ? m.text.slice(0, 60) + '…' : m.text}</td>
              <td><span className="dsh-memory__kind" style={{ color: KIND_COLORS[m.kind] ?? '#8a94a6' }}>{m.kind}</span></td>
              <td><span className="dsh-memory__tier" data-tier={m.tier}>{TIER_LABEL[m.tier] ?? m.tier}</span></td>
              <td>{m.scope_type}{m.scope_key ? ':' + m.scope_key.slice(0, 18) : ''}</td>
              <td><button type="button" className="dsh-memory__link" onClick={() => { void loadDetail(m.id); setState({ tab: 'source' }) }}>
                {m.source_session ? m.source_session.slice(0, 10) + (m.source_event_seq != null ? '#' + m.source_event_seq : '') : '—'}
              </button></td>
              <td>{m.stability.toFixed(1)}d</td>
              <td>{m.value_score.toFixed(2)}</td>
              <td><span className="dsh-memory__state" data-state={m.state}>{m.state}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      {s.total > s.pageSize ? (
        <div className="dsh-memory__pager">
          <button type="button" disabled={s.page <= 1} onClick={() => setState({ page: s.page - 1 })}>上一页</button>
          <span>{s.page} / {pages}（共 {s.total} 条）</span>
          <button type="button" disabled={s.page >= pages} onClick={() => setState({ page: s.page + 1 })}>下一页</button>
        </div>
      ) : null}
    </div>
  )
}

function SourceView() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  if (s.selected == null) return <p className="dsh-memory__empty">从「条目列表」点击某条记忆的「来源」查看。</p>
  if (s.loading) return <p>正在读取来源…</p>
  if (s.error) return <p className="dsh-memory__error" role="alert">记忆服务暂不可用（{s.error}）</p>
  if (!s.detail) return <p>未找到该记忆。</p>
  const d = s.detail
  const item = s.items.find((m) => m.id === s.selected)
  return (
    <div className="dsh-memory__source">
      <h3>来源追溯 · #{s.selected}</h3>
      <dl>
        <dt>会话 ID</dt><dd><code>{item?.source_session ?? '—'}</code></dd>
        <dt>事件序号</dt><dd>{item?.source_event_seq ?? '—'}</dd>
        <dt>创建时间</dt><dd>{item ? new Date(item.created_at).toLocaleString() : '—'}</dd>
        <dt>有效期 (valid_from)</dt><dd>{d.valid_from ? new Date(d.valid_from).toLocaleString() : '—'}</dd>
        <dt>失效时间 (valid_to)</dt><dd>{d.valid_to ? new Date(d.valid_to).toLocaleString() : '仍有效'}</dd>
        <dt>命中会话</dt><dd>{d.hit_sessions || '—'}</dd>
      </dl>
      <h4>原文片段（已脱敏）</h4>
      <pre className="dsh-memory__snippet">{d.source_snippet ?? '—'}</pre>
    </div>
  )
}

function MetricCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return <div className="dsh-memory__metric" title={hint}>
    <span className="dsh-memory__metric-label">{label}</span>
    <strong className="dsh-memory__metric-value">{value}</strong>
  </div>
}

function DecayCurve({ item, history }: { item: MemoryItem; history: any[] }) {
  const S = item.stability || 1
  const width = 480, height = 160, pad = 24
  const maxT = Math.max(30, S * 3)
  const points: string[] = []
  for (let i = 0; i <= 60; i++) {
    const t = (i / 60) * maxT
    const r = retrievability(t, S)
    const x = pad + (t / maxT) * (width - pad * 2)
    const y = height - pad - r * (height - pad * 2)
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`)
  }
  const lastReview = item.created_at
  const marks = history.map((h) => {
    const t = Math.max(0, (h.at - lastReview) / 86_400_000)
    const x = pad + (Math.min(t, maxT) / maxT) * (width - pad * 2)
    const r = retrievability(t, S)
    const y = height - pad - r * (height - pad * 2)
    return <circle key={h.id} cx={x} cy={y} r="3" fill="#e8a33d" />
  })
  return (
    <svg className="dsh-memory__curve" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="R(t) 衰减曲线">
      <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="currentColor" opacity="0.3" />
      <line x1={pad} y1={pad} x2={pad} y2={height - pad} stroke="currentColor" opacity="0.3" />
      <polyline points={points.join(' ')} fill="none" stroke="#5b8def" strokeWidth="2" />
      {marks}
      <text x={pad} y={height - 6} fontSize="10" opacity="0.6">0d</text>
      <text x={width - pad - 28} y={height - 6} fontSize="10" opacity="0.6">{maxT.toFixed(0)}d</text>
      <text x={2} y={pad + 8} fontSize="10" opacity="0.6">R=1</text>
    </svg>
  )
}

function StatsView() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  useEffect(() => { void loadStats() }, [])
  const st = s.stats
  const selectedItem = s.items.find((m) => m.id === s.selected)
  const onSelect = (id: number) => { setState({ selected: id }); void loadHitHistory(id) }
  return (
    <div className="dsh-memory__stats">
      {s.error ? <p className="dsh-memory__error" role="alert">记忆服务暂不可用（{s.error}）</p> : null}
      <div className="dsh-memory__metrics">
        <MetricCard label="注入数" value={String(st?.injected ?? 0)} hint="首轮注入的记忆条数（injections 表）" />
        <MetricCard label="已用数" value={String(st?.used ?? 0)} hint="注入后被实际用于回答的条数" />
        <MetricCard label="命中率" value={`${Math.round((st?.hitRate ?? 0) * 100)}%`} hint="used / injected；目标 ≥60%" />
        <MetricCard label="精确率" value={`${Math.round((st?.precision ?? 0) * 100)}%`} hint="注入条目中 querySim≥0.15 的比例；目标 ≥90%" />
        <MetricCard label="陈旧污染率" value={`${Math.round((st?.stalenessRate ?? 0) * 100)}%`} hint="注入条目中 R<0.2 或已失效的比例；目标 ≤10%" />
      </div>
      <h4>选择一条记忆看命中明细</h4>
      <div className="dsh-memory__pick">
        {s.items.length === 0 ? <span>请先在「条目列表」加载记忆。</span> :
          s.items.slice(0, 20).map((m) => (
            <button key={m.id} type="button" className="dsh-memory__link"
              data-active={s.selected === m.id} onClick={() => onSelect(m.id)}>#{m.id}</button>
          ))}
      </div>
      {s.selected != null && selectedItem ? (
        <div className="dsh-memory__detail">
          <p>强化次数：{selectedItem.reinforcement_count} · 稳定性：{selectedItem.stability.toFixed(1)}d · 价值：{selectedItem.value_score.toFixed(2)}</p>
          {s.hitHistory.length === 0 ? <p className="dsh-memory__empty">暂无命中记录。</p> :
            <ul className="dsh-memory__timeline">
              {s.hitHistory.map((h) => <li key={h.id}>
                {new Date(h.at).toLocaleString()} · grade {h.grade ?? '—'} · {h.used_in_answer ? '用于回答' : '仅召回'}
              </li>)}
            </ul>}
          <DecayCurve item={selectedItem} history={s.hitHistory} />
          <p className="dsh-memory__hint">曲线为当前 S 的 R(t) 衰减；橙点为命中事件，命中后 S 增长形成台阶。</p>
        </div>
      ) : null}
    </div>
  )
}

function MemoryPanel() {
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  return (
    <div className="dsh-memory__panel">
      <header className="dsh-memory__head">
        <span className="dsh-memory__head-icon"><MemoryIcon /></span>
        <strong>记忆</strong>
        <span className="dsh-memory__subtitle">查看系统记住的内容</span>
      </header>
      <nav className="dsh-memory__tabs" role="tablist" aria-label="记忆视图">
        {([['list', '条目列表'], ['source', '来源追溯'], ['stats', '命中统计']] as [Tab, string][]).map(([tab, label]) => (
          <button key={tab} type="button" role="tab" aria-selected={s.tab === tab}
            className="dsh-memory__tab" data-active={s.tab === tab}
            onClick={() => setState({ tab, error: null })}>{label}</button>
        ))}
      </nav>
      <div className="dsh-memory__body" role="status" aria-live="polite">
        {s.tab === 'list' ? <ListView /> : s.tab === 'source' ? <SourceView /> : <StatsView />}
      </div>
      <footer className="dsh-memory__foot">dsh-memory · 只读面板</footer>
    </div>
  )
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
