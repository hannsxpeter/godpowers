---
godpowers: 7
project: godpowers
stage: done
verify: npm test
risk: lib/cli.js, lib/evidence.js, lib/gate.js, lib/install.js, lib/risk.js, lib/status.js
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-19
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- Deep Council for PR #120 covers the entire change against main, including the CSV timing adjustment. Keep the pull request in draft.
- Implemented project memory, linked requirements, impact analysis, durable handoffs, optional review and audit Councils, and package repeatability with eight commands and four agents.
- The final deep code review and security audit each passed with three 10/10 readings. The accepted fixes include CRLF plan parsing, saved-base recovery, private failed-audit summaries, ledger write recovery and fixture-local test isolation.
- If lint reports an unreadable ledger during a concurrent write, let the writer finish and retry lint. Investigate any persistent error before proceeding.
- Reproduced the CSV handoff failure by delaying the previous commit lookup by 450 ms. Git timed out at 250 ms. The spawned test now uses the same five-second allowance as the handoff suite. Six delayed reruns passed with the original assertions.
- OpenCode loaded all four roles from 7.6.0. The planner's example reached the executor's tests. With one provider enabled, the reviewer and auditor passed the evidence to independent Codex sessions.
- Released 7.6.0 from ea288b4 after merging PR #118. The public npm archive matched a clean build of the tag byte for byte. Its signature and provenance passed.
- The CLI, Claude Code plugin and nine skills passed clean installation checks. Claude Code and Codex each found all four agents. The synced presets remained unchanged.
- In the live trial the auditor rejected an expanded input contract. The same executor fixed it. All 11 tests and 19 probes passed, stale approvals were rejected, and fresh review and audit cleared the gate.
- Verified all four hooks again on the installed Mac runtime. The resumed session recovered after the lock owner died while another process had the recorded PID. Live commit dry runs covered both allow and deny, and Stop cleared after verification.

## Next
- Keep PR #120 in draft for maintainer review. The local ship gate passes on the PR base.
- Recheck native startup and prompt context delivery when Grok Build changes its hook support.

## Risks
- [x] high: Verified identical requirements and links for LF and CRLF plans.
- [x] high: A stale or incomplete Council must not satisfy a requested review or audit.
- [x] medium: Keep untrusted project links and handoff data bounded and inert.

## Handoff
```json
{
  "version": 1,
  "workId": "gp-pr120",
  "base": "f43e811073a12216849aac9e4ad6b8dd45dd2220",
  "builders": [
    "openai/gpt-6.2-sol/high",
    "openai/gpt-6.3-astra/xhigh"
  ],
  "assignments": [
    {
      "slice": 1,
      "owner": "lead",
      "paths": [
        "scripts/check-pack.js",
        "scripts/check-pack-reproducibility.js",
        "package.json"
      ]
    },
    {
      "slice": 2,
      "owner": "lead",
      "paths": [
        "lib/inspection.js",
        "lib/verdict.js",
        "lib/status.js",
        "lib/lint.js",
        "test/inspection.test.js"
      ]
    },
    {
      "slice": 4,
      "owner": "coverage-builder",
      "paths": [
        "lib/coverage-links.js",
        "lib/templates.js",
        "test/coverage-links.test.js"
      ]
    },
    {
      "slice": 6,
      "owner": "memory-builder",
      "paths": [
        "lib/project-memory.js",
        "lib/reviews.js",
        "test/project-memory.test.js"
      ]
    },
    {
      "slice": 7,
      "owner": "memory-builder",
      "paths": [
        "lib/impact.js",
        "test/impact.test.js"
      ]
    },
    {
      "slice": 8,
      "owner": "council-builder",
      "paths": [
        "lib/council.js",
        "lib/handoff.js",
        "lib/gate.js",
        "test/behavior-council.test.js",
        "test/council.test.js"
      ]
    },
    {
      "slice": 11,
      "owner": "lead",
      "paths": [
        "lib/workflow.md",
        "lib/cli.js",
        "docs/reference.md",
        "scripts/behavior/cases.js",
        "ARCHITECTURE.md",
        "skills/god/SKILL.md",
        "skills/god-build/SKILL.md",
        "skills/god-status/SKILL.md",
        "skills/god-ship/SKILL.md",
        "skills/god-review/SKILL.md",
        "README.md"
      ]
    },
    {
      "slice": 9,
      "owner": "lead",
      "previousOwners": [
        "council-builder"
      ],
      "paths": [
        "lib/evidence.js",
        "test/evidence.test.js"
      ]
    }
  ],
  "findings": [],
  "requests": {
    "review": {
      "mode": "deep",
      "round": {
        "id": "pr120-review-10",
        "tree": "02b1740ca63f595091e5d38e138f9e012205822a0c8443d83d6141aa48eea5a1",
        "checkId": "ev_mxu4kpph_126c00"
      }
    },
    "harden": {
      "mode": "deep",
      "round": {
        "id": "pr120-harden-3",
        "tree": "02b1740ca63f595091e5d38e138f9e012205822a0c8443d83d6141aa48eea5a1",
        "checkId": "ev_mxu4kpph_126c00",
        "reviewId": "ev_mxu4mp3k_8fcfc1"
      }
    }
  }
}
```
