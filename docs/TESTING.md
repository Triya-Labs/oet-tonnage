# Tonnage — Testing and verification

Every PR must keep `pnpm check` green: typecheck, lint, unit tests, reference cases, build, e2e, size budget. Threads working in autodrive treat a red check as a blocker to fix, never to skip.

## 1. Layers

| Layer | Tool | Lives in | Covers |
| --- | --- | --- | --- |
| Kernel unit | vitest | `packages/core/test/**` | every primitive formula, head geometry, partial volumes, expression language, buckets, allowance, builders, parts, package round-trip, migrations, diff |
| Dataset | vitest | `packages/core/test/datasets/**` | schema, uniqueness, sanity, spot-checks vs second source, provenance presence |
| Reference cases | vitest + CLI | `reference-cases/**` | whole-equipment expected weights with tolerances |
| Benchmarks | vitest bench + budget tests | `packages/core/test/bench/**`, `apps/web/src/perf/**` | 300-line equipment < 50 ms (`evaluate-budget.test.ts` gates `pnpm check`; `pnpm bench` reports); `evaluateProject` on the whole sample project < 50 ms and its largest equipment (E-201) < 20 ms |
| UI unit | vitest + testing-library | `apps/web/src/**/*.test.ts(x)` | editable table behaviour, unit display, store, migrations glue |
| E2E | Playwright (Chromium) | `apps/web/e2e/**` | quick-start → five weights; paste 300 nozzle rows; export → import round-trip → identical hash; PDF/XLSX produced; offline reload works; theme toggle |
| Visual | Playwright screenshots | `apps/web/e2e/visual/**` | workbench at 1366×768 and 1920×1080, light and dark |
| Performance | script + Playwright | `scripts/size-budget.mjs`, `e2e/perf.spec.ts` | first visit (everything precached: all three styles, datasets, reports) < 2 MB gz; nothing lazy on the critical path; interaction to live-panel update < 100 ms (200 ms on CI); faces per style and the report generator load on demand (ADR-0109) |

## 2. Reference cases

`reference-cases/<slug>/case.json` = a complete `ProjectDoc` with one equipment; `expected.json` = the five weights (and bundle weight, `cgMm` and `cgOffsetMm` where relevant) with a tolerance; `README.md` = where the expected numbers come from (hand calculation shown line by line, or a published worked example with citation). `tonnage-cli ref` compares each bucket total (modelled + allowance, per unit) and fails a case on any error diagnostic, any warning not listed in `expected.json` `allowWarnings`, non-deterministic results, or an `expected.json` it cannot check fully (format and rules: `reference-cases/README.md`, ADR-0021). `tonnage-cli ref <case> --package <zip>` checks a package exported from the app against a case instead of its `case.json` (ADR-0054).

Required set (create as the builders land):

