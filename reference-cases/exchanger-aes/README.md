# exchanger-aes

Horizontal TEMA **AES** exchanger, E-201 (TESTING §2): split-ring floating head with its backing ring, shell 1000 ID × 12, 640 tubes 25.4 OD × 14 BWG × 6000 on a 90° 31.75 mm pitch, 2 tube passes, stationary and floating tubesheets, single-segmental baffles at a 25 % cut spaced 600, 6 tie rods with spacers, one pass-partition plate, an impingement plate. Maturity **preliminary** (allowance 10 % on every steel category, KERNEL §9 defaults). Both sides full of liquid in operation; shop and site hydrotest full on both sides with the bundle in. No nozzles or supports.

Two values come from the case's datasheet, as they would for a real AES:

- **Tube count 640** (`tubes.count`): a datasheet count wins over the estimate (KERNEL §6.2). The kernel's estimate for this layout is 652 (info `exchanger.tube-count-differs` is not raised: within 10 %).
- **OTL 950 mm**: `preset.otl-clearance` 1.0.0 has no split-ring (S) row yet (issue #88), so the case carries a project dataset override `preset.otl-clearance` `SPLIT-RING` with a 50 mm clearance (OTL = 1000 − 50). The layout is needed only to share the datasheet holes between the baffle windows (KERNEL §6.4).

`hand_calc.py` does the arithmetic in plain Python without the kernel (`python3 -B hand_calc.py`); the layout comes from `../exchanger-beu/tube_layout.py` (KERNEL §6.2 re-written). Every number below comes from it. Read from the vendored `datasets/`: carbon-steel density 7850 kg/m³ (`materials` family `cs`: SA-516 Gr.70 plate, SA-179 tube, SA-105 forging), the 1 in 14 BWG wall **2.1082 mm** (`tube.tema` row `1|14`), and the defaults of `builtin.floating-head-cover` and `builtin.backing-ring` 1.0.0.

## Inputs (case.json)

| Item | Input |
| --- | --- |
| Stack (front → rear) | channel cover `head-flat` ID 1000 × 30 · channel `spool` ID 1000 × 12 × 500 · `shell` ID 1000 × 12 × 5800 · shell cover `spool` ID 1000 × 12 × 500 + 2:1 head ID 1000 × 12, sf 50 (TEMA A-E-S, KERNEL §6.1) |
| Tubes | OD 25.4, 14 BWG, 6000 long, datasheet count 640, pitch 31.75, 90°, 2 passes, straight, SA-179 |
| Tubesheets | stationary OD 1150 × 70; floating OD 975 × 70 (SA-516 Gr.70) |
| Baffles | single segmental, cut 25 %, spacing 600 (count computed), t 10 |
| Tie rods | 6 × Ø12 × 5700 |
| Partition plate | 1 × 1000 high × 500 long × 12 |
| Impingement plate | 250 × 250 × 10 |
| Floating head | `builtin.floating-head-cover` 1.0.0 and `builtin.backing-ring` 1.0.0, qty 1, inputs at their defaults (D bound to the shell ID 1000) |
| Liquids | shell side full, ρ 900; tube side full, ρ 780 |
| Hydrotest | shop full, site full (both sides, water 1000 kg/m³) |

## 1. Channel, shell and covers

- Channel cover (flat head: plate π/4·D²·t): π/4 × 1000² × 30 × 7850 × 10⁻⁹ = **184.961 kg**
- Channel and shell cover π × 1012 × 500 × 12 × 7850 × 10⁻⁹ = **149.745 kg** each
- Shell π × 1012 × 5800 × 12 × 7850 × 10⁻⁹ = **1737.038 kg**
- Shell cover 2:1 head, ID 1000: A₀ = **1 083 985.34 mm²**, M = **2684.8044 mm** (as in `exchanger-beu` §1, a = 500, b = 250); dish A₀·t + M·t² + (2π/3)·t³ + straight flange π × 1012 × 50 × 12 → **120.149 kg**

## 2. Tubes and tubesheets (KERNEL §6.5)

- Tube metal π × (25.4 − 2.1082) × 2.1082 × 7850 × 10⁻⁶ = 1.210973 kg/m; 6.000 m → 7.265837 kg × 640 = **4650.136 kg**
- Stationary π/4 × 1150² × 70 × 7850 × 10⁻⁹ = 570.760 kg − 640 holes × π/4 × 25.8² × 70 × 7850 × 10⁻⁹ = 183.856 kg → **386.904 kg**
- Floating π/4 × 975² × 70 × 7850 × 10⁻⁹ = 410.267 kg − 183.856 kg → **226.412 kg**

## 3. Baffles (KERNEL §6.4)

- Count: span = 6000 − 70 − 70 = 5860; ⌈5860/600⌉ − 1 = 10 − 1 = **9**
- Disc R = (1000 − 5)/2 = 497.5; window chord d = 1000 × 0.25 = 250; seg(R, d) = 150 938.37 mm²; outline πR² − seg = **626 625.44 mm²**
- Layout (KERNEL §6.2, for the share of holes only): OTL 950, Rc = (950 − 25.4)/2 = 462.3; 2 passes → one horizontal lane, half width 16/2 + 25.4/2 = 20.7; 90° lattice a = b = 31.75; impingement cut y = √(475² − 125²) − 10 − 12.7 = 435.558 → **652** holes estimated. 546 hole centres lie at y ≤ 250 and 546 at y ≥ −250; scaled to the datasheet count, round(546 × 640/652) = **536** per plate
- 5 plates window up + 4 down: 9 × 536 = **4824 holes** of Ø26.2 (OD + 0.8)
- 9 × 626 625.44 × 10 × 7850 × 10⁻⁹ = 442.711 kg − 4824 × π/4 × 26.2² × 10 × 7850 × 10⁻⁹ = 204.159 kg → **238.551 kg**

## 4. Bundle hardware (KERNEL §6.3)

- Tie rods 6 × π/4 × 12² × 5700 × 7850 × 10⁻⁹ = **30.363 kg**
- Spacers 6 × 5.700 m × 1.210973 kg/m = **41.415 kg** → tie-rods line **71.779 kg**. The spacers run the full rod length: §6.3 deducts the baffles only when `baffles.count` is entered, and here the count comes from the spacing (the kernel's basis says "baffle count not entered: no baffle deduction").
- Partition plate 500 × 1000 × 12 × 7850 × 10⁻⁹ = **47.100 kg**; impingement plate 250 × 250 × 10 × 7850 × 10⁻⁹ = **4.906 kg**
- Floating head cover (D = 1000, c 10, w_f 100, t_f 60, k_R 0.8, t_d 16): flange annulus(980, 780, 60) = π/4 × (980² − 780²) × 60 × 7850 × 10⁻⁹ = 130.213 kg; dish sphere-zone R = 0.8 × 1000 + 16/2 = 808, h = 808 − √(808² − 390²) = 100.3532, A = 2π × 808 × 100.3532 × 16 mm → 63.990 kg → **194.203 kg**
- Backing ring (D = 1000, c 10, w 100, t 60): annulus(980, 780, 60) = **130.213 kg**

Steel Σ = 184.961 + 2 × 149.745 + 1737.038 + 120.149 + 4650.136 + 386.904 + 226.412 + 238.551 + 71.779 + 47.100 + 4.906 + 194.203 + 130.213 = **8291.840 kg**.

## 5. Bundle weight (KERNEL §6.6)

Tubes, both tubesheets, baffles, tie rods, partition plate, impingement plate, floating head cover and backing ring = 4650.136 + 386.904 + 226.412 + 238.551 + 71.779 + 47.100 + 4.906 + 194.203 + 130.213 = 5950.203 kg × 1.10 = **6545.22 kg** (`bundleKg`).

## 6. Shell side and tube side (KERNEL §6.6)

- Shell side (shell + shell cover: rear S is shell side): π/4 × 1.0² × (5.8 + 0.5) = 4.948008 + head π·1.0³/24 + π/4 × 1.0² × 0.05 = 0.170170 → **5.118178 m³** gross. Displaced: tube outsides 640 × π/4 × 25.4² × (6000 − 70 − 70) × 10⁻⁹ = 1.900356; floating tubesheet whole disc π/4 × 0.975² × 0.07 = 0.052263; baffles 0.030389; rods 0.003868; spacers 0.005276; impingement 0.000625; floating head cover 0.024739; backing ring 0.016588 → net **3.084075 m³**
- Tube side (flat cover holds nothing + channel + bores): π/4 × 1.0² × 0.5 = 0.392699 + 640 × π/4 × 21.1836² × 6000 × 10⁻⁹ = 1.353383 → 1.746082 m³ − partition plate 0.006 → net **1.740082 m³**
- Operating liquid 3.084075 × 900 + 1.740082 × 780 = 2775.667 + 1357.264 = **4132.931 kg**; test water (3.084075 + 1.740082) × 1000 = **4824.157 kg** (shop and site)

## 7. Five weights

Every steel line is `pressure` or `welded-internal`: in all five buckets at 10 %.

| Bucket | Steel × 1.10 | + liquid / water | Total |
| --- | --- | --- | --- |
| Fabrication | 9121.02 | | **9121.02** |
| Empty | 9121.02 | | **9121.02** |
| Operating | 9121.02 | 4132.93 | **13 253.96** |
| Shop hydro | 9121.02 | 4824.16 | **13 945.18** |
| Site hydro | 9121.02 | 4824.16 | **13 945.18** |

Tolerance ±0.5 % (deterministic formulas, TESTING §2).

## Not covered

- Floating-head bolting and the inside of the floating head cover (neither side, KERNEL §6.6).
- Nozzles, saddles, insulation (covered by the vessel cases); partial liquid levels; CG.
- When oet-datasets supplies a `SPLIT-RING` row (issue #88), the project override row still wins, so this case does not change.
