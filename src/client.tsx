/**
 * dsh-memory browser half (T18 skeleton).
 * Registers a sidebar entry + main panel via Cordis slots, using the native
 * RPC channel (ctx.connection.rpc.call) — see Obsidian DSH-05/DSH-06.
 * React and react/jsx-runtime are provided by the host ModuleLoader.
 */
import React, { useEffect, useState } from 'react'

export const inject = ['connection']

const PANEL_ID = 'dsh-memory'
const LABEL = '记忆'

/** RPC helper: native /api channel, dsh-memory/<endpoint>. */
function rpc(endpoint: string, payload: Record<string, unknown> = {}): Promise<{ ok: boolean; value?: any; error?: { message: string } }> {
  // ctx is captured at apply() and installed here by setRpcCtx.
  const ctx = rpcCtx
  if (!ctx?.connection?.rpc?.call) return Promise.resolve({ ok: false, error: { message: 'connection unavailable' } })
  const controller = new AbortController()
  return ctx.connection.rpc.call('/api', `${PANEL_ID}/${endpoint}`, payload, controller.signal)
}

let rpcCtx: any = null

function MemoryIcon() {
  return (
    <svg className="dsh-memory__icon" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3a7 7 0 0 0-7 7c0 2.4 1.2 4.5 3 5.7V19h8v-3.3A7 7 0 0 0 12 3Z" stroke="currentColor" strokeWidth="1.6" />
      <path d="M9 22h6M9 16h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function MemoryPanel() {
  const [state, setState] = useState<{ loading: boolean; total: number | null; error: string | null }>({
    loading: true, total: null, error: null,
  })

  useEffect(() => {
    let alive = true
    rpc('getStats')
      .then((res) => {
        if (!alive) return
        if (res?.ok && res.value) setState({ loading: false, total: res.value.total ?? 0, error: null })
        else setState({ loading: false, total: null, error: res?.error?.message ?? 'unavailable' })
      })
      .catch(() => alive && setState({ loading: false, total: null, error: 'unavailable' }))
    return () => { alive = false }
  }, [])

  return (
    <div className="dsh-memory__panel">
      <header className="dsh-memory__head">
        <span className="dsh-memory__head-icon"><MemoryIcon /></span>
        <strong>记忆</strong>
        <span className="dsh-memory__subtitle">查看系统记住的内容</span>
      </header>
      <div className="dsh-memory__body" role="status" aria-live="polite">
        {state.loading ? '正在读取记忆…' :
          state.error ? `记忆服务暂不可用（${state.error}）` :
            state.total === 0 ? '还没有记忆，去会话里试试 memory_add。' :
              `已记录 ${state.total} 条记忆。完整列表与统计视图将在后续任务开放。`}
      </div>
      <footer className="dsh-memory__foot">dsh-memory · 只读面板</footer>
    </div>
  )
}

export function apply(ctx: any) {
  rpcCtx = ctx

  // Inject the inlined stylesheet once, remove on unload (DSH-05 §4).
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
      name: 'sidebar.panellist',
      id: PANEL_ID,
      label: LABEL,
      order: 25,
      inject: () => ({}),
    }, MemoryIcon))
    ui.slots.inject('main', () => ui.slots.register({
      name: 'main',
      id: PANEL_ID,
      key: PANEL_ID,
      order: 60,
      inject: () => ({}),
    }, MemoryPanel))
  }
  // slots may be injected lazily by the host (rc.1 compatibility branch).
  if (typeof ctx.inject === 'function') ctx.inject(['slots'], mount)
  else mount(ctx)
}
