---
'@oet/tonnage-core': minor
'@oet/tonnage-web': minor
---

Default saddle and leg sizes now follow the vessel diameter, and brackets the load on them, from published support details. **Weights change** for items that use the built-in supports without typed sizes. Before → after, kg:

| Shell OD × t, mm | Two saddles | Legs (1.5 m) |
| --- | --- | --- |
| 800 × 8 | 81 → 60 | 209 → 51 |
| 1200 × 10 | 248 → 90 | 209 → 71 |
| 1576 × 12 | 514 → 168 | 209 → 100 |
| 2024 × 12 | 917 → 335 | 209 → 242 |
| 2500 × 12 | 1505 → 502 | 209 → 217 |
| 3000 × 12 | 2319 → 714 | 209 → 368 |

A project saved with the older sizes shows a notice on the Supports tab and a warning until "Use the current sizes" is clicked. Typed sizes and issued revisions do not change.
