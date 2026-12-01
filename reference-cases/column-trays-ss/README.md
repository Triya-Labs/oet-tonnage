# column-trays-ss

Vertical stainless-steel column, 1800 ID × 10 × 24 000 TL–TL, 2:1 ellipsoidal heads, carbon-steel skirt 3000 high, 40 valve trays with welded support rings, one packed section (3 m of 50 mm metal Pall rings with support grid, hold-down and a distributor), two platforms (one with a caged ladder and clips), 50 mm hot insulation, a 1 m bottom liquid level in operation, hydrotested full in the shop and at site. Maturity **preliminary** (allowance 10 % on everything but liquids and test water, KERNEL §9 defaults). No nozzles: this case checks the body, internals and platforms builders (ADR-0022, ADR-0027).

The expected weights below are worked by hand from the formulas in `docs/KERNEL.md` §1, §2, §5 and §16.6–16.7. `hand_calc.py` repeats the same arithmetic in plain Python, without the kernel (`python3 hand_calc.py`); every number in this file comes from it. It reads the densities, preset rates and the built-in clip's defaults from the vendored `datasets/` JSON, so no catalogue value is typed in.

## Inputs (case.json)

| Item | Input |
| --- | --- |
| Shell | ID 1800, t 10, L 23 900 (24 000 TL–TL − 2 × 50 straight flange; elements are additive, KERNEL §16.6), SA-240 304/304L (form default) |
| Heads (×2) | 2:1 ellipsoidal, ID 1800, t 10, straight flange 50, SA-240 304/304L |
| Skirt | cylindrical, OD 1820 × 10 × 3000, SA-516 Gr.70 (element material) |
| Densities | `materials` 1.0.0: stainless 304 family 8000 kg/m³, carbon steel 7850 kg/m³ (specs use their family density) |
| Trays | valve, bottom EL 1000, top EL 18 550, spacing 450 → count computed; no preset named → `preset.trays` `GENERIC` 102 kg/m²; default support ring w 60 × t 10 in the shell material |
| Packing | `preset.packing` `PALL RING 50 METAL` 259 kg/m³, bed 3000; support grid 30 kg/m², hold-down 15 kg/m², one distributor 120 kg (case inputs) |
| Platform 1 | EL 9000, 180°, width 1000, default clearance 50; `preset.platform` `BAR GRATING 30X3 MM 30X100` 23.6 kg/m²; handrail default `preset.handrail` `PIPE RAILING 1-1/2 SCH 40` 9.859 kg/m; ladder 9000 high at 15 kg/m with cage 10 kg/m (case inputs); clips `builtin.clip` 1.0.0 with n = 6 (other inputs default: 100 × 150 × 10) |
| Platform 2 | EL 21 000, 360°, width 1200, clearance 100, same grating, default handrail |
| Insulation | hot, 50 mm, ρ 120 kg/m³, cladding 5 kg/m², +10 % area, all elements (the skirt is excluded by default) |
| Liquid | level 1000 mm above the bottom tangent line, ρ 750 kg/m³ |
| Hydrotest | shop full, site full, water 1000 kg/m³; nothing flagged installed during the test |

## 1. Body

- Shell: π · Dm · L · t · ρ = π × 1.810 × 23.900 × 0.010 × 8000 = **10 872.17 kg**
- Heads: inside semi-axes a = 0.900, b = 0.450 m. A₀ = π·a² + π·b²/(2e)·ln((1 + e)/(1 − e)), e = 0.8660254 → **3.512112 m²**; M = π·(b + (a²/c)·arcsin(c/a)), c = 0.7794229 → **4.832648 m** (derivation in `drum-horizontal-cs`). Dish solid A₀·t + M·t² + (2π/3)·t³ = **0.03560648 m³**; straight flange π × 1.810 × 0.050 × 0.010 = **0.00284314 m³**; one head (0.03560648 + 0.00284314) × 8000 = **307.60 kg**, two **615.19 kg**
- Skirt (category `support`): π × (1.820 − 0.010) × 3.000 × 0.010 × 7850 = **1339.12 kg**

