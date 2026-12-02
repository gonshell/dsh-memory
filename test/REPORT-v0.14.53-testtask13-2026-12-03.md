---
doc: REPORT-v0.14.53-testtask13
zentao: testtask#13 / build#31 (v0.14.53 冻结版) / case_174~#185 / bug #161 #162
version: v0.14.53
status: final
updated: 2026-12-03
owner: AI-测试员
---

# testtask#13 执行报告（v0.14.53 / build#31 冻结版）

## 结论：12 项中 **10 pass / 2 fail**

| 部分 | 项 | 结果 |
|---|---|---|
| **一、T75 矩阵** | 正例 5 | ✅ 5/5 |
| | 反例 12 | ✅ 0/12 误标 |
| | 豁免 3 | ✅ 0/3 |
| | 约定正例 5（无证据词） | ✅ 0/5 |
| | 陈述证据 3 | ✅ 0/3 |
| | **疑问反例 5** | ❌ **5/5 误标 → bug #161** |
| **二、AC52** | 约定 3 种表述 | ✅ 3/3（llm / regex-fallback / llm+rule-supplement 三路径） |
| | 请求/问句不入库 | ✅ 0 误抽 |
| **三、#144** | 游标两轮覆盖 | ✅ 契约含 noiseChecked/noisePending，pending 不堆积 |
| **三、#145** | 来源正确性 | ❌ **部分未达**（见下） |
| **三、#146** | preflight | ✅ 新包 PASS / 旧包 FAIL |
| **四、画像** | a 描述段自然 | ✅ |
| | b 其他重要认知 | ✅ 5 条含团队约定/PostgreSQL |
| | c 项目已知陷阱 | ⚠️ blocked（project+lesson=0，无数据） |
| **五、回归** | T73/T74/T76/R7/锚点/T88 | ✅ 6/6 |

## 新缺陷

### #161（P2）疑问反例 5/5 误标噪声
```
是否要加缓存 / 要不要改配置 / 有没有性能问题 / 该不该重构 / 怎样部署
→ 全部 noise=1
```
与 testtask#13「疑问反例不得标」直接冲突。同批其他 23 条（正例/反例/豁免/约定/陈述）全部正确，
说明是 `looksLikeInstruction()` 对疑问句的判定过宽。
**产品口径需澄清**：T60 说"问句不该入库"，但验收标准要求"已入库的疑问句不得标噪声"——两者张力需产品定夺。

### #162（P1）画像修正产生垃圾记忆
`#588 "画像修正：[object Object] 使用 undefined"` value_score=0.9，已进入「其他重要认知」列表。
根因：`profileEdit(slotKey, value)` 收到对象参数，模板字符串序列化后产生垃圾。需加参数白名单校验。
已归档 #588。

### #145 部分未达（更新建议）
- 新抽取记忆多数有真实 session ✅（#530/#532/#534）
- 但仍有：`#531 source_session=NULL`；`#533/#535 origin=auto 但 source_session="manual"`（自动产物被标手动）
- 全库 `origin=auto AND source_session IS NULL` = 8 条
建议开发者统一口径：auto → 真实 session id；manual → origin=manual + session='manual'，不要交叉。

## 测试方法要点（本轮验证有效）
- T75 必须**先归档全部现有 active 隔离干扰**（NOISE_LLM_CAP=20，#144 cap 问题），再插样本；
  本次分 3 批（17/8/8），每批测完 forget 样本 + restore 归档，环境完全恢复。
- 真机 LLM 抽取等待 ≥16s（实测 3.5~8s）。

## 环境
- v0.14.53 / build#31（冻结版），diag apply/enter=0.14.53
- 备份：/tmp/memory.db.pre-t13-1796228723
- 测试后 active 恢复，样本已清理，#588 已归档

## 纪律
- 冻结版：未改代码、未建 build、未 close 任何对象