| Slug | Equipment | Source of expected numbers |
| --- | --- | --- |
| `drum-horizontal-cs` | 2000 ID × 12 × 6000 TL, 2:1 heads, 2 saddles, 8 nozzles, insulation | hand calculation in README |
| `column-trays-ss` | 1800 ID × 10 × 24 000 TL, 40 valve trays, skirt, platforms, packing section | hand calculation |
| `exchanger-beu` | 700 ID shell, 19.05 × 2.11 × 6000 U-tubes, 30° pitch 25.4, 4 passes, estimated tube count | hand calculation (the layout of KERNEL §6.2 re-written in `tube_layout.py`) + tube count vs published count table in its README (the ±2 % check itself is issue #102) |
| `exchanger-aes` | floating head with backing ring, segmental baffles 25 % cut, datasheet tube count and OTL | hand calculation |
| `kettle-reboiler` | the kettle quick-start's defaults (sample E-301): BKU, 600 port shell, 30° cone to a 900 kettle, estimated U-tube count, baffles from a spacing, shell-side liquid at the 650 mm weir on the flat-bottom stack (ADR-0064) | hand calculation (`hand_calc.py`, partial volumes integrated numerically, closed forms cross-checked) |
| `tank-api650-cone` | 20 m D × 12 m H, 5 courses, supported cone roof, wind girder, spiral stair | hand calculation (`hand_calc.py`); the lines below the hydro buckets' tolerance (access steel, column displacement, liquid and test water) are also checked line by line in `packages/core/test/cli.test.ts` |
| `custom-lump` | Custom equipment (air cooler AC-101): a lump weight per bucket at maturity datasheet | hand calculation (`hand_calc.py`: lump × 1.18) |
| `reactor-internals` | 4000 ID with internal dome (R 8000, 2000 hole), packing support ring, vortex breaker — custom parts | hand calculation (exercises revolve + expressions + lookup tables) |
| `sphere-storage` | 12 m ID × 40 sphere on 8 ISHB 450 columns with X-bracing in every bay, LPG-like liquid to 85 %, site test full | hand calculation (`hand_calc.py`); columns, bracing, liquid and test-water lines are also checked line by line in `packages/core/test/cli.test.ts` |
| `silo-hopper` | cylinder + 60° hopper cone, flat roof, legs, stored bulk solid | hand calculation (`hand_calc.py`); the stored-material and test-water lines are also checked in `packages/core/test/cli.test.ts` |
| `drum-horizontal-reducer` | horizontal drum with a concentric cone Ø2000 → Ø1000 between two shells, hemi heads, liquid part-way up every element, shop and site test full (ADR-0099) | hand calculation (`hand_calc.py`, the cone by closed form and by integration); liquid and test-water lines also checked in `packages/core/test/cli.test.ts` |
| `column-two-compartment` | vertical ID 1600, 2:1 bottom, intermediate and top heads; a whole-vessel liquid in the lower compartment, a per-element liquid in the upper shell, test full (ADR-0099) | hand calculation (`hand_calc.py`); both liquids and the test water also checked in `packages/core/test/cli.test.ts` |
| `column-ring-girder` | vertical ID 2000 × 12 × 8000, 2:1 heads, carried on a `builtin.ring-girder` box girder (b 300, h 400, web 1), test full (ADR-0106) | hand calculation (`hand_calc.py`); the girder line and its primitive counts also checked in `packages/core/test/cli.test.ts` |
| `jacketed-reactor` | 2400 ID × 14 × 3600 TL, 2:1 heads, conventional jacket round the bottom head with a closure ring, jacket fluid and test water, agitator nozzle, agitator and drive as loose weights | hand calculation (`hand_calc.py`); the jacket steel, fluid and test-water lines are also checked in `packages/core/test/cli.test.ts` |
| `hairpin-double-pipe` | one double-pipe hairpin over the piping list: NPS 2 inner pipe with a return bend, flanges and bolted flange pairs, NPS 4 outer pipe as the annulus with four closure rings, annulus nozzles and crossover; oil tube side, water shell side, shop and site test full (ADR-0087) | hand calculation (`hand_calc.py`); the inner-pipe line and both sides are also checked in `packages/core/test/cli.test.ts` |

Tolerance: ±0.5 % on modelled weights (these are deterministic formulas), ±2 % on tube count estimate vs published tables. Community-contributed real items go in `reference-cases/community/<slug>/` with `expected.json` from as-built weights and a looser tolerance (±3 % at Detailed).

## 3. Test-writing rules

- TDD on the kernel: write the test and expected number (derived by hand, shown in a comment) before the implementation.
- One fixture per primitive kind in `packages/core/test/fixtures/primitives/` with hand-computed expected values and the arithmetic in a comment.
- Package round-trip test: build → export → import into an empty store → evaluate → `contentHash` equal.
- Migration test per schema bump: archived `vN` fixture → migrate → validates against `vN+1` zod schema and evaluates to the same weights.
- Determinism test: evaluate twice → `deepEqual`.
- No snapshot tests of large JSON blobs for formulas (they hide wrong numbers); snapshot tests are fine for SVG sketches and PDF layout.

## 4. Commands

```
pnpm install
pnpm check            # everything CI runs
pnpm test             # unit (core + web)
pnpm test:ref         # reference cases via CLI
pnpm bench
pnpm e2e              # Playwright (needs `pnpm build` first)
pnpm screenshots      # UI-PR screenshots, 1366×768 and 1920×1080, light and dark
pnpm size
```

## 5. Definition of done for a thread

A thread's PR is done when: the feature's PRD section is implemented or the PR says which part is deferred and why; tests for every new formula/behaviour exist; `pnpm check` passes in CI; the PR description lists the PRD sections touched, screenshots for UI changes, and the reference cases affected; `docs/` updated when behaviour or shapes changed.
