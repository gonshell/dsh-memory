/**
 * Single source of truth for panel RPC endpoints (BUG #76 root cause fix):
 * client routing (GATEWAY/NO_ARG sets) and typert-spec method keys both derive
 * from this file — adding an endpoint here and forgetting the client is what
 * made the schedule config unusable (#76) and listMemories break (#74 family).
 * `noArgs` endpoints require exactly {args:{}}; all others take {args:{input}}.
 */
export interface EndpointDef {
  method: string
  noArgs: boolean
}

export const ENDPOINTS: EndpointDef[] = [
  { method: 'listMemories', noArgs: false },
  { method: 'getMemory', noArgs: false },
  { method: 'getHitHistory', noArgs: false },
  { method: 'getStats', noArgs: true },
  { method: 'previewRecall', noArgs: false },
  { method: 'mutateMemory', noArgs: false },
  { method: 'getDiagnostics', noArgs: true },
  { method: 'getAudit', noArgs: false },
  { method: 'getHitTrend', noArgs: true },
  { method: 'getRecentSnippets', noArgs: true },
  { method: 'rollback', noArgs: false },
  { method: 'getProfile', noArgs: true },
  { method: 'generateProfileParagraph', noArgs: false }, // T72: 描述段 LLM 生成（缓存+模板兜底）
  { method: 'getProfileItems', noArgs: false }, // T89: 画像项 LLM 归纳
  { method: 'getIgnoredProfileItems', noArgs: false }, // T90: 已忽略画像项
  { method: 'ignoreProfileItem', noArgs: false }, // T90: 忽略画像项
  { method: 'restoreProfileItem', noArgs: false }, // T90: 恢复画像项
  { method: 'cleanupLegacyMemories', noArgs: false }, // T88: 旧低价值记忆清理
  { method: 'consolidate', noArgs: false }, // bug#94: 带 apply 参数（预演/执行）
  { method: 'applyConsolidate', noArgs: false }, // 提示1②: 只执行勾选的整理项
  { method: 'getVersion', noArgs: true },
  { method: 'profileIgnoreSlot', noArgs: false },
  { method: 'profileConfirmSlot', noArgs: false },
  { method: 'profileEdit', noArgs: false },
  { method: 'getLlmOptions', noArgs: true }, // T76: AI 模型设置（路由/来源/providers）
  { method: 'setLlmRoute', noArgs: false }, // T76: 手动指定/清除（patch 写入）
  { method: 'setMemoryAnchor', noArgs: false }, // T83: 锚点行内编辑
  { method: 'setExtractMode', noArgs: false }, // T88: 抽取方式开关（持久化）
  { method: 'setLlmConsolidate', noArgs: false }, // #109: 整理 LLM 开关
  { method: 'getImportStatus', noArgs: true }, // R7: 未导入会话数/首次提示/进度
  { method: 'previewImport', noArgs: true }, // R7: 导入预演 dryRun
  { method: 'runImport', noArgs: true }, // R7: 批量导入 apply
  { method: 'undoImport', noArgs: false }, // R7: 整批撤销
  { method: 'dismissImport', noArgs: true }, // R7: 以后再说
  { method: 'getConsolidationConfig', noArgs: true },
  { method: 'setConsolidationConfig', noArgs: false },
  // T97~T99（story#39 R5.2）：规则提议/采纳/回滚/denylist
  { method: 'getRuleProposals', noArgs: false },
  { method: 'adoptRuleProposal', noArgs: false },
  { method: 'rollbackRuleAdopt', noArgs: false },
  { method: 'rejectRuleProposal', noArgs: false },
  { method: 'getRuleDenylist', noArgs: true },
  { method: 'recalcProfile', noArgs: true }, // #204: force recalc user+projects
  { method: 'deleteProfileOverride', noArgs: false }, // #210: restore manual override
  { method: 'revokeRuleDenylist', noArgs: false },
  { method: 'getSessionContext', noArgs: true }, // T103: 当前会话上下文（focus/progress）
  { method: 'setSessionContext', noArgs: false }, // T104: 手改当前上下文
]

export const GATEWAY_METHODS = ENDPOINTS.map((e) => e.method)
export const NO_ARG_METHODS = ENDPOINTS.filter((e) => e.noArgs).map((e) => e.method)
