---
doc: BUGS-RESOLVED-PENDING-CLOSE
zentao: 全部 resolved bug
version: v0.14.33 (build#22)
updated: 2026-11-29
owner: AI-测试员
---

# 待用户关闭的 Bug 清单（resolved）

**总计 98 条 resolved / 0 条 active / 29 条已 closed**

> 用途：用户逐个 close 的勾选清单。标注「✅已验证」的由 AI-测试员在报告中验证通过；其余为开发者已 resolve、测试员尚未逐一复验。

| 分类 | 条数 |
|---|---|
| UIUE/视觉 | 20 |
| 其他/基础设施 | 18 |
| 整理/合并/噪声 | 16 |
| 画像/LLM描述段 | 16 |
| 注入/召回 | 9 |
| R7 历史回填 | 9 |
| 审计/回滚/工具 | 4 |
| 锚点可编辑 | 3 |
| 安全 | 3 |

## UIUE/视觉（20 条）

| Bug | sev | 标题 | 验证 |
|---|---|---|---|
| #33 | sev2 | v0.4.9 真机：带参RPC端点全挂 — 命中测试"正在预演…"、详情抽屉"正在读取详情…"永久转圈（写操作/回滚连带不可用） |  |
| #35 | sev4 | 详情抽屉：固定为长期后按钮仍显示"固定为长期"，不随已固定状态变化（归档/恢复同） |  |
| #52 | sev3 | 诊断区空态残留✅图标，违反'纯文字不用图标'要求 |  |
| #53 | sev3 | 详情抽屉重复显示原始会话id串，与'被使用N次(跨M会话)'信息重复 |  |
| #63 | sev3 | [AI-审查] 原型 V4 空引用未复现为产品级回归：getElementById("projMeta") 返回 null、renderProjects 依赖的 | ✅ v0.14.25 复核 projMeta 引用=0 |
| #64 | sev4 | [AI-审查] UI 使用 emoji/图标：项目卡片 "📁"、记忆库筛选出现 ⚠噪声 等符号，违反用户"不要用图标，显示文字即可"要求 |  |
| #75 | sev2 | [AI-审查][复审] #64 未修完：列表 scope 列仍输出 "⚠噪声"，违反"不要用图标，显示文字即可" |  |
| #81 | sev4 | [AI-审查][复审] #75 未彻底：噪声提示文案仍含 ⚠；命中测试的 "✓ 注入" 徽章保留（属徽章非图标，需确认） | ✅ v0.14.25 复核 ⚠/✓注入 grep=0 |
| #82 | sev3 | 记忆面板一级页签「认知/全局洞察」旁不应显示数字角标 |  |
| #84 | sev2 | 「记忆整理」错误放在认知页签：设计要求在全局洞察底部「整合记录」卡片 |  |
| #85 | sev1 | UIUE 审计：界面大量暴露英文枚举/字段名（tombstone/correct/auto/batchId/mtm 等），违反“全中文人话”硬约束 |  |
| #87 | sev2 | UIUE 审计：全局洞察指标卡五项集合错误、趋势折线实/虚语义反转、诊断三组集合错误 | ✅ v0.14.25+UIUE 复核 趋势语义/诊断三组 |
| #88 | sev2 | UIUE 审计：命中测试模式信息架构不符——非表格、缺命中词内联高亮、缺状态列与汇总脚注 | ✅ v0.14.25 复核 mark 高亮 |
| #90 | sev2 | UIUE 审计：整理配置缺「自动整理」开关/触发条件，立即整理无预演，缺未读角标与整批回滚 | ✅ v0.14.25 复核 自动整理开关 |
| #91 | sev3 | UIUE 审计：空态/加载/错误文案不符合统一规范（暂无、加载中…、无重试、无动作） |  |
| #92 | sev2 | 全局洞察仍不符 vault 原型V4：指标副行/组头条数/诊断行结构/批量按钮/X轴N天前/就地抽屉等8项 | ✅ v0.14.25 复核 副行/组头/X轴/按钮 |
| #93 | sev2 | 全局洞察视觉样式全部丢失：趋势图/指标卡/诊断三组无底色无边框无圆角，按钮全变文字链接 | ✅ v0.14.25 复核 chart/dg 边框底色 |
| #94 | sev2 | 记忆整理整块视觉与交互全丢失：无卡片边框底色、6项交互未实现、立即整理非预演、报告展示不对 | ✅ v0.14.25 复核 integ/ih/setting |
| #97 | sev3 | [AI-审查] 自动整理阈值按“轮数”而非“新增记忆条数”计数：注释/原型写“累积30条新记忆”，实际每 30 次 turn/end 触发一次且计数器不持久化 |  |
| #98 | sev3 | [AI-审查] 详情抽屉 merged_from 的 JSON.parse 无容错：字段非法时渲染期抛异常导致抽屉整体渲染中断 |  |

## 其他/基础设施（18 条）

| Bug | sev | 标题 | 验证 |
|---|---|---|---|
| #34 | sev3 | 全局洞察显示"记忆服务暂不可用（getStats: unexpected input）"：无参端点 payload 多发 input（v0.5.8 疑似已修，待 |  |
| #37 | sev3 | 详情页「恢复」按钮对 archived 记忆无效：UI 显示恢复但后端 restore 只支持 tombstone（restore failed） |  |
| #38 | sev3 | T35 验收未达标：详情"来源会话/事件"缺会话标题+时间，[查看原文]降级为纯文字，事件序号恒为— |  |
| #43 | sev4 | [AI-审查] 详情命中历史：归档条目仍显示“用于回答/稳定性变化”，与曲线“命中后抬升”语义自相矛盾 |  |
| #44 | sev4 | [AI-审查] 命中历史“创建”条目归因错误：手动添加的记���也显示“会话中自动捕获” |  |
| #48 | sev3 | [AI-审查] 同步钩子内全量读取会话：20 万事件会话 turn/end 阻塞 161ms，且 snapshotEvents() 在 rc.1 已被标 @de |  |
| #49 | sev3 | T33 诊断清单看不到第三组「低价值」：面板 body 缺 overflow-y:auto 无法滚动 | ✅ v0.14.25 复核 body overflow-y:auto |
| #50 | sev3 | T37 衰减曲线刻度标签重叠：0% 与「90天」几乎同坐标互相遮盖 |  |
| #54 | sev2 | 记忆库内容超过一屏无滚动条：.dsh-memory__body 缺 overflow-y:auto，分页器与后续条目不可见 | ✅ v0.14.25 复核 body overflow-y:auto |
| #74 | sev2 | [AI-审查][复审] #59 修复未生效：descriptor 声明了 noise/merged_*，但 summarize() 仍未输出，strict co |  |
| #78 | sev3 | [AI-审查][复审] smoke 门禁盲区：不校验 descriptor result.create() 契约，导致 #74（listMemories 严格  |  |
| #79 | sev4 | [AI-审查][复审] #69 只补了后端：noiseSamples 已返回但 UI 未展示，用户仍看不到待调优样本 |  |
| #80 | sev3 | [AI-审查][复审] tsconfig.client.json 出现重复键 noEmit（新增行与既有行重复），且新 import 依赖 allowImpor | ✅ v0.14.25 复核 noEmit 仅1处 |
| #101 | sev3 | [UI] 命中趋势图随窗口宽度失真：固定 viewBox 导致字号/线宽等比缩放 | ✅ v0.14.11 静态验证 viewBox 动态 |
| #108 | sev4 | [AI-审查] setLlmRoute 在“仅内存生效”兜底时仍返回 ok:true：前端提示保存成功但重启静默回退（无 persisted 字段） |  |
| #110 | sev4 | [AI-审查][复审] #103 残留：patch 写入未给 YAML 值加引号（123/true/null 会解析成非字符串→下次启动配置校验失败）；白名单拒 |  |
| #111 | sev4 | [AI-审查][复审] setLlmConsolidate/setLlmRoute 在 patch 未命中 entry（未写入）时仍返回 persisted:t |  |
| #122 | sev4 | [AI-审查] #91 回归：记忆库错误态「重试」错接 loadInsights（应 loadList），列表不会重新加载；与 InsightsView 两处接 | ✅ v0.14.32 复验 InsightsView→loadInsights |

## 整理/合并/噪声（16 条）

| Bug | sev | 标题 | 验证 |
|---|---|---|---|
| #40 | sev3 | [AI-审查] memory_add 工具不复用去重：同文本重复写入生成 2 条，违反 story #6“语义等价合并” |  |
| #56 | sev2 | 整理报告只给数字且缺锚定补全/噪声识别/待确认三组，10/16 记忆被 skip（违反 SPEC §6.5.3 五组齐全） | ✅ v0.14.25 复核 五组齐全 |
| #59 | sev2 | [AI-审查] 面板无法显示噪声/已合并痕迹：typert strict codec 把 noise / merged_into / merged_from 全 |  |
| #60 | sev2 | [AI-审查] 合并不可回滚：合并写入 merged_from/merged_into 与两项审计，但 rollback 不支持合并撤销，也无法清空来源字段（S |  |
| #62 | sev3 | [AI-审查] 详情命中历史对已归档/已合并记忆显示"用于回答+稳定性提升"且曲线在图例上写"命中后抬升"，与"已失效不参与召回"矛盾（DSH-18 §6 第7 |  |
| #65 | sev3 | [AI-审查] 列表"整理筛选"两个分支恒空：前端按 r.noise/r.merged_* 过滤，但 RPC 已剥离这些字段（与 #59 同源，前端侧缺陷） |  |
| #67 | sev2 | [AI-审查] 噪声三不中的"不参与整理"不完整：整理模块对噪声记忆仍会做锚定补全写入（spec §4.4 第三项） |  |
| #69 | sev4 | [AI-审查] 噪声样例队列只写不读：markNoise 写入 noise_samples，但没有任何"层1规则调优"回读或导出（§4.3 第3步） |  |
| #70 | sev3 | [AI-审查] 定时整理配置的读写端点不存在：getConsolidationConfig/setConsolidationConfig 无 descripto |  |
| #73 | sev3 | [AI-审查] 噪声层1正则与 SPEC 不完全等价：疑问句"吗/呢"被限定句尾、残句规则过宽误拦正常叙述（§4.1 第3/4条） |  |
| #96 | sev2 | [AI-审查] 整理能力开关在后端被忽略：关掉「语义合并/锚定补全」后 runConsolidation 仍执行并写库，自动整理（默认开启）会静默合并记忆（违反 |  |
| #104 | sev2 | [AI-审查] 整理预览串行 50 次 LLM 调用（实测 30 条记忆→50 次，真实 1~2s/次≈50~100s）：面板「查看整理清单」长时间挂起/必超等 |  |
| #105 | sev3 | [AI-审查] 面板两步流程丢失 LLM 合并表述：applyConsolidate 只 tombstone+留痕，不写回 mergedText（自动路径会写， |  |
| #106 | sev2 | [AI-审查] 自动整理默认开启且复用 llmProfile 开关：后台每 30 条新记忆静默发起最多 70 次模型调用（成本/隐私未经明确同意；开关语义被混用 |  |
| #109 | sev3 | [AI-审查] #104/#106 修复后 LLM 整理能力在面板完全不可达：applyConsolidate 无 caller、预览无 mergedText、 |  |
| #112 | sev3 | [AI-审查][复审] LLM 整理开关对自动整理非即时生效：面板开关只写 patch+实例 override，index.ts 自动整理读 apply 时静态 |  |

## 画像/LLM描述段（16 条）

| Bug | sev | 标题 | 验证 |
|---|---|---|---|
| #57 | sev2 | 删除/合并记忆后画像未自动重算并提示：前端缺 refreshProfile 接线（SPEC T13） |  |
| #58 | sev2 | T67 验收未验证：项目画像 scope=project 数据链路无任何测试用例覆盖即标 done | ✅ A+B 双证（resolveMemoryScope+smoke+真机#229） |
| #61 | sev3 | [AI-审查] 画像"待确定"判定不符合 SPEC：两个值各在 2 个会话出现时仍标 strong，矛盾未驱动 pendingConfirm，确认抽屉不可达（A |  |
| #66 | sev3 | [AI-审查] 项目画像未实现：getProfile 恒返回 projects:[]，无 project 槽位聚合、无多项目排序/折叠、"展开全部"缺失（DSH |  |
| #68 | sev3 | [AI-审查] 画像忽略/编辑后 UI 不刷新且无自定义 hook：profileEdit/profileIgnoreSlot 走 gateway 但客户端 G |  |
| #71 | sev2 | [AI-审查] 详情抽屉 8 区块不全：缺"相关（所属画像/合并关系可展开看原文）"，且标签与 SPEC §6 不一致（AC T9/T17） |  |
| #72 | sev3 | [AI-审查] 详情抽屉/刷新与 SPEC §2.6 不一致：手动刷新按钮与"画像已更新 N 项"提示缺失，删除/归档后不自动重算画像 |  |
| #76 | sev3 | [AI-审查][复审] #68 未修完：getConsolidationConfig/setConsolidationConfig 未进客户端路由表，定时整理配 |  |
| #77 | sev3 | [AI-审查][复审] 项目画像实现降级：只输出 tech_stack，known_pit 用首40字截断；无多项目排序/折叠/"展开全部"（#66 部分修复） |  |
| #83 | sev2 | 用户画像/项目画像未按原型V4实现：无卡片/描述段标签/槽位行/状态徽章，生成内容带自造前缀 | ✅ v0.14.25 复核 card-h/slotlist/slotrow |
| #99 | sev3 | [AI-审查] UI 仍有 3 处 emoji（👤 用户画像 / ⚠ 矛盾 / ✓ 无此类记忆）：与用户"不要用图标，显示文字即可"的明示要求冲突（详情抽屉已合 |  |
| #102 | sev2 | [AI-审查] T72 画像描述段 LLM 真机永不生效：直接访问 this.ctx.llm 但 inject 未声明 llm，被 Cordis proxy 拒 |  |
| #113 | sev2 | T72 画像描述段：weak 槽位未标注「（待确认）」（缓存命中绕过校验） | ✅ v0.14.22 验缓存校验；v0.14.23 模板另修(#114) |
| #114 | sev2 | [AI-审查][复审] #113 修复不完整：模板兜底仍无「（待确认）」（且长度 11 过不了自身校验）、getProfile 仍复���未校验缓存 —— we |  |
| #115 | sev4 | [AI-审查][复审] 空画像/空项目模板不合规：以「；」开头且 13/16 字（<20 下界，过不了 validate），面板无条件渲染该半截文案 |  |
| #123 | sev4 | [AI-审查] #77 部分修复：项目画像槽位仍缺「已知陷阱」（lesson 只进描述段 pits，slots 只有技术栈/团队约定；该 bug 可标 reso | ✅ v0.14.33 复验 slots 含已知陷阱 |

## 注入/召回（9 条）

| Bug | sev | 标题 | 验证 |
|---|---|---|---|
| #9 | sev2 | 首轮注入未生效：真机 injections 恒为 0，隔离环境逻辑正常，根因待运行时定位 |  |
| #36 | sev1 | v0.5.9 注入消息格式错误：textSnapshot 缺 content[] 致每轮 turn error "content is not iterable |  |
| #39 | sev3 | T36 验收未达标：命中历史缺"会话"与"创建"结果类型，时间线只有 用于回答/仅召回 |  |
| #41 | sev3 | [AI-审查] overlap() 分母口径错误：querySim 系统性偏高，污染注入排序与精确率指标 |  |
| #42 | sev3 | [AI-审查] overlap() 分母口径错误：querySim 系统性偏高，污染注入排序与精确率指标 |  |
| #45 | sev4 | [AI-审查] memory_search 结果文本只转义 <，未转义反斜杠（与注入侧规则 5 标准不一致） |  |
| #47 | sev2 | [AI-审查] 已用判定过松：最长 token 启发式把“顺带提到”误判为“实际使用”，无用于回答也强化（违反防偏差规则 6） |  |
| #55 | sev1 | noise=1 的 active 记忆仍进入 recall 注入候选：searchByText 缺 noise=0 过滤（违反 SPEC §4.4） |  |
| #103 | sev1 | [AI-审查] T76 setLlmRoute 把 provider/model 原样写入 cordis.patch.yml：可 YAML 注入任意 entry |  |

## R7 历史回填（9 条）

| Bug | sev | 标题 | 验证 |
|---|---|---|---|
| #117 | sev2 | R7 导入预览不诚实：预览 candidates=15 实际 added=6（preview 未模拟批次内去重） | ✅ v0.14.33 复验 预览15=实际15 |
| #118 | sev2 | [AI-审查] R7 zstd 兜底只解压首帧：真实会话文件为多帧（80 帧），只读到 header → 平台服务缺失时导入静默 0 候选（实测 27 会话/2 | ✅ v0.14.33 复验 多帧 zstd 5/5 |
| #119 | sev2 | [AI-审查] R7 导入 O(n²)+阻塞事件循环：6000 候选实测 141 秒且 10ms 定时器 0 次触发（进度轮询无法响应，T47「不锁界面」不满足 | ✅ v0.14.33 复验 并发不阻塞/进度可观测 |
| #120 | sev3 | [AI-审查] R7 预览「噪声过滤数」结构性恒为 0：noiseGate 已在 extractCandidates 先过滤，import 层 filtered | ✅ v0.14.33 复验 filtered=18 真实 |
| #121 | sev4 | [AI-审查] R7 记账写放大：imported_sessions 每次 capture 都整数组 JSON 读改写 meta（实测 1 万会话后 1.8ms |  |
| #124 | sev2 | [AI-审查][复审] getImportStatus 全量读事件：真实 27 会话实测 3.7~4.3 秒/峰值 400MB，面板每次打开+导入期 600ms | ✅ v0.14.33 复验 52ms（原 3.7s） |
| #125 | sev3 | [AI-审查][复审] #121 迁移缺失：imported_sessions 改为独立表但未搬旧 meta 数组 → 从 v0.14.30 升级后已导入记录清 | ✅ v0.14.33 复验 表有数据+旧键清理 |
| #126 | sev3 | [AI-审查][复审] #119 残余：导入写入逐条独立事务（6000 条仍 29.8s≈5ms/条），且写入阶段进度停在 100% —— 建议 addMany | ✅ v0.14.33 复验 written===added |
| #127 | sev2 | getImportStatus 与 previewImport 会话集合不一致（37 vs 29）：导入后入口永不消失，T49 不成立 | ✅ v0.14.33 复验 status===preview 同口径 |

## 审计/回滚/工具（4 条）

| Bug | sev | 标题 | 验证 |
|---|---|---|---|
| #21 | sev3 | P2-x 审计回滚按“当前行”快照 & 忽视审计时刻：连续 rewrite 后回滚任意一条 history 均得到最后版本 |  |
| #22 | sev3 | P2-x 审计回滚不落时刻：rollback 依旧用 before 快照，且多条 rewrite 后回滚到“最早一次”得到最新版本 |  |
| #46 | sev3 | [AI-审查] Agent 工具路径写操作无审计：memory_forget/pin/correct/memory_add 不写 audit_log，且不可回滚 |  |
| #51 | sev3 | memory_add 工具新增记忆 origin=auto 但审计=manual：数据行与审计 origin 不一致 |  |

## 锚点可编辑（3 条）

| Bug | sev | 标题 | 验证 |
|---|---|---|---|
| #86 | sev2 | UIUE 审计：详情抽屉九区块结构大面积缺失（噪声条/基本信息/使用情况/按批次查看/文件锚点编辑/确认弹窗） |  |
| #89 | sev2 | UIUE 审计：记忆库工具栏缺「全部锚点」筛选，列表列结构与汇总 note 不符，状态列显示 tombstone |  |
| #116 | sev2 | 锚点字段未暴露给面板：memorySchema/summarize 缺 anchor_file/anchor_topic，strictCodec 剥离导致 UI | ✅ v0.14.30 复验 API 可读回 anchor |

## 安全（3 条）

| Bug | sev | 标题 | 验证 |
|---|---|---|---|
| #95 | sev1 | [AI-审查] 存储型 XSS：记忆库浏览模式把记忆原文未经转义注入 dangerouslySetInnerHTML，含 <img onerror> 的记忆会在 |  |
| #100 | sev4 | [AI-审查] XSS 回归测试未接入默认测试入口：test/render-xss.mjs 已新增但 pnpm test 只跑 smoke.mjs，守卫不会自动 |  |
| #107 | sev3 | [AI-审查] diag 的 /tmp 镜像未设 0600（实测 0644 world-readable）且记录用户首轮提示词片段，违反规则 8 文件 0600 |  |

## 建议关闭顺序

1. **先关已验证（26 条）**：见上表 ✅ 标记，证据充分，可直接 close
2. **再关 R7/UIUE 批次**：v0.14.29~v0.14.33 连续修复，可按 build 批次整批关
3. **最后关早期审查类（#9~#48）**：多为 v0.5.x 遗留，建议抽查 2~3 条后再关

## 说明

- 本清单不含 active bug（当前为 0）
- 关闭动作只能由用户执行；AI-测试员未 close 任何 bug
- 若关闭时发现某条实际未修复，请 reopen 并附现象，我立即复验