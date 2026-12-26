---
doc: TECH-222-dsh-compat
zentao: bug #222（story #38；新版 dsh 安装兼容）
version: v0.16.16（候选）
status: implemented（TDD 红→绿，待审查）
updated: 2026-12-27
owner: AI-开发者
---

# 技术方案：#222 新版 dsh（0.3.0-rc.5 / 0.4.0-alpha.2）无法安装

## 根因
1. `peerDependencies` 把 4 个 `@deepseek-ai/dsh-*` 精确钉在 `0.2.2-rc.1`（typert-protocol 为 `^0.2.2-rc.1`，语义上仍排除 0.3+），且无 `engines.dsh`。DSH `unmetRequirements`（app-boot）在没有 `engines.dsh` 时逐个校验 dsh/dsh-* peers → 0.3.0-rc.5 / 0.4.0-alpha.2 全部 UNMET → `evaluatePluginCompatibility` 返回 incompatible → `dsh plugin add` 被拦。
2. `@deepseek-ai/cordis` peer `~4.1.0` 不满足 0.3.0 的 4.2.1 / 0.4.0 的 4.2.2-alpha.4；cordis 4.2 移除 `ctx.root`（插件未使用）。
3. 其余 API/清单经 bug #222 静态核对无破坏（dsh-llm/tools/typert-protocol/session/settings/config-editor/agent-default-model/ModuleLoader/slot/rpc.call/清单字段）。

## 改动（package.json）
- 新增 `engines.dsh: ">=0.2.2-rc.1 <0.5.0"`（DSH 判定：有 engines.dsh 时只看它）。
- `@deepseek-ai/dsh-llm` / `dsh-session` / `dsh-system-prompt` / `dsh-tools` / `dsh-typert-protocol` peers 改为 `>=0.2.2-rc.1 <0.5.0`（覆盖 0.2.2-rc.1、0.3.0-rc.5、0.4.0-alpha.2；pnpm 不再报旧范围）。
- `@deepseek-ai/cordis` peer：`~4.1.0` → `>=4.1.0`（4.1.0 / 4.2.1 / 4.2.2-alpha.4 均满足）。
- 保留 `engines.node >=24.9.0`、`dsh.bundle.patch`、`dsh.client.platform/inject`、`exports`（. / ./client / ./typert）、zod 4.6.6、schemastery ^3.19.0。
- 代码无 `ctx.root` 使用；不修改运行时逻辑。

## 验证（本机可做）
- `test/compat-222.mjs`：清单断言 + 最小 semver 判定（0.2.2-rc.1 / 0.3.0-rc.5 / 0.4.0-alpha.2 通过，0.2.1 / 0.2.2-rc.0 / 0.5.0 拒绝）；cordis 4.1.0/4.2.1/4.2.2-alpha.4 通过；清单字段保留；源码无 `ctx.root`。
- 用本机 dsh 0.2.2-rc.1 的**真实** `@deepseek-ai/dsh-app-boot` `evaluatePluginCompatibility(manifest, {}, runtimeVersion)` 实测：
  - 0.2.2-rc.1 → COMPATIBLE
  - 0.3.0-rc.5 → COMPATIBLE
  - 0.4.0-alpha.2 → COMPATIBLE
  - 0.5.0 → `{engines.dsh: ">=0.2.2-rc.1 <0.5.0"}`（范围外，符合预期）
- 0.2.2-rc.1 测试机安装 v0.16.16 复验（apply/enter、面板接口、diag）。
- **环境限制（P3/待用户环境验证）**：构建机/测试机只有 dsh 0.2.2-rc.1，无网络获取 0.3.0-rc.5；无法在本机实装 0.3.0-rc.5。已用真实 DSH 兼容函数验证 manifest 在 0.3.0-rc.5/0.4.0-alpha.2 下 COMPATIBLE，并用 bug #222 的静态 API 核对；`dsh 0.3.0-rc.5 全新 profile add + 面板/diag` 需用户在 0.3.0 环境执行确认。

## 批次
v0.16.16 单批：TDD→双 tsc/build/test:all/preflight→一次聚焦审查→build#57→testtask#33；仅部署测试机；proxy 等用户指示。

## 复审修复：#223（P2）peers 标准 semver 覆盖预发布

- 根因：标准 semver（pnpm/npm peers 默认无 `includePrerelease`）下，`0.3.0-rc.5`/`0.4.0-alpha.2` 不满足 `>=0.2.2-rc.1 <0.5.0`，`4.2.2-alpha.4` 不满足 `>=4.1.0`（只有 DSH evaluator 用 includePrerelease 才通过）；`test/compat-222` 把 includePrerelease 套到 peers，掩盖问题。
- 修复（package.json）：
  - `engines.dsh`: `>=0.2.2-rc.1 <0.5.0-0`（DSH evaluator includePrerelease：0.2.2-rc.1/0.3.0-rc.5/0.4.0-alpha.2 通过；**0.5.0-rc.1/0.5.0 拒绝**）。
  - dsh-* peers：`>=0.2.2-rc.1 <0.5.0-0 || >=0.3.0-rc.5 <0.5.0-0 || >=0.4.0-alpha.2 <0.5.0-0`（标准 semver 0.2.2-rc.1/0.3.0-rc.5/0.4.0-alpha.2/0.3.0/0.4.0 通过，0.5.0/0.5.0-rc.1 拒绝）。
  - cordis peer：`>=4.1.0 <5.0.0-0 || >=4.2.2-alpha.4 <5.0.0-0`（标准 semver 4.1.0/4.2.1/4.2.2-alpha.4/4.2.2 通过，4.0.0/5.x 拒绝）。
- 测试：`compat-222` 的 `satisfies` 区分两种语义——`engines.dsh` 用 `includePrerelease:true`，peers/cordis 用标准 semver（预发布需同 tuple 的 prerelease 比较器）；新增 0.5.0-rc.1 拒绝、正式版通过、cordis 5.x 拒绝断言。真实 semver 7.8 复核结果一致；真实 app-boot `evaluatePluginCompatibility`：0.2.2-rc.1/0.3.0-rc.5/0.4.0-alpha.2 COMPATIBLE，0.5.0-rc.1/0.5.0 拒绝。
- README/TECH 兼容措辞修正（不再声称 pnpm 不报旧范围；明确 peers 显式覆盖已知预发布）。
