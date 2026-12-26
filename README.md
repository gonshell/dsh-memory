# dsh-memory

A standalone [Cordis](https://github.com/cordiverse/cordis) plugin for **DeepSeek Harness (DSH)**: short/mid/long-term memory with a forgetting curve, LLM-backed consolidation, profile aggregation, anchor navigation, and one-click import of historical sessions.

> Compatible with DSH `>=0.2.2-rc.1 <0.5.0-0` (manifest verified via DSH compatibility on 0.2.2-rc.1 / 0.3.0-rc.5 / 0.4.0-alpha.2; peers explicitly cover these prereleases; Node.js >= 24.9). The plugin lives in the DSH `web` profile and ships a Node half (`dist/index.mjs`) plus a browser half (`dist/client.js`).

## Features

- **Capture** decisions / preferences / lessons / corrections from live sessions (rule extraction + noise gate + de-personalization).
- **Retention**: three tiers (S/M/L), forgetting curve `R(t)`, reinforcement only when a memory is actually used, soft-delete + audit + rollback.
- **Recall**: first-turn index injection with byte budget, keyword search (FTS5), explain/why-this-memory diagnostics.
- **Profile**: user & project profiles aggregated into slots, with optional LLM-written descriptions and template fallback.
- **Profile injection**: first-turn untrusted profile snapshot in Markdown list form (`## 用户画像` / `## 项目画像 · name`, `- topic：value`; weak ends with `（待确认）`; whole-item truncation, profile total ≤600; digest-based updates; no LLM in the hook).
- **Rules (R5.2)**: repeated cross-session conventions become rule proposals (deterministic trigger/evidence gate; optional validated LLM phrasing with template fallback); adopt writes only the `dsh-memory` marker section of a whitelisted `AGENTS.md` after explicit confirmation, with audit + rollback + denylist.
- **Consolidation**: verify / merge / anchor / archive pipeline; optional LLM for verify, merge, topic anchor and noise (5s timeout, JSON validation, anti-fabrication, graceful fallback).
- **Anchor navigation**: file/topic anchors, inline editing with optimistic lock + audit + rollback.
- **History import (R7)**: scan historical DSH sessions (platform `sessionPersistence` first, `node:zlib` zstd fallback), preview → import → progress → undo.
- **Web panel**: memory library, insights dashboard, decay curves, trend charts, two-step consolidation with 10s undo.

## Install

```bash
# build from source
pnpm install
pnpm build          # dist/index.mjs + dist/client.js
npm pack --pack-destination artifacts

# install into the DSH web profile
dsh plugin --profile web remove dsh-memory 2>/dev/null || true
dsh plugin --profile web add ./artifacts/dsh-memory-<version>.tgz
# verify the patch injection (should be 3 lines)
grep -c dsh-memory ~/.dsh/profiles/web/cordis.patch.yml
```

Restart `dsh web` afterwards. See [`SMOKE.md`](SMOKE.md) for verification steps.

## Configuration

Add to the `dsh-memory` entry in `~/.dsh/profiles/web/cordis.patch.yml`:

```yaml
- id: dsh-memory
  name: dsh-memory
  config:
    enabled: true
    llmProfile: true          # LLM-written profile descriptions (template fallback)
    llmConsolidate: false     # opt-in LLM for consolidation (default off)
    llmTimeoutMs: 30000        # #217: 5s→30s
    topK: 4
    injectBudgetChars: 4000
    profileInjection: first-turn   # first-turn | off
    userProfileBudgetChars: 256    # 20~256（#217）
    projectProfileBudgetChars: 256
    contextBudgetChars: 120        # T103 当前上下文
    ruleMinEvidence: 3             # 规则提议：证据数下限
    ruleMinSessions: 2             # 规则提议：跨会话数下限
    ruleCooldownDays: 7            # 同 hash 冷却期
    ruleLlm: true                  # 允许 LLM 参与规则措辞（失败回退模板）
    forgetThreshold: 0.2
```

LLM routing follows the DSH default model unless you pin `llmProvider` / `llmModel` (also editable in the panel: Cognitive tab → AI Model).

## Development

```bash
pnpm install
npx tsc -p tsconfig.json && npx tsc -p tsconfig.client.json
pnpm build
pnpm test            # smoke + render-xss + migration + profile-injection
pnpm test:all        # + noise-gate + profile-aggregate + profile-injection
pnpm preflight        # 发布前检查（tgz/空库/测试残留）
```

## Layout

```
src/        Node (Cordis) half: store, capture, decay, profile, consolidation, RPC, history import
src/client* Browser half: panel UI (library, insights, drawer, charts)
test/       smoke and regression scripts
docs/       design/tech/review notes
release/    build ledger and release notes
```

## Status & Releases

- **Latest release:** [v0.14.35](https://github.com/gonshell/dsh-memory/releases) — `release#2` (build v0.14.35)
- **Versioning:** `MAJOR.MINOR.PATCH`; every shipped version is tagged `vX.Y.Z` and recorded in [`release/BUILDS.md`](release/BUILDS.md)
- **Compatibility:** DSH `>=0.2.2-rc.1 <0.5.0-0` via `engines.dsh` (peers also explicitly list 0.3.0-rc.5 / 0.4.0-alpha.2; Node.js `>=24.9`, tested with v24.12), Cordis `>=4.1.0 <5.0.0-0 || >=4.2.2-alpha.4 <5.0.0-0`
- **Changelog:** [`CHANGELOG.md`](CHANGELOG.md)
- **Issues:** https://github.com/gonshell/dsh-memory/issues

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). In short: open an issue first for non-trivial changes, keep changes scoped, run `pnpm test` before sending a PR, and reference an issue ID in the commit message.

## License

[MIT](LICENSE) © 2026 xiesg (gonshell)
