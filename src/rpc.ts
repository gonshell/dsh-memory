/**
 * Read-only visualization RPC (T17).
 * Registers `ctx.remote.memory.*` via Typert Gateway using a hand-written
 * host spec (avoids the generator version mismatch between rc.1 runtime and
 * rc.3 source). All methods are read-only and fail-open.
 *
 * Wire methods: listMemories / getMemory / getHitHistory / getStats.
 */
import type { Context } from '@deepseek-ai/cordis'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import type { MemoryStore, MemoryRow } from './store.ts'
import { diag } from './diag.ts'
import { listHistorySessions, listSessionHeaders, userTextOf, sessionsRoot } from './history.ts'
import { extractCandidates } from './extract.ts'
import { noiseGate } from './noise.ts'
import { sanitizeText } from './capture.ts'
import { resolveMemoryScope } from './scope.ts'
import { collectStreamText, createLlmCaller, llmRuntimeState, resolveConsolidateEnabled, resolveExtractMode, type LlmCaller } from './llm-call.ts'
import { parseJsonObject } from './llm-guard.ts'
/** T72/#102：Cordis reflect.get 读取服务（豁免 inject 要求；strict 默认 true，仅返回 active 提供者）。 */
type LlmLike = {
  stream?: (options: unknown) => AsyncIterable<unknown>
  listProviders?: () => { id: string; name?: string }[]
}
function ctxGet(ctx: unknown, name: string): unknown {
  const get = (ctx as { get?: (n: string, strict?: boolean) => unknown }).get
  return typeof get === 'function' ? get.call(ctx, name) : undefined
}
export function getLlmService(ctx: unknown): LlmLike | undefined {
  return ctxGet(ctx, 'llm') as LlmLike | undefined
}
function getDefaultSelection(ctx: unknown): { provider?: string; model?: string } | null {
  try {
    const svc = ctxGet(ctx, 'agentDefaultModel') as { currentSelection?: () => { provider?: string; model?: string } } | undefined
    return svc?.currentSelection?.() ?? null
  } catch { return null }
}
/**
 * T72 真机诊断：启动时记录 llm 服务/已注册 provider/宿主默认模型/最终路由，写入 diag.log，
 * 用于回答「为什么描述段仍是模板」这类环境问题（无 UI，不增加面板元素）。
 */
export function probeLlm(ctx: unknown, llmOptions?: { enabled: boolean; provider?: string; model?: string; timeoutMs: number }) {
  const llm = getLlmService(ctx)
  let providers: string[] = []
  try { providers = llm?.listProviders?.().map((p) => p.id) ?? [] } catch { /* fail-open */ }
  const selection = getDefaultSelection(ctx)
  const route = llmOptions?.provider && llmOptions.model
    ? { provider: llmOptions.provider, model: llmOptions.model }
    : selection?.provider && selection.model ? { provider: String(selection.provider), model: String(selection.model) } : null
  const info = {
    llmProfile: llmOptions?.enabled ?? false,
    hasLlm: !!llm,
    providers,
    selection,
    route,
    providerRegistered: route ? providers.includes(route.provider) : null,
  }
  diag('llm/probe', info)
  return info
}

