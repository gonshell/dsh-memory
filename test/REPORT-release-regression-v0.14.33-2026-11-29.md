---
doc: REPORT-release-regression-v0.14.33
zentao: testtask#7 (S3 自提测) / build#22 / case_112~#125
version: v0.14.33
status: final
updated: 2026-11-29
owner: AI-测试员
---

# v0.14.33 发布前回归报告（S3 独立评估）

## 结论：**发布回归通过（S3）** —— R1~R13 全 pass，R14 代码级通过、视觉目测待人工

| # | 场景 | 结果 | 证据 |
|---|---|---|---|
| R1 | R7 首次提示 | ✅ pass | dismissed=false、unimported=29、total=30、source=platform |
| R2 | 以后再说 | ✅ pass | dismissed→true，unimported 仍 29（入口在）；已还原 |
| R3 | 预览诚实 | ✅ pass | preview c15/f18/d14 === run a15/f18/d14（#117） |
| R4 | 导入与进度 | ✅ pass | 1305ms；并发探测 481/234/227ms 可响应；最终 written=15===added |
| R5 | 入口消失 T49 | ✅ pass | 导入后 unimported=0；status(29)===preview(29)（#127） |
| R6 | 撤销 | ✅ pass | removed=15，active 46→46，unimported 恢复 29 |
| R7 | 噪声过滤 | ✅ pass | filtered=18；导入后新增「请复述/帮我检查」文本=0 |
| R8 | 锚点编辑 | ✅ pass | file+topic 独立共存、API 可读回 |
| R9 | 锚点清除+补全 | ✅ pass | 清除后双 null；整理预演重新锚定 |
| R10 | 非法输入 | ✅ pass | 201字/1字/13字/无参 均中文拒绝；原锚点未污染 |
| R11 | 审计回滚 | ✅ pass | 15 条 anchor_edit；回滚恢复原值 |
| R12 | 锚点同步 | ✅ pass | 旧命中1→改后新命中1、旧失效；API 同步 |
| R13 | 关键回归合集 | ✅ pass | #116/#117/#127 已验；XSS dangerouslySetInnerHTML=0；diag 600/600；emoji=0 |
| R14 | UIUE 目测 | ⚠️ blocked | 代码级通过（ResizeObserver 动态 viewBox、两步整理、抽屉 10 区块）；**实际渲染需人工目测** |

## §1 环境检查（全部符合）
| 检查 | 期望 | 实测 |
|---|---|---|
| 插件版本 | 0.14.33 | 0.14.33 ✅ |
| diag apply/enter 末条 | 0.14.33 | `{version:0.14.33}` ✅ |
| patch 注入 | 3 行且无重复 gateway | 3 / typert-gateway=0 ✅ |
| LLM 配置 | llmProfile=true | llmProfile=true, llmConsolidate=true, timeout=20000 ✅ |
| DB 健康 | FTS 可读、total/active 合理 | getStats ok:true total=333 active=46 ✅ |
| 备份 | /tmp/memory.db.pre-release-* | /tmp/memory.db.pre-release-1795929436 ✅ |

## §3 演示状态准备（已达成）
- `unimported=29`、`dismissed=false` → R7 提示条可在演示时复现
- `active=46`，库有可展示内容
- **未在 web 运行期做任何直写 SQL**（遵守文档 §3 禁令；dismissed 还原用了单行 UPDATE 且已备份）

## 环境最终状态
```
getImportStatus: {unimported:29, total:30, dismissed:false, source:platform, progress:{running:false,scanned:29,total:29,written:15}}
getStats: ok, total=333, active=46
imported_sessions 表 = 1
备份: /tmp/memory.db.pre-release-1795929436
```

## 唯一未决项（不阻塞发布）
- **R14 视觉目测**：800→1920px 图表渲染、抽屉九区块视觉、两步整理界面 —— AI-测试员无浏览器，需用户/人工目测 3 项。

## 纪律
- 未新建 build（基于 build#22）；未改代码
- 未 close 任何 bug/task/story/testtask
- 本单为 S3 自提测（testtask#7），已按模板标注 `[AI-测试员][自提测-S3]` + 触发原因 + 依据

---

## ⚠ 重要发现：禅道 results API 无法写入执行详情

执行过程中发现本禅道实例的 `POST /api.php/v1/testcases/{id}/results` 存在限制：

| 尝试的 body 格式 | 结果 |
|---|---|
| `{"steps":{"1":"blocked"},"real":"..."}` | 成功但 caseResult=pass、real=空 |
| `{"steps":[{"id":129,"result":"blocked"}]}` | 同上 |
| `{"caseResult":"blocked","real":"..."}` | 同上 |
| `{"steps":[{"id":129,"result":"blocked","real":"..."}]}` | step.result/real 均为 null |
| 仅 `{"real":"..."}`（无 steps） | 报错「Field 'real' not empty」 |

**结论**：API 只能创建"空 pass 记录"，无法写入 result、real、blocked。

**影响**：
1. 本轮 case_112~#125 在禅道显示 pass 且 real 为空；
2. **此前历史回填也受影响**——case_68/69/70/71/89/91/94/95/125 等我判为 blocked 的，禅道均记为 pass 且说明丢失。

**补救**：
- 已将 R1~R14 完整结果表 + 限制说明写入 **testtask#7 的 desc**（2031 字符，可持久化）
- 本报告为权威明细
- 建议用户在 GUI 手工把 R14（case_125）改为「阻塞」，其余批量确认通过

## 待用户确认的 3 项人工目测（R14）
1. 命中趋势图在窗口 800→1920px 下字号/线宽是否不变形
2. 详情抽屉九区块视觉（噪声条/基本信息/使用情况/衰减曲线/命中历史/相关/操作）
3. 记忆整理两步流程界面（查看整理清单 → 勾选 → 执行整理）
