---
doc: REPORT-v0.14.35-testtask9
zentao: testtask#9 / build#25 / case_135~#139 / bug #128
version: v0.14.35
status: final
updated: 2026-11-29
owner: AI-测试员
---

# testtask#9 执行报告（v0.14.35 / build#25）

## 结论：**5/5 全部通过**

| # | 范围 | 结果 | 关键证据 |
|---|---|---|---|
| T9-1 | status 口径 | ✅ pass | unimported(29) === preview.sessions(29)；导入后 unimported=0 |
| T9-2 | 轮询缓存 | ✅ pass | 连续 6 次结果一致；耗时 8/19/7/5/5/6ms（avg 8ms） |
| T9-3 | 多帧 zstd #128 | ✅ pass | 5/5 断言全过（详见下） |
| T9-4 | 写入进度 UI | ✅ pass | `正在写入… ${impWritten} 条`（client.tsx:710）；written=15===added |
| T9-5 | R7 冒烟+锚点 | ✅ pass | preview15===run15→unimported=0→undo removed=15→恢复29；锚点编辑+回滚 |

## T9-3 多帧 zstd（#128）详细验证

| 断言 | 结果 | 数据 |
|---|---|---|
| 正常多帧完整 | ✅ | frames=2, failed=0, 含目标文本 |
| **全坏帧必须抛错** | ✅ | 抛 `zstd multi-frame decode failed (2 frames, 2 failed)` |
| 空帧计入 failed | ✅ | frames=2, failed=1 |
| **真实 94 帧文件不误伤** | ✅ | frames=94, failed=0, len=446153 |
| 真实 32 帧文件 | ✅ | frames=32, failed=0, len=151313 |

> 注：文档写"真实 80 帧"，实测测试环境最大会话文件为 **94 帧**（更严格），仍完整解压。
> 文件取证：`~/.dsh/sessions/--root-workspace--/session-4eb839c1…/session.v4.jsonl.zstd`

## T9-2 轮询缓存效果
```
6 次 getImportStatus：8ms / 19ms / 7ms / 5ms / 5ms / 6ms（avg 8ms）
unimported 6 次均 = 29（一致）
```
对比 #124 修复前的 3700~4300ms，当前缓存（TTL：running 5000ms / 空闲 1500ms）已完全生效。

## 环境
| 项 | 值 |
|---|---|
| 版本 | 0.14.35（本地与环境 sha 一致 2b1b0813…）|
| diag apply/enter | `{"version":"0.14.35"}`（已重启生效，无需再次 restart）|
| patch | 3 行 |
| build#25 | v0.14.35 / commit 7566b94 / sha256 af0b3b7657bf1f5d |

## 禅道数据限制（沿用）
`POST /testcases/{id}/results` 无法写 real/caseResult（试 5 种格式均被忽略），
case_135~#139 在禅道显示空 pass；**明细已写入 testtask#9 desc**，本报告为权威记录。

## 纪律
- 未新建 build、未改代码、未 close 任何对象
- testtask#9 保持进行中，是否关闭由用户决定