import { runConsolidation, applyConsolidationSelection, type SessionLookup, type ConsolidateSelection } from './consolidate.ts'
import { aggregateProfile, applySlotOverrides, renderItemsParagraph, renderProfileParagraph, renderProjectParagraph, type Profile, type ProfileSlot } from './profile.ts'
import { computeProjectProfile, isProjectRow, normalizeWorkspaceKey, profileMemorySnippets, PROFILE_PROJECT_SCOPES } from './profile-source.ts'
import {
  selectProfileItemInput, buildProfileItemsInput, profileItemsDigest, validateProfileItems,
  mergeProfileItems, computeConfidence, rankAndCapProfileItems, fallbackItemsFromSlots,
  profileItemsEmptyState, PROFILE_ITEMS_SYSTEM, PROFILE_ITEMS_PROJECT_SYSTEM, PROFILE_ITEMS_PROMPT_VERSION, sanitizeProfileItems, selectOtherCandidates, profileItemsTimeoutMs, defaultTopic, mergeManualOverrides, normalizeItemGroup, type ProfileItem,
} from './profile-items.ts'
import { adoptRuleProposal, generateRuleProposals, listRuleDenylist, rejectRuleProposal, revokeRuleDenylist, rollbackRuleAdopt } from './rule.ts'
import { generateProfileDesc, profileDigest, profileDescCacheValid, isTemplateLikeProfileText, validateProfileParagraph, PROFILE_DESC_PROMPT_VERSION, type ProfileLabel } from './profile-llm.ts'
import { readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** T72/T76：LLM 调用选项（volatile 配置每次读取）。 */
export interface LlmOptions { enabled: boolean; consolidate?: boolean; provider?: string; model?: string; timeoutMs: number }

const PLUGIN_VERSION_REMOTE: string = (() => {
  try { return (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version } catch { return 'unknown' }
})()
import { summarize, createMemoryRemoteInfo } from './typert-spec.ts'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'

/**
 * The read-only query + test/preview + write methods.
 * Extends TypertRemoteService (cordis Service): the Service constructor
 * registers the instance via reflect.provide itself, so `ctx.get` returns the
 * SAME object that `binding.service` holds — a plain-object provide gets
 * proxy-wrapped by cordis and gateway readBinding's
 * `value.service !== original` check fails on the wrapped receiver.
 * namespace must be 'dsh-memory' to match the client endpoint prefix.
 */
/** T90/#162：画像编辑入参校验（拒绝 [object Object]/undefined/空/非白名单）。 */
const PROFILE_EDIT_GROUPS = new Set(['lang', 'pkg_mgr', 'test_fw', 'formatter', 'style', 'avoid', 'other', 'db', 'convention', 'arch'])
/** #172：项目画像降级项（来自 projectDescSource.labels：技术栈/团队约定/已知陷阱）。 */
function projectFallbackItems(labels: { name: string; value: string; evidence: number; confidence: 'strong' | 'weak' }[], rows: { id: number; updated_at: number }[], labelEvidence: Record<string, number[]> = {}): ProfileItem[] {
  const latest = rows.reduce((n, r) => Math.max(n, r.updated_at), 0)
  return labels.map((l) => ({
    topic: l.name,
    value: l.value,
    // T102：项目 5 类映射（技术栈→arch / 团队约定→convention / 已知陷阱→pitfall）
    group: normalizeItemGroup(l.name === '技术栈' ? 'tech_stack' : l.name === '已知陷阱' ? 'known_pit' : l.name === '团队约定' ? 'convention' : 'other', 'project') as ProfileItem['group'],
    // #181-2：用项目聚合时记录的真实匹配行 id，不再按「证据数量」启发式取前 N 行
    evidence_ids: (labelEvidence[l.name] ?? []).slice(0, Math.max(1, l.evidence)).filter((id) => rows.some((r) => r.id === id)),
    confidence: l.confidence,
    updated_at: latest,
  }))
}

export function validateProfileEdit(slotKey: string, value: string): string | null {
  if (!slotKey) return '画像项不合法（缺少主题）'
  if (slotKey === '[object Object]' || slotKey === 'undefined' || slotKey.length > 20) return '画像项不合法（主题无效）'
  if (!PROFILE_EDIT_GROUPS.has(slotKey) && slotKey.length > 0) {
    // 允许 LLM 归纳出的任意 topic（≤12 字），但拒绝对象/undefined 字符串
  }
  if (!value) return '画像值不能为空'
  if (value === 'undefined' || value === '[object Object]' || value === 'null') return '画像值无效'
  if ([...value].length > 60) return '画像值过长（≤60 字）'
  return null
}

export class MemoryRemote extends TypertRemoteService {
  readonly store: MemoryStore
  private readonly service?: import('./service.ts').MemoryService
  private readonly sessions?: SessionLookup
  /** T72/T76（DSH-18 §2.4/§2.11.2）：LLM 选项按需读取（volatile 配置可在运行期变化）。 */
  private readonly llmOptions?: () => LlmOptions
  /**
   * T76 修复：进程内记住本次设置页写入的手动路由（undefined=未设置过）。
   * settings 写入后 volatile 配置的传播可能滞后或被宿主忽略，若立刻重读会「跳回 DSH 默认」。
   */
  private manualRoute?: { provider: string; model: string } | null

  constructor(ctx: Context, store: MemoryStore, service?: import('./service.ts').MemoryService, sessions?: SessionLookup, llmOptions?: () => LlmOptions) {
    super(ctx, 'memoryRemote', { namespace: 'dsh-memory' })
    this.store = store
    this.service = service
    this.sessions = sessions
    this.llmOptions = llmOptions
  }

  private currentLlm(): LlmOptions {
    const base = this.llmOptions?.() ?? { enabled: false, consolidate: false, timeoutMs: 5000 }
    const consolidate = resolveConsolidateEnabled(base.consolidate)
    if (this.manualRoute !== undefined) {
      return { ...base, consolidate, provider: this.manualRoute?.provider, model: this.manualRoute?.model }
    }
    // #213：若 patch/settings 未持久化成功，至少用 memory.db 的兜底路由；
    // 仅在当前配置没有手动路由时生效（不覆盖显式配置）。
    if (!(base.provider && base.model)) {
      const saved = this.savedManualRoute()
      if (saved) return { ...base, consolidate, provider: saved.provider, model: saved.model }
    }
    return { ...base, consolidate }
  }

  /** #213：手动路由的 DB 兜底（meta llm_manual_route）；patch 写入失败也不丢保存。 */
  private savedManualRoute(): { provider: string; model: string } | null {
    try {
      const m = this.store.getMeta('llm_manual_route') as { provider?: unknown; model?: unknown } | null
      if (m && typeof m.provider === 'string' && typeof m.model === 'string' && m.provider && m.model) {
        return { provider: m.provider, model: m.model }
      }
    } catch { /* fail-open */ }
    return null
  }

  private persistManualMeta(provider: string, model: string): boolean {
    try {
      if (provider && model) this.store.setMeta('llm_manual_route', { provider, model })
      else this.store.removeMeta('llm_manual_route')
      return true
    } catch { return false }
  }

  /** #213 补充：从 configEditor 读取 dsh-memory 当前生效 config（创建 profile patch 覆盖时需重述全量）。 */
  private effectiveDshMemoryConfig(editor: unknown): Record<string, unknown> {
    try {
      const ed = editor as { configuration?: () => { entry?: { options?: { id?: string; config?: unknown } }; inherited?: unknown; override?: unknown }[]; entries?: () => { options?: { id?: string; config?: unknown } }[] } | undefined
      const rows = ed?.configuration?.() ?? []
      const row = rows.find((r) => r?.entry?.options?.id === 'dsh-memory')
      const cfg = row?.entry?.options?.config
      if (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) return { ...(cfg as Record<string, unknown>) }
      if (row) {
        const merged = { ...(row.inherited && typeof row.inherited === 'object' ? row.inherited as Record<string, unknown> : {}), ...(row.override && typeof row.override === 'object' ? row.override as Record<string, unknown> : {}) }
        if (Object.keys(merged).length) return merged
      }
      const entries = ed?.entries?.() ?? []
      const e = entries.find((x) => x?.options?.id === 'dsh-memory')
      if (e?.options?.config && typeof e.options.config === 'object' && !Array.isArray(e.options.config)) return { ...(e.options.config as Record<string, unknown>) }
    } catch { /* fail-open */ }
    return {}
  }

  private effectiveDshMemoryName(editor: unknown): string {
    try {
      const ed = editor as { configuration?: () => { entry?: { options?: { id?: string; name?: string } } }[] } | undefined
      const row = (ed?.configuration?.() ?? []).find((r) => r?.entry?.options?.id === 'dsh-memory')
      if (row?.entry?.options?.name) return row.entry.options.name
    } catch { /* ignore */ }
    return 'dsh-memory'
  }

  /** T76：AI 模型设置数据（优先级：手动指定 > DSH 全局默认 > 未配置）。 */
  async getLlmOptions() {
    const opts = this.currentLlm()
    const llm = getLlmService(this.ctx)
    const sel = getDefaultSelection(this.ctx)
    const defaultRoute = sel?.provider && sel.model ? { provider: String(sel.provider), model: String(sel.model) } : null
    const custom = opts.provider && opts.model ? { provider: opts.provider, model: opts.model } : null
    const current = custom ?? defaultRoute
    const source: 'manual' | 'default' | 'none' = custom ? 'manual' : defaultRoute ? 'default' : 'none'
    const providers: { id: string; models: string[] }[] = []
    try {
      const list = llm?.listProviders?.() ?? []
      for (const p of list) {
        let models: string[] = []
        try {
          const ms = await (llm as unknown as { listModels?: (id: string) => Promise<{ id?: string }[]> }).listModels?.(String(p.id))
          models = (ms ?? []).map((m) => String(m?.id ?? '')).filter(Boolean)
        } catch { /* fail-open：单个 provider 模型未知 */ }
        providers.push({ id: String(p.id), models })
      }
    } catch { /* fail-open */ }
    // 兜底（T76 真机）：某些 adapter 的 listModels 可能为空/失败——至少让当前默认/手动模型可选，
    // 否则前端「手动指定」拿不到任何 model，点击后无法保存（用户反馈：无法选中）。
    const ensureModel = (id: string, model: string | undefined) => {
      if (!model) return
      const hit = providers.find((p) => p.id === id)
      if (hit) { if (!hit.models.includes(model)) hit.models.push(model) }
      else providers.push({ id, models: [model] })
    }
    if (defaultRoute) ensureModel(defaultRoute.provider, defaultRoute.model)
    if (custom) ensureModel(custom.provider, custom.model)
    diag('llm/options', {
      hasLlm: !!llm,
      source,
      current,
      defaultRoute,
      custom,
      providers: providers.map((p) => ({ id: p.id, models: p.models.length })),
    })
    return { current, source, defaultRoute, providers, custom, consolidate: this.currentLlm().consolidate === true, extractMode: resolveExtractMode(this.service?.options.extractMode) }
  }

  /**
   * T76：保存/清除手动指定（null = 恢复 DSH 默认）。
   * 真机事实：本插件是 **patch 注入**的 profile entry，`settings.update` 会拒绝
   * （"Configuration for dsh-memory is overridden by a home patch or command-line overlay"）。
   * 因此优先走 `configEditor.edit(entry, change)` 写入 profile patch（cordis.patch.yml），
   * settings.update 仅作兜底。
   */
  async setLlmRoute(input: { provider?: string | null; model?: string | null } = {}) {
    const provider = typeof input.provider === 'string' && input.provider.trim() ? input.provider.trim() : ''
    const model = typeof input.model === 'string' && input.model.trim() ? input.model.trim() : ''
    const ctxAny = this.ctx as unknown as { get?: (n: string) => unknown }
    // bug#103：provider/model 必须通过白名单（YAML 安全标量），否则拒绝写入
    const safe = (await import('./patch-edit.ts')).isSafeRouteToken
    if ((provider && !safe(provider)) || (model && !safe(model)) || Boolean(provider) !== Boolean(model)) {
      diag('llm/route-invalid', { provider, model })
      return { ok: false, persisted: false, error: { message: 'provider/model 不合法或缺少模型' } }
    }
    // #213：选中 provider 必须真实存在且有模型；错误要具体，不能静默回退
    if (provider && model) {
      try {
        const llm = getLlmService(this.ctx) as unknown as {
          listProviders?: () => { id?: string }[]
          listModels?: (id: string) => Promise<{ id?: string }[]>
        } | undefined
        const list = typeof llm?.listProviders === 'function' ? (llm.listProviders() ?? []) : []
        if (list.length) {
          const hit = list.find((p) => String(p?.id ?? '') === provider)
          if (!hit) {
            diag('llm/route-invalid', { provider, model, reason: 'provider-not-found' })
            return { ok: false, persisted: false, error: { message: `所选 provider（${provider}）不存在，请重新选择` } }
          }
          if (typeof llm?.listModels === 'function') {
            let models: { id?: string }[] | null = null
            try { models = await llm.listModels(provider) } catch { models = null }
            if (models) {
              const ids = models.map((m) => String(m?.id ?? '')).filter(Boolean)
              // 当前 DSH 默认/已生效路由可能不在列表里（getLlmOptions 会 ensureModel 兜底展示）→ 允许保存；
              // 其它情况：provider 无任何模型或 model 不在列表 → 精确报错。
              const extras = new Set<string>()
              try {
                const def = getDefaultSelection(this.ctx)
                if (def && String(def.provider) === provider && def.model) extras.add(String(def.model))
                const cur = this.currentLlm()
                if (cur.provider === provider && cur.model) extras.add(String(cur.model))
              } catch { /* ignore */ }
              if (!ids.length && !extras.has(model)) {
                diag('llm/route-invalid', { provider, model, reason: 'provider-has-no-models' })
                return { ok: false, persisted: false, error: { message: `所选 provider（${provider}）未配置模型，请选择其他 provider` } }
              }
              if (ids.length && !ids.includes(model) && !extras.has(model)) {
                diag('llm/route-invalid', { provider, model, reason: 'model-not-found' })
                return { ok: false, persisted: false, error: { message: `provider（${provider}）未提供模型「${model}」，请重新选择` } }
              }
            }
          }
        }
      } catch { /* 校验服务不可用时 fail-open，交给持久化路径 */ }
    }
    // 保存前快照：总失败时恢复（UI/内存/meta 都保留原值，绝不静默半成功）
    const prevManual = this.manualRoute
    let prevMeta: unknown
    try { prevMeta = this.store.getMeta('llm_manual_route') } catch { prevMeta = undefined }
    const restore = () => {
      this.manualRoute = prevManual
      try {
        if (prevMeta == null) this.store.removeMeta('llm_manual_route')
        else this.store.setMeta('llm_manual_route', prevMeta)
      } catch { /* best-effort */ }
    }
    const editor = ctxAny.get?.('configEditor') as { documentPath?: string; configuration?: () => unknown[]; entries?: () => unknown[] } | undefined
    const path = editor?.documentPath
    let hadEntry = false
    let patchFailed = false
    if (path) {
      try {
        const fs = await import('node:fs/promises')
        hadEntry = /^\s*-\s*id:\s*dsh-memory\s*$/m.test(await fs.readFile(path, 'utf8'))
      } catch { hadEntry = false }
    }
    // 1) 已有 dsh-memory 条目：定向文本编辑（不触发 loader 重载/重连）
    if (path && hadEntry) {
      try {
        const fs = await import('node:fs/promises')
        const { updateLlmRouteInPatchText } = await import('./patch-edit.ts')
        const before = await fs.readFile(path, 'utf8')
        const after = updateLlmRouteInPatchText(before, provider, model)
        if (after !== before) {
          // bug#103：写前备份（可回滚），原子替换
          try { await fs.copyFile(path, `${path}.bak-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`) } catch { /* best-effort */ }
          const tmp = `${path}.tmp`
          await fs.writeFile(tmp, after, { mode: 0o600 })
          await fs.rename(tmp, path)
        }
        this.manualRoute = provider && model ? { provider, model } : null
        this.persistManualMeta(provider, model)
        diag('llm/settings-saved', { via: 'patch-file', path, llmProvider: provider || null, llmModel: model || null })
        probeLlm(this.ctx, this.currentLlm())
        return { ok: true, persisted: true }
      } catch (err) {
        patchFailed = true
        diag('llm/settings-error', { via: 'patch-file', message: err instanceof Error ? err.message : String(err) })
      }
    } else if (path) {
      // #213 补充：bundle 安装的 profile patch 里没有 dsh-memory entry → 不立即失败，走 settings/创建条目兜底
      diag('llm/patch-entry-missing', { path, fallback: 'settings-then-create-entry' })
    } else {
      diag('llm/settings-unsupported', { reason: 'no configEditor.documentPath' })
    }
    // 2) settings.update（非 bundle/非 patch 注入部署可用；bundle 安装会失败）
    try {
      const settings = ctxAny.get?.('settings') as { update?: (ns: string, p: object) => Promise<void> } | undefined
      if (typeof settings?.update === 'function') {
        await settings.update('dsh-memory', provider && model ? { llmProvider: provider, llmModel: model } : { llmProvider: '', llmModel: '' })
        this.manualRoute = provider && model ? { provider, model } : null
        this.persistManualMeta(provider, model)
        diag('llm/settings-saved', { via: 'settings', llmProvider: provider || null, llmModel: model || null })
        probeLlm(this.ctx, this.currentLlm())
        return { ok: true, persisted: true }
      }
      diag('llm/settings-unsupported', { reason: 'no settings service' })
    } catch (err) {
      diag('llm/settings-error', { via: 'settings', message: err instanceof Error ? err.message : String(err) })
    }
    // 3) bundle 安装 + settings 失败：在 profile patch 创建 dsh-memory 覆盖条目（重述完整生效 config）
    if (path && !hadEntry && provider && model) {
      const created = await this.createDshMemoryPatchEntry(editor, path, { llmProvider: provider, llmModel: model })
      if (created.ok) {
        this.manualRoute = provider && model ? { provider, model } : null
        this.persistManualMeta(provider, model)
        diag('llm/settings-saved', { via: 'patch-file-created', path, llmProvider: provider || null, llmModel: model || null })
        probeLlm(this.ctx, this.currentLlm())
        return { ok: true, persisted: true }
      }
      patchFailed = true
      diag('llm/settings-error', { via: 'patch-create', message: created.error ?? 'create failed' })
    }
    // #213 补充：profile patch 存在但写入/创建失败（如只读）→ 必须返回 UI 并保留原值，不得用 meta 静默成功
    if (path && patchFailed) {
      restore()
      diag('llm/settings-failed', { llmProvider: provider || null, llmModel: model || null, reason: 'patch-write-failed' })
      return { ok: false, persisted: false, error: { message: '保存失败：无法写入 cordis.patch.yml（请检查文件权限或磁盘）' } }
    }
    // 4) 最后兜底：写 memory.db meta，启动时 currentLlm 读取；清除且无 patch 条目时直接视为已清除
    const metaOk = this.persistManualMeta(provider, model)
    if (metaOk) {
      this.manualRoute = provider && model ? { provider, model } : null
      diag('llm/settings-memory-only', { llmProvider: provider || null, llmModel: model || null, clearedNoEntry: !provider && !hadEntry })
      probeLlm(this.ctx, this.currentLlm())
      // 仅 meta 生效：保持 bug#108 语义 persisted=false（未写 cordis.patch.yml），客户端如实提示
      return { ok: true, persisted: false }
    }
    restore()
    diag('llm/settings-failed', { llmProvider: provider || null, llmModel: model || null })
    return { ok: false, persisted: false, error: { message: '保存失败：无法写入 cordis.patch.yml / settings / memory.db（请检查配置写入权限）' } }
  }

  /** #213 补充：profile patch 无 dsh-memory 条目时创建覆盖条目（重述生效 config + extra 字段）；原子写入。 */
  private async createDshMemoryPatchEntry(
    editor: unknown, path: string, extra: Record<string, unknown>,
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const fs = await import('node:fs/promises')
      const { createDshMemoryEntryPatchText } = await import('./patch-edit.ts')
      const before = await fs.readFile(path, 'utf8')
      const effective = this.effectiveDshMemoryConfig(editor)
      const config = { ...effective, ...extra }
      const name = this.effectiveDshMemoryName(editor)
      const after = createDshMemoryEntryPatchText(before, name, config)
      try { await fs.copyFile(path, `${path}.bak-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`) } catch { /* best-effort */ }
      const tmp = `${path}.tmp`
      await fs.writeFile(tmp, after, { mode: 0o600 })
      await fs.rename(tmp, path)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  /** T103：最新 live 会话 id（用于「当前上下文」卡片未显式传 sessionId 时）。 */
  private latestSessionId(): string | null {
    try {
      const list = (this.sessions as unknown as { list?: () => { id?: string }[] })?.list?.() ?? []
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i]?.id) return String(list[i].id)
      }
    } catch { /* fail-open */ }
    return null
  }

  /** T103（DSH-18 §2.16）：读取当前会话的上下文（focus/progress/updatedAt）；无则空值。 */
  getSessionContext(input: { sessionId?: string } = {}) {
    const sid = String(input.sessionId ?? '').trim() || this.latestSessionId()
    if (!sid) return { sessionId: null, focus: '', progress: '', updatedAt: null }
    const row = this.store.getSessionContext(sid)
    return { sessionId: sid, focus: row?.focus ?? '', progress: row?.progress ?? '', updatedAt: row?.updatedAt ?? null }
  }

  /** T103/T104：手改当前上下文（保存立即生效；空值即清空该会话上下文）。 */
  setSessionContext(input: { sessionId?: string; focus?: string; progress?: string } = {}) {
    const sid = String(input.sessionId ?? '').trim() || this.latestSessionId()
    if (!sid) return { ok: false as const, error: { message: '当前没有可用会话，无法保存上下文' } }
    const cut = (v: unknown) => [...String(v ?? '').replace(/\s+/g, ' ').trim()].slice(0, 120).join('')
    const focus = cut(input.focus)
    const progress = cut(input.progress)
    const now = Date.now()
    this.store.setSessionContext(sid, focus, progress, now)
    diag('context/manual-saved', { sessionId: sid, chars: focus.length + progress.length })
    return { ok: true as const, sessionId: sid, focus, progress, updatedAt: now }
  }

  /** T72: 默认模型路由（插件配置优先，否则取宿主 agentDefaultModel 当前选择）。 */
  private resolveLlmRoute(): { provider: string; model: string } | null {
    const opts = this.currentLlm()
    if (opts.provider && opts.model) return { provider: opts.provider, model: opts.model }
    const sel = getDefaultSelection(this.ctx)
    if (sel?.provider && sel.model) return { provider: String(sel.provider), model: String(sel.model) }
    return null
  }

  /** v0.14.65 / bug #189：手改 override 应用（共享实现见 profile.ts applySlotOverrides）。 */
  private applySlotOverrides(slots: ProfileSlot[]): ProfileSlot[] {
    return applySlotOverrides(slots, this.store.profileOverrides())
  }

  /** #220：画像数据版本键（缓存命中时据此跳过全量扫描/正则聚合）。 */
  private profileRevKey(kind: 'items' | 'desc'): string {
    const rev = this.store.profileRevision().profile
    return `${rev}:${kind === 'items' ? PROFILE_ITEMS_PROMPT_VERSION : PROFILE_DESC_PROMPT_VERSION}`
  }

  /**
   * #221：描述段缓存版本键——用户描述输入=画像项（含 LLM items），因此必须把用户 items 缓存状态
   * （at/digest/rev）纳入；否则 LLM items 变化（profile_rev 不变）会返回旧描述。
   * 项目描述输入=labels/pits/memories，不依赖 items 缓存，沿用 profileRevKey('desc')。
   */
  private descRevKey(kind: 'user' | 'project', scopeKey = ''): string {
    const base = this.profileRevKey('desc')
    if (kind !== 'user') return base
    const i = this.store.getProfileItemsCache('user', '')
    return `${base}|${i?.at ?? 0}~${i?.digest ?? ''}~${i?.rev ?? ''}`
  }

  /** #220：一次数据版本内共享的画像快照（全量扫描/正则聚合只做一次；后续 RPC 命中复用）。 */
  private profileSnap?: {
    rev: string
    rows: MemoryRow[]
    ignoredIds: Set<number>
    ignoredSlots: string[]
    overrides: { group: string; topic: string; value: string; at: number }[]
    profile: Profile
    profileSlots: ProfileSlot[]
    byWs: Map<string, MemoryRow[]>
    projectDesc: Map<string, {
      name: string; path: string; labels: ProfileLabel[]; pits: string[]
      template: string; labelEvidence: Record<string, number[]>
      digest: string; memoryCount: number; memories: string[]
    }>
    projectInput: Map<string, { rows: MemoryRow[]; inputRows: MemoryRow[]; inputIds: Set<number>; digest: string }>
    userView?: {
      rows: MemoryRow[]
      slots: ProfileSlot[]
      labels: ProfileLabel[]
      inputRows: MemoryRow[]
      inputIds: Set<number>
      itemsDigest: string
      items: ProfileItem[]
      itemsSource: 'cache' | 'regex-fallback'
      memories: string[]
      template: string
      descDigest: string
      memoryCount: number
    }
    other?: { id: number; text: string; kind: string; value_score: number; updated_at: number }[]
  }

  private getSnap() {
    const rev = String(this.store.profileRevision().profile)
    if (this.profileSnap?.rev === rev) return this.profileSnap
    const rows = this.store.activeMemories()
    const ignoredIds = new Set(this.store.ignoredMemoryIds())
    const ignoredSlots = this.store.ignoredSlots()
    const overrides = this.store.profileOverrides()
    const profile = aggregateProfile(rows, (slotKey) => ignoredSlots.includes(slotKey) || ignoredSlots.includes(normalizeItemGroup(slotKey, 'user')))
    const profileSlots = applySlotOverrides(profile.user, overrides)
    const byWs = new Map<string, MemoryRow[]>()
    for (const r of rows) {
      if (!r.scope_key || !PROFILE_PROJECT_SCOPES.includes(String(r.scope_type ?? ''))) continue
      const key = normalizeWorkspaceKey(r.scope_key) ?? String(r.scope_key)
      const list = byWs.get(key) ?? []
      list.push(r); byWs.set(key, list)
    }
    this.profileSnap = {
      rev, rows, ignoredIds, ignoredSlots, overrides, profile, profileSlots, byWs,
      projectDesc: new Map(), projectInput: new Map(),
    }
    return this.profileSnap
  }

  /** #220：用户画像视图（rows 过滤 ignoredIds；一次版本内只计算一次 items/digest/template）。 */
  private userView() {
    const snap = this.getSnap()
    if (snap.userView) return snap.userView
    const rows = snap.rows.filter((m) => !snap.ignoredIds.has(m.id))
    const ignoredCb = (slotKey: string) => snap.ignoredSlots.includes(slotKey) || snap.ignoredSlots.includes(normalizeItemGroup(slotKey, 'user'))
    const sameRows = snap.ignoredIds.size === 0
    const aggregate = sameRows ? snap.profile : aggregateProfile(rows, ignoredCb)
    const slots = sameRows ? snap.profileSlots : applySlotOverrides(aggregate.user, snap.overrides)
    const labels: ProfileLabel[] = slots.map((p) => ({
      slot_key: p.slot_key, name: p.name, value: p.value, evidence: p.evidence.length, confidence: p.confidence,
    }))
    const covered = slots.map((p) => p.value).filter((v) => v && [...v].length >= 2)
    const inputRows = selectProfileItemInput(rows, undefined, covered)
    const inputIds = new Set(inputRows.map((r) => r.id))
    const itemsDigest = profileItemsDigest(inputRows, 'user', '')
    const cached = this.store.getProfileItemsCache('user', '')
    let base: ProfileItem[]
    let itemsSource: 'cache' | 'regex-fallback' = 'regex-fallback'
    if (cached && cached.digest === itemsDigest) {
      try { base = sanitizeProfileItems(JSON.parse(cached.items_json) as ProfileItem[], 'user'); itemsSource = 'cache' } catch { base = fallbackItemsFromSlots(rows, ignoredCb) }
    } else {
      base = fallbackItemsFromSlots(rows, ignoredCb)
    }
    const items = this.filterIgnoredItems(rankAndCapProfileItems(mergeManualOverrides(base, snap.overrides, 'user'), undefined, undefined, 'user'), 'user', '')
    const memories = profileMemorySnippets(rows)
    const manual = items.some((it) => it.source === 'manual')
    const hasIgnored = this.store.ignoredTopics('user', '').length > 0
    const template = (manual || hasIgnored) ? renderItemsParagraph(items, 256) : renderProfileParagraph(slots)
    const descDigest = profileDigest({ kind: 'user', labels, items, memories, memoryCount: rows.length })
    snap.userView = {
      rows, slots, labels, inputRows, inputIds, itemsDigest, items, itemsSource, memories, template, descDigest, memoryCount: rows.length,
    }
    return snap.userView
  }

  /** #210 重订：描述段输入源=画像项列表（LLM 原始项 + 手改），不再用 6 槽位。 */
  private userDescSource() {
    const v = this.userView()
    return {
      labels: v.labels, items: v.items, memories: v.memories, template: v.template,
      digest: v.descDigest, memoryCount: v.memoryCount,
    }
  }

  /** T72/T93: 项目画像描述段输入（共享 profile-source；技术栈/团队约定/已知陷阱 + 真实证据）。 */
  private projectDescSource(scopeKey: string) {
    // #194：同 scope_key 的 project/cwd/repo 归并为同一项目
    const key = normalizeWorkspaceKey(scopeKey) ?? scopeKey
    const snap = this.getSnap()
    const hit = snap.projectDesc.get(key)
    if (hit) return hit
    const rows = snap.rows.filter((m) => isProjectRow(m, key))
    const name = key.split('/').filter(Boolean).pop() ?? key
    const computed = computeProjectProfile(rows, snap.overrides)
    const memories = profileMemorySnippets(rows)
    const digest = profileDigest({ kind: 'project', scopeKey: key, labels: computed.labels, pits: computed.pits, memories })
    const out = { name, path: key, ...computed, digest, memoryCount: rows.length, memories }
    snap.projectDesc.set(key, out)
    return out
  }

  /** #220：项目画像项输入（快照复用；一次版本内每个 scopeKey 只排序/哈希一次）。 */
  private projectItemsInput(scopeKey: string) {
    const key = normalizeWorkspaceKey(scopeKey) ?? scopeKey
    const snap = this.getSnap()
    const hit = snap.projectInput.get(key)
    if (hit) return hit
    const rows = snap.rows.filter((m) => !snap.ignoredIds.has(m.id) && isProjectRow(m, key))
    const covered = this.projectDescSource(key).labels.map((l) => l.value).filter((v) => v && [...v].length >= 2)
    const inputRows = selectProfileItemInput(rows, undefined, covered)
    const digest = profileItemsDigest(inputRows, 'project', key)
    const out = { rows, inputRows, inputIds: new Set(inputRows.map((r) => r.id)), digest }
    snap.projectInput.set(key, out)
    return out
  }

  listMemories(input: { kind?: string; tier?: string; state?: string; query?: string; page?: number; pageSize?: number; includeNoise?: boolean } = {}) {
    const { items, total, page, pageSize } = this.store.listMemories(input)
    return { items: items.map(summarize), total, page, pageSize }
  }

  getMemory(input: { id: number }) {
    const row = this.store.get(Number(input.id))
    if (!row) return { found: false, memory: null }
    // Source snippet: the de-personalized stored text itself (already sanitized
    // at capture). We do not re-read raw session logs here (read-only, zero IO
    // beyond the memory DB, and no sensitive raw text exposure).
    return {
      found: true,
      memory: summarize(row),
      detail: {
        difficulty: row.difficulty ?? null, lapse_count: row.lapse_count,
        last_review_at: row.last_review_at, valid_from: row.valid_from,
        valid_to: row.valid_to, hit_sessions: row.hit_sessions,
        source_snippet: row.text.slice(0, 500),
      },
    }
  }

  getHitHistory(input: { id: number }) {
    return {
      items: this.store.reviewsOf(Number(input.id)).map((r) => ({
        id: r.id, memory_id: r.memory_id, at: r.at,
        grade: r.grade, used_in_answer: r.used_in_answer,
        score_snapshot: r.score_snapshot, sessionId: r.session_id,
      })),
    }
  }

  /** T97~T99（story#39 R5.2）：规则提议（LLM 参与受现有 LLM 开关控制，失败回退模板）。 */
  async getRuleProposals(input: { projectRoot?: string } = {}) {
    const llm = this.currentLlm()
    const rule = this.service?.options
    const route = llm.enabled ? this.resolveLlmRoute() : null
    return generateRuleProposals(this.store, {
      projectRoot: String(input.projectRoot ?? ''),
      minEvidence: rule?.ruleMinEvidence,
      minSessions: rule?.ruleMinSessions,
      cooldownDays: rule?.ruleCooldownDays,
      llm: llm.enabled && rule?.ruleLlm !== false ? { enabled: true, ctx: this.ctx, route } : undefined,
    })
  }

  adoptRuleProposal(input: { id: number }) { return adoptRuleProposal(this.store, Number(input.id)) }
  rollbackRuleAdopt(input: { batchId: string }) { return rollbackRuleAdopt(this.store, String(input.batchId ?? '')) }
  rejectRuleProposal(input: { id: number; deny?: boolean }) { return rejectRuleProposal(this.store, Number(input.id), !!input.deny) }
  getRuleDenylist() { return listRuleDenylist(this.store) }
  revokeRuleDenylist(input: { hash: string }) { return revokeRuleDenylist(this.store, String(input.hash ?? '')) }

  getStats() {
    return { ...this.store.stats(), ...this.store.injectionMetrics() }
  }

  /** T27: diagnostics for the Insights view (never-hit / long-unused / low-value ids). */
  /** T30: plugin version (read-only, no drift). */
  getVersion() { return { version: PLUGIN_VERSION_REMOTE } }

  /** T42~T45 (R6): run one offline consolidation batch (panel-triggered). */
  consolidate(input?: { apply?: boolean }) {
    // bug#104：**预演（apply=false）只跑规则层，不调用 LLM**（避免面板 50 次串行调用挂起）。
    // bug#106：整理 LLM 需显式开启 llmConsolidate（默认关），后台自动整理不会静默产生模型调用。
    const opts = this.currentLlm()
    const caller: LlmCaller | undefined = input?.apply && opts.enabled && opts.consolidate
      ? createLlmCaller(this.ctx, opts) ?? undefined
      : undefined
    return runConsolidation(this.store, this.sessions, Date.now(), !!input?.apply, caller)
  }

  /** 提示1 ②: 执行用户勾选的整理项（只写勾选项；返回 auditIds 供 10s 撤销）。 */
  applyConsolidate(input: ConsolidateSelection = {}) {
    return applyConsolidationSelection(this.store, input, Date.now())
  }

  /** T51 (SPEC §2.5) + T90/#162：三选一（keep/switch）——只更新画像，不写 memories。 */
  profileConfirmSlot(input: { slotKey: string; action: 'keep' | 'switch'; value?: string; kind?: string; scopeKey?: string }) {
    if (input.action !== 'switch') return { ok: true }
    const slotKey = String(input.slotKey ?? '').trim()
    const value = typeof input.value === 'string' ? input.value.trim() : ''
    const invalid = validateProfileEdit(slotKey, value)
    if (invalid) return { ok: false, error: { message: invalid } }
    // #210：topic 空时归一为 group 默认名，保证 override 能定位画像项
    const topic = String((input as { topic?: string }).topic ?? '').trim() || defaultTopic(slotKey)
    const kind = input.kind === 'project' ? 'project' : 'user'
    const scopeKey = kind === 'project' ? (normalizeWorkspaceKey(input.scopeKey) ?? '') : ''
    if (kind === 'project' && !scopeKey) return { ok: false, error: { message: '项目画像缺少 scopeKey' } }
    this.store.setMeta(kind === 'project' ? `profile_override:project|${scopeKey}|${slotKey}|${topic}` : `profile_override:${slotKey}|${topic}`, value)
    diag('profile/confirm-switch', { slotKey, topic, kind, scopeKey })
    return { ok: true }
  }

  /** T52 (SPEC §2.6) + T90/#162/#166：修改画像值——写 override（group|topic 维度），不产生 memories 行。 */
  profileEdit(
    inputOrKey: { slotKey?: string; value?: string; topic?: string; kind?: string; scopeKey?: string } | string,
    value?: string,
    topic?: string,
  ) {
    // v0.14.65 / bug #189：Typert 网关按 descriptor 的 input 对象调用（单参对象），
    // 而旧实现是位置参数 → 网关真实调用时 slotKey 收到整个对象 → 被校验为「主题无效」。
    // 兼容两种形状：对象（网关）/ 位置参数（内部与旧测试）。
    const raw = typeof inputOrKey === 'string'
      ? { slotKey: inputOrKey, value, topic }
      : (inputOrKey ?? {})
    const key = String(raw.slotKey ?? '').trim()
    const val = typeof raw.value === 'string' ? raw.value.trim() : ''
    const tp = (typeof raw.topic === 'string' ? raw.topic.trim() : '') || defaultTopic(key)
    const invalid = validateProfileEdit(key, val)
    if (invalid) {
      diag('profile/edit-invalid', { reason: invalid })
      return { ok: false, error: { message: invalid } }
    }
    // #219：项目画像手改（kind=project + scopeKey）写入项目 override；用户画像保持原键
    const kind = raw.kind === 'project' ? 'project' : 'user'
    const scopeKey = kind === 'project' ? (normalizeWorkspaceKey(raw.scopeKey) ?? '') : ''
    if (kind === 'project' && !scopeKey) return { ok: false, error: { message: '项目画像缺少 scopeKey' } }
    this.store.setMeta(kind === 'project' ? `profile_override:project|${scopeKey}|${key}|${tp}` : `profile_override:${key}|${tp}`, val)
    diag('profile/edit', { slotKey: key, topic: tp, kind, scopeKey })
    return { ok: true, slotKey: key, topic: tp, value: val }
  }

  /** T52 (SPEC §2.5): ignore one profile slot (UI × → 确认)。#189：兼容网关 input 对象。 */
  profileIgnoreSlot(inputOrKey: { slotKey?: string } | string) {
    const slotKey = String(typeof inputOrKey === 'string' ? inputOrKey : inputOrKey?.slotKey ?? '').trim()
    if (!slotKey) return { ignored: slotKey } // #196：空 key 不写、不失效
    this.store.ignoreSlot(slotKey)
    this.store.deleteProfileItemsCache('user', '') // #198
    return { ignored: slotKey }
  }

  /** T58 (SPEC §6.5.2): get/set consolidation schedule. */
  getConsolidationConfig() { return this.store.getConsolidationConfig() }
  setConsolidationConfig(cfg: { enabled?: boolean; hour?: number; weekdays?: number[]; switches?: Record<string, boolean> }) {
    this.store.setConsolidationConfig(cfg)
    return this.store.getConsolidationConfig()
  }

  /**
   * #215（DSH-18 §3.1.1）：工作区列表唯一来源 = DSH WorkspaceRegistry 实体。
   * 返回 null 表示当前环境无 workspaceRegistry（非 DSH Web/未注入），列表应为空而非用 scope_key 反推。
   */
  private dshWorkspaceList(): { path: string; name: string }[] | null {
    try {
      const reg = (this.ctx as unknown as { get?: (n: string) => unknown }).get?.('workspaceRegistry') as { list?: () => unknown[] } | undefined
      if (!reg || typeof reg.list !== 'function') return null
      let raw: unknown[]
      try { raw = reg.list() } catch { return [] }
      if (!Array.isArray(raw)) return []
      const seen = new Set<string>()
      const out: { path: string; name: string }[] = []
      for (const w of raw) {
        const ent = w as { path?: unknown; title?: unknown } | null
        if (!ent || typeof ent.path !== 'string' || !ent.path) continue
        const p = normalizeWorkspaceKey(ent.path)
        if (!p || seen.has(p)) continue
        seen.add(p)
        const title = typeof ent.title === 'string' && ent.title.trim() ? ent.title.trim() : undefined
        out.push({ path: p, name: title ?? p.split('/').filter(Boolean).pop() ?? p })
      }
      return out
    } catch { return null }
  }

  /** T48 (SPEC §2.2~2.5): aggregate user+project profile from active memories. */
  /** #220：getProfile 视图缓存键（数据版本 + 画像项/描述缓存状态 + 工作区/项目描述缓存状态）。 */
  private profileViewKey(wsList: { path: string; name: string }[] | null): string {
    const rev = this.store.profileRevision().profile
    const d = this.store.getProfileDesc('user')
    const i = this.store.getProfileItemsCache('user', '')
    const ws = (wsList ?? []).map((w) => {
      const pd = this.store.getProfileDesc('project', w.path)
      return `${w.path}~${w.name}~${pd?.at ?? 0}~${pd?.digest ?? ''}~${pd?.rev ?? ''}`
    }).join('|')
    return `${rev}|${this.profileRevKey('desc')}|${PROFILE_ITEMS_PROMPT_VERSION}|${d?.at ?? 0}~${d?.digest ?? ''}~${d?.rev ?? ''}|${i?.at ?? 0}~${i?.digest ?? ''}~${i?.rev ?? ''}|${ws}`
  }

  getProfile(): Profile & {
    paragraph: string; noiseSamples: { id: number; text: string; at: number }[]
    currentWorkspace: { path: string; name: string } | null
    /** #205：全部工作区（有记忆 + sessions 里出现过的无记忆工作区），供 UI 覆盖展示。 */
    workspaces: { path: string; name: string; memories: number; latestAt: number }[]
    other: { id: number; text: string; kind: string; value_score: number; updated_at: number }[]
    /** #210：手改 override 列表（按 group|topic 精确对应；无法对应项由 UI 单列）。 */
    overrides: { group: string; topic: string; value: string; at: number }[]
    /** #195：同步画像项视图（命中 LLM items 缓存 or 6 槽位降级；零 LLM） */
    items: ProfileItem[]; itemsSource: 'cache' | 'regex-fallback' | 'none'; itemsDigest: string
  } {
    // #215：工作区列表/投影只来自 DSH WorkspaceRegistry；scope_key 仅用于归属记忆
    const wsList = this.dshWorkspaceList()
    const workspaceKeys = wsList ? new Set(wsList.map((w) => w.path)) : null
    const wsNameByKey = new Map((wsList ?? []).map((w) => [w.path, w.name]))
    // BUG #69: expose noise samples (layer-3 feedback loop — tuning source).
    const noiseSamples = this.store.db
      .prepare('SELECT id, text, at FROM noise_samples ORDER BY at DESC LIMIT 20')
      .all() as { id: number; text: string; at: number }[]
    let sessionList: { header?: { cwd?: string }; id?: string }[] = []
    try {
      sessionList = (this.sessions as unknown as { list?: () => { header?: { cwd?: string }; id?: string }[] })?.list?.() ?? []
    } catch { /* fail-open */ }
    let latestCwd: string | undefined
    for (let i = sessionList.length - 1; i >= 0; i--) {
      const cwd = sessionList[i]?.header?.cwd
      if (cwd) { latestCwd = cwd; break }
    }
    let currentWorkspace: { path: string; name: string } | null = null
    if (wsList && latestCwd) {
      const p = normalizeWorkspaceKey(latestCwd)
      const hit = wsList.find((w) => w.path === p)
      if (hit) currentWorkspace = { path: hit.path, name: hit.name }
    }
    const buildWorkspaces = (memByKey: Map<string, { memories: number; latestAt: number }>) => wsList
      ? wsList.map((w) => {
          const m = memByKey.get(w.path)
          return { path: w.path, name: w.name, memories: m?.memories ?? 0, latestAt: m?.latestAt ?? 0 }
        })
      : []
    // #220：视图缓存命中 → 直接返回（不读 memories / 不聚合 / 不排序 / 不哈希 / 不校验输入）
    const viewKey = this.profileViewKey(wsList)
    const cachedView = this.store.getMeta('profile_view_cache') as {
      key?: string
      user?: ProfileSlot[]
      projects?: { scopeKey: string; name: string; slots: Record<string, string>[]; memories: number; anchoredFiles: number; desc: string; latestAt?: number }[]
      other?: { id: number; text: string; kind: string; value_score: number; updated_at: number }[]
      paragraph?: string
      items?: ProfileItem[]
      itemsSource?: 'cache' | 'regex-fallback' | 'none'
      itemsDigest?: string
      overrides?: { group: string; topic: string; value: string; at: number }[]
    } | null
    if (cachedView && cachedView.key === viewKey && Array.isArray(cachedView.user) && Array.isArray(cachedView.projects) && Array.isArray(cachedView.other) && Array.isArray(cachedView.items)) {
      const memByKey = new Map<string, { memories: number; latestAt: number }>()
      for (const p of cachedView.projects) memByKey.set(p.scopeKey, { memories: p.memories, latestAt: p.latestAt ?? 0 })
      const projects = cachedView.projects
        .filter((p) => !workspaceKeys || workspaceKeys.has(p.scopeKey))
        .sort((a, b) => (b.latestAt ?? 0) - (a.latestAt ?? 0))
        .map((p) => ({ scopeKey: p.scopeKey, name: wsNameByKey.get(p.scopeKey) ?? p.name, slots: p.slots, memories: p.memories, anchoredFiles: p.anchoredFiles, desc: p.desc }))
      return {
        user: cachedView.user,
        projects,
        paragraph: cachedView.paragraph ?? '',
        noiseSamples,
        currentWorkspace,
        workspaces: buildWorkspaces(memByKey),
        other: cachedView.other,
        overrides: cachedView.overrides ?? [],
        items: cachedView.items,
        itemsSource: cachedView.itemsSource ?? 'cache',
        itemsDigest: cachedView.itemsDigest ?? '',
      }
    }
    // 未命中：一次数据版本内复用快照（rows/aggregate/byWs/items/other），不再每次全量扫描+正则聚合
    const snap = this.getSnap()
    const { rows, profile, profileSlots: userSlots, byWs, overrides } = snap
    const descRevProject = this.profileRevKey('desc')
    const descRevUser = this.descRevKey('user')
    const projectEntries = [...byWs.entries()]
      .sort((a, b) => Math.max(...b[1].map((x) => x.updated_at)) - Math.max(...a[1].map((x) => x.updated_at)))
      .map(([scopeKey, list]) => {
        const name = wsNameByKey.get(scopeKey) ?? scopeKey.split('/').filter(Boolean).pop() ?? scopeKey
        const anchored = list.filter((r) => r.anchor_file).length
        const latestAt = list.reduce((n, r) => Math.max(n, r.updated_at), 0)
        // #77：项目槽位复用 projectDescSource（一次计算，快照缓存）；展示用中文槽位名。
        const descSource = this.projectDescSource(scopeKey)
        const slots: Record<string, string> = {}
        for (const l of descSource.labels) slots[l.name] = l.value
        // T72（DSH-18 §2.4）: 项目描述段——rev 命中直接复用缓存；否则 digest 校验 + 模板兜底。
        const descCache = this.store.getProfileDesc('project', scopeKey)
        let desc: string
        if (descCache && descCache.rev === descRevProject) {
          desc = descCache.text
        } else {
          const descInput = { kind: 'project' as const, scopeKey, labels: descSource.labels, pits: descSource.pits, memories: descSource.memories, memoryCount: descSource.memoryCount }
          const descChecked = descCache && descCache.digest === descSource.digest && profileDescCacheValid(descCache.text, descInput, descSource.template)
            ? validateProfileParagraph(descCache.text, descInput)
            : null
          desc = descChecked && descChecked.ok ? descChecked.text : descSource.template
          if (descChecked && descChecked.ok && descCache && descCache.rev !== descRevProject) {
            try { this.store.setProfileDesc('project', scopeKey, descCache.digest, descChecked.text, descCache.at, descRevProject) } catch { /* best-effort */ }
          }
        }
        return { scopeKey, name, slots: [slots], memories: list.length, anchoredFiles: anchored, desc, latestAt }
      })
    const projects = projectEntries
      .filter((p) => !workspaceKeys || workspaceKeys.has(p.scopeKey))
      .sort((a, b) => b.latestAt - a.latestAt)
      .map((p) => ({ scopeKey: p.scopeKey, name: p.name, slots: p.slots, memories: p.memories, anchoredFiles: p.anchoredFiles, desc: p.desc }))
    const memByKey = new Map(projectEntries.map((p) => [p.scopeKey, { memories: p.memories, latestAt: p.latestAt }]))
    // T72（DSH-18 §2.4）: 描述段——rev 命中直接复用缓存（不扫描/不聚合）；否则 digest 校验 + 模板兜底。
    const labels: ProfileLabel[] = userSlots.map((p) => ({
      slot_key: p.slot_key, name: p.name, value: p.value, evidence: p.evidence.length, confidence: p.confidence,
    }))
    const userCache = this.store.getProfileDesc('user')
    let paragraph: string
    if (userCache && userCache.rev === descRevUser) {
      paragraph = userCache.text
    } else {
      const descSrc = this.userDescSource()
      const userInput = { kind: 'user' as const, labels, items: descSrc.items, memories: descSrc.memories, memoryCount: rows.length }
      const userChecked = userCache && userCache.digest === descSrc.digest && profileDescCacheValid(userCache.text, userInput, descSrc.template)
        ? validateProfileParagraph(userCache.text, userInput)
        : null
      paragraph = userChecked && userChecked.ok ? userChecked.text : descSrc.template
      if (userChecked && userChecked.ok && userCache && userCache.rev !== descRevUser) {
        try { this.store.setProfileDesc('user', '', userCache.digest, userChecked.text, userCache.at, descRevUser) } catch { /* best-effort */ }
      }
    }
    // #142B/T95：其他重要认知（L2 候选池）——快照内计算一次并缓存
    let other = snap.other
    if (!other) {
      const covered = userSlots.flatMap((p) => [p.value]).filter((v) => v && [...v].length >= 2)
      // #196：按 memoryId 忽略 + 兼容旧 group='other', topic=候选文本精确匹配
      const ignoredMemIds = snap.ignoredIds
      const ignoredOtherTexts = new Set(this.store.ignoredTopics('user', '').filter((g) => g.group_key === 'other').map((g) => g.topic))
      const otherRows = rows.filter((m) => !ignoredMemIds.has(m.id) && !ignoredOtherTexts.has(m.text))
      other = selectOtherCandidates(otherRows, covered, 5)
        .map((m) => ({ id: m.id, text: m.text, kind: m.kind, value_score: m.value_score, updated_at: m.updated_at }))
      snap.other = other
    }
    const syncItems = this.buildSyncProfileItems()
    // 写视图缓存（#220）：下次同版本打开直接命中（含新进程/刷新）
    try {
      this.store.setMeta('profile_view_cache', {
        key: this.profileViewKey(wsList),
        user: userSlots, projects: projectEntries, other, paragraph,
        items: syncItems.items, itemsSource: syncItems.source, itemsDigest: syncItems.digest, overrides,
      })
    } catch { /* best-effort */ }
    return {
      ...profile, user: userSlots, projects, paragraph, noiseSamples, currentWorkspace,
      workspaces: buildWorkspaces(memByKey), other,
      overrides,
      items: syncItems.items, itemsSource: syncItems.source, itemsDigest: syncItems.digest,
    }
  }

  /**
   * T89（DSH-18 §2.14）：画像项 LLM 归纳。缓存命中 → 复用；否则 LLM（6s/400tok）；
   * 失败/关闭 → 6 槽位正则降级。返回 items + source + emptyState。
   */
  async getProfileItems(input: { kind?: string; scopeKey?: string; force?: boolean } = {}) {
    const kind: 'user' | 'project' = input.kind === 'project' ? 'project' : 'user'
    const scopeKey = kind === 'project' ? (normalizeWorkspaceKey(input.scopeKey) ?? '') : ''
    const force = !!input.force
    const cached = this.store.getProfileItemsCache(kind, scopeKey)
    const revKey = this.profileRevKey('items')
    const ignoredList = this.store.ignoredTopics(kind === 'project' ? 'project' : 'user', scopeKey)
    // #220 快速路径：数据版本 + prompt 版本未变 → 直接用缓存项（不读 memories/不聚合/不排序/不哈希）
    if (!force && cached && cached.rev === revKey) {
      try {
        let items = sanitizeProfileItems(JSON.parse(cached.items_json) as ProfileItem[], kind)
        items = rankAndCapProfileItems(this.mergeOverridesFor(kind, items, scopeKey), undefined, undefined, kind)
        items = this.filterIgnoredItems(items, kind, scopeKey)
        diag('profile-items/cache', { kind, scopeKey, count: items.length, fast: true })
        return {
          kind, scopeKey, items, source: 'cache' as const, digest: cached.digest,
          emptyState: items.length ? null : profileItemsEmptyState(this.store.countActive(), items),
          promptVersion: PROFILE_ITEMS_PROMPT_VERSION, ignored: ignoredList,
        }
      } catch { /* fall through：坏缓存重新计算 */ }
    }
    const snap = this.getSnap()
    // #194：项目画像行按 project+cwd+repo 同 scope_key 归并；#196：排除按 memoryId 忽略的候选
    // #220：rows/inputRows/digest 来自快照（userView / projectItemsInput 已按 kind 缓存）
    let rows: MemoryRow[]
    let inputRows: MemoryRow[]
    let inputIds: Set<number>
    let digest: string
    if (kind === 'user') {
      const uv = this.userView()
      rows = uv.rows; inputRows = uv.inputRows; inputIds = uv.inputIds; digest = uv.itemsDigest
    } else {
      const pi = this.projectItemsInput(scopeKey)
      rows = pi.rows; inputRows = pi.inputRows; inputIds = pi.inputIds; digest = pi.digest
    }
    // #204：force 时跳过缓存；旧项仅用于失败兜底（不写回）
    const oldItems = (() => {
      if (!cached) return null
      try {
        let it = sanitizeProfileItems(JSON.parse(cached.items_json) as ProfileItem[], kind)
        it = this.mergeOverridesFor(kind, it, scopeKey)
        return this.filterIgnoredItems(it, kind, scopeKey)
      } catch { return null }
    })()
    if (!force && cached && cached.digest === digest) {
      try {
        let items = JSON.parse(cached.items_json) as ProfileItem[]
        items = sanitizeProfileItems(items, kind) // #188-P3-2：旧缓存可能含泄漏标签，读时统一清洗；T102 分组归一化
        // #210：旧缓存 topic 为空时回填并写回，保证 profile_items_cache 不留空 topic
        const cleaned = JSON.stringify(items)
        if (cleaned !== cached.items_json || cached.rev !== revKey) {
          this.store.setProfileItemsCache(kind, scopeKey, digest, cleaned, cached.at, revKey)
          if (kind === 'user' && this.profileSnap) this.profileSnap.userView = undefined
        }
        items = rankAndCapProfileItems(this.mergeOverridesFor(kind, items, scopeKey), undefined, undefined, kind) // #210/#218：按 kind 分组去重 + 合并手改 + 上限保护
        items = this.filterIgnoredItems(items, kind, scopeKey) // #196：服务端也应用 ignored
        diag('profile-items/cache', { kind, scopeKey, count: items.length })
        return { kind, scopeKey, items, source: 'cache' as const, digest, emptyState: profileItemsEmptyState(rows.length, items), promptVersion: PROFILE_ITEMS_PROMPT_VERSION, ignored: ignoredList }
      } catch { /* fall through */ }
    }
    let items: ProfileItem[] | null = null
    let llmAnswered = false // #209：LLM 返回合法 JSON（即使 items 为空）也算成功，不是失败
    let source: 'llm' | 'regex-fallback' = 'regex-fallback'
    // #205：只要有输入记忆就必须归纳（0 条才跳过）；不再用 >=3 的宽松跳过
    if (inputRows.length > 0) {
      try {
        const llmOpts = this.currentLlm()
        const llm = llmOpts.enabled ? getLlmService(this.ctx) : undefined
        const route = llmOpts.enabled ? this.resolveLlmRoute() : null
        if (llm && typeof llm.stream === 'function' && route) {
          const raw = await collectStreamText((llm.stream as (o: unknown) => AsyncIterable<any>).call(llm, {
            provider: route.provider, model: route.model,
            // T102：项目画像用 5 类分类检查 prompt；用户画像 4 类
            system: kind === 'project' ? PROFILE_ITEMS_PROJECT_SYSTEM : PROFILE_ITEMS_SYSTEM,
            messages: [{ role: 'user', content: [{ type: 'text', text: buildProfileItemsInput(inputRows) }] }],
            temperature: 0.3, maxTokens: 400, purpose: 'memory-profile-items',
            signal: AbortSignal.timeout(profileItemsTimeoutMs(llmOpts.timeoutMs)),
          }))
          const parsed = parseJsonObject(raw)
          const rawItems = parsed && Array.isArray((parsed as { items?: unknown }).items)
            ? (parsed as { items: unknown[] }).items.length
            : -1
          const checked = parsed ? validateProfileItems(parsed, inputIds, kind) : null
          // #209：区分「原始空数组（合法成功）」与「原始非空但全部校验失败（输出非法）」
          if (checked && rawItems === 0) {
            llmAnswered = true
            items = []
            source = 'llm'
            diag('profile-items/llm', { kind, scopeKey, count: 0, empty: true })
          } else if (checked && checked.length > 0) {
            llmAnswered = true
            items = rankAndCapProfileItems(computeConfidence(mergeProfileItems(checked), inputRows), undefined, undefined, kind)
            source = 'llm'
            diag('profile-items/llm', { kind, scopeKey, count: items.length })
          } else {
            diag('profile-items/invalid', { kind, scopeKey, rawItems, checkedCount: checked?.length ?? 0 })
          }
        }
      } catch (err) {
        diag('profile-items/error', { kind, scopeKey, message: err instanceof Error ? err.message : String(err) })
      }
    }
    // #204：force 失败（LLM 未回答/异常/非法）→ 保留上次结果（不覆盖缓存）
    if (force && !llmAnswered && (!items || !items.length)) {
      if (oldItems && oldItems.length) {
        return { kind, scopeKey, items: oldItems, source: 'cache' as const, digest, emptyState: profileItemsEmptyState(rows.length, oldItems), promptVersion: PROFILE_ITEMS_PROMPT_VERSION, ignored: ignoredList }
      }
    }
    if (!items || !items.length) {
      // #209：LLM 合法返回空数组也是「已回答」，force 时不回退规则/不判失败（1 条记忆项目可能确实无稳定项）
      if (!(force && llmAnswered)) {
        // 降级：用户→6 槽位正则；项目→项目槽位（tech_stack/known_pit）（#172）
        const descSrc = kind === 'project' ? this.projectDescSource(scopeKey) : null
        const fb = kind === 'project'
          ? rankAndCapProfileItems(projectFallbackItems(descSrc!.labels, rows, descSrc!.labelEvidence), undefined, undefined, 'project')
          : rankAndCapProfileItems(fallbackItemsFromSlots(rows, (k) => this.store.ignoredSlots().includes(k)), undefined, undefined, 'user')
        // T102：归一化分组（项目 fallback 已是 5 类；用户 fallback 已是 4 类）
        for (const it of fb) it.group = normalizeItemGroup(it.group, kind)
        items = fb
        source = 'regex-fallback'
      } else {
        items = []
      }
    }
    // #198/#210：缓存**原始 LLM 项**（不含手改合并）；读取时再合并 override，保证手改永不被 LLM 覆盖
    const baseCache = (items ?? []).map((it) => ({ ...it, source: 'llm' as const }))
    const merged = rankAndCapProfileItems(this.mergeOverridesFor(kind, baseCache, scopeKey), undefined, undefined, kind)
    const visibleItems = this.filterIgnoredItems(merged, kind, scopeKey)
    // #204：force 失败不写缓存（上面已优先返回旧项）；force 成功/普通路径写回
    if (!force || source === 'llm') this.store.setProfileItemsCache(kind, scopeKey, digest, JSON.stringify(baseCache), Date.now(), revKey)
    // #220：LLM 写回 items 缓存后，失效同一版本内的用户画像视图（否则 getProfile/userDesc 仍用旧 fallback 项）
    if (kind === 'user' && this.profileSnap) this.profileSnap.userView = undefined
    return { kind, scopeKey, items: visibleItems, source, digest, emptyState: profileItemsEmptyState(rows.length, visibleItems), promptVersion: PROFILE_ITEMS_PROMPT_VERSION, ignored: ignoredList }
  }

  /** #204：手动刷新——强制重算 user + 全部有记忆项目（跳过缓存，写新 digest）；失败保留旧缓存。 */
  async recalcProfile() {
    const llmOpts = this.currentLlm()
    const route = llmOpts.enabled ? this.resolveLlmRoute() : null
    const rows = this.store.activeMemories().filter((m) => !m.noise && !m.valid_to)
    const targets: { kind: 'user' | 'project'; scopeKey: string }[] = []
    if (rows.length) targets.push({ kind: 'user', scopeKey: '' })
    const keys = new Set<string>()
    for (const m of rows) {
      if (m.scope_key && PROFILE_PROJECT_SCOPES.includes(String(m.scope_type ?? ''))) {
        const k = normalizeWorkspaceKey(m.scope_key)
        if (k) keys.add(k)
      }
    }
    for (const k of keys) targets.push({ kind: 'project', scopeKey: k })
    // #209：LLM 不可用时给出明确原因（而非笼统「重算失败」）
    const baseReason = !llmOpts.enabled
      ? 'LLM 未启用（设置页开启后重试）'
      : !route ? '未配置可用模型' : ''
    if (baseReason && targets.length) {
      diag('profile-items/recalc', { targets: targets.length, count: 0, failed: targets.length, message: baseReason })
      return { ok: false, count: 0, targets: targets.length, failed: targets.length, message: baseReason }
    }
    let count = 0
    let failed = 0
    for (const t of targets) {
      const r = await this.getProfileItems({ kind: t.kind, scopeKey: t.scopeKey, force: true })
      if (r.source === 'llm') count += r.items.length
      else failed++
    }
    const message = failed
      ? `${failed} 个目标未更新（LLM 异常/输出非法/超时）`
      : undefined
    diag('profile-items/recalc', { targets: targets.length, count, failed, message })
    return { ok: failed === 0, count, targets: targets.length, failed, message }
  }

  /** #196：服务端应用 ignored（topic=='' 整组；否则精确匹配 group+topic）。 */
  private filterIgnoredItems(items: ProfileItem[], kind: 'user' | 'project', scopeKey: string): ProfileItem[] {
    const scopeType = kind === 'project' ? 'project' : 'user'
    const key = kind === 'project' ? (normalizeWorkspaceKey(scopeKey) ?? '') : ''
    const ignored = this.store.ignoredTopics(scopeType, key)
    if (!ignored.length) return items
    return items.filter((it) => !ignored.some((g) => normalizeItemGroup(g.group_key, kind) === it.group && (g.topic === '' || g.topic === it.topic)))
  }

  /** #195：同步画像项视图（getProfile 用）——缓存 LLM 项 or 6 槽位降级；零 LLM。 */
  private buildSyncProfileItems(): { items: ProfileItem[]; source: 'cache' | 'regex-fallback' | 'none'; digest: string } {
    try {
      // #220：数据版本 + prompt 版本未变 → 直接读缓存项（不扫描/不聚合/不排序/不哈希）
      const revKey = this.profileRevKey('items')
      const cached = this.store.getProfileItemsCache('user', '')
      if (cached && cached.rev === revKey) {
        let items = sanitizeProfileItems(JSON.parse(cached.items_json) as ProfileItem[], 'user')
        items = this.filterIgnoredItems(rankAndCapProfileItems(this.mergeOverrides(items), undefined, undefined, 'user'), 'user', '')
        return { items, source: 'cache', digest: cached.digest }
      }
      // 否则复用 userView（同一版本内 items/digest 只算一次）
      const v = this.userView()
      return { items: v.items, source: v.itemsSource, digest: v.itemsDigest }
    } catch {
      return { items: [], source: 'none', digest: '' }
    }
  }

  /** T90：忽略/恢复画像项（按 group+topic；#196 支持 memoryId 忽略 L2 候选）。 */
  ignoreProfileItem(input: { kind?: string; scopeKey?: string; group?: string; topic?: string; memoryId?: number } = {}) {
    const scopeType = input.kind === 'project' ? 'project' : 'user'
    // #194/#198：project scopeKey 归一化，保证 ignore 与读取过滤同 key
    const scopeKey = scopeType === 'project' ? (normalizeWorkspaceKey(input.scopeKey) ?? '') : ''
    // #196：按 memory id 忽略 L2 候选（其他重要认知），优先于 group/topic
    if (input.memoryId != null) {
      this.store.ignoreMemory(Number(input.memoryId))
      // #198：忽略改变归纳输入/可见项 → 失效缓存（user + 所有 project）
      this.store.deleteProfileItemsCache('user', '')
      this.store.deleteAllProjectItemsCaches()
      return { ok: true }
    }
    const group = String(input.group ?? '').trim()
    const topic = String(input.topic ?? '').trim()
    if (!group || (!topic && group.length > 20)) return { ok: false, error: { message: '参数不合法' } }
    this.store.ignoreTopic(group, topic, scopeType, scopeKey)
    this.store.deleteProfileItemsCache(scopeType, scopeKey) // #198
    if (scopeType === 'project') this.store.deleteAllProjectItemsCaches()
    return { ok: true }
  }

  /** #166/#180：应用画像手改 override（group|topic 维度）。 */
  /** #210：手改项合并进画像列表（替换或新建 manual 项），无独立分区；仅用户画像。 */
  private mergeOverrides(items: ProfileItem[]): ProfileItem[] {
    return mergeManualOverrides(items, this.store.profileOverrides(), 'user')
  }

  /** #219：项目画像手改也参与合并（按 scopeKey 隔离）；用户走全局 override。 */
  private mergeOverridesFor(kind: 'user' | 'project', items: ProfileItem[], scopeKey = ''): ProfileItem[] {
    return kind === 'user' ? this.mergeOverrides(items) : mergeManualOverrides(items, this.store.projectOverrides(scopeKey), 'project')
  }

  /** #210：恢复/删除手改 override（清除 meta，回到 LLM 归纳原值）。 */
  deleteProfileOverride(input: { group?: string; topic?: string } = {}) {
    const group = String(input.group ?? '').trim()
    if (!group) return { ok: false, error: { message: '参数不合法' } }
    const topic = String(input.topic ?? '').trim()
    this.store.removeMeta(`profile_override:${group}|${topic}`)
    // 旧空 topic 键与默认 topic 键一并清除，避免恢复后又被旧键命中
    if (!topic || topic === defaultTopic(group)) {
      this.store.removeMeta(`profile_override:${group}|`)
      this.store.removeMeta(`profile_override:${group}|${defaultTopic(group)}`)
    }
    this.store.deleteProfileItemsCache('user', '')
    return { ok: true }
  }

  /** T90：已忽略画像项列表（供「已忽略 N 项 恢复」）。 */
  getIgnoredProfileItems(input: { kind?: string; scopeKey?: string } = {}) {
    const scopeType = input.kind === 'project' ? 'project' : 'user'
    const scopeKey = scopeType === 'project' ? (normalizeWorkspaceKey(input.scopeKey) ?? '') : ''
    // #196：一并返回按 memory id 忽略的候选（供「已忽略 N 项」恢复）；L2 候选忽略仅 user 维度
    const memories = scopeType === 'user'
      ? this.store.ignoredMemoryIds().map((id) => ({ id, text: this.store.get(id)?.text ?? '' }))
      : []
    return { items: this.store.ignoredTopics(scopeType, scopeKey), memories }
  }

  restoreProfileItem(input: { kind?: string; scopeKey?: string; group?: string; topic?: string; memoryId?: number } = {}) {
    const scopeType = input.kind === 'project' ? 'project' : 'user'
    const scopeKey = scopeType === 'project' ? (normalizeWorkspaceKey(input.scopeKey) ?? '') : ''
    // #196：恢复按 memory id 忽略的 L2 候选
    if (input.memoryId != null) {
      this.store.restoreMemory(Number(input.memoryId))
      this.store.deleteProfileItemsCache('user', '')
      this.store.deleteAllProjectItemsCaches()
      return { ok: true }
    }
    this.store.restoreTopic(String(input.group ?? ''), String(input.topic ?? ''), scopeType, scopeKey)
    // #198：restore 后必须让下一次读取重算（旧缓存可能来自被 ignore 过滤后的版本）
    this.store.deleteProfileItemsCache(scopeType, scopeKey)
    if (scopeType === 'project') this.store.deleteAllProjectItemsCaches()
    return { ok: true }
  }

  /**
   * T72（DSH-18 §2.4）：惰性生成描述段（打开「认知」Tab 时调用）。
   * 缓存命中 → 直接复用；否则 LLM（5s 超时）+ 输出校验；任何失败静默退回模板，绝不报错。
   */
  async generateProfileParagraph(input: { kind?: string; scopeKey?: string; force?: boolean } = {}) {
    const kind: 'user' | 'project' = input.kind === 'project' ? 'project' : 'user'
    const scopeKey = kind === 'project' ? String(input.scopeKey ?? '') : ''
    const force = !!input.force
    const cached = this.store.getProfileDesc(kind, scopeKey)
    const revKey = this.descRevKey(kind, scopeKey)
    // #220/#221 快速路径：数据版本 + prompt 版本 +（用户）items 缓存状态未变 → 直接返回缓存描述（不扫描/不聚合/不哈希/不校验输入）
    if (!force && cached && cached.rev === revKey) {
      diag('profile-llm/cache', { kind, scopeKey, at: cached.at, fast: true })
      return { paragraph: cached.text, source: 'cache' as const }
    }
    let labels: ProfileLabel[]
    let template: string
    let digest: string
    let pits: string[] = []
    let memories: string[] = []
    let memoryCount = 0
    let items: ProfileItem[] = []
    let project: { name: string; path: string } | undefined
    if (kind === 'user') {
      const src = this.userDescSource()
      labels = src.labels; template = src.template; digest = src.digest
      memories = src.memories; memoryCount = src.memoryCount; items = src.items
    } else {
      const src = this.projectDescSource(scopeKey)
      labels = src.labels; template = src.template; digest = src.digest; pits = src.pits
      memories = src.memories; memoryCount = src.memoryCount
      project = { name: src.name, path: src.path }
    }
    if (!force && cached && cached.digest === digest) {
      // bug#113：缓存命中也要按「当前标签」重新校验（weak 槽位必须带「待确认」）——
      // 不合格则视为 miss，重新生成/退回模板，避免旧缓存绕过校验。
      const input = kind === 'user' ? { kind, labels, items, memories, memoryCount } : { kind, scopeKey, labels, pits, memories, memoryCount }
      if (profileDescCacheValid(cached.text, input, template)) {
        // #188-P3-1：返回清洗/归一化后的文本（profileDescCacheValid 只给 boolean）
        const checked = validateProfileParagraph(cached.text, input)
        if (checked.ok) {
          if (cached.rev !== revKey) {
            try { this.store.setProfileDesc(kind, scopeKey, cached.digest, checked.text, cached.at, revKey) } catch { /* best-effort */ }
          }
          diag('profile-llm/cache', { kind, scopeKey, at: cached.at })
          return { paragraph: checked.text, source: 'cache' as const }
        }
      }
      diag('profile-llm/cache-invalid', { kind, scopeKey, at: cached.at })
    }
    let route: { provider: string; model: string } | null = null
    try {
      const llmOpts = this.currentLlm()
      if (!llmOpts.enabled) throw new Error('profile llm disabled')
      // #102（A1）：Cordis 代理禁止直接读未 inject 的服务；reflect.get 豁免 inject 要求。
      // 按 v0.14.11 审查 A1 建议：strict 默认 true（仅 active 提供者），语义更严谨。
      const llm = getLlmService(this.ctx)
      if (typeof llm?.stream !== 'function') throw new Error('llm service unavailable')
      route = this.resolveLlmRoute()
      const providers = (() => { try { return llm.listProviders?.().map((p) => p.id) ?? [] } catch { return [] } })()
      diag('profile-llm/start', { kind, scopeKey, route, providers, providerRegistered: route ? providers.includes(route.provider) : null })
      if (!route) throw new Error('no model route')
      const desc = await generateProfileDesc({
        input: kind === 'user' ? { kind, labels, items, memories, memoryCount } : { kind, scopeKey, labels, pits, memories, memoryCount },
        project,
        route,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- host stream bound to its runtime
        streamFn: (options) => (llm.stream as (o: unknown) => AsyncIterable<any>).call(llm, options),
        timeoutMs: llmOpts.timeoutMs,
      })
      // #142：拒绝复述模板/标签名的高相似输出（不写缓存）
      if (isTemplateLikeProfileText(desc, template)) throw new Error('profile paragraph restates template/labels')
      this.store.setProfileDesc(kind, scopeKey, digest, desc, Date.now(), revKey)
      diag('profile-llm/ok', { kind, scopeKey, route, chars: [...desc].length })
      return { paragraph: desc, source: 'llm' as const }
    } catch (err) {
      // 降级兜底：LLM 不可用/超时/输出不合格 → 模板，不向用户报错（原因只进 diag）
      diag('profile-llm/error', { kind, scopeKey, route, message: err instanceof Error ? err.message : String(err) })
      return { paragraph: template, source: 'template' as const }
    }
  }

  /** 审查观察：getImportStatus 的 header 短缓存（running 期间复用，避免 600ms 轮询重复 open）。 */
  private statusCache?: { headers: { id: string; cwd: string | null }[]; source: 'platform' | 'zstd' | 'none'; at: number }

  /**
   * T88（DSH-18 §2.13）：一次性清理旧版低价值/碎片记忆（软归档 + 审计，可回滚）。
   * dryRun 只统计不写库；默认 maxValue=0.3、before=now、limit=500。
   */
  cleanupLegacyMemories(input: { maxValue?: number; before?: number; limit?: number; dryRun?: boolean } = {}) {
    const maxValue = Number.isFinite(input.maxValue) ? Number(input.maxValue) : 0.3
    const before = Number.isFinite(input.before) ? Number(input.before) : Date.now()
    const limit = Math.min(Math.max(1, Number(input.limit) || 500), 5000)
    const rows = this.store.activeMemories()
      .filter((m) => !m.noise && m.kind !== 'preference' && m.tier !== 'ltm' && m.value_score <= maxValue && m.created_at <= before)
      .slice(0, limit)
    if (input.dryRun === true) return { candidates: rows.length, archived: 0, dryRun: true, ids: [] as number[] }
    const ids: number[] = []
    for (const row of rows) {
      const beforeRow = { ...row }
      if (!this.store.archive(row.id)) continue
      this.store.logAudit(row.id, 'cleanup-archive', 'manual', beforeRow, this.store.get(row.id), Date.now())
      ids.push(row.id)
    }
    diag('extract/cleanup', { candidates: rows.length, archived: ids.length, maxValue })
    return { candidates: rows.length, archived: ids.length, dryRun: false, ids }
  }

  /* ---------------- R7 (DSH-19) 历史回填 ---------------- */

  private importDeps() {
    return { sessions: undefined, root: sessionsRoot() }
  }

  private async scanHistory() {
    const { sessions, source } = await listHistorySessions(this.ctx, { root: sessionsRoot() })
    const imported = new Set(this.store.importedSessions())
    return { sessions, source, imported, pending: sessions.filter((x) => !imported.has(x.id)) }
  }

  private collectFromSession(sessionId: string, cwd: string | null, events: ReturnType<typeof userTextOf>, counters?: { filtered?: number }) {
    const raw = sanitizeText(events)
    if (!raw) return [] as { text: string; kind: string; valueScore: number; anchorFile?: string | null; anchorTopic?: string | null }[]
    return extractCandidates({ sessionId, turn: 0, cwd: cwd ?? undefined, human: raw, assistant: '', capturedAt: Date.now() }, this.service?.options.valueThreshold ?? 0.3, counters)
  }

  /**
   * #117/#119：preview 与 run 共用**同一份**批次内累积去重集（库内 active 文本 + 本批已选），
   * 且用 Set 替代逐条全表扫描；每处理若干候选/会话让出事件循环（T47 进度可观测）。
   */
  private async collectImport(onProgress?: (scanned: number, total: number) => void) {
    const { pending, source } = await this.scanHistory()
    const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ')
    const seen = new Set(this.store.activeMemories().map((m) => norm(m.text)))
    const items: { session: { id: string; cwd: string | null }; c: { text: string; kind: string; valueScore: number; anchorFile?: string | null; anchorTopic?: string | null } }[] = []
    let filtered = 0
    let duplicates = 0
    let scanned = 0
    for (const session of pending) {
      const counters: { filtered?: number } = {}
      for (const c of this.collectFromSession(session.id, session.cwd, userTextOf(session.events), counters)) {
        const key = norm(c.text)
        if (seen.has(key)) { duplicates++; continue }
        seen.add(key)
        items.push({ session, c })
      }
      filtered += counters.filtered ?? 0
      scanned++
      onProgress?.(scanned, pending.length)
      await new Promise((r) => setImmediate(r))
    }
    return { pending, source, items, filtered, duplicates }
  }

  /** T78/#124：未导入会话数 + 首次提示状态 + 进度（只读会话头，不读事件）。 */
  async getImportStatus() {
    try {
      const progress = (this.store.getMeta('import_progress') as { running?: boolean; scanned?: number; total?: number; written?: number } | undefined) ?? {}
      const ttl = progress.running === true ? 5000 : 1500
      let cache = this.statusCache
      if (!cache || Date.now() - cache.at > ttl) {
        const scanned = await listSessionHeaders(this.ctx, { root: sessionsRoot() })
        cache = { ...scanned, at: Date.now() }
        this.statusCache = cache
      }
      const { headers, source } = cache
      const imported = new Set(this.store.importedSessions())
      return {
        unimported: headers.filter((h) => !imported.has(h.id)).length,
        total: headers.length,
        dismissed: this.store.getMeta('onboarding_import_dismissed') === true,
        lastImportAt: (this.store.getMeta('last_import_at') as number | undefined) ?? null,
        source,
        progress: { running: progress.running === true, scanned: Number(progress.scanned ?? 0), total: Number(progress.total ?? 0), written: Number(progress.written ?? 0) },
      }
    } catch {
      return { unimported: 0, total: 0, dismissed: false, lastImportAt: null, source: 'none' as const, progress: { running: false, scanned: 0, total: 0, written: 0 } }
    }
  }

  /** T81/T45：预演（dryRun）——与 run 共用去重集，candidates===added；不写库（约束2）。 */
  async previewImport() {
    const r = await this.collectImport()
    diag('import/preview', { sessions: r.pending.length, candidates: r.items.length, filtered: r.filtered, duplicates: r.duplicates })
    return { sessions: r.pending.length, candidates: r.items.length, filtered: r.filtered, duplicates: r.duplicates }
  }

  /** T81/T47/#126：批量导入（apply）——与 preview 同一去重集；单事务分批写库 + 两阶段进度。 */
  async runImport() {
    const batchId = `import-${Date.now()}`
    this.store.setMeta('import_progress', { running: true, scanned: 0, total: 0, written: 0 })
    const r = await this.collectImport((scanned, total) => {
      this.store.setMeta('import_progress', { running: true, scanned, total, written: 0 })
    })
    const ids: number[] = []
    try {
    const CHUNK = 200
    for (let i = 0; i < r.items.length; i += CHUNK) {
      const chunk = r.items.slice(i, i + CHUNK).map(({ session, c }) => {
        const scope = resolveMemoryScope(session.cwd)
        return {
          text: c.text, kind: c.kind as never,
          scope_type: scope.scope_type, scope_key: scope.scope_key,
          source_session: session.id, value_score: c.valueScore,
          anchor_file: c.anchorFile ?? null, anchor_topic: c.anchorTopic ?? null, origin: 'auto' as const,
        }
      })
      ids.push(...this.store.addMany(chunk as never[]))
      this.store.setMeta('import_progress', { running: true, scanned: r.pending.length, total: r.pending.length, written: ids.length })
      await new Promise((res) => setImmediate(res))
    }
    for (const session of r.pending) this.store.markSessionImported(session.id)
    this.store.setMeta('last_import_at', Date.now())
    this.store.setMeta('import_progress', { running: false, scanned: r.pending.length, total: r.pending.length, written: ids.length })
    this.store.setMeta(`import_batch:${batchId}`, { ids, sessions: r.pending.map((x) => x.id) })
    diag('import/applied', { batchId, sessions: r.pending.length, added: ids.length, filtered: r.filtered, duplicates: r.duplicates })
    return { batchId, sessions: r.pending.length, added: ids.length, filtered: r.filtered, duplicates: r.duplicates }
    } finally {
      // 审查观察：写入中途抛错时不得把 import_progress 留在 running:true
      try {
        const cur = this.store.getMeta('import_progress') as { running?: boolean; scanned?: number; total?: number; written?: number } | undefined
        if (cur?.running) this.store.setMeta('import_progress', { ...cur, running: false })
      } catch { /* fail-open */ }
    }
  }

  /** T49: 整批撤销（软删除 + 解除 session 导入标记，允许再次导入）。 */
  async undoImport(input: { batchId?: string } = {}) {
    const batchId = String(input.batchId ?? '')
    const batch = this.store.getMeta(`import_batch:${batchId}`) as { ids?: number[]; sessions?: string[] } | undefined
    if (!batch) return { ok: false as const, removed: 0 }
    let removed = 0
    for (const id of batch.ids ?? []) {
      const before = this.store.get(id)
      if (!before || before.state !== 'active') continue
      if (!this.store.forget(id)) continue
      this.store.logAudit(id, 'import-undo', 'manual', before, this.store.get(id), Date.now())
      removed++
    }
    this.store.unmarkSessions(batch.sessions ?? [])
    diag('import/undone', { batchId, removed })
    return { ok: true as const, removed }
  }

  /** T44: 「以后再说」——不再弹首次提示（工具栏入口按未导入数保留）。 */
  dismissImport() {
    this.store.setMeta('onboarding_import_dismissed', true)
    return { ok: true as const }
  }

  /**
   * T83（DSH-18 §2.12 / 新需求#51）：锚点可编辑（仅 anchor_file / anchor_topic）。
   * - file 与 topic 独立编辑、可共存、各自可清除（传空串 '' 表示清除；省略表示不变）
   * - 校验：file ≤200 字符；topic 2~12 字
   * - 乐观锁（expected_updated_at）+ 审计 op='anchor_edit'（before/after 含 file/topic）+ 可回滚
   * - 保存后立即生效：注入索引/按锚点检索均实时读库（无缓存需失效）
   */
  setMemoryAnchor(input: { id?: number; file?: string | null; topic?: string | null; expected_updated_at?: number } = {}) {
    const row = this.store.get(Number(input.id))
    if (!row) return { ok: false as const, error: { message: 'not found' } }
    if (input.expected_updated_at != null && row.updated_at !== Number(input.expected_updated_at)) {
      return { ok: false as const, error: { message: 'conflict: memory changed since load (optimistic lock)' } }
    }
    const hasFile = input.file !== undefined && input.file !== null
    const hasTopic = input.topic !== undefined && input.topic !== null
    if (!hasFile && !hasTopic) return { ok: false as const, error: { message: 'file or topic required' } }
    const nextFile = hasFile ? String(input.file ?? '').trim() : (row.anchor_file ?? '')
    const nextTopic = hasTopic ? String(input.topic ?? '').trim() : (row.anchor_topic ?? '')
    if (nextFile && [...nextFile].length > 200) return { ok: false as const, error: { message: 'anchor_file 不能超过 200 字符' } }
    if (nextTopic) {
      const n = [...nextTopic].length
      if (n < 2 || n > 12) return { ok: false as const, error: { message: 'anchor_topic 需为 2~12 字' } }
    }
    const before = { ...row }
    const ok = this.store.setAnchor(row.id, { file: nextFile || null, topic: nextTopic || null }, Date.now())
    if (!ok) return { ok: false as const, error: { message: 'anchor update failed' } }
    const after = this.store.get(row.id)
    this.store.logAudit(row.id, 'anchor_edit', 'manual', before, { anchor_file: after?.anchor_file ?? null, anchor_topic: after?.anchor_topic ?? null }, Date.now())
    diag('anchor/edited', { id: row.id, file: after?.anchor_file ?? null, topic: after?.anchor_topic ?? null })
    return { ok: true as const, id: row.id }
  }

  /** #109：开启/关闭整理能力 LLM（写入 profile patch；persisted 表示是否持久化）。 */
  async setLlmConsolidate(input: { enabled?: boolean } = {}) {
    const enabled = input.enabled === true
    const ctxAny = this.ctx as unknown as { get?: (n: string) => unknown }
    const editor = ctxAny.get?.('configEditor') as { documentPath?: string; configuration?: () => unknown[]; entries?: () => unknown[] } | undefined
    const path = editor?.documentPath
    let hadEntry = false
    let patchFailed = false
    if (path) {
      try {
        const fs = await import('node:fs/promises')
        const { updateLlmConsolidateInPatchText, hasDshMemoryEntry } = await import('./patch-edit.ts')
        const before = await fs.readFile(path, 'utf8')
        hadEntry = hasDshMemoryEntry(before)
        if (hadEntry) {
          const after = updateLlmConsolidateInPatchText(before, enabled)
          if (after !== before) {
            try { await fs.copyFile(path, `${path}.bak-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`) } catch { /* best-effort */ }
            const tmp = `${path}.tmp`
            await fs.writeFile(tmp, after, { mode: 0o600 })
            await fs.rename(tmp, path)
          }
          llmRuntimeState.consolidateOverride = enabled
          diag('llm/consolidate-saved', { via: 'patch-file', enabled })
          probeLlm(this.ctx, this.currentLlm())
          return { ok: true, persisted: true }
        }
        diag('llm/consolidate-patch-entry-missing', { path, fallback: 'settings-then-create-entry' })
      } catch (err) {
        patchFailed = true
        diag('llm/consolidate-error', { via: 'patch-file', message: err instanceof Error ? err.message : String(err) })
      }
    }
    try {
      const settings = ctxAny.get?.('settings') as { update?: (ns: string, p: object) => Promise<void> } | undefined
      if (typeof settings?.update === 'function') {
        await settings.update('dsh-memory', { llmConsolidate: enabled })
        llmRuntimeState.consolidateOverride = enabled
        diag('llm/consolidate-saved', { via: 'settings', enabled })
        return { ok: true, persisted: true }
      }
    } catch (err) {
      diag('llm/consolidate-error', { via: 'settings', message: err instanceof Error ? err.message : String(err) })
    }
    // #213 补充：bundle 安装无 entry → 创建覆盖条目（重述完整 config + llmConsolidate）
    if (path && !hadEntry) {
      const created = await this.createDshMemoryPatchEntry(editor, path, { llmConsolidate: enabled })
      if (created.ok) {
        llmRuntimeState.consolidateOverride = enabled
        diag('llm/consolidate-saved', { via: 'patch-file-created', enabled })
        probeLlm(this.ctx, this.currentLlm())
        return { ok: true, persisted: true }
      }
      patchFailed = true
      diag('llm/consolidate-error', { via: 'patch-create', message: created.error ?? 'create failed' })
    }
    if (path && patchFailed) {
      diag('llm/consolidate-failed', { enabled, reason: 'patch-write-failed' })
      return { ok: false, persisted: false, error: { message: '保存失败：无法写入 cordis.patch.yml（请检查文件权限或磁盘）' } }
    }
    llmRuntimeState.consolidateOverride = enabled
    diag('llm/consolidate-memory-only', { enabled })
    return { ok: true, persisted: false }
  }

  /**
   * T88/#130：切换抽取方式（llm | regex）——运行时立即生效 + 写回 profile patch；
   * persisted=false 时 UI 如实提示（重启后回退）。
   */
  async setExtractMode(input: { mode?: string } = {}) {
    const mode = input.mode === 'regex' ? 'regex' : input.mode === 'llm' ? 'llm' : null
    if (!mode) return { ok: false, persisted: false, error: { message: '保存失败：抽取方式不合法' } }
    const ctxAny = this.ctx as unknown as { get?: (n: string) => unknown }
    const editor = ctxAny.get?.('configEditor') as { documentPath?: string; configuration?: () => unknown[]; entries?: () => unknown[] } | undefined
    const path = editor?.documentPath
    let hadEntry = false
    let patchFailed = false
    if (path) {
      try {
        const fs = await import('node:fs/promises')
        const { hasDshMemoryEntry, updateExtractModeInPatchText } = await import('./patch-edit.ts')
        const before = await fs.readFile(path, 'utf8')
        hadEntry = hasDshMemoryEntry(before)
        if (hadEntry) {
          const after = updateExtractModeInPatchText(before, mode)
          if (after !== before) {
            try { await fs.copyFile(path, `${path}.bak-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`) } catch { /* best-effort */ }
            const tmp = `${path}.tmp`
            await fs.writeFile(tmp, after, { mode: 0o600 })
            await fs.rename(tmp, path)
          }
          llmRuntimeState.extractModeOverride = mode
          diag('extract/mode-saved', { via: 'patch-file', mode })
          return { ok: true, persisted: true }
        }
        diag('extract/mode-patch-entry-missing', { path, fallback: 'settings-then-create-entry' })
      } catch (err) {
        patchFailed = true
        diag('extract/mode-error', { message: err instanceof Error ? err.message : String(err) })
      }
    }
    try {
      const settings = ctxAny.get?.('settings') as { update?: (ns: string, p: object) => Promise<void> } | undefined
      if (typeof settings?.update === 'function') {
        await settings.update('dsh-memory', { extractMode: mode })
        llmRuntimeState.extractModeOverride = mode
        diag('extract/mode-saved', { via: 'settings', mode })
        return { ok: true, persisted: true }
      }
    } catch { /* fall through */ }
    // #213 补充：bundle 安装无 entry → 创建覆盖条目（重述完整 config + extractMode）
    if (path && !hadEntry) {
      const created = await this.createDshMemoryPatchEntry(editor, path, { extractMode: mode })
      if (created.ok) {
        llmRuntimeState.extractModeOverride = mode
        diag('extract/mode-saved', { via: 'patch-file-created', mode })
        return { ok: true, persisted: true }
      }
      patchFailed = true
      diag('extract/mode-error', { via: 'patch-create', message: created.error ?? 'create failed' })
    }
    if (path && patchFailed) {
      diag('extract/mode-failed', { mode, reason: 'patch-write-failed' })
      return { ok: false, persisted: false, error: { message: '保存失败：无法写入 cordis.patch.yml（请检查文件权限或磁盘）' } }
    }
    llmRuntimeState.extractModeOverride = mode
    diag('extract/mode-memory-only', { mode })
    return { ok: true, persisted: false }
  }

  getDiagnostics() {
    return this.store.diagnostics()
  }

  /** Audit history of one memory (T26). */
  getAudit(input: { id: number }) {
    return { items: this.store.auditOf(Number(input.id)), memory: this.store.get(Number(input.id)) ? summarize(this.store.get(Number(input.id))!) : null }
  }

  /** T27: daily hit trend for the Insights view. */
  getHitTrend() {
    return { items: this.store.hitTrend() }
  }

  /** T25: recent memory snippets (source for "pick a line from a recent session"). */
  getRecentSnippets() {
    return { items: this.store.recentSnippets() }
  }

  /** T26/T28: roll back one memory to the state before a given audit entry. */
  rollback(input: { auditId: number; expected_updated_at?: number }) {
    // Find the audit entry across all memories (id is globally unique).
    const audit = this.store.allAudits(1000).find((a) => a.id === Number(input.auditId))
    if (!audit) return { ok: false as const, error: { message: 'audit entry not found' } }
    const current = this.store.get(audit.memory_id)
    if (!current) return { ok: false as const, error: { message: 'memory not found' } }
    if (input.expected_updated_at != null && current.updated_at !== Number(input.expected_updated_at)) {
      return { ok: false as const, error: { message: 'conflict: memory changed since load (optimistic lock)' } }
    }

    // BUG #15: rolling back a `correct` must also invalidate the replacement
    // row created by that correct (else both old+new stay active in FTS).
    if (audit.op === 'correct' && audit.after) {
      try {
        const after = JSON.parse(audit.after) as { id?: number }
        if (after.id && after.id !== audit.memory_id) this.store.forget(after.id, Date.now())
      } catch { /* fail-open on malformed audit */ }
    }

    // BUG #60 (story #45 AC2): merging is reversible —
    //   consolidate:merge-away 的回滚 = 恢复被并行（取消 tombstone、清 merged_into）
    //   consolidate:merge 的回滚 = 清主条的 merged_from
    if (audit.op === 'consolidate:merge-away') {
      this.store.restoreSnapshot(audit.memory_id, { state: 'active', valid_to: null, merged_into: null }, Date.now())
      this.store.logAudit(audit.memory_id, 'rollback', 'manual', current, this.store.get(audit.memory_id), Date.now())
      return { ok: true as const, id: audit.memory_id }
    }
    if (audit.op === 'consolidate:merge' && audit.after) {
      try {
        const after = JSON.parse(audit.after) as { mergedFrom?: number }
        if (after.mergedFrom) {
          this.store.restoreSnapshot(after.mergedFrom, { state: 'active', valid_to: null, merged_into: null }, Date.now())
        }
      } catch { /* fail-open */ }
      // T74：LLM 合并会改写 kept 文本 → 回滚时一并还原（audit.before 为合并前快照）
      let beforeText: string | undefined
      try { if (audit.before) beforeText = (JSON.parse(audit.before) as { text?: string }).text } catch { /* fail-open */ }
      this.store.restoreSnapshot(audit.memory_id, { merged_from: null, ...(beforeText != null ? { text: beforeText } : {}) }, Date.now())
      this.store.logAudit(audit.memory_id, 'rollback', 'manual', current, this.store.get(audit.memory_id), Date.now())
      return { ok: true as const, id: audit.memory_id }
    }
    // BUG #14: rolling back an `add` (no "before" state) means the row should
    // never have existed -> tombstone it.
    if (audit.op === 'add' || !audit.before) {
      const ok = this.store.forget(audit.memory_id, Date.now())
      if (!ok) return { ok: false as const, error: { message: 'rollback add failed' } }
      this.store.logAudit(audit.memory_id, 'rollback', 'manual', current, this.store.get(audit.memory_id), Date.now())
      return { ok: true as const, id: audit.memory_id }
    }

    let snap: Record<string, unknown>
    try { snap = JSON.parse(audit.before) } catch { return { ok: false as const, error: { message: 'invalid audit snapshot' } } }
    const ok = this.store.restoreSnapshot(audit.memory_id, snap as never)
    if (!ok) return { ok: false as const, error: { message: 'rollback failed' } }
    this.store.logAudit(audit.memory_id, 'rollback', 'manual', current, this.store.get(audit.memory_id), Date.now())
    return { ok: true as const, id: audit.memory_id }
  }

  /**
   * T25: read-only recall rehearsal. Returns ranked candidates with the
   * querySim × R × value factor breakdown, topK flag, and highlight tokens.
   * MUST NOT call logInjection / onRecall — 100% side-effect free.
   */
  previewRecall(input: { query: string; topK?: number } = { query: '' }) {
    const query = String(input.query ?? '')
    const topK = Math.max(1, Math.min(50, Number(input.topK ?? 4)))
    // BUG #18: widen the recall/candidate window (was 50/20, hiding relevant
    // memories in larger stores). Service recall caps at the given topK.
    const all = this.service
      ? this.service.recall(query, undefined, 200)
      : []
    const now = Date.now()
    // BUG（命中词为空）：query 整串分词无法与记忆文本子串匹配。改用原型 tok()
    // 口径——CJK 按字/二字词、latin 按词——并取记忆文本中真实出现的子串。
    const qt = (query.toLowerCase().match(/[\u4e00-\u9fa5]{2,}|[a-z0-9_]{2,}/g) ?? [])
    const tokens: string[] = []
    for (const t of qt) {
      for (let i = 0; i + 2 <= t.length; i++) tokens.push(t.slice(i, i + 2))
    }
    const uniq = [...new Set(tokens)].slice(0, 12)
    const results = all.map((s, i) => ({
      id: s.row.id,
      text: s.row.text,
      score: Math.round(s.score * 1000) / 1000,
      querySim: Math.round(s.querySim * 1000) / 1000,
      retrievability: Math.round(s.r * 1000) / 1000,
      valueScore: s.row.value_score,
      tier: s.row.tier,
      inTopK: i < topK,
      highlights: uniq.filter((t) => s.row.text.includes(t)),
    }))
    const top = results.filter((r) => r.inTopK)
    return {
      query, topK,
      results: top,
      candidates: results.filter((r) => !r.inTopK).slice(0, 100),
      // What the compositional scoring would inject (topK), for candidate-vs-actual comparison.
      wouldInject: top.map((r) => r.id),
    }
  }

  /**
   * T26: single write entry. Applies the op to the store, writes an audit
   * record, and honours optimistic locking via expected_updated_at.
   * Origin isolation: rewrite marks human_edited; auto capture never overwrites.
   */
  mutateMemory(input: {
    op: 'add' | 'correct' | 'pin' | 'archive' | 'restore' | 'forget' | 'rewrite' | 'setDifficulty'
    id?: number; text?: string; kind?: string; value_score?: number; difficulty?: number | null
    expected_updated_at?: number; origin?: string
  }) {
    const op = String(input.op ?? '')
    const now = Date.now()
    const origin: import('./store.ts').MemoryOrigin =
      input.origin === 'manual' || input.origin === 'human_edited' ? input.origin : 'manual'
    const fail = (message: string) => ({ ok: false as const, error: { message } })

    // Optimistic lock: reject if the row changed since the client loaded it.
    if (input.id != null && input.expected_updated_at != null) {
      const version = this.store.versionOf(Number(input.id))
      if (version !== Number(input.expected_updated_at)) return fail('conflict: memory changed since load (optimistic lock)')
    }

    // T91/#167（§2.14.4④预留）：人工/未来反馈写入 difficulty（null=未评估）
    if (op === 'setDifficulty') {
      if (input.id == null) return fail('setDifficulty requires id')
      const row = this.store.get(Number(input.id))
      if (!row) return fail('not found')
      const before = { ...row }
      const d = input.difficulty == null ? null : Math.min(10, Math.max(1, Number(input.difficulty)))
      if (d != null && !Number.isFinite(d)) return fail('difficulty must be 1~10 or null')
      this.store.setDifficulty(Number(input.id), d, now)
      this.store.logAudit(Number(input.id), 'setDifficulty', origin, before, this.store.get(Number(input.id)), now)
      return { ok: true as const, id: Number(input.id), op }
    }
    switch (op) {
      case 'add': {
        if (!input.text || !String(input.text).trim()) return fail('add requires non-empty text')
        const id = this.store.add({
          text: String(input.text), kind: (input.kind as import('./store.ts').MemoryKind) ?? 'semantic',
          value_score: input.value_score, origin, source_session: 'manual',
        }, now)
        this.store.logAudit(id, 'add', origin, null, { id, text: input.text }, now)
        return { ok: true as const, id, op }
      }
      case 'rewrite': {
        if (input.id == null || !input.text) return fail('rewrite requires id and text')
        const before = this.store.get(Number(input.id))
        if (!before) return fail('not found')
        const ok = this.store.rewriteText(Number(input.id), String(input.text), now)
        if (!ok) return fail('rewrite failed (not active?)')
        // Full-row snapshots so any write can be rolled back (story #17 verify).
        this.store.logAudit(Number(input.id), 'rewrite', 'human_edited', before, this.store.get(Number(input.id)), now)
        return { ok: true as const, id: Number(input.id), op }
      }
      case 'correct': {
        if (input.id == null || !input.text) return fail('correct requires id and text')
        const before = this.store.get(Number(input.id))
        const id = this.store.correct(Number(input.id), String(input.text), now)
        if (id == null) return fail('correct failed')
        this.store.logAudit(Number(input.id), 'correct', origin, before, { id, text: input.text }, now)
        return { ok: true as const, id, op }
      }
      case 'noise': {
        // T46 层3 (SPEC §4.3): user marks noise + queues sample
        if (input.id == null) return fail('noise requires id')
        const before = this.store.get(Number(input.id))
        if (!before) return fail('not found')
        const ok = this.store.markNoise(Number(input.id), now)
        if (!ok) return fail('mark noise failed')
        this.store.logAudit(Number(input.id), 'noise', origin, before, this.store.get(Number(input.id)), now)
        return { ok: true as const, id: Number(input.id), op }
      }
      case 'pin': case 'archive': case 'restore': case 'forget': {
        if (input.id == null) return fail(`${op} requires id`)
        const before = this.store.get(Number(input.id))
        if (!before) return fail('not found')
        const method = { pin: 'pin', archive: 'archive', restore: 'restore', forget: 'forget' }[op] as 'pin' | 'archive' | 'restore' | 'forget'
        const ok = this.store[method](Number(input.id), now)
        if (!ok) return fail(`${op} failed (invalid state transition?)`)
        this.store.logAudit(Number(input.id), op, origin, before, this.store.get(Number(input.id)), now)
        return { ok: true as const, id: Number(input.id), op }
      }
      default:
        return fail(`unknown op: ${op}`)
    }
  }
}

