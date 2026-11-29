---
doc: RELEASE-v0.14.33
zentao: epic #47 / story #48/#49/#50/#51；bug #103~#127；testtask #6
version: v0.14.33（release candidate，审查已通过）
status: approved
updated: 2026-11-29
owner: AI-开发者
---

# Release Candidate · dsh-memory v0.14.33

## 依据
- 审查：REVIEW-2026-11-29-v0.14.33 **approved**（#127 修复 + runImport finally + id 回退口径，均独立复验通过；无 P1/P2 残留；门禁放行 release 候选）
- 测试（testtask#6 累计，均通过）：#117~#127 全通过；R7 T43~T51 全通过（T49 已成立）；story#51 锚点 case_106~111 15 断言 0 fail
- 构建：build#22 / v0.14.33；产物 `artifacts/dsh-memory-0.14.33.tgz` sha256 `87ed7909c3906115`；tag `v0.14.33`（`76a82cb`）；测试机已装 **0.14.33** 并验证

## 本批内容（自上轮 approved v0.14.25 后）
1. active bug 修复：#57/#77/#86/#89/#91/#100
2. #58 项目 scope 自动化覆盖（resolveMemoryScope + capture 断言 + case_101）
3. story#51/T83~T85 锚点可编辑（setMemoryAnchor、行内编辑、审计/回滚、已知陷阱槽位）
4. R7 历史回填（T78~T82）：平台 sessionPersistence 优先 + zstd 多帧兜底；预览/导入/进度/撤销；noiseGate/去重/记账；接入 #116/#117~#127 修复
5. bug #116~#127 修复：锚点字段透出、预览诚实、多帧 zstd、导入性能与批量事务、迁移、状态同口径等
6. 端点 24→30

## 验证
- 双 tsc / build / `pnpm test`（smoke+render-xss）/ noise-gate 5/5 / profile-aggregate / render-xss 全绿
- 审查独立探针（v0.14.33）：status 只计可读会话且 `read()` 调用 0 次、preview 与 status 同口径、导入后 unimported=0（T49）、finally 异常场景 running=false；#124 回归 8ms、6000 候选导入 1,015ms
- 真机：R7 T43~T51、锚点 case_106~111、#117~#127 复验均通过；撤销后 active 46→46

## 已知遗留（非阻塞，审查确认可后续处理）
- 口径窄化：status 用 `open` 判可读、import 用 `open+read(0)`；能 open 但 read 抛错的会话理论上仍可能卡住入口（概率低）→ 建议下版 status 改 `open+read(0,1)` 或 import 对 open 成功也记账
- 轮询开销：platform 路径每次 status 都 open/close 全部会话（导入期 600ms 轮询）→ 建议 running 期间复用 header 集合/短缓存
- 多帧 zstd 建议补 smoke/帧数 sanity；UI 未展示 `written` 阶段进度（写入 ~1s）
- 环境：测试机已运行 v0.14.33（如未重启需 docker restart）

## 发布动作（用户执行）
- v0.14.33 复审通过后：close bug #103~#127、close 任务 T77~T85、close story #48/#49/#50/#51、关闭 testtask#6、创建 release（build#22 / v0.14.33）并验收

---

## 用户收尾操作清单（2026-11-29，按 A 方案直接发布）

### 1) 关闭 bug（当前全部 resolved，共 20 个）
```bash
zentao bug list --scope products --scope-id 1        # 筛 status=resolved
zentao bug close --bug-id 127                        # 逐个 close（#103~#127 中 resolved 的部分）
```

### 2) 关闭任务（已 done）
- 本批：T77~T85（执行 5）
- 历史已完成：T66~T76（执行 5，含 T69~T76）
```bash
zentao task list 5 --format=json                     # 确认 done
zentao task close --task-id 85
```

### 3) 关闭故事
- 本批：story #48（R7.1）/ #49（R7.2）/ #50（R7.3）/ #51（锚点可编辑）
- 旧故事：#20~#46 等历史迭代故事（功能早已交付，长期 active）
```bash
zentao story close --story-id 51
```

### 4) 关闭 testtask
- testtask#6（v0.14.33 回归，全部通过）
- testtask#4（v0.14.6 幽灵单，已被取代）
```bash
zentao testtask close --testtask-id 6
```

### 5) 创建 release（build#22 / v0.14.33）
- 建议用禅道 GUI「发布」：产品 dsh → release → 关联 build#22（v0.14.33）
- 或 `zentao release create --help` 确认必填字段后创建（产品 1、build 22、名称 v0.14.33、日期 2026-11-29）

### 6) 发布后可选（下一批 v0.14.34，非阻塞）
- status 口径改 `open+read(0,1)`（窄化版 #127）
- 导入期轮询复用 header 集合/短缓存
- 多帧 zstd smoke/帧数 sanity；UI 展示 `written` 写入进度
