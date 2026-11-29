# BUILDS — 构建清单

> 构建名 = 版本号（如 v0.5.13）。建 build 前必须已有 AI 审查报告且结论允许。
> 状态权威在禅道 build 对象；本表为本地清单。

| build | 日期 | 关联 story | 审查报告 | 产物 tgz | 测试单 | 备注 |
|---|---|---|---|---|---|---|
| v0.5.14 | 2026-11-22 | #14/#17 | **docs/review/REVIEW-2026-11-22-T18-20.md**（[AI-审查] 有条件通过，门禁放行；历史 REVIEW-2026-11-21 针对 v0.4.1，不可作本 build 依据） | artifacts/dsh-memory-0.5.14.tgz | test/UI-TASKS-T30-T37-REPORT.md | tag v0.5.14 已打；bug#38/#39 修复；审查遗留 A1~A5 → bug #40/#41/#43/#44/#45 |
| v0.5.15 | 2026-11-22 | 全部 | REVIEW-2026-11-22-T18-20 放行 + 审查问题全量修复（#40/#41/#43/#44/#45/#46/#47/#48） | artifacts/dsh-memory-0.5.15.tgz | — | tag v0.5.15 |
| v0.5.16 | 2026-11-22 | 全部 | 同上 + getVersion 改 readFileSync 直读（修 require cache 版本漂移，门禁3） | artifacts/dsh-memory-0.5.16.tgz | testtask#1（build#2） | tag v0.5.16；**当前待测版本** |
| v0.6.0 | 2026-11-25 | #9/#27 | TECH-R6（方案审核通过）+ smoke T38/T39 断言 | artifacts/dsh-memory-0.6.0.tgz | — | T38 可重建性判据 + T39 索引摘要注入/memory_get（批次1/2） | tag v0.6.0-beta1 |
| v0.6.1 | 2026-11-25 | #33 | smoke T40 三级证据断言 | artifacts/dsh-memory-0.6.1.tgz | — | T40 三级证据：中证据1.15封顶/强证据重置（批次3） | tag 未打 |
| v0.6.2 | 2026-11-25 | #40 | smoke T41 断言 | artifacts/dsh-memory-0.6.2.tgz | — | T41 导航表征（批次4） | tag v0.6.2 |
| v0.6.3 | 2026-11-26 | #42~#45 | smoke R6 全 AC 断言 | artifacts/dsh-memory-0.6.3.tgz | — | T42~T45 R6 离线整合模块（批次5） | tag v0.6.3；禅道 build 对象已建 |
| v0.6.4 | 2026-11-25 | #42 | 修复 inject 'session'→'sessions'（fiber FAILED 面板瘫痪回归） | artifacts/dsh-memory-0.6.4.tgz | — | tag v0.6.4 | 热修复 |
| v0.6.5 | 2026-11-25 | — | bug#49/#54 同根因 CSS overflow | artifacts/dsh-memory-0.6.5.tgz | — | body overflow-y:auto + min-height:0 | bug#49/#54 待验证 |
| v0.7.0 | 2026-11-25 | #30/#31 | 噪声门禁 5/5（test/noise-gate.mjs）+ 画像聚合 smoke | artifacts/dsh-memory-0.7.0.tgz | — | Sprint2 批次1：T46 门禁/T47 排除/T48 聚合/T53 合并字段 + INSERT 对齐修复 | 
| v0.7.1 | 2026-11-25 | #30/#31 | **test/profile-aggregate.mjs PASS**（T49 单测）+ T49 证据 | artifacts/dsh-memory-0.7.1.tgz | 待提测（docker restart 后） | tag v0.7.1；**当前待测版本**；T56/T57 核对完成 + T57 补今天R红点/S值/偏好标注 | AI-审查结论待出 |
| v0.7.2 | 2026-11-26 | #30~#32 | bug#49~#55 修复（7 项 UI/链路缺陷）+ 前端端点表对齐 | artifacts/dsh-memory-0.7.2.tgz | testtask#1 回归 | tag v0.7.2；**当前待测版本**（docker restart 生效） |
| v0.9.2 | 2026-11-26 | #30~#32 | 原型V4 UI 行为基准对齐（8 类：顶部按钮/Tab徽标/toast撤销/标记噪声/整理折叠/整理筛选/表格标记/示例提示） | artifacts/dsh-memory-0.9.2.tgz | testtask#1 | tag v0.9.2；**当前待测版本**（docker restart 生效） |
| v0.10.0 | 2026-11-26 | #30~#32 | REVIEW-2026-11-26-Sprint2 不通过→全量 14 项修复（A1~A14，bug#59~#73），**待 [AI-审查] 复审** | artifacts/dsh-memory-0.10.0.tgz | testtask#1 | tag v0.10.0；dsh-harness-test 已部署；build create 待复审放行 |
| v0.10.1 | 2026-11-26 | #30~#32 | 复审修复轮：#74 summarize回归(listMemories全挂) / #76 端点单一来源 / #75 / #79 / #72 / #78 契约断言 | artifacts/dsh-memory-0.10.1.tgz | testtask#1 | tag v0.10.1；**当前待复审版本**（docker restart 生效） |
| v0.10.2 | 2026-11-26 | #30~#32 | **REVIEW-2026-11-26-Sprint2-recheck3（approved，12/12 PASS）**；放行条件 #80/#81 落地 | artifacts/dsh-memory-0.10.2.tgz | **testtask#3（主提测）** | tag v0.10.2；**当前待测版本**（docker restart 生效） |
| v0.11.1 | 2026-11-26 | #30~#32 | 用户反馈 4 项修复：画像按原型V4重写（card/desc/tagrow pill/slotrow/weakbox 三选一）+ ×移除 | artifacts/dsh-memory-0.11.1.tgz | — | tag v0.11.1 |
| v0.11.2 | 2026-11-26 | #30~#32 | 默认展示认知页签 | artifacts/dsh-memory-0.11.2.tgz | — | tag v0.11.2；**当前待测版本**（docker restart 生效） |
| v0.11.5 | 2026-11-26 | #30/#31 | 项目画像空态改数据驱动（currentWorkspace 真实数据，删 demoProjects 假数据） | artifacts/dsh-memory-0.11.5.tgz | — | tag v0.11.5；**当前待测版本** |
| v0.11.6 | 2026-11-26 | #30~#32 | toast 按原型对齐（fixed 底部居中「画像已重新计算」）+ header 三按钮恢复 | artifacts/dsh-memory-0.11.6.tgz | — | tag v0.11.6；**当前待测版本** |
| v0.11.7 | 2026-11-26 | #30~#32 | 用户反馈：交互面板恢复（纠正/新增完整交互）+ toast 时序修复（1600ms+transition） | artifacts/dsh-memory-0.11.7.tgz | — | tag v0.11.7；**当前待测版本** |
| v0.11.8 | 2026-11-26 | #30~#32 | header 移除重复刷新按钮（原型：刷新只在用户画像 card-h；列表筛选旁的列表刷新保留） | artifacts/dsh-memory-0.11.8.tgz | — | tag v0.11.8；**当前待测版本** |
| v0.11.9 | 2026-11-26 | #30~#32 | 记忆库对齐原型V4：筛选中文/表头6列/行双行稳定性+操作列/尾注统计/去层级筛选与重复新增 | artifacts/dsh-memory-0.11.9.tgz | — | tag v0.11.9；**当前待测版本**（docker restart 生效） |
| v0.12.0 | 2026-11-26 | #30~#32 | T88 命中测试对齐原型V4（TestBar蓝底tbar/双模式表格/得分命中词列/会注入徽章/hl高亮） | artifacts/dsh-memory-0.12.0.tgz | testtask#3 | tag v0.12.0；**当前待测版本**（docker restart 生效） |
| v0.12.2 | 2026-11-26 | #30~#32 | **原型V4 CSS 全量对齐**：159 条原型规则逐条翻译为 dsh-memory__ 命名空间（暗色模式/色值内联），JSX 类名映射原型命名——UI 视觉唯一权威 = 原型 HTML | artifacts/dsh-memory-0.12.2.tgz | testtask#3 | tag v0.12.2；**当前待测版本**（docker restart 生效） |
| v0.12.3 | 2026-11-27 | — | **热修复：回滚 v0.12.2 原型 CSS 注入**（页面级布局污染宿主 + 硬编码浅色破坏深色主题）；恢复 v0.12.1 视觉。教训：原型 CSS 是独立页面样式，不可整段移植到嵌入式面板 | artifacts/dsh-memory-0.12.3.tgz | — | tag v0.12.3；**当前待测版本** |
| v0.12.5 | 2026-11-27 | — | 记忆库原型对齐批次2：类型筛选中文/搜索placeholder/tir色底/hover+sel/尾注双态/测试空态（27项清单清空） | artifacts/dsh-memory-0.12.5.tgz sha 812e1524 | — | tag v0.12.5；**当前待测版本**（docker restart 生效） |
| v0.12.6 | 2026-11-27 | — | TestBar 结构逐字对齐原型V4（textarea直挂/按钮行/主次按钮类/脚注/删recent块/删多余刷新） | artifacts/dsh-memory-0.12.6.tgz | — | tag v0.12.6；**当前待测版本**（docker restart 生效） |
| v0.12.7 | 2026-11-27 | — | 用户反馈3项：.ms 两态始终显示(data-on)/筛选两态共用/panel 容器框感(圆角+边框+白底+阴影+暗色) | artifacts/dsh-memory-0.12.7.tgz | — | tag v0.12.7；**当前待测版本** |
| v0.12.8 | 2026-11-27 | — | 详情抽屉八区块对齐原型openDetail（噪声条/内容编辑/基本信息dl/来源/使用情况/衰减曲线/命中历史tl/相关/操作）+ drawer原型CSS逐字 | artifacts/dsh-memory-0.12.8.tgz | — | tag v0.12.8；**当前待测版本**（docker restart 生效） |
| v0.12.9 | 2026-11-27 | — | toolbar 控件尺寸对齐原型75-76行（select/input 13px+6/9padding+7px圆角+input flex:1） | artifacts/dsh-memory-0.12.9.tgz | — | tag v0.12.9；**当前待测版本**（docker restart 生效） |
| v0.12.10 | 2026-11-27 | — | tbar 蓝底圆角容器恢复（原型95行）+ 尾注移表格下方（listNote 位置）+ 双态互斥 | artifacts/dsh-memory-0.12.10.tgz | — | tag v0.12.10；**当前待测版本**（docker restart 生效） |
| v0.12.11 | 2026-11-27 | — | tbar 容器规则真正落盘（上轮 replace 目标串失配未写入——写入后必验 dist） | artifacts/dsh-memory-0.12.11.tgz | — | tag v0.12.11；**当前待测版本**（docker restart 生效） |
| v0.12.12 | 2026-11-27 | — | 搜索框真根因：JSX input 缺 type="text"（CSS input[type=text] 选择器从未匹配——尺寸样式从未生效）+ 上方残留尾注删除 | artifacts/dsh-memory-0.12.12.tgz | — | tag v0.12.12；**当前待测版本**（docker restart 生效） |
| v0.12.13 | 2026-11-27 | — | 面板作用域 box-sizing:border-box（原型 * 规则的面板安全版）——textarea/表格 width:100%+padding 超宽根因 | artifacts/dsh-memory-0.12.13.tgz | — | tag v0.12.13；**当前待测版本**（docker restart 生效） |
| v0.12.14 | 2026-11-27 | — | 衰减曲线轴标对齐原型（纵轴"记住的概率"无箭头图内左上 / 横轴"距上次复习天数（0 → 90）"居中 / 删自造"记住的概率→"） | artifacts/dsh-memory-0.12.14.tgz | — | tag v0.12.14；**当前待测版本**（docker restart 生效） |
| v0.12.15 | 2026-11-27 | — | 「预演召回」按钮字重对齐原型（移除自加 font-weight:600——中文加粗视觉显大） | artifacts/dsh-memory-0.12.15.tgz | — | tag v0.12.15；**当前待测版本**（docker restart 生效） |
| v0.12.16 | 2026-11-27 | — | 命中词高亮真正生效：hl() HTML 经 dangerouslySetInnerHTML 注入（React 默认转义是裸 <mark> 文字的根因）；噪声/合并标记并入同 td | artifacts/dsh-memory-0.12.16.tgz | — | tag v0.12.16；**当前待测版本**（docker restart 生效） |
| v0.12.17 | 2026-11-27 | — | T20~T23 预演二态切换（togglePreview 双态/清除留态/输入保留/onChange 自动复位，原型逐字） | artifacts/dsh-memory-0.12.17.tgz | — | tag v0.12.17；**当前待测版本**（docker restart 生效） |
| v0.12.18 | 2026-11-27 | — | 删预演态自加分组渲染块（命中/未进入 topK 两组标题+卡片）——原型预演态仅同一张双模式表格 | artifacts/dsh-memory-0.12.18.tgz | — | tag v0.12.18；**当前待测版本**（docker restart 生效） |
| v0.12.19 | 2026-11-27 | — | 「示例」按钮只填入查询语句（原型 onclick 仅赋值，不自动预演）——修复填入后按钮立即变清除预演 | artifacts/dsh-memory-0.12.19.tgz | — | tag v0.12.19；**当前待测版本**（docker restart 生效） |
| v0.13.0 | 2026-11-28 | — | 全局洞察增强：诊断组空隐藏(噪声例外)/批量删除+归档动态/10秒撤销/自动整理开关/报告「已跳过」标注/ConsolidationSection 结构重写 | artifacts/dsh-memory-0.13.0.tgz sha d8709398 | — | tag v0.13.0；**当前待测版本**（docker restart 生效） |
| v0.13.1 | 2026-11-28 | — | bug#93 视觉样式（chart/met/dg三组/bt按钮）+ bug#87 趋势语义与网格 + bug#92 副行/N天前 + bug#94 integ CSS | artifacts/dsh-memory-0.13.1.tgz sha e9cdefb9 | — | tag v0.13.1；**待测试人验证**（docker restart 生效） |
| v0.14.0 | 2026-11-28 | — | bug#93 趋势 viewBox 720×190 不压扁 + bug#94 记忆整理按原型重写（integ/ih/ib/setting/sw + 预演双阶段 + 后端 dryRun apply 参数） | artifacts/dsh-memory-0.14.0.tgz sha 05ad441a | — | tag v0.14.0；**待测试人验证**（docker restart 生效） |
| v0.14.1 | 2026-11-28 | — | 整理区 setting 行字号/颜色污染修复（全局 lb 10px uppercase 覆盖 → 独立类 st-lb/st-ds） | artifacts/dsh-memory-0.14.1.tgz | — | tag v0.14.1；**待测试人验证**（docker restart 生效） |
| v0.14.2 | 2026-11-28 | — | 自动整理默认开启（原型 data-on=true）+ turn/end 自动触发整理（累积 30 条） | artifacts/dsh-memory-0.14.2.tgz | — | tag v0.14.2；**待测试人验证**（docker restart 生效） |
| v0.14.3 | 2026-11-28 | — | 提示1 两步流程：查看清单(只读)→勾选→执行(N项)+10s撤销；删预演旧按钮 | artifacts/dsh-memory-0.14.3.tgz | — | tag v0.14.3；**待测试人验证**（docker restart 生效） |
| v0.14.4 | 2026-11-28 | — | 提示2 图表规范：viewBox 720×230、无 preserveAspectRatio=none、chart svg 去 max-height、衰减曲线同步 | artifacts/dsh-memory-0.14.4.tgz | — | tag v0.14.4；**待测试人验证**（docker restart 生效） |
| v0.14.5 | 2026-11-28 | — | 提示1②补全：整理清单逐项勾选（原型 .integChk）→ 只执行勾选项（新 RPC applyConsolidate：review/archive/merge/anchor 逐项 audit，auditIds 供 10s 撤销 rollback）+ bug#92-8 详情抽屉就地打开不切视图 | artifacts/dsh-memory-0.14.5.tgz sha 7f5721583a108646 | testtask#4（build#7） | tag v0.14.5；**待测试人验证**（docker restart 生效） |
| v0.14.6 | 2026-11-28 | — | 审查 A1~A5 修复：#95 XSS（去 dangerouslySetInnerHTML，纯 React children/片段高亮+render-xss 渲染回归）/#96 整理开关后端生效（runConsolidation+applyConsolidate）/【#97 自动整理按新增记忆条数+锚点持久化】/#98 merged_from 安全解析/#99 去 emoji | artifacts/dsh-memory-0.14.6.tgz sha 6eb72df5a08e720e | build#8 / testtask#4（审查依据 REVIEW-2026-11-28-v0.14.6 approved） | tag v0.14.6；门禁2 放行；docker restart 生效 |
| v0.14.7 | 2026-11-28 | — | T72 画像描述段 LLM 生成（DSH-18 §2.4.3/2.4.4 提示词逐字、5s 超时、输出校验、source_digest 缓存、失败静默模板兜底）；UI 只替换描述段文字（项目卡补原型 desc 段） | artifacts/dsh-memory-0.14.7.tgz sha 7a45ffbef751d068 | — | tag v0.14.7；**待 [AI-审查] 后建 build**；docker restart 生效 |
| v0.14.8 | 2026-11-28 | — | Bug#101 图表字线失真修复：趋势图 viewBox 1000×210（≈实际宽 1:1，消除 1.41x 放大）、padL46/padR14/padT26/padB30、刻度10px/图例10.5px、命中率线1.6、召回虚线1.2(4 3,.22)、圆点r2(1.3)、网格.07/基线.16、面积.05；衰减曲线 viewBox 宽 520 与 CSS 对齐、线宽1.6、字号10 | artifacts/dsh-memory-0.14.8.tgz sha 7fd6b94162698267 | — | tag v0.14.8；**待 [AI-审查] 后建 build**；docker restart 生效 |
| v0.14.9 | 2026-11-28 | — | 删除认知页作者自加的说明行「项目 = DSH 工作区（Workspace），不是会话；支持多项目并列。」（原型 V4/DSH-18 无该独立 UI 文案；原型仅空态 .warn 有类似句）；其余文案不变 | artifacts/dsh-memory-0.14.9.tgz sha ac9e5bf49264d959 | — | tag v0.14.9；**待 [AI-审查] 后建 build**；docker restart 生效 |
| v0.14.10 | 2026-11-28 | — | Bug#101 再修复：viewBox 改动态（ResizeObserver 测容器实际宽，1:1 渲染，字号/线宽不随窗口缩放；趋势图 H=210 固定、下限320；衰减曲线同原则、去 CSS max-width） | artifacts/dsh-memory-0.14.10.tgz sha 081da96311b02d58 | — | tag v0.14.10；**待 [AI-审查] 后建 build**；docker restart 生效 |
| v0.14.11 | 2026-11-28 | — | #102 修复：T72 LLM 描述段改 `ctx.get('llm')`（Cordis reflect.get 豁免 inject；直接读 this.ctx.llm 会被拒→恒模板）+ smoke 增真实 Cordis 兄弟服务提供者回归（含 end-to-end source=llm） | artifacts/dsh-memory-0.14.11.tgz sha 7322edcd07f38b88 | build#9 / testtask#5（审查依据 REVIEW-2026-11-28-v0.14.11 approved；testtask#4 保留为 v0.14.6 历史） | tag v0.14.11；门禁2 放行；docker restart 生效 |
| v0.14.12 | 2026-11-28 | — | v0.14.11 测试反馈跟进：A1 审查建议落地（ctx.get('llm') 去 strict=false）；新增 LLM 真机诊断 probeLlm（启动写 diag.log：llm 服务/已注册 provider/宿主默认模型/最终路由/是否注册）+ generateProfileParagraph start/ok/error/cache 埋点（不暴露给 UI） | artifacts/dsh-memory-0.14.12.tgz sha 32fae8f3e5d9e32e | — | 自提测/诊断版：用于定位 T72 LLM 环境 blocked；待诊断后按需转正式提测 |
| v0.14.13 | 2026-11-28 | — | T73/T74/T75/T62：整理能力 LLM 化（§2.11 四个调用点，purpose/memory-verify·merge·anchor·noise；5s 超时+JSON校验+防编造+失败降级+开关关闭零调用；合并写回最佳表述并可回滚；噪声层2标记 noise=1）；新增 llm-call/llm-guard/llm-prompts 模块 | artifacts/dsh-memory-0.14.13.tgz sha 6950d26a8d663333 | — | tag v0.14.13；**待 [AI-审查] 后建 build**；docker restart 生效 |
| v0.14.14 | 2026-11-29 | — | T76 AI 模型设置：Config schema 改 volatile（settings 可写）+ RPC getLlmOptions/setLlmRoute（三级来源：手动>DSH默认>none；providers/models 来自 llm.listProviders/listModels 不硬编码）+ 认知 Tab 底部折叠单元（收起显当前/展开可切换/影响范围5点） | artifacts/dsh-memory-0.14.14.tgz sha 7dde08fd5b4c8c5d | — | tag v0.14.14；**待 [AI-审查] 后建 build**；docker restart 生效 |
| v0.14.15 | 2026-11-29 | — | T76 修复：手动指定无法选中——radio 改本地选中态（先选中再保存、失败回退）；listModels 为空时用 defaultRoute/custom 兜底 model；getLlmOptions 增加 llm/options 诊断、setLlmRoute 增加 settings 成功/失败 diag；无可用模型时给明确错误提示 | artifacts/dsh-memory-0.14.15.tgz sha 245159f4455724d7 | — | tag v0.14.15；**待 [AI-审查] 后建 build**；docker restart 生效 |
| v0.14.16 | 2026-11-29 | — | T76 手动指定跳回默认修复：setLlmRoute 成功后进程内记住 manualRoute（不依赖 volatile 传播时序）；getLlmOptions 立即返回 manual；+ settings 写入校验 diag（llm/settings-verify） | artifacts/dsh-memory-0.14.16.tgz sha b4762e1a7cad8d3c | — | tag v0.14.16；**待 [AI-审查] 后建 build**；docker restart 生效 |
| v0.14.17 | 2026-11-29 | — | T76 真机根因修复：patch 注入 entry 的 settings.update 被宿主拒绝（"overridden by a home patch"）→ setLlmRoute 改走 config-editor.edit(entry, change) 写回 profile patch（cordis.patch.yml）；settings.update 仅兜底；加 llm/settings-saved/error/unsupported diag | artifacts/dsh-memory-0.14.17.tgz sha fb3c51334bc310e1 | — | tag v0.14.17；**待 [AI-审查] 后建 build**；docker restart 生效 |
| v0.14.18 | 2026-11-29 | — | T76 重连事故修复：不再用 configEditor.edit（对 insert entry 会写错到下一个 top-level entry → 重复 typert-gateway → 网关重载 → dsh web 重连）；改为 src/patch-edit.ts 定向编辑 profile patch 文本（只改 dsh-memory 自己 config，不触发 loader reconcile）；已修复测试机被写坏的 patch | artifacts/dsh-memory-0.14.18.tgz sha abc4032f47f18c35 | — | tag v0.14.18；**待 [AI-审查] 后建 build**；docker restart 生效 |
| v0.14.19 | 2026-11-29 | — | 审查 v0.14.18 修复：#103 patch 白名单+写前备份（禁 YAML 注入）/ #104 预演仅规则层（0 次 LLM，面板不再挂起）/ #106 整理 LLM 改 llmConsolidate 显式开关（默认关，后台不静默调用）/ #105 面板勾选合并写回 mergedText / #107 diag 0600+轮转+不记录用户提示词 / #108 setLlmRoute 返回 persisted 并如实提示 | artifacts/dsh-memory-0.14.19.tgz sha 1ed82e9bf5aa74bb | — | tag v0.14.19；**待 [AI-审查] 复审后建 build**；docker restart 生效 |
| v0.14.20 | 2026-11-29 | — | 审查 v0.14.19 修复：#109 LLM 整理面板可达（记忆整理新增「LLM 整理（实验）」开关 + getLlmOptions.consolidate + setLlmConsolidate，写入 profile patch；预演仍规则层 0 调用）/ #110 patch 值加双引号防 YAML 类型漂移 + 白名单放宽 / 与 @ | artifacts/dsh-memory-0.14.20.tgz sha c9bcf4e015a33248 | — | tag v0.14.20；**待 [AI-审查] 复审后建 build**；docker restart 生效 |
| v0.14.21 | 2026-11-29 | — | 审查 v0.14.20 修复：#112 整理 LLM 开关对自动整理即时生效（llm-call 共享 llmRuntimeState.consolidateOverride，index 自动整理与设置页读同一状态，无需重启）/ #111 patch 中无 dsh-memory entry 时返回 persisted:false 不再谎报 | artifacts/dsh-memory-0.14.21.tgz sha 2a42525c49c08746 | build#10 / testtask#6（审查基线 REVIEW-2026-11-29-v0.14.20 approved + #111/#112 复审在途） | tag v0.14.21；已部署并重启（apply/enter 0.14.21） |
| v0.14.22 | 2026-11-29 | — | 测试反馈修复 #113：画像描述段缓存命中也要按当前标签复验（weak 槽位必须带「待确认」，不合格视为 miss 重新生成/模板），新增 profileDescCacheValid；+ 已为测试机构造 B/C 段测试数据（44 条：weak 风格槽位/低价值/近似重复/文件锚定/项目含已知陷阱） | artifacts/dsh-memory-0.14.22.tgz sha af24cb6a2d8779e6 | build#11 / testtask#6（testtask#6 复验版本；审查基线 v0.14.20 approved，v0.14.22 复审在途） | tag v0.14.22；已部署 |