/**
 * Gateway source-mode discovery (bug #32 incident follow-up):
 * dsh-api-gateway owns the /api rpc.interceptor and resolves endpoints via
 * `resolveSrcDescriptor`, which scans every provided service for
 *   1) a `typertRemote` binding (namespace match), and
 *   2) remote-method markers on the prototype (the same metadata the
 *      `@Remote()` decorator writes — written by hand here, no decorators).
 * Payload convention: `{ args: { input: {...} } }` (args keys = implementation
 * parameter names, decoded by the src-json codec).
 */
const REMOTE_METHOD_DESCRIPTOR = '@deepseek-ai/dsh-typert-protocol/remote-methods'
const GATEWAY_METHODS = [
  'getMemory', 'getHitHistory', 'getAudit', 'previewRecall', 'mutateMemory', 'rollback',
] as const

Object.defineProperty(MemoryRemote.prototype, REMOTE_METHOD_DESCRIPTOR, {
  value: {
    version: 1,
    methods: GATEWAY_METHODS.map((method) => ({
      method,
      exportName: method,
      invocation: { kind: 'direct' },
    })),
  },
  enumerable: false,
})



/**
 * Register the read-only remote namespace. Returns a disposer if the context
 * supports provide; callers may ignore it (Cordis unloads services with fiber).
 */
