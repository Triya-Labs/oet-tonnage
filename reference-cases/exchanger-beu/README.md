# exchanger-beu

Horizontal TEMA **BEU** exchanger, E-101 (TESTING §2): shell 700 ID × 10, 272 U-tubes 19.05 × 2.11 with 6000 mm straight legs on a 30° 25.4 mm pitch, 4 tube passes, one stationary tubesheet, 9 single-segmental baffles at a 25 % cut, 4 tie rods with spacers, 2 pass-partition plates. Maturity **datasheet** (allowance 18 % on every steel category, KERNEL §9 defaults). Both sides full of liquid in operation; shop and site hydrotest full on both sides with the bundle in. No nozzles or supports: this case checks the exchanger builders of KERNEL §6 (ADR-0055 to ADR-0060, ADR-0063).

The tube count is **not** entered: it is the kernel's estimate from the layout generator, so the case pins the layout of KERNEL §6.2 (count, U-bend radii, baffle holes). `tube_layout.py` re-writes those rules in plain Python from the text of §6.2 (lattice, lanes, anchoring, U-tube pairing); `hand_calc.py` does the rest of the arithmetic without the kernel (`python3 -B hand_calc.py`). Every number below comes from it. The carbon-steel density (7850 kg/m³, `materials` family `cs`) and the OTL clearance (`preset.otl-clearance` `U-TUBE`) are read from the vendored `datasets/`.

## Inputs (case.json)

| Item | Input |
| --- | --- |
| Stack (front → rear) | bonnet 2:1 head ID 700 × 10, sf 50 · channel `spool` ID 700 × 10 × 350 · `shell` ID 700 × 10 × 6200 · rear 2:1 head ID 700 × 10, sf 50 (TEMA B-E-U, KERNEL §6.1) |
| Tubes | OD 19.05, wall 2.11 mm, straight leg 6000, pitch 25.4, 30°, 4 passes, U-tubes, SA-179 (tube form default) |
| Tubesheet | stationary, OD 840 × 60, SA-516 Gr.70 (plate form default) |
| Baffles | single segmental, cut 25 %, count 9, t 6 |
| Tie rods | 4 × Ø10 × 5600 |
| Partition plates | 2 × 700 high × 350 long × 10 |
| Liquids | shell side full, ρ 850; tube side full, ρ 990 |
| Hydrotest | shop full, site full (both sides, water 1000 kg/m³) |

## 1. Shell, channel and heads

- 2:1 head, ID 700: a = 350, b = 175, e = √(1 − b²/a²) = 0.8660254. A₀ = π·a² + π·b²/(2e)·ln((1 + e)/(1 − e)) = **531 152.82 mm²**; M = π·(b + a²/c·asin(c/a)), c = √(a² − b²) = **1879.3631 mm** (KERNEL §2; derivation in `drum-horizontal-cs`). Dish A₀·t + M·t² + (2π/3)·t³ + straight flange π × 710 × 50 × 10 → **51.942 kg** each (bonnet and rear head)
- Channel π × 710 × 350 × 10 × 7850 × 10⁻⁹ = **61.284 kg**
- Shell π × 710 × 6200 × 10 × 7850 × 10⁻⁹ = **1085.599 kg**

## 2. Tube layout (KERNEL §6.2)

- OTL = 700 − 24 = **676** (`U-TUBE`: ID > 600 → 24 mm); centre limit Rc = (676 − 19.05)/2 = **328.475**
- Lanes (4 passes, U-tubes): horizontal bend lane, half width max(16/2 + 19.05/2, 1.5 × 19.05) = max(17.525, 28.575) = **28.575**; one vertical lane at x = −Rc + 2Rc/2 = 0, half width **17.525**
- 30° lattice a = 25.4, b = 25.4·√3/2 = 21.997 in each quadrant, first row 28.575 from the bend lane, first column 17.525 from the vertical lane; legs paired across the bend lane → **544 holes, 272 U-tubes**
- Bend radii (= y of the upper legs): 28.575 … 314.537, Σ = 40 328.027 mm, mean R̄ = 40 328.027/272 = **148.2648 mm**; bend length π·R̄ = **465.788 mm** per tube

## 3. Tubes and tubesheet (KERNEL §6.5)

- Tube metal per metre: π × (19.05 − 2.11) × 2.11 × 7850 × 10⁻⁶ = 0.881486 kg/m
- Legs 272 × 2 × 6.000 m × 0.881486 = **2877.170 kg**; bends 272 × 0.465788 m × 0.881486 = **111.679 kg** → tubes **2988.849 kg**
- Tubesheet: plate π/4 × 840² × 60 × 7850 × 10⁻⁹ = 261.017 kg − 544 holes × π/4 × 19.45² × 60 × 7850 × 10⁻⁹ = 76.129 kg → **184.889 kg**

