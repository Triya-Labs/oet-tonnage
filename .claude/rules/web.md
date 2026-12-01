---
paths:
  - "apps/web/**"
---

# Web app rules (`apps/web`)

- Import weights and geometry only from `@oet/tonnage-core`; never compute a weight in the UI.
- Follow `docs/UI-DESIGN.md`: three-pane workbench, tabular numerals, one accent colour, 120–180 ms motion, light default + designed dark theme, keyboard-complete tables.
- Reuse `EditableTable` for every grid; do not create one-off table components.
- All user-facing strings go through the i18n helper (`t('…')`), English only for now.
- No external network requests at runtime: no CDNs, no web fonts, no analytics, no error reporting. Self-host the font (subset). CSP in `index.html` must stay `default-src 'self'`.
- Persistence only via `src/store/` (IndexedDB + optional FS Access link). Every stored document carries `schemaVersion`.
- PDFs/XLSX/CSV take a `ProjectResult`; they never recompute.
- Each UI PR includes Playwright coverage for the new flow and screenshots at 1366×768 and 1920×1080, light and dark.
- Respect `prefers-reduced-motion`; all interactive elements have labels and visible focus.
- Keep the initial bundle under the size budget (`pnpm size`); code-split datasets and report generators.