export function registerMemoryRemote(ctx: Context, store: MemoryStore, service?: import('./service.ts').MemoryService, sessions?: SessionLookup, llmOptions?: () => LlmOptions): () => void {
  diag('remote/register-start')
  // TypertRemoteService constructor registers itself via reflect.provide AND
  // sets typertRemote = bindTypertRemote(this, 'memoryRemote',
  // {namespace:'dsh-memory'}) — consistent receiver for gateway readBinding.
  const remote = new MemoryRemote(ctx, store, service, sessions, llmOptions)
  const info = createMemoryRemoteInfo()
  ;(remote as unknown as { info: unknown }).info = info
  diag('remote/provided', { name: remote.name, namespace: remote.typertRemote.namespace })

  // Descriptors are registered in the HOST realm by dsh-typert-loader via the
  // `./typert` artifact (typert-host.ts) — plugin-scope registration is not
  // visible to the gateway's registry (registry realm isolation).
  // BUG #33/#9 field diagnosis: verify the host-face registration is visible
  // to the gateway's registry (local.get), 2s after registration (loader is
  // asynchronous). Results land in diag.log for SSH collection.
  setTimeout(() => {
    try {
      const t = ctx.typert
      const seen = {
        localGet: !!t?.local?.get?.('dsh-memory/getMemory'),
        localListCount: t?.local?.list?.().length ?? -1,
        claimsSelfTest: (() => {
          try { return t ? undefined : 'no-typert' } catch (e) { return String(e) }
        })(),
      }
      diag('remote/registry-check', seen)
    } catch (e) {
      diag('remote/registry-check-ERROR', e instanceof Error ? e.message : String(e))
    }
  }, 2000)

  return () => { /* service & binding dispose with the fiber */ }
}
