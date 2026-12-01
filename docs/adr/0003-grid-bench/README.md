# ADR-0003 grid benchmark

The measurement behind ADR-0003 (`docs/DECISIONS.md`). Throwaway code, kept for reproducibility; it is
not part of the pnpm workspace and is excluded from lint.

**Grid**: 300 rows × 12 columns, every cell a controlled `<input>`: the worst case for the PRD's
300-row bulk-entry target (PRD §3). Real `EditableTable` cells render text and mount one editor on
focus, so production numbers will be lower.

**Variants**: React 19.3 with plain rows (`React.memo` per row), React 19.3 with TanStack Table 9.3
(`useTable`, no memoisation), Svelte 5.59 with runes (`$state`, keyed `#each`, `bind:value`).

**Operations**, each timed synchronously from the state change to committed DOM plus a forced layout
(`flushSync`, then `document.body.offsetHeight`):

- `mount`: first render of the whole grid.
- `edit`: change one cell (immutable row update in React, proxy write in Svelte).
- `paste`: replace all 300 rows (an Excel paste).

**Run**: production build served by `vite preview`, headless Chromium (Playwright 1.63), viewport
1920×1080; 5 fresh page loads per variant, each 1 mount + 30 edits + 10 pastes. Median and p95 in ms.

```
npm install && npm run build && npm run bench
```

## Results (2026-12-01, cloud sandbox: 4 vCPU Intel Xeon @ 2.10 GHz)

| Variant | mount median / p95 | edit median / p95 | paste median / p95 | JS gzip |
| --- | --- | --- | --- | --- |
| React 19 plain + memo rows | 134 / 178 | 6.2 / 13.7 | 76 / 116 | 69 kB |
| React 19 + TanStack Table 9 | 129 / 175 | 8.8 / 17.0 | 73 / 108 | 78 kB |
| Svelte 5 | 136 / 165 | 1.7 / 2.8 | 65 / 100 | 18 kB |

Mount and paste are dominated by browser style and layout of 3 600 inputs, so all three are within
10 % of each other. A single-cell edit is where the frameworks differ, and every variant is an order of
magnitude inside the 100 ms interaction → live-panel budget (PRD §23), most of which belongs to the
kernel's 50 ms `evaluateEquipment`.
