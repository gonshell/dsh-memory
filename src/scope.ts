/**
 * T63 (SPEC §3.1): 记忆作用域判定——抽成纯函数，便于 smoke 断言（bug #58 验证缺口）。
 *
 * 口径：project = DSH workspace。cwd 落在项目目录（非根、长度 > 1）时记忆归
 * scope_type='project'，scope_key 记录该目录完整路径（显示名在 UI 层取 basename）；
 * 无 cwd（null/undefined/空串）或根目录 '/' 保持 user scope。
 *
 * 该函数只做判定，不做归一化/推断——与 v0.14.24 之前内联逻辑行为完全一致。
 */

export interface MemoryScope {
  scope_type: 'project' | 'user'
  scope_key?: string
}

export function resolveMemoryScope(cwd: string | null | undefined): MemoryScope {
  if (cwd == null || cwd === '/' || cwd.length <= 1) return { scope_type: 'user' }
  return { scope_type: 'project', scope_key: cwd }
}
