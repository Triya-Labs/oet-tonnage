# kettle-reboiler

Horizontal TEMA **BKU** kettle reboiler, E-301 (issue #179): the equipment the kettle quick-start builds from its own default inputs (`kettleQuickStartEquipment(defaultKettleQuickStart('E-301'))`, ADR-0064), which is also the sample project's E-301 (ADR-0105). Port shell 600 ID, 30° cone to a 900 ID kettle, 214 U-tubes 19.05 × 2 with 6000 mm legs on a 30° 25 mm pitch, 2 passes, one stationary tubesheet, 19 single-segmental baffles from a 300 mm spacing. Boiling liquid 800 kg/m³ on the shell side at 650 mm from the kettle bottom (the weir). Maturity **datasheet** (18 % on every steel category). Shop and site hydrotest full on both sides with the bundle in. No nozzles, supports or tie rods (the quick-start adds none).

What it pins beyond `exchanger-beu` / `exchanger-aes`: the flat-bottom (eccentric) shell side of a kettle at a partial level (KERNEL §2.1, §6.6, ADR-0064), the bundle displacing in full when the level covers the port shell, the baffle count derived from a spacing, and the tubesheet OD defaulting to the port-shell OD.

`hand_calc.py` does the arithmetic without the kernel (`python3 -B hand_calc.py`); every number below comes from it. The tube layout comes from `../exchanger-beu/tube_layout.py` (KERNEL §6.2 in plain Python). The partial volumes are **integrated numerically** slice by slice (Simpson, 20 000 intervals per curved element), then cross-checked against the closed forms of KERNEL §2.1 (agree to 10⁻⁷). The carbon-steel density (7850 kg/m³, `materials` family `cs`) and the OTL clearance (`preset.otl-clearance` `U-TUBE`) are read from the vendored `datasets/`. The script also checks the derived cone and kettle lengths against `case.json`.

## Inputs (case.json)

| Item | Input |
| --- | --- |
| Stack (front → rear) | bonnet 2:1 head ID 600 × 10, sf 50 · channel `spool` ID 600 × 10 × 300 · port `shell` ID 600 × 10 × 300 · cone ID 600 → 900 × 10, 30° half-angle, length 150/tan 30° = 259.808 · kettle `shell` ID 900 × 10 × 6040.192 (shell side 6600 from the tubesheet) · rear 2:1 head ID 900 × 10, sf 50 |
| Tubes | OD 19.05, wall 2 mm, straight leg 6000, pitch 25, 30°, 2 passes, U-tubes, SA-179 |
| Tubesheet | stationary, t 50, OD not entered → port shell OD 620 (info `exchanger.tubesheet-od-default`), SA-516 Gr.70 |
| Baffles | single segmental, cut 25 %, spacing 300, t 6 |
| Liquids | shell side, level 650 mm, ρ 800 |
| Hydrotest | shop full, site full (both sides, water 1000 kg/m³) |

## 1. Shell, cone, channel and heads

- 2:1 heads (KERNEL §2, derivation in `drum-horizontal-cs`): dish A₀·t + M·t² + (2π/3)·t³ + straight flange π·(D + t)·50·10 → bonnet ID 600 **39.436 kg**, rear head ID 900 **82.059 kg**
- Channel and port shell, each π × 610 × 300 × 10 × 7850 × 10⁻⁹ = **45.131 kg**
- Cone: slant s = 150/sin 30° = 300, Dm = (610 + 910)/2 = 760; π × 760 × 300 × 10 × 7850 × 10⁻⁹ = **56.228 kg** (weighed as a concentric cone, KERNEL §6.6)
- Kettle shell π × 910 × 6040.192 × 10 × 7850 × 10⁻⁹ = **1355.538 kg**

## 2. Tube layout (KERNEL §6.2)

- OTL = 600 − 16 = **584** (`U-TUBE`: ID ≤ 600 → 16 mm); centre limit Rc = (584 − 19.05)/2 = **282.475**
- 2 passes, U-tubes: the horizontal bend lane only, half width max(16/2 + 19.05/2, 1.5 × 19.05) = **28.575**
- 30° lattice a = 25, b = 21.651, legs paired across the bend lane → **428 holes, 214 U-tubes**
- Bend radii 28.575 … 266.732, mean R̄ = **129.5439 mm**; bend length π·R̄ = **406.974 mm** per tube

## 3. Tubes and tubesheet (KERNEL §6.5)

- Tube metal per metre: π × (19.05 − 2) × 2 × 7850 × 10⁻⁶ = 0.840957 kg/m
- 214 × (2 × 6.000 + 0.406974) m × 0.840957 = **2232.819 kg**
- Tubesheet π/4 × 620² × 50 × 7850 × 10⁻⁹ = 118.499 kg − 428 × π/4 × 19.45² × 50 × 7850 × 10⁻⁹ = 49.913 kg → **68.586 kg**

## 4. Baffles (KERNEL §6.4)

- Count from the spacing: span 6000 − 50 = 5950; ⌈5950/300⌉ − 1 = **19**
- Disc on the first shell (port, ID 600): R = 297.5; chord d = 600 × 0.25 = 150; outline πR² − seg(R, d) = **224 334.59 mm²**
- 10 window-up plates and 9 window-down, 343 hole centres on each side → **6517 holes** of Ø19.85
- 19 × 224 334.59 × 6 × 7850 × 10⁻⁹ = 200.757 kg − 6517 × π/4 × 19.85² × 6 × 7850 × 10⁻⁹ = 94.990 kg → **105.767 kg**

Steel Σ = 39.436 + 45.131 × 2 + 56.228 + 1355.538 + 82.059 + 2232.819 + 68.586 + 105.767 = **4030.694 kg**.

## 5. Bundle weight (KERNEL §6.6)

Tubes + tubesheet + baffles = 2232.819 + 68.586 + 105.767 = 2407.171 kg × 1.18 = **2840.46 kg** (`bundleKg`).

## 6. Shell side: flat-bottom kettle (KERNEL §2.1, §6.6, ADR-0064)

The shell side is the port shell, cone, kettle shell and rear head, all standing on the kettle's bottom line; the level is measured from that line (0 … 900). At a height y a circle of radius r standing on the line holds seg_wet(r, y) = r²·acos((r − y)/r) − (r − y)·√(2ry − y²) (πr² when y ≥ 2r).

- Port shell, r 300: 650 ≥ 600 → full, π/4 × 0.6² × 0.3 = **0.084823 m³**
- Cone, r 300 → 450 over 259.808, each slice standing on the line: ∫ seg_wet(r(x), 650) dx = **0.104058 m³** (closed form `horizontalFrustumVolumeM3` agrees)
- Kettle shell + rear head straight flange, r 450 over 6090.192: seg_wet(450, 650) = 0.491971 m² → **2.996198 m³**
- Rear 2:1 dish, slices of radius 450·√(1 − x²/225²) on the kettle axis: **0.077427 m³** (closed form π·225·650²·(3 × 450 − 650)/(6 × 450) agrees)
- At 650 mm **3.262507 m³**; full **4.170972 m³** (= the right volumes of the four elements)
- The bundle lies in the port shell from the bottom (0 … 600 mm), so the 650 mm level covers it and it displaces in full: tube outsides 214 × π/4 × 19.05² × (12 000 + 406.974 − 2 legs × 50 tubesheet) × 10⁻⁹ = 0.750663 m³, baffles 0.013473 m³ → 0.764136 m³
- Net: operating **2.498370 m³**, test **3.406835 m³**

## 7. Tube side

Bonnet π·0.6³/24 + π/4 × 0.6² × 0.05 = 0.042412 + channel π/4 × 0.6² × 0.3 = 0.084823 + bores 214 × π/4 × 15.05² × (12 000 + 406.974) × 10⁻⁹ = 0.472327 → **0.599561 m³**.

- Operating liquid (shell side only) 2.498370 × 800 = **1998.696 kg**
- Test water (3.406835 + 0.599561) × 1000 = **4006.397 kg** (shop and site)

## 8. Five weights

Every steel line is `pressure` or `welded-internal`: in all five buckets at 18 %. Steel 4030.694 × 1.18 = 4756.219 kg.

| Bucket | Steel × 1.18 | + liquid / water | Total |
| --- | --- | --- | --- |
| Fabrication | 4756.22 | | **4756.22** |
| Empty | 4756.22 | | **4756.22** |
| Operating | 4756.22 | 1998.70 | **6754.92** |
| Shop hydro | 4756.22 | 4006.40 | **8762.62** |
| Site hydro | 4756.22 | 4006.40 | **8762.62** |

Tolerance ±0.5 % (deterministic formulas, TESTING §2).

## Not covered

- The overflow weir plate (not weighed, issue #110), nozzles, saddles, tie rods (none from the quick-start).
- A level below the port-shell top (the bundle partly submerged): covered by `packages/core/test/exchanger/bundle.test.ts`.
- CG (`cgMm` is refused until the kernel computes it).
