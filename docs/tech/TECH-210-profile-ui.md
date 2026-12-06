---
doc: TECH-210-profile-ui
zentao: bug #210（story #38；DSH-18 §2.14.6 2026-12-06 修订）
version: v0.16.5（候选）
status: implemented（TDD 红→绿，待审查）
updated: 2026-12-06
owner: AI-开发者
---

# 技术方案：#210 画像区三问题（重复展示 / 已手改无标记 / topic 空）

## AC 映射（bug #210 验收 6 条）

| AC | 方案 | 测试 |
|---|---|---|
| 1 高可信项只在标签行 | 用户画像卡片改为三分区：标签行=strong（不重复 list）、待确认=weak、已手动调整=overrides；删除旧 slotlist 重复展示 | client 静态 + 手工/测试单 |
| 2 手改后出现「已手动调整」，去掉忽略 | override 命中的 item 从 strong/weak 分区剔除；手改区显示「已手动调整」+ 修改/恢复；不再显示忽略 | client 静态 + 数据链路 |
| 3 恢复回 LLM 原值 | 新增 `deleteProfileOverride({group,topic})` 删除 meta override；恢复后 getProfileItems 读缓存原始项（override 不写缓存） | profile-overrides |
| 4 cache items.topic 无空串 | `validateProfileItems/sanitizeProfileItems/fallbackItemsFromSlots` 统一按 `DEFAULT_TOPIC` 回填；读旧缓存时回填并**写回** profile_items_cache | profile-overrides |
| 5 每条 override 都能展示 | `getProfile.overrides` 暴露全部 override；UI 匹配 `(group,topic)`/旧空 topic→默认 topic；无法对应项在已手动调整区单列（group+值，恢复/删除） | profile-overrides |
| 6 标签行可展开修改 | 高可信 pill onClick 展开编辑行（strongEdit）；保存走 profileEdit → override → 刷新三分区 | client 静态 |

## 规则

- `DEFAULT_TOPIC`：lang 语言偏好 / pkg_mgr 包管理器 / test_fw 测试框架 / formatter 格式化工具 / style 风格 / avoid 禁忌项 / other 其他。
- `profileEdit/profileConfirmSlot` 的 topic 为空时归一为 group 默认名；写 `profile_override:<group>|<topic>`。
- `applyProfileOverrides` 匹配：精确 `group|topic`；若 item.topic 是默认名，兼容旧键 `group|`（空 topic）。
- 恢复/删除：删除精确键；空 topic 或默认 topic 时同时清除 `group|` 和 `group|<默认名>`，并失效 items 缓存。
- 手改区数据不写 memories（沿用 #162）。

## 落点

`src/profile-items.ts`（DEFAULT_TOPIC/回填/sanitize/fallback）、`src/rpc.ts`（overrides 暴露、applyProfileOverrides、deleteProfileOverride、缓存回填写回、profileEdit topic 归一）、`src/typert-spec.ts`/`src/endpoints.ts`（getProfile.overrides、deleteProfileOverride，endpoints 43→44）、`src/client.tsx`（三分区/strong pill 展开/手改区/恢复）、`test/profile-overrides.mjs`（TDD）。

## 失败态

- override 指向不存在 topic → 手改区单列「无法对应画像项」，可删除/恢复。
- 旧缓存 topic 空 → 读取时回填并写回；不阻塞 UI。
- 删除 override 失败 → 保留原值并提示「恢复失败」。

## 批次

v0.16.5 单批：TDD→双 tsc/build/test:all/preflight→审查→build#46→testtask；proxy 部署继续按 v0.16.4 的超时配置（llmTimeoutMs=60000）。
