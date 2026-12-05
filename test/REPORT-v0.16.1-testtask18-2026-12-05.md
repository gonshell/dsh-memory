---
doc: REPORT-v0.16.1-testtask18-2026-12-05
zentao: testtask#18 / build#42 / bug #203（P1；复测：验证通过，待用户 close）/ story #63
version: v0.16.1（HEAD 5d4737a，tag v0.16.1；artifact sha256 485e014bbe83c2e2…）
status: executed（聚焦回归：4 项验收全 pass + 回归/契约/迁移 pass；0 fail；真实 UI/LLM 列用户目视）
updated: 2026-12-05
owner: AI-测试员
---

# testtask#18 执行报告 — v0.16.1（build#42，#203 画像描述段去 UI 注记 / 单一路径）[AI-测试员]

> 批次：仅 **#203（P1）**——用户决策「UI 与注入共用一套输出，不拆两条渲染路径」；修复提示词第 4 条（weak 用「可能/倾向」、禁止注释性文字）、weak 输入标签「可信度较低」、校验器改「含待确认/待确定即无效」（用户/项目同规则）、模板兜底 weak 去「（待确认）」改自然措辞。审查 `REVIEW-2026-12-05-v0.16.1` approved（无 P0/P1；P3 记录不阻断）。本轮按 lead 要求做**聚焦回归**，不重跑全量 AC。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `5d4737a`（docs: v0.16.1 复审通过 + 冻结 build#42），`git tag --points-at HEAD` = `v0.16.1`，工作树干净 |
| 变更面 | `src/profile-llm.ts`（提示词第 4 条 / weak 标签「可信度较低」/ 校验器禁注记）、`src/profile.ts`（weak 模板可能措辞、去括号）、`test/profile-injection.mjs`（#203 断言）、`test/smoke.mjs`（旧断言更新）、CHANGELOG/BUILDS/package.json、DSH-20/REQ 文档；**`src/store.ts`/`src/client.tsx`/`endpoints.ts`/`typert-spec.ts`/`http.ts` git diff = 0 行**（无契约/客户端/DB schema 变化） |
| 复审 | `docs/review/REVIEW-2026-12-05-v0.16.1.md` **approved**（无 P0/P1；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.1.tgz`，sha256 `485e014bbe83c2e2e7da21a44a144aadb1803d25df3dc51a1bca2604ea5e818e`；13 文件；`version=0.16.1`；artifact 内 `dist/index.mjs` sha256 `945f12bd…`、`dist/client.js` `98877ffb…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc（主/client）**exit=0**；`DSH_HOME=/tmp/t18/local-diag DSH_MEMORY_DB=/tmp/t18/local-smoke/memory.db npm run test:all` → **exit=0**（smoke/render-xss/迁移 5 项/profile-injection（含 #203 新断言）/profile-scope-ignore/rule-proposals、noise-gate 5/5、profile-aggregate 全 PASS）；preflight → **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.1**；安装 `dist/index.mjs` sha256 `945f12bd…`（=artifact）/`client.js` `98877ffb…`；`cordis.patch.yml` 注入行=**3**；DSH web 3079→401；`apply/enter {"version":"0.16.1"}` 12:23:45 |
| 真机库基线 | 611 行 / active **27** / archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611 行/中文 MATCH=116；备份仍 **2 个**（pre-a-difficulty 21:37 + 历史 pre-batchB 20:58，无新增）；migrate 计数 1/1/1 无新增 |
| 真机快照关键事实 | `profile_desc_cache(user)` 仍保留**旧注记缓存**：`digest=efa60e1c…`、text 末尾含「（待确认）」——正好用于验证「旧缓存自动失效」；`project /app` 缓存为干净文本（无注记） |
| 快照 | `VACUUM INTO` 一致快照 `94a771c2…`（只读副本，主库零写入、未重启） |

## 二、聚焦验收结果（4 项全 pass；独立探针 41/41）

独立探针 `/tmp/t18/probe-203.mjs` **41/41 PASS**（隔离 DB/独立 projectRoot；`[TEST]` 数据）。

### 2.1 weak 槽位样本：模板/注入/UI 无注记、可能措辞、≤120、过校验器 — ✅ pass

- 构造 5 个 weak 槽位（lang/pkg_mgr/test_fw/formatter/style，各单证据单会话）：
  - 注入文本（60 字）：`可能偏好中文回答；可能用 pnpm 管理依赖；可能测试用 Vitest；可能格式化用 Biome；回答风格可能偏向：简洁`
  - **无「待确认」「待确定」、无任何 `（）` 括号注记、含「可能」、≤120、`validateProfileParagraph` ok**；
  - 逐槽位模板同样（`可能用 pnpm 管理依赖` / `回答风格可能偏向：简洁直接`），全 weak 模板与混合 strong+weak 模板均过校验器；
  - **强槽位普通文本不受影响**（`偏好中文回答；用 pnpm 管理依赖；其余偏好尚待更多证据确认`，无「可能」前缀/无注记）。
- 模板文本与注入文本同一份（UI==注入，见 §2.4）。

### 2.2 校验器：含注记→invalid、干净可能措辞→ok、用户/项目同规则 — ✅ pass