## 2. Trays (KERNEL §5, §16.7)

- Count = floor((18 550 − 1000) / 450) + 1 = floor(39) + 1 = **40**
- Deck: π/4 × 1.8² = 2.544690 m² × 102 kg/m² = 259.558 kg × 40 = **10 382.34 kg** (category `tray`, shop-fitted: every bucket)
- Rings: annulus(1800, 1800 − 2 × 60 = 1680, 10): π/4 × (1.8² − 1.68²) × 0.010 × 8000 = 26.2386 kg × 40 = **1049.54 kg** (category `welded-internal`)

## 3. Packing

- Bed: 2.544690 × 3.0 × 259 = 1977.224 kg; hold-down 2.544690 × 15 = 38.170 kg; distributor 120 kg → packing line **2135.39 kg** (category `packing`: operating only)
- Support grid: 2.544690 × 30 = **76.34 kg** (category `welded-internal`)

## 4. Platforms

D_in = shell OD 1820 + 2 × insulation 50 + 2 × clearance; D_out = D_in + 2 × width (KERNEL §5).

- Platform 1: D_in = 1820 + 100 + 100 = 2020, D_out = 4020. Grating ½ × π/4 × (4.02² − 2.02²) = 4.743805 m² × 23.6 = 111.954 kg; handrail ½ × π × 4.02 = 6.314601 m × 9.859 = 62.256 kg; ladder 9 × 15 = 135 kg; cage 9 × 10 = 90 kg → **399.21 kg**
- Clips: 6 × 0.100 × 0.150 × 0.010 × 8000 = **7.20 kg** (category `welded-external`: every bucket)
- Platform 2: D_in = 1820 + 100 + 200 = 2120, D_out = 4520. Grating π/4 × (4.52² − 2.12²) = 12.516105 m² × 23.6 = 295.380 kg; handrail π × 4.52 = 14.199999 m × 9.859 = 139.998 kg → **435.38 kg**
- Platforms (category `platform`) are in operating and site hydro only (PRD §6).

## 5. Insulation

- Shell π × (1.820 + 0.100) × 23.900 = 144.1614 m²
- Each head: dish offset by t + u = 0.060 m, A(0.060) = A₀ + 2·M·0.060 + 2π·0.060² = 4.114650 m², plus straight flange π × 1.920 × 0.050 = 0.301593 m²
- Total (144.1614 + 2 × 4.416243) × 1.10 = **168.2933 m²**; mass × (0.050 × 120 + 5) = × 11 = **1851.23 kg**

## 6. Liquid and test water

Level datum: the bottom tangent line (the joint of the dish and its straight flange, ADR-0020).

- Liquid at 1000 mm: dish π·D³/24 = 0.763407 m³ + 2.544690 × 1.000 = 3.308097 m³ × 750 = **2481.07 kg**
- Inside volume: 2 × 0.763407 + 2.544690 × (23.900 + 2 × 0.050) = **62.599375 m³**; test water **62 599.38 kg** (no displacement)

## 7. Five weights

| Bucket | Steel and other items in it | Σ modelled | Total (× 1.10, + liquid/water) |
| --- | --- | --- | --- |
| Fabrication | shell, heads, skirt, tray decks, rings, support grid, clips | 24 341.91 | **26 776.10** |
| Empty | same | 24 341.91 | **26 776.10** |
| Operating | all lines | 29 163.11 | 32 079.42 + 2481.07 = **34 560.50** |
| Shop hydro | as fabrication | 24 341.91 | 26 776.10 + 62 599.38 = **89 375.47** |
| Site hydro | fabrication + platforms + insulation | 27 027.72 | 29 730.49 + 62 599.38 = **92 329.87** |

Tolerance ±0.5 % (deterministic formulas, TESTING §2).

## Not covered yet

- Nozzles, base ring and anchor chairs (the drum case covers nozzles; built-in skirt parts have unsourced defaults, oet-datasets #18).
- Tray liquid hold-up and trays installed during the hydrotest (displacement).
- Head ordered (blank) weight, bundle weight and CG.
