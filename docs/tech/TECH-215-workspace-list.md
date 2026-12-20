---
doc: TECH-215-workspace-list
zentao: bug #215（story #38；DSH-18 §3.1.1）
version: v0.16.12（候选）
status: implemented（TDD 红→绿，待审查）
updated: 2026-12-20
owner: AI-开发者
---

# 技术方案：#215 项目画像工作区数量错误

## 根因
`getProfile()` 用记忆 `scope_key` 反推工作区（project/cwd/repo 全收），并叠加 sessions cwd、`~/.dsh/workspace/*` 目录扫描；`normalizeWorkspaceKey` 只裁尾斜杠。结果临时目录/任意 cwd 成为伪工作区（40 vs DSH 8）。

## 方案（唯一来源）
- **工作区列表 = DSH `WorkspaceRegistry.list()`**（`ctx.get('workspaceRegistry')`）：`path`（按 `fs.realpath` 规范路径归一化）+ `title`；保持 DSH registry 顺序；不去重丢空工作区（无记忆 memories=0 保留）；总数 = registry 实体数。
- **scope_key 只用于归属**：按归一化 `scope_key` 把 project/cwd/repo 记忆计入匹配 Workspace 的 memories；不匹配的（临时 cwd、未归类）不进入工作区/项目画像列表。`projects` 在 registry 可用时只保留 Workspace 内项目，name 取 Workspace title。
- **路径归一化**（`normalizeWorkspaceKey`）：绝对路径 → 去尾斜杠 → `path.resolve` 词法归一 → `realpathSync` 解析符号链接（不存在/无权限回退词法结果）；`/ws`、`/ws/`、symlink→ws 合并。
- **currentWorkspace**：仅当最新会话 cwd 归一化后匹配某 Workspace 才返回该 Workspace（否则 null）；临时 cwd 不成为当前工作区。
- **无 workspaceRegistry**（非 DSH Web/未提供）：`workspaces=[]`、`currentWorkspace=null`，绝不用 scope_key/cwd 反推；`projects` 保留旧口径仅为 API 兼容（不再驱动 UI 工作区列表）。
- 前端无需改：仍遍历 `prof.workspaces`；空工作区走「暂无记忆」卡片；头部「共 N 个工作区」= workspaces.length；`projByKey` 用归一化 path 匹配。

## AC 映射（#211~#216）
| AC | 测试 |
|---|---|
| 总数 = DSH 工作区数 | workspace-list：registry 3 → workspaces 3（非 4/6 个 scope_key） |
| 无临时目录 | `/tmp` cwd/repo 记忆不出现；`currentWorkspace=null` |
| 同目录不同写法合并 | `/ws` + `/ws/` + symlink → 1 个工作区、memories=3 |
| 空态保留 | 无记忆 wsB/wsC 在列表，memories=0 |
| 重开稳定 | 重复 getProfile 三次数字一致 |
| 唯一来源 | 无 registry → workspaces=[]（不反推） |

## 兼容/回退
- 无 registry 时 `projects` 保留旧 scope_key 聚合（仅 API；UI 无工作区卡）；有 registry 时空工作区/临时目录都不产生项目卡。
- `normalizeWorkspaceKey` 变严格（realpath）影响项目归属/注入/缓存 key；测试 #205/#194 已以 fake registry + 归一化路径复核。
- `currentWorkspace` 从「最近 session cwd」改为「最近会话 cwd 对应的 Workspace」；临时 cwd → null。

## 测试
新增 `test/workspace-list.mjs`（真实临时目录/symlink + fake `workspaceRegistry` + fake sessions）：总数/无临时/路径合并/空态/稳定/currentWorkspace/无 registry；`profile-recalc` 的 makeRemote 按 sessions 提供 fake registry；全量 test:all 通过。

## 批次
v0.16.12 单批：TDD→双 tsc/build/test:all/preflight→一次聚焦审查→build#53→testtask#29；仅部署 dsh-harness-test；proxy 等用户指示。