## 4. Baffles (KERNEL §6.4)

- Disc R = (700 − 5)/2 = 347.5; window chord d = 700 × (0.5 − 0.25) = 175; seg(R, d) = R²·acos(d/R) − d·√(R² − d²) = 73 415.20 mm²; outline πR² − seg = **305 951.74 mm²**
- 9 plates, alternating window up / down, first up: 5 up (holes with y ≤ 175) and 4 down (y ≥ −175). The layout has 438 hole centres on each side → 5 × 438 + 4 × 438 = **3942 holes** of Ø19.85 (OD + 0.8)
- 9 × 305 951.74 × 6 × 7850 × 10⁻⁹ = 129.693 kg − 3942 × π/4 × 19.85² × 6 × 7850 × 10⁻⁹ = 57.458 kg → **72.235 kg**

## 5. Tie rods, spacers, partition plates (KERNEL §6.3)

- Rods 4 × π/4 × 10² × 5600 × 7850 × 10⁻⁹ = **13.810 kg**
- Spacers (tube 19.05 × 2.11) 4 × (5600 − 9 × 6 = 5546) mm × 0.881486 kg/m = **19.555 kg** → tie-rods line **33.365 kg**
- Partition plates 2 × 350 × 700 × 10 × 7850 × 10⁻⁹ = **38.465 kg**

Steel Σ = 51.942 × 2 + 61.284 + 1085.599 + 2988.849 + 184.889 + 72.235 + 33.365 + 38.465 = **4568.571 kg**.

## 6. Bundle weight (KERNEL §6.6)

Tubes + tubesheet + tie rods + partition plates + baffles = 2988.849 + 184.889 + 33.365 + 38.465 + 72.235 = 3317.803 kg × 1.18 = **3915.01 kg** (`bundleKg`).

## 7. Shell side and tube side (KERNEL §6.6)

- Shell side (shell + rear U head): π/4 × 0.7² × 6.2 = 2.386040 + head π·0.7³/24 + π/4 × 0.7² × 0.05 = 0.064141 → **2.450180 m³** gross. Displaced by the bundle: tube outsides 272 × π/4 × 19.05² × (2 × 6000 + 465.788 − 2 × 60) × 10⁻⁹ = 0.957123; baffles 0.009202; rods 0.001759; spacers 0.002491 → net **1.479606 m³**
- Tube side (bonnet + channel + bores): bonnet 0.064141 + channel 0.384845 × 0.35 = 0.134696 + bores 272 × π/4 × 14.83² × (12 000 + 465.788) × 10⁻⁹ = 0.585681 → 0.784517 m³ − partition plates 0.0049 → net **0.779617 m³**
- Operating liquid 1.479606 × 850 + 0.779617 × 990 = 1257.665 + 771.821 = **2029.486 kg**; test water (1.479606 + 0.779617) × 1000 = **2259.223 kg** (shop and site)

## 8. Five weights

Every steel line is `pressure` or `welded-internal`: in all five buckets at 18 %.

| Bucket | Steel × 1.18 | + liquid / water | Total |
| --- | --- | --- | --- |
| Fabrication | 5390.91 | | **5390.91** |
| Empty | 5390.91 | | **5390.91** |
| Operating | 5390.91 | 2029.49 | **7420.40** |
| Shop hydro | 5390.91 | 2259.22 | **7650.14** |
| Site hydro | 5390.91 | 2259.22 | **7650.14** |

Tolerance ±0.5 % (deterministic formulas, TESTING §2).

## Tube count against the published table

`tubecount.ch330` (oet-datasets, published counts, straight-tube bundles of an unstated type) lists ¾ in tubes on a 1 in triangular pitch, 4 passes: shell 27 in (685.8 mm) **488**, 29 in (736.6 mm) **556**. Interpolated to 700 mm: 488 + (14.2/50.8) × 68 = **507 holes**. This case's layout gives 544 holes (272 U-tubes), **7.3 % more**. The two are not like for like: those page-2 rows do not print their OTL (their clearance is larger than this case's 24 mm U-tube clearance), and they are not U-tube layouts. The kernel's ±2 % check against the table is open as issue #102 (needs-human) and is not part of this case's pass/fail.

## Not covered

- Nozzles, saddles, insulation (covered by the vessel cases).
- Partial liquid levels on the two sides (both full here: the tube-side level is an approximation, KERNEL §6.6).
- CG (`cgMm` is refused until the kernel computes it).
