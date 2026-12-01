# @oet/tonnage-web

The Tonnage PWA: React 19 + TypeScript + Vite, TanStack Table under `EditableTable`, Zustand stores
(ADR-0003). Design brief: `docs/UI-DESIGN.md`. Rules: `.claude/rules/web.md`. No runtime network requests.

| Path | What |
| --- | --- |
| `src/app/` | App root, i18n (`t()` + `strings.en.ts`), theme application, PWA update banner |
| `src/workbench/` | Three-pane shell: top bar, project tree, equipment editor, live panel |
| `src/store/` | Zustand stores; the only place that persists anything (ADR-0028): `project.ts` (open project + undo/redo), `db.ts` (IndexedDB), `session.ts` (autosave, reopen), `evaluation.ts` (live `ProjectResult`), `ui.ts` (theme, drawers) |
| `src/datasets/` | The evaluation environment: vendored `datasets/` and built-in parts as lazy chunks |
| `src/styles/` | Design tokens (`tokens.css`), self-hosted font, base styles |
| `public/` | Icons, manifest assets, `theme-init.js` (applies the theme before first paint) |
| `e2e/` | Playwright specs, run against the production build |

```
pnpm dev                                   # http://localhost:5173 (no CSP in dev)
pnpm build && pnpm preview                 # production build with CSP and service worker
pnpm e2e                                   # Playwright against the preview server
pnpm screenshots                           # writes screenshots/workbench-<w>x<h>-<theme>.png
```
