# @oet/tonnage-web

## 1.0.0

### Major Changes

- First stable release of the Tonnage PWA (1.0).

  - Builders and tabs for every equipment type, a live weight panel (shared-scale weight schedule, delta chip, BOM subtotals), sketches with a drafting layer, revisions, compare, cost pages, a thickness helper, a library with parts, lookup tables and standard packs, and imperial display units.
  - Four visual styles, Drafting sheet (default), Instrument panel, Workshop ticket and Professional (plain blue and white, larger type, AAA text contrast, for readers new to engineering software), each in light and dark, chosen from described cards in Settings; motion that stops under `prefers-reduced-motion`; WCAG AA contrast enforced for all eight token sets; an axe sweep over every route, style and theme.
  - PDF, workbook, CSV, BOM and material take-off reports in the Drafting sheet style regardless of the on-screen style.
  - Full sample project with one equipment of each type; in-app Help that works offline; offline PWA with no network requests while you work.
  - First visit under 2 MB gzipped with all four styles; edit-to-live-panel update under 100 ms.

### Patch Changes

- Updated dependencies
  - @oet/tonnage-core@1.0.0
