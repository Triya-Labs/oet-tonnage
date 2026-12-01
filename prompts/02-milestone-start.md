# Milestone start (coordinator message, used when a milestone completes and the next begins)

M<N-1> is complete per `docs/ROADMAP.md` acceptance and the integrator's last run was green. Start M<N>.

Rules unchanged: one roadmap line item per thread, dependencies as ordered in the roadmap, at most <3|5> concurrent threads, tests first, `pnpm check` green, auto-merge on green, docs and ADRs in the same PR, `needs-human` only for the cases in the project instructions.

For M<N> specifically:
- <paste the milestone's item list from docs/ROADMAP.md, or say "all items as listed">
- Model: <Opus/high for kernel-heavy items; Sonnet/medium for UI polish and docs>
- First thread: <the item that owns shared files, alone>, then parallelise.

Post when M<N> is complete or something is blocked on me.
