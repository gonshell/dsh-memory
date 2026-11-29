---
doc: REPORT-BUG58-PROJECT-SCOPE
zentao: bug #58 / testcase #101 / task #63 (T67)
version: v0.14.25
status: draft
updated: 2026-11-29
owner: AI-测试员
---

# bug #58 项目 scope 数据链路验证（A+B 方案）

## 背景
T67（task#63）标 done 但无任何用例/真机证据证明「项目目录记忆 → scope_type=project、scope_key 正确」链路。本报告按用户指定的 A+B 方案补齐。

## A. 自动化覆盖（已完成）
### A1. 可测性重构（behavior 不变）
- 新增 `src/scope.ts`：`resolveMemoryScope(cwd)` 纯函数
  - 项目路径 → `{scope_type:'project', scope_key:路径}`
  - `/`、`null`、`undefined`、`''` → `{scope_type:'user'}`
- `src/index.ts` capture 回调改为调用该函数并导出；原内联逻辑 `cwd != null && cwd !== '/' && cwd.length > 1` 完全保留。

### A2. smoke 断言（test/smoke.mjs，+40 行）
- 纯函数 6 例：项目路径 / 子路径 / `/` / null / undefined / ''
- 链路 2 例（真实 capture 事件驱动）：
  - `session.header.cwd='/root/dev/smoke-project'` → 记忆 `scope_type='project'`、`scope_key` 正确
  - `session.header.cwd='/'` → `scope_type='user'`、`scope_key=''`
- 验证：`npm run build` exit=0；`node test/smoke.mjs` exit=0（smoke OK）

### A3. 禅道用例
- 新建 **case_101**「项目 scope 数据链路」，6 步全部 pass

## B. 真机证据（已完成）
DB 实证（测试环境默认库，v0.14.25）：

| 记忆 | 字段 |
|---|---|
| #229 | text="决定使用 SQLite 存数据"、**origin=auto**（capture 自动捕获）、**scope_type=project**、**scope_key=/root/workspace**、source_session=session-62c2d132-…、source_event_seq=1 |
| #227 | text="决定统一使用 pnpm 管理依赖，不使用 npm"、scope_key=/app、origin=auto |
| #226 | text="不要再用其他方式"、scope_key=/app、origin=auto |

- 会话目录存在：`~/.dsh/sessions/--root-workspace--/session-62c2d132-fd25-4b8d-9c70-3784aeae7155`
- 结论：项目目录真实会话 → capture → scope_type=project + scope_key 正确，链路端到端成立。

## 产品口径（建议，待用户确认）
**存量 scope=user 接受为历史数据，不迁移。** 理由：
1. scope 是归属展示属性，不影响记忆可用性（user scope 仍参与注入/召回/用户画像）；
2. 历史记忆未记录 cwd，无法准确回填；猜测迁移会误归属；
3. 迁移风险 >> 收益；
4. 新记忆已按正确链路写入 project scope，项目画像随新记忆自然积累；
5. 如需历史项目归属，应做成"UI 手动指定 scope"的独立需求，而非批量迁移。

## 待办
- 代码改动未提交（`src/scope.ts` 新增、`src/index.ts`、`test/smoke.mjs`），建议开发者确认后 commit（refs #58）
- 用户确认产品口径后，可关闭 #58

## 纪律
- AI-测试员未 close bug、未建 build；终态由用户执行
