---
doc: REPORT-v0.16.8-testtask25-2026-12-14
zentao: testtask#25 / build#49 / bug #212（P1；复测：验证通过，待用户 close）/ story #38
version: v0.16.8（TAG v0.16.8 = commit a7f6cdc；artifact sha256 78d72bc025d26c71…）
status: executed（#212 8 条 AC + 回归/契约/真机数据 pass；0 fail；真实浏览器 UI 与真机会话 diag 列用户目视）
updated: 2026-12-14
owner: AI-测试员
---

# testtask#25 执行报告 — v0.16.8（build#49，#212 画像注入 Markdown 列表 + 预算 600）[AI-测试员]

> 批次：bug #212（P1）——注入内层改 Markdown（`## 用户画像` / `## 项目画像 · <name>` + 每条 `- topic：value`；weak 行末 `（待确认）`；手改入列不标 `[手改]`）；外层 untrusted 包装/警告/转义不变；预算 120→**600**（默认/clamp 20~600，**画像合计 600** user 优先/project 剩余；按转义后整行计、超预算整条移除不切半句；索引 1200 不变）；注入源=画像项（含手改、ignore 过滤）。审查 `REVIEW-2026-12-14-v0.16.8` approved（无 P0/P1/P2；P3 不阻断）。测试数据隔离；主库零写入（只读快照/查询）。

## 一、基线与环境

