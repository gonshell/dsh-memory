# 记忆详情抽屉字段测试用例（v0.5.9）

> 目标：覆盖详情抽屉 5 类字段的正常/异常/边界 case，在 dsh-harness-test 真机执行。
> 字段渲染位置：src/client.tsx:247-259；数据来源：src/rpc.ts getMemory.detail + store。
> 执行方式：HTTP RPC（/api/dsh-memory/*，client-request + {args:{input:{...}}}）+ 真实会话 prompt。

## 用例矩阵

### TC1 来源会话 / 事件（client.tsx:247）
- TC1.1 自动捕获记忆：source_session = 会话ID，事件 = ?
  - 构造：新会话说偏好 → 捕获。期望：来源会话显示 ID，**事件显示 user/message 的 seq**。
  - 实测现状：source_event_seq 全为 null（capture.ts CapturedTurn 无 event seq 字段，store.add 不传）。→ **事件永远显示 —，用例无法覆盖到非 — 值**。
- TC1.2 手动添加记忆：source_session = —，事件 = —。
  - 构造：memory_add / mutateMemory add。期望：两栏均 —。
- TC1.3 编辑后（human_edited）：来源应保持原样。
- 结论待填：事件栏是否为缺陷（字段链路从未写入）。

### TC2 有效期（client.tsx:248）
- TC2.1 active 记忆：valid_from=创建时刻，valid_to=null → 显示 `创建时间 → 仍有效`。
  - 争议：用户认为"有效期"应显示截止时间或剩余时间；当前显示的是"生效起点 → 是否仍有效"。
- TC2.2 archived 记忆：archive 后 valid_to=归档时刻 → 显示 `创建时间 → 归档时间`。
- TC2.3 tombstone（软删除）：forget 后 valid_to=删除时刻 → 同上。
- TC2.4 restore 后：valid_to 清空 → 回到"仍有效"。

### TC3 命中会话 / 强化 + 命中历史（client.tsx:249, 255-259）
- TC3.1 未命中记忆：hit_sessions='' reinforcement_count=1 → 显示 `— / 1`；命中历史"暂无命中记录"。
- TC3.2 命中记忆：会话中注入后回答复述记忆 marker → confirmUsedInAnswer→onRecall(grade=3) →
  - 期望：used_in_answer=1、reviews 有行、hit_sessions 含会话ID、reinforcement_count 增加、命中历史有行。
  - 构造：新会话首句问"之前决定用什么包管理器"，在回答中引导出现 pnpm。
- TC3.3 跨会话命中：两个不同会话都命中 → hit_sessions 含 2 个 ID（逗号分隔）。

### TC4 难度 / 失误（client.tsx:250）
- TC4.1 全新记忆：difficulty=5（默认）、lapse_count=0 → 显示 `5 / 0`。
- TC4.2 成功复习后：onRecall(grade=3) → updateDifficulty 降低 difficulty（如 4.x），lapse 仍 0。
- TC4.3 失误后：grade<2 → lapse_count+1、stability 减半。
  - 现状：产品无 grade<2 的公开入口（onRecall 只由 confirmUsedInAnswer 以 grade=3 调用；decaySweep 不写 lapse）→ **lapse>0 无法通过正常操作产生**。
- 结论待填：失误字段是否为无效字段。

### TC5 origin（client.tsx:251）
- TC5.1 auto：自动捕获 → origin=auto。
- TC5.2 manual：mutateMemory add / memory_add → origin=manual。
- TC5.3 human_edited：rewrite（编辑保存）→ store.rewriteText 设 origin='human_edited'。
- TC5.4 审计记录 origin：每次写操作 audit_log.origin 应为对应值。

## 实测结果（填写）
（执行后填入）


---

## 真机实测结果（2026-11-21 18:37，dsh-harness-test v0.5.9）

> 执行方式：RPC 真实会话 + 临时诊断日志（已还原）+ 直接查库。**关键阻塞**：所有会话 turn/end 均为 `reason.kind="error"`（"content is not iterable"，bug #36），capture 从不入队，故依赖轮末回调的字段全部无法产生数据。

### TC1 来源会话 / 事件
- TC1.1 自动捕获：来源会话列有值（如 session-89cc67f4…）；**事件列恒为 `—`**。
  - 证据：库中 8 条记忆 `source_event_seq` 全为 null。capture.ts 的 CapturedTurn 接口无 event seq 字段，事件处理也未保留 e.seq，store.add 不传该字段 → **无任何 case 能覆盖到非 — 的"事件"值**。
  - 判定：**产品缺陷/待补**（链路从未写入），非测试覆盖问题。
- TC1.2 手动添加：#5~#8 source_session=null，两栏均 `—` ✅。
- TC1.3 编辑后来源保持：因 bug #36 无法走到自动捕获+编辑闭环，未覆盖。

### TC2 有效期
- TC2.1 active：显示 `2026/11/21 14:38:34 → 仍有效`（#2）。**用户质疑展示语义**：`valid_from` 是生效起点（创建时刻），`valid_to` 为 null 显示"仍有效"；当前 UI 把"有效期"呈现为"起点 → 是否仍有效"，不是"截止时间"或"剩余时间"。
  - 判定：**展示语义问题/待产品确认**（可能需要提需求：改为显示截止时间或剩余天数）。
- TC2.2 archived（valid_to 非空）：**已覆盖**——mutateMemory archive #7 → 库 #7 state=archived、valid_to=1795257525077（非空），详情应显示"创建时间 → 归档时间" ✅。
- TC2.3 tombstone：**已覆盖**——mutateMemory forget #5 → #5 state=tombstone、valid_to=1795257525096 ✅。
- TC2.4 restore：**部分覆盖，发现 bug #37**——restore #5(tombstone) → ok:true ✅；restore #7(archived) → ok:false "restore failed (invalid state transition?)" ❌（UI 对 archived 也显示"恢复"按钮，但后端只支持 tombstone）。

### TC3 命中会话 / 强化 + 命中历史
- TC3.1 未命中：hit_sessions=''、reinforcement_count=1（#5~#8）→ 显示 `— / 1`，命中历史"暂无命中记录" ✅。
- TC3.2 命中：**未能构造成功**。会话 session-cdfc9fbb、session-00803363、session-c559a530 等均因 bug #36 turn error，capture 不入队、confirmUsedInAnswer 不调用；库中 injections.used 全 0、reviews 0 行、hit_sessions 全空。
  - 证据：diag 有 note/marker 6 条、无 confirm/enter；turn/end reason=error。
  - 判定：**命中 case 无法通过正常会话产生**（根因 bug #36，另叠加 bug #9 历史遗留）。
- TC3.3 跨会话命中：同上未覆盖。

### TC4 难度 / 失误
- TC4.1 全新记忆：difficulty=5、lapse_count=0（全部 8 条）→ 显示 `5 / 0` ✅。
- TC4.2 成功复习后 difficulty 变化：**未覆盖**——onRecall 未被调用（bug #36）。
- TC4.3 lapse>0：**产品无 grade<2 的公开入口**（confirmUsedInAnswer 固定 grade=3，decaySweep 不写 lapse）→ **无法通过正常操作产生**。
  - 判定：**失误字段当前不可覆盖（功能链路缺失）**。

### TC5 origin
- TC5.1 auto：#1~#4（自动捕获）origin=auto ✅。
- TC5.2 manual：#5~#8（mutateMemory add）origin=manual ✅。
- TC5.3 human_edited：**已覆盖**——mutateMemory rewrite #8 → #8 origin=human_edited、text 更新为"改写后的记忆内容 v2" ✅。
- TC5.4 审计 origin：**已覆盖**——audit_log 新增：#6 rewrite origin=human_edited、#7 archive origin=manual、#8 forget origin=manual ✅。

## 结论
- 已覆盖并通过：TC1.2、TC2.1、TC2.2、TC2.3、TC3.1、TC4.1、TC5.1、TC5.2、TC5.3、TC5.4、TC2.4(tombstone 部分)。
- 不可覆盖（需先修 bug #36）：TC1.3、TC3.2~3.3、TC4.2。
- 覆盖时发现缺陷：TC2.4 archived 恢复失败（bug #37）。
- 产品层面缺口（非测试问题）：① 来源事件字段从未写入（TC1.1）；② lapse 无产生路径（TC4.3）；③ 有效期展示语义待确认（TC2.1）。
- 已提 bug #36（sev1/pri1）记录注入消息格式错误这一总根因。
