# Contributing to dsh-memory

Thanks for your interest! This project is a Cordis plugin for DeepSeek Harness (DSH). Bug reports, feature requests and pull requests are welcome.

## Before you start

- **Open an issue first** for non-trivial changes (new features, protocol/RPC changes, data schema changes) so the design can be discussed.
- Keep changes **small and scoped** — one concern per PR.
- Never include secrets, tokens, or personal data in issues/PRs/logs.

## Development setup

```bash
# Node.js >= 24.9 required
node -v
pnpm install
# type check both halves
npx tsc -p tsconfig.json
npx tsc -p tsconfig.client.json
# build (dist/index.mjs + dist/client.js)
pnpm build
# tests
pnpm test        # smoke + render-xss
pnpm test:all    # + noise-gate + profile-aggregate
```

## Architecture notes

- Node half: `src/*.ts` — store, capture, decay, profile, consolidation, history import, RPC (`src/rpc.ts`).
- Browser half: `src/client.tsx` — panel UI; React is provided by the host, never bundled.
- RPC contracts are declared once in `src/endpoints.ts` + `src/typert-spec.ts`. **Strict codecs strip undeclared fields** — when adding a field to an API response, update both the schema and the serializer, and add a smoke assertion.
- Do not register `/api` interceptors, and do not bundle `@deepseek-ai/*` packages (they are peers).
- Session events must stay non-blocking: only enqueue quick work on the event hook.
- All deletes are soft deletes; every mutation must be auditable and reversible.

## Commit messages

```
<type>: <summary> (refs #<issue>)
```

Types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`.
Example: `fix: keep anchor fields in listMemories strict codec (refs #116)`

## Pull request checklist

- [ ] `npx tsc -p tsconfig.json` and `npx tsc -p tsconfig.client.json` pass
- [ ] `pnpm test` passes
- [ ] New behavior has a smoke/regression assertion
- [ ] No secrets, absolute private paths, or internal hostnames in new files/logs
- [ ] README/CHANGELOG updated for user-visible changes

## Reporting bugs

Please include: plugin version (`package.json` / panel footer), DSH version, Node version, repro steps, expected vs actual, and relevant `~/.dsh/memory/diag.log` lines (redact paths/secrets).

## License

By contributing you agree your contributions are licensed under the [MIT License](LICENSE).