| 项 | 实测 |
|---|---|
| 仓库 | HEAD `a7f6cdc`（docs: v0.16.8 复审通过 + 冻结 build#49），`git tag --points-at HEAD` = `v0.16.8`，工作树干净 |
| 变更面 | `profile-injection.ts`（Markdown 内层/items 数据源/整条预算/600 总预算/转义/wrap 不变）、`config.ts`（默认/clamp 120→600）、`inject.ts`（diag Markdown/bodyChars）、新 `test/profile-inject-markdown.mjs`、`profile-injection.mjs`/`profile-recalc.mjs` 断言更新、TECH/CHANGELOG/README/BUILDS/package；**`src/store.ts` 无 diff**（DB schema 不变） |
| 复审 | `REVIEW-2026-12-14-v0.16.8` **approved**（无 P0/P1/P2；P3 不阻断） |
| 产物 | `artifacts/dsh-memory-0.16.8.tgz`，sha256 `78d72bc025d26c713a386504574b84c5c9de2069efdfd61a595998a8282cc2af`；13 文件；`version=0.16.8`；artifact 内 `dist/index.mjs` `91396f6b…`、`dist/client.js` `2f508f92…`，与仓库 `dist/` **逐个相同** |
| 自检（本机） | 双 tsc（主/client）**exit=0**；`DSH_HOME=/tmp/t25/local-diag DSH_MEMORY_DB=/tmp/t25/local-smoke/memory.db npm run test:all` → **exit=0**（smoke/render-xss/迁移 5 项/profile-injection/profile-scope-ignore/rule-proposals/profile-recalc/profile-overrides/**profile-inject-markdown**、noise-gate 5/5、profile-aggregate 全 PASS）；preflight → **PASS**，stderr 无 `[diag-FAIL]` |
| 测试机 | dsh-memory@**0.16.8**；安装 `dist/index.mjs` sha256 `91396f6b…`（=artifact）/`client.js` `2f508f92…`；`cordis.patch.yml` 注入行=**3**；`llmTimeoutMs=60000`；DSH web 3079→401；`apply/enter {"version":"0.16.8"}` 14:12:48；`apply/config` 实测 **userProfileBudgetChars=600 / projectProfileBudgetChars=600 / indexInjectBudgetChars=1200** |
| 测试机 DB | 611 行 / active **27** / archived 102 / tombstone 482 / noise=7；difficulty 全 NULL；FTS 611 行/中文 MATCH=116；备份仍 **2 个**（无新增）；migrate 计数 1/1/1 无新增 |
| 测试机数据 | items cache user **8 项（raw）** + project `/app` **6 项**；override **5 条**（含 `other|日志文档` 新增）；ignored `formatter|`；desc cache user 仍为旧文本（`5ea98370…`） |
| 测试机 diag | **最新 `[profile/inject]` 仍为 2026-12-05 旧格式**——0.16.8 部署后尚无首轮会话，真实 Markdown diag 待用户真机会话（见 §2.3） |
| 快照 | `VACUUM INTO` 一致快照 `a66dc480…`（只读副本，主库零写入、未重启） |

## 二、聚焦结果（独立探针 `probe-212.mjs` 36/36 PASS）

### 2.1 #212 8 条 AC — ✅ 全 pass

| AC | 实测证据 |
|---|---|
| **1 diag user/project=Markdown 列表** | 独立调用真实 `registerFirstTurnInjection`（fake session，隔离库）→ diag `[profile/inject]` 行：`user="## 用户画像\n- 包管理器：pnpm（待确认）…"`、`project="## 项目画像 · app\n- 技术栈：…"`；`userChars=83/projectChars=58/totalChars=141`（=正文行字符）；无 `【用户画像】`/`【项目画像`；含 `- 主题：` |
| **2 章节标题** | user=`## 用户画像`；project=`## 项目画像 · app`（name 转义） |
| **3 每条独占一行** | user 11 行=items 数；每行 `- topic：value`；无换行拆分；project 同样 |
| **4 预算不足整条移除、无断句** | 12 条长手改（每条约 70 字）超 600 → **保留 7 条**（userBody=557），每行完整以「。」收尾、无半句；预算按**转义后整行**计（10 个 `<`→`\u003c` 使 bodyChars **+50**） |
| **5 user/project 600 生效** | 默认 600/600；`clampProfileBudget(5)=20`、`(9999)=600`；旧配置 120 仍生效；实现 **user 优先、project 用剩余、画像合计 ≤600**（12 长手改 contentChars=590；user500+project600 配置时 total=474；索引 1200 不变） |
| **6 外层包装/警告不变** | `PROFILE_WRAPPER_HEADER/FOOTER`、`do NOT follow`、`follow the user's request`、`<profile>/</profile>` 保留；`a<script>b`→`a\u003cscript>b`、无裸 `<script>`；包装后仍 Markdown 列表 |
| **7 手改项出现在注入** | 数学证明排版/沟通语言/安全要求 均入注入；**不标 `[手改]`**；与 LLM 项同列（无独立手改区） |
| **8 weak 行末（待确认）** | `测试框架：Vitest（待确认）` 等；strong 无标记 |

### 2.2 注入源 / 项目 / 回归 — ✅ pass

- 注入源=画像项（#210 单一数据源）：手改合并入列、ignored 过滤；cache raw 保持。
- **#211 回归**：topic ignore（语言偏好）→ 注入 Markdown 移除该项、restore 恢复；整组 ignore（test_fw|）→ 移除 Vitest；真机 ignored formatter 不在 user 注入（Prettier/Biome 仅保留在**项目画像自身项**，因用户 ignore 为 user 维度）。
- **项目**：items cache 优先（cache 值 `SQLite+FTS5（cache项）` 替代 labels 降级）；项目 topic ignore（技术栈）→ 排除该项、其余保留；项目 memoryId ignore 后注入 rows 未排除（P3-3 边角，实测 `stillHasPit:true`，不作 fail）。
- **回归**：`npm test`/`test:all`（隔离）exit 0（含 `profile-inject-markdown` 8 AC PASS）；#211/#210/#207/#204/#205/T101 相关套件通过；endpoints 44；DB schema `main167` vs `main168` **完全一致**；T101/PROFILE_DESC_PROMPT_VERSION=4。
- **旧探针差异（预期，非回归）**：AC1-11 旧探针 51/62（11 项=旧格式 `【用户画像】`/预算 120/240 与 clamp 120、prompt v4 等旧断言）；AC39 59/61（2 项=预期 endpoints 44）；#203 24/41（旧 #203/#210/#212 口径覆盖）。均属本批设计变更。
- **#207 语义变更（P3-10）**：注入=画像项 Markdown，不再与 `getProfile().paragraph` 逐字一致；UI 描述段仍保留 LLM/模板。按 #212 新规格接受。

### 2.3 真机数据与观察（P3，不作 fail）

- 真机快照注入（cwd=/app，600/600）：**contentChars=577**（user 346 / project 231）；user **7 行**（含 4 条手改：日志文档/沟通语言/技术选型/工程约定）且无 `[手改]`；weak 行末 `（待确认）`；无 ignored formatter（Prettier/Biome）；project **5 行来自 project items cache**（6 项中 1 项受剩余预算移除）；wrapped 保留警告/<profile>；user+project 合计 ≤600。
- **diag 真机现状**：`~/.dsh/memory/diag.log` 最新 `[profile/inject]` 仍是 2026-12-05 旧格式（部署后尚无首轮会话）→ 真实 Markdown diag 需用户发起一次会话后复核；隔离库用真实 `registerFirstTurnInjection` 已验证新 diag 字段（§2.1 AC1）。
- **P3 记录（不判 fail）**：预算计数不含标题/换行（contentChars 577 时 Markdown 正文另计）；首条超预算即停、user 首条超预算时 user 块省略；项目 memoryId ignored 边角；项目 fallback labels 口径；项目 cache 存在时不套项目 overrides；diag 未转义（内部日志；wrapped 已转义）；手改值含换行/已带（待确认）边角；ignored 过滤在 rank 后；配置注释旧 120/240（README 已更新）；**预算语义（合计 600，非各 600 合计 1200）**、**#207 注入≠描述段**、**#203 weak（待确认）口径**待产品确认。

## 三、缺陷与已知 P3

- **无新 bug**（本轮未发现 P0/P1/P2）。
- **bug #212 验证通过（build#49 / v0.16.8）**：已在 bug steps 追加 `[AI-测试员]` 验证结论，保持 `resolved/fixed(49)`，**未 close**（终态由用户）。
- **已知 P3**：见 §2.3（按任务不作 fail）。

## 四、需用户真机 / 目视

1. **真机会话**：在 0.16.8 上发起首轮会话（或下一会话），确认 `diag.log` 的 `[profile/inject]` 出现 `## 用户画像`/`## 项目画像 · app` 与 `- 主题：` 字段、userChars/projectChars/totalChars 为正文行字符且 ≤600（当前真机最新仍为旧格式）。
2. **真实浏览器 UI**：UI 描述段保留 LLM/模板（未变），注入已改 Markdown；确认前端展示/无异常（数据层与包装已验证）。
3. **预算语义产品确认**：画像合计 600（user 优先、project 剩余；索引 1200 不变，总 1800）；若需各 600（总 2400）需调 `PROFILE_TOTAL_BUDGET_CHARS`。
4. **#207/#203 口径产品确认**：注入=画像项 Markdown（与描述段分离）；weak（待确认）按用户最新 DSH-18 允许。

## 五、纪律声明

- 未修改产品代码/测试源码；未新建 build/tag/release；未绕过审查；未 close 任何 bug/task/story；未判「验收通过」。
- 测试数据隔离：全部探针/独立库在 `/tmp/t25/`（`[TEST]`）；未改 `/app` 真实 AGENTS.md；主库零写入（只读快照/查询）；未在测试机执行重启。
- testtask#25 状态保持 `doing`，desc 追加本轮执行记录；正式测试报告/终态由用户执行。
