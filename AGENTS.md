# Godpowers repository

This repository is Godpowers itself: a small Node.js CLI (`bin/`, `lib/`) plus
the skills (`skills/<name>/SKILL.md`) and agents (`agents/`) it installs into
AI coding tools. `ARCHITECTURE.md` maps the modules.

## Working here

- Keep `lib/` dependency-free and covered (90% lines, 75% branches).
- Skills and agents have token budgets enforced by the tests. Prefer a CLI
  check or a hook over more instructions.
- No em dashes, en dashes, or emoji in any file (`npm run lint` checks).
- Releases publish from a `v*` tag push, never `npm publish` by hand. See
  CONTRIBUTING.md.

## Checks

- **Fast** checks for a skill change are `node --test test/package.test.js test/codex-meta.test.js`
  and `npm run budget`. Run the relevant CLI suite too, such as `node --test test/handoff.test.js`.
- For the behavioral suite, run `node --test test/behavior-*.test.js` and
  `npm run eval:behavior` offline. Live trials use the signed-in plan.
- **Full** checks are `npm test` and `npm run release:check` (lint, coverage,
  prompt budget, package check and dependency audit including development tools).
- Windows CI runs `node scripts/check-windows.js` for native hook quoting and
  session permissions. Run it only on Windows.

Use `node bin/godpowers.js status --handoff` to exercise this checkout.
An older global `godpowers` can shadow the npm command inside this repository.
If the Node test reporter prints check marks, use
`NODE_OPTIONS=--test-reporter=tap node bin/godpowers.js verify "npm test"`
so the generated ledger follows the project's text rules.

<!-- godpowers:begin -->
## Godpowers

Project state lives in `.godpowers/` (STATE.md, PLAN.md, DECISIONS.md). Before calling code work done,
run `npx -y @hxp-tools/godpowers@7 verify "<check command>"`. `/god` shows the next step.
<!-- godpowers:end -->