| 输入 | 结果 |
|---|---|
| `可能用 pnpm 管理依赖；其余偏好尚待更多证据确认。`（user） | ✅ ok |
| 同文本含「（待确认）」/「待确定」（user） | ✅ invalid，`reason='text contains UI annotation (待确认/待确定)'` |
| 项目干净文本（含已知陷阱） | ✅ ok |
| 项目文本含「待确定」 | ✅ invalid（同规则） |
| 空文本 / 超长 / 防编造 / 项目陷阱未保留 / think 标签清洗 | ✅ 原逻辑不变（invalid 原因分别 empty/length/fabricated/known pit not preserved；think 剥离后 ok） |

### 2.3 提示词 / 输入标签 / LLM 回退 — ✅ pass

- `USER_DESC_SYSTEM` 第 4 条改为「可信度不足的槽位用『可能/倾向』语气，不要加任何注释性文字（不要出现「待确认」「待确定」或括号注记）」；**不再要求句末「（待确认）」**。
- weak 输入标签改为 `（证据 1 条，可信度较低）`（不再「待确定」）；strong 仍 `（证据 3 条，高可信）`。
- fake LLM 干净输出（`日常倾向使用 pnpm 管理依赖；回答风格偏向简洁。`）→ 校验通过、`source='llm'`、缓存无注记、getProfile 复用无注记；**LLM 输出含「（待确认）」→ 校验拦截回退模板（无注记）**。

### 2.4 旧缓存失效 / UI == 注入 — ✅ pass

- **旧注记缓存（digest 匹配）**：user 缓存文本含「（待确认）」→ `getProfile().paragraph` **不复用**、回退模板（无注记、含「可能」）；`buildUserProfileText` 注入侧同样不复用；项目旧注记缓存同样回退模板（保留已知陷阱）。
- **新干净缓存**：user / project 干净文本（digest 匹配、非模板相似）→ getProfile 与注入**均复用同一文本**（UI==注入）。
- **无 cache 默认预算**：`getProfile().paragraph === buildUserProfileText(store,120).text === buildProfileInjection(...).user.text`；项目 `getProfile.projects[].desc === buildProfileInjection(...).project.text`（实测项目 `项目用 SQLite、FTS5；注意：…`，用户 60 字，内容合计 102 ≤240）。
- **AC6/预算/整句不回归**：注入 wrapper 含固定 untrusted 警告 + `<profile>`；内容 ≤240、单侧 ≤120；单句超预算→丢弃整句（返回空，不输出残句）；注入无注记/无括号。
- **真机快照**：尽管库内仍保留旧注记 user 缓存，`getProfile` 描述段与注入 user/project **均无「待确认」**（旧缓存自动失效），且 UI==注入 用户文本一致（`可能偏好中文回答；可能用 pnpm，不要用 npm；可能测试用 Vitest`）。

## 三、回归 / 契约 / 迁移

| 项 | 实测 |
|---|---|
| 自检/套件 | `npm run test:all`（隔离）**exit=0**：全部既有套件 + #203 新断言 PASS（smoke 旧「weak 必须带待确认」断言已按新规则更新） |
| #191~#202 链路 | AC1~AC11 注入探针 **62/62**；规则 AC39-1~7 探针 **61/61**；profile-scope-ignore/profile-injection/rule-proposals 套件全 PASS |
| 契约/客户端/DB | `git diff v0.16.0..HEAD -- src/store.ts src/client.tsx src/endpoints.ts src/typert-spec.ts src/http.ts` = **0 行**；endpoints 仍 42；真机快照 `main160` vs `main161` **`sqlite_master` 完全一致**（无 DB schema 变化） |
| dist/artifact | artifact 内 dist = 仓库 dist = 测试机安装 dist（sha 逐个相同） |
| 迁移幂等 | 升级 0.16.1 重启后备份仍 2 个、migrate 计数 1/1/1 无新增；真机 611 行/active27/difficulty NULL/noise7/FTS611 不变 |

## 四、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #203 验证通过（build#42 / v0.16.1）**：已在 bug steps 追加 `[AI-测试员]` 验证结论，保持开发者 `resolved/fixed(42)`，**未 close**（终态由用户）。
- **已知 P3（按任务不作 fail，下批）**：①设计文档 DSH-20/REQ 仍写「两条渲染路径」（待文档更新）；②源码旧 #114 注释口径；③记忆内容自身含「（待确认）」时会原样带出（非 UI 注记，下批清洗/产品确认）；④UI 槽位标签仍显示「待确定」（描述段之外）；⑤UI==注入在默认预算成立、自定义注入预算按配置渲染；⑥提示词仅禁止词、模型照抄由校验器兜底。

## 五、需用户真机 / 目视

1. **真实浏览器**：打开认知 Tab，weak 画像描述段应显示自然「可能/倾向」措辞、无「（待确认）」；注入到会话的画像文本同样无注记（数据层已证，UI 视觉需用户确认）。
2. **真实 LLM**：真实模型在 weak 标签下是否稳定输出「可能/倾向」措辞（校验器会拦截含注记输出并回退模板；真实模型行为需真机会话）。
3. 真机库当前 active 27/611 行；旧注记缓存无需手工清理（新版本读时自动失效，本轮真机快照已证）。

## 六、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 测试数据隔离：全部探针/DB 在 `/tmp/t18/`（`[TEST]`/独立库）；未改 `/app` 真实 AGENTS.md；主库零写入（只读快照/查询）；未在测试机执行重启。
- testtask#18 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
