# Tonnage — Autodrive protocol

How Tonnage is developed with a Claude Code **project** (claude.ai/code → Projects) running cloud threads, with the maintainer checking in roughly once a week. This file is read by every thread; the same text, condensed, is the project's instructions (`prompts/00-project-instructions.md`).

## 1. Roles

| Role | Who | Does |
| --- | --- | --- |
| Coordinator | Claude in the project conversation | Turns `docs/ROADMAP.md` into threads, one line item each; tracks state; posts a weekly digest; never writes code itself |
| Worker thread | A cloud session | One roadmap item → branch → tests + code + docs → PR → watches CI → auto-merge |
| Integrator | A scheduled thread (weekly) | Rebases/merges stragglers, runs the full reference suite on `main`, files issues for regressions, updates `ROADMAP.md` status |
| Reviewer | A scheduled thread (nightly) | Reviews merged PRs since last run against PRD principles; opens `fix/` threads for violations; never reverts |
| Maintainer | Shubham | Answers `needs-human` items, verifies dataset spot-checks, reads the weekly digest, steers scope |

## 2. Thread lifecycle (worker)

1. Read `CLAUDE.md` → the docs it lists → the roadmap item → any linked issue.
2. Create branch `m<N>/<slug>` from `main`. Create a draft PR immediately with the template filled in ("What" and "PRD sections").
3. Work in small commits; push at least hourly. Write tests first for kernel work.
4. Run `pnpm check` locally. Fix until green.
5. Mark PR ready. Enable auto-merge (`gh pr merge --auto --squash`). Watch CI; fix failures; address review comments from the Reviewer thread.
6. Report back to the coordinator in one message: what landed, what was deferred (with an issue number), anything a human must look at.
7. If the sandbox is recycled, resume from the pushed branch; never redo merged work.

## 3. Decision policy

- **Decide and record**: anything the docs leave open and that is reversible (library choice within ADR rules, component structure, naming, default values inside PRD ranges). Write an ADR or a doc note in the same PR.
- **Decide, record, and flag**: reversible but with product impact (a default allowance %, a preset value, a UI pattern). Proceed; add a `needs-human` label on the PR *after* merge via an issue titled "Review: …" so the maintainer can revisit without blocking.
- **Stop and ask (needs-human)**: irreversible or protected: schema changes that would break existing packages, anything under `datasets/**` transcribed rows (spot-check verification), `docs/PRD.md` changes, workflow/permissions changes, deleting a reference case, publishing a release tag, any external service or secret. Open the PR, label `needs-human`, post to the coordinator, move on to the next item.

## 4. Merge policy (ADR-0008)

- `main` is protected: CI required, linear history, squash only, auto-merge allowed.
- `CODEOWNERS` requires maintainer approval for protected paths; everything else merges on green.
- A PR touching more than one roadmap item is split.
- Reverts are a maintainer decision; threads open a `fix/` PR instead.

## 5. Quality bars every thread enforces

- Tests with hand-derived expectations for every formula; `pnpm check` green.
- Docs updated in the same PR; ADR for shape/dependency changes.
- No runtime network; size budget; both themes; keyboard-complete tables.
- Reference cases never loosen tolerance to pass.
- PR description complete; screenshots for UI.

## 6. Concurrency and ordering

- The coordinator runs at most **3 worker threads** at a time in M0–M1 (shared files), **5** from M2 onward. Items within a milestone are ordered in `ROADMAP.md`; dependent items wait (e.g. UI tabs wait for EditableTable).
- One thread owns `packages/core/src/model/` at a time (schema changes serialise).
- Dataset threads run in the `oet-datasets` repository; a sync PR in `oet-tonnage` follows each dataset release.

## 7. Scheduled tasks

| Task | Schedule | Prompt | Output |
| --- | --- | --- | --- |
| Nightly review | daily 03:00 Asia/Kolkata | `prompts/04-nightly-review.md` | review comments / `fix:` threads; nothing posted if clean |
| Weekly integrate + digest | Sunday 20:00 Asia/Kolkata | `prompts/05-weekly-integrator.md` | `main` health report, ROADMAP status table updated, digest message to the maintainer with ≤5 decisions needed |
| Triage new issues | on issue opened (GitHub trigger) | `prompts/06-issue-triage.md` | labels, dedupe, convert to thread if `autodrive:ready` |

## 8. Maintainer weekly routine (≈30 minutes)

1. Read the weekly digest in the project conversation.
2. Open **Overview → Waiting on you**; answer each with one line.
3. Approve/decline `needs-human` PRs (dataset spot-checks: tick the sampled rows you verified).
4. Reply "continue" or adjust scope in one message.

## 9. Usage control

- Thread model/effort per `Project settings → General`: Opus/high for kernel and data model threads (M1), Sonnet/medium for UI polish, docs, triage and the nightly review. The coordinator chooses per task ("use a smaller model for this") following `prompts/00-project-instructions.md`.
- Idle threads stop watching PRs after merge (the coordinator asks them to). Archived milestones' threads are resolved.
- If usage limits hit, threads wait and resume; the weekly digest reports how much of the window was used.
