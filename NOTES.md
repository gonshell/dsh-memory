# NOTES — 关联资料与外部对象索引

> 本文件只放索引，不复制全文。全文在 Obsidian，执行状态在禅道。

## Obsidian 笔记（通过 REST API 访问，非本地挂载）
> 旧记录写 vault 在 `/workspace/obsidian/vault`（容器 `/vault`），该路径本机不存在；实际用 Obsidian Local REST API 访问。
> API key **不入 git**：本机已存于仓库根 `.obsidian.env`（0600，已 gitignore），或环境变量 `OBSIDIAN_KEY`。
> 用法：`set -a; source ./.obsidian.env; set +a; ./scripts/sync-obsidian.sh`（把 `docs/obsidian/*.md` 推到 vault `dsh/`）。

访问方式（bash）：
```bash
export OBSIDIAN_KEY='<由维护者提供>'          # 仅在当前 shell 设置，勿写入文件
# 列目录：GET /vault/<path>/
curl -sS --noproxy '*' -H "Authorization: Bearer $OBSIDIAN_KEY" http://obsidian:27123/vault/dsh/
# 读笔记：GET /vault/<file>（中文文件名需 URL 编码，可用 curl --get --data-urlencode 或百分号编码）
curl -sS --noproxy '*' -H "Authorization: Bearer $OBSIDIAN_KEY" \
  'http://obsidian:27123/vault/dsh/DSH-04-%E8%AE%B0%E5%BF%86%E5%8A%9F%E8%83%BD-%E5%AE%8C%E6%95%B4%E6%96%B9%E6%A1%88.md'
```

笔记索引：
- `dsh/DSH-00-产品笔记索引.md` — 产品笔记入口
- `dsh/DSH-01-环境与架构事实.md` — 运行时环境/启动链/跨机交付流程（第 3 章）
- `dsh/DSH-04-记忆功能-完整方案.md` — **完整设计**（7 章：调研/模型/总体设计/遗忘曲线/记忆知识定义/工程化V1/数据流）
- `dsh/DSH-05-侧边栏入口实现调研-dsh-ssh-workspaces.md` — 侧边栏 slots + 原生 RPC 技术调研（第三方插件实证）
- `dsh/DSH-06-记忆可视化实施方案-产品UIUE技术.md` — 记忆可视化定稿方案（产品/UIUE/技术三层）
- `dsh/DSH-07-原生RPC传输层真机事实.md` — 传输层/事件/FTS5 真机铁律（通道选择/作用域过滤/中文分词）
- `dsh/DSH-03-需求与计划草案.md` — 待确认问题与写入禅道前确认清单
- `dsh/DSH-08-工作体系-角色与三库协同.md` — 五角色/九环节/三库分工（AGENTS.md 的知识版）
- `dsh/DSH-REQ-*.md` — 各需求背景与目标（story 的 Obsidian 侧）

## 本地文档索引（与 Obsidian/禅道互补，不重复正文）
- `AGENTS.md` — 规范：五角色/五门禁/九环节/三库分工
- `docs/req/REQ-*.md` — 需求分析（AI产品师），模板 `docs/req/_TEMPLATE.md`
- `docs/tech/TECH-*.md` — 技术方案（AI开发者），模板 `docs/tech/_TEMPLATE.md`
- `docs/review/REVIEW-*.md` — 代码审查报告（AI审查），模板 `docs/review/_TEMPLATE.md`
- `docs/ops/DEPLOY-*.md` — 部署运维手册
- `test/CASES-*.md` — 测试用例副本（权威在禅道 testcase）；`test/change/CASES-R1-R6-2026-11-23.md` — 需求变更后用例矩阵（4 组修改+R6 5 条+3 回归点）
- `test/REPORT-*.md` — 测试报告明细（正式版在禅道 testreport）
- `release/BUILDS.md` — 构建清单（build 名=版本号）
- `release/RELEASE-*.md` — 发布说明
- `CHANGELOG.md` — 版本历史与事故根因
- `SMOKE.md` — 打包/装机/冒烟清单
- `artifacts/` — 历史 tgz（不入 git）
- `docs/ARCHIVE-WORKPLAN-2026-11-18.md` — 废弃的历史规划快照（仅存档）

## 禅道（产品 dsh #1，项目 #3，迭代 #4，截止 2026-11-24）
需求（story #6~#20）：
- #6 记忆捕获与写入 · #7 记忆存储与生命周期 · #8 遗忘与巩固引擎
- #9 召回与注入 · #10 用户控制与可解释 · #11【暂缓·P2】记忆与知识转换
- #12 配置与运维 · #13 插件包形态交付（独立插件包，无需源码）

任务（task，挂迭代 #4）：
- #1 F1.1 事件捕获 · #2 F1.2 memory_add · #3 F2.1 规则抽取 · #4 F2.2 价值评分
- #5 F3.1 SQLite+FTS5+0600 · #6 F3.2 bi-temporal · #7 F3.3 三层晋升
- #8 F4.1 R(t) 衰减 · #9 F4.2 成功复习防偏差 · #10 F4.3 decaySweep
- #11 F5.1 首轮注入 · #12 F5.2 打分排序+memory_search
- #13 F7.1 forget/pin/correct · #14 F8.1 配置项
- #15 T15 插件骨架（当前目录即此任务产物） · #16 T16 patch 挂载验证

## 决策记录
- 2026-11-17：选情况 A 独立插件包（S8 已修正 spec）；不建 epic/requirement；
  #11 降 P2 暂缓（依赖第二个大需求「知识库设计」）；跨机交付用 tgz。

## 实现状态（2026-11-19 更新，反映真实代码，不再称"骨架"）
- 版本：0.2.2（dist/ 已构建；tgz 0.0.1→0.2.2 共 9 版）；git 仓库已建立。
- 模块（src/）：config.ts / store.ts / service.ts / capture.ts / extract.ts / inject.ts / decay.ts / tier.ts / rpc.ts / http.ts / client.tsx / client.css。
- 已实现：memory_add / memory_search 工具、轮末捕获与抽取、SQLite FTS5、R(t) 衰减与 S/M/L 分层、首轮 untrusted 注入、命中埋点、可视化 client 半。
- 验收核对（对照 DSH-04 §3.8.4）：preference 恒定 LTM / user scope 永远匹配 / 首轮一次性注入均通过；"偏好常驻不参与 top-k"原未达标，已修 inject.ts（备份 inject.ts.bak），tsc --noEmit 通过。
- 其它文档：WORKPLAN.md（计划）、DEPLOY-T16.md（部署记录）——不以本文件为准。

## 可视化设计（2026-11-18 新增，禅道需求 #14 / 任务 #17~#20）
- 设计全文：Obsidian vault `dsh/DSH-04-记忆功能-完整方案.md` **第 8 章**（需求描述分析 / 产品设计 / 功能设计 / 技术实现方案）。
- 产品形态：dsh web 侧边栏注册「记忆」入口（ctx.slots.inject），三个 Tab：条目列表 / 来源追溯 / 命中统计；不另起服务、不新开页面。
- 实现要点：一个插件两半——Node 半 src/rpc.ts 注册 ctx.remote.memory 只读查询（listMemories/getMemory/getHitHistory/getStats，走已有 API Gateway）；浏览器半 client/ 声明 dsh.client.platform=web + inject；按 #17→#18→#19→#20 顺序实现，每步打包到当前机验证（SMOKE.md）。
- 待细化：Typert descriptor 注册写法、会话跳转能力、命中率埋点口径（不阻塞开工）。
