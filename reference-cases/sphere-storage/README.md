# sphere-storage

Field-erected storage sphere, TK-501 (TESTING §2, "12 m sphere on 8 legs"): a sphere shell 12 000 ID × 40 on **8 columns** ISHB 450 from the base plates to the equator, with **X-bracing** of ISA 100X100X10 in every bay. Maturity **preliminary** (allowance 10 % on every steel category, KERNEL §9 defaults). Operating liquid to **85 %** of the level range at 500 kg/m³ (an LPG-like density, a case input); **site hydrotest full**, no shop test (`shopFill: 'none'`, a field-erected sphere). No nozzles, manways, platforms or insulation: this case checks the sphere volume of KERNEL §2.2 (ADR-0082) and the columns and bracing of KERNEL §4.1 (ADR-0083).

`hand_calc.py` does the arithmetic without the kernel (`python3 -B hand_calc.py`); every number below comes from it. It reads the inputs from `case.json` and the densities (`materials`: SA-516 Gr.70 plate, family `cs`, 7850 kg/m³) and section kg/m (`section.is`) from the vendored `datasets/`; nothing is typed in.

## Inputs (case.json)

| Item | Input |
| --- | --- |
| Shell | one `sphere-shell` element, ID 12 000 × t 40, SA-516 Gr.70 (plate form default); body vertical |
| Columns | `body.sphere.columns`: 8 × ISHB 450 (87.2 kg/m), length from the geometry |
| Equator | `body.sphere.equatorHeight` 8540 mm above the column bases |
| Bracing | `body.sphere.bracing`: ISA 100X100X10 (14.9 kg/m), every bay, height and length from the geometry |
| Liquid | `levelPct` 0.85, ρ 500 |
| Hydrotest | shop none, site full (water 1000 kg/m³) |

The column count and equator height are the template defaults of ADR-0083 (`sphereDefaultSupports`, a stated rule with no public source, Review issue): OD = 12 000 + 2 × 40 = 12 080; the smallest even n ≥ 4 with π × 12 080 / n ≤ 5000 mm is **8** (π × 12 080 / 5000 = 7.59 → 2 × ⌈3.80⌉ = 8, columns 4743.8 mm apart along the equator); equator = OD/2 + clearance 2500 = 6040 + 2500 = **8540**. `hand_calc.py` repeats both.

## 1. Sphere shell (KERNEL §1 `sphere-zone`, §16.6)

- Mean radius R = (ID + t)/2 = 6020; area 4π·R² = 4π × 6020² = **455.4103 m²**
- Mass 455.4103 × 0.040 × 7850 = **142 998.833 kg**

## 2. Columns and bracing (KERNEL §4.1, ADR-0083)

- Column centrelines on the outside radius R_o = OD/2 = **6040**; each column from the base plates to the equator, L = 8540
- Columns 8 × 87.2 kg/m × 8.540 m = **5957.504 kg**
- Bay chord c = 2 × 6040 × sin(180°/8) = **4622.8159 mm**
- The vertical plane through two neighbouring columns cuts the sphere in a circle of radius c/2 centred at the equator, so its lowest point is H_e − c/2: bracing height h = 8540 − 2311.4079 = **6228.5921 mm**
- Diagonal √(4622.8159² + 6228.5921²) = **7756.6607 mm**
- Bracing 8 bays × 2 diagonals × 14.9 kg/m × 7.7566607 m = **1849.188 kg**

Steel Σ = 142 998.833 + 5957.504 + 1849.188 = **150 805.525 kg** (categories pressure and support, both in all five buckets).

## 3. Liquid and test water (KERNEL §2.2, §8.1, ADR-0082)

- Levels are body-layout elevations (datum: the sphere's outside bottom, KERNEL §16.8): the inside runs from t = 40 to t + ID = 12 040.
- `levelPct` 0.85 → level 40 + 0.85 × 12 000 = **10 240**, y = 10 200 above the inside bottom.
- Cap π·y²·(3r − y)/3 = π × 10 200² × (18 000 − 10 200)/3 = **849.8134 m³** × 500 = **424 906.690 kg**
- Site test full π·D³/6 = π × 12³/6 = **904.7787 m³** × 1000 = **904 778.684 kg**
- Shop test: none (`shopFill: 'none'`). Nothing in the sphere displaces (no internals); displacement is unit-tested in `packages/core/test/evaluate/sphere.test.ts`.

## 4. Five weights

Allowance 10 % on steel (150 805.525 × 1.10 = 165 886.078), 0 % on liquid and water.

| Bucket | Steel × 1.10 | Liquid / water | Total |
| --- | --- | --- | --- |
| Fabrication | 165 886.08 | | **165 886.08** |
| Empty | 165 886.08 | | **165 886.08** |
| Operating | 165 886.08 | 424 906.69 | **590 792.77** |
| Shop hydro | 165 886.08 | (no shop test) | **165 886.08** |
| Site hydro | 165 886.08 | 904 778.68 | **1 070 664.76** |

Tolerance ±0.5 % (deterministic formulas, TESTING §2). The kernel and `hand_calc.py` agree to the gram on every bucket.

**What the tolerance pins.** Fabrication, empty and shop hydro are ±829 kg: they pin the shell and the columns (6553 kg with allowance) and the bracing (2034 kg). In operating and site hydro the liquid and water dominate (±2.95 t, ±5.35 t), so `packages/core/test/cli.test.ts` pins the column, bracing, liquid and test-water lines one by one against this hand calculation.

## 5. Centre of gravity (KERNEL §16.14, ADR-0111)

Heights above the sphere's outside bottom (the layout datum); the column bases are H_e − R_o = 8540 − 6040 = 2500 mm below it. The shell is at its centre, **6040**; the columns run from the bases to the equator, −2500 + 8540/2 = **1770**; the bracing from the bases up h = 7228.6 mm, −2500 + 7228.6/2 = **614.30**. Steel (the 10 % allowance on every line): (142 998.833 × 6040 + 5957.504 × 1770 + 1849.188 × 614.30) / 150 805.525 = **5804.79 mm** (fabrication, empty, shop hydro), 8304.79 mm above the bases.

The liquid is a cap of depth h = 0.85 × 12 000 = 10 200 in a sphere of inside radius r = 6000: ∫₀ʰ z·π(2rz − z²) dz / (πh²(3r − h)/3) = h(8r − 3h) / (4(3r − h)) = 10 200 × 17 400 / 31 200 = 5688.46 above the inside bottom, **5728.46** above the datum. Operating: (165 886.08 × 5804.79 + 424 906.69 × 5728.46) / 590 792.77 = **5749.89 mm**. The full site test water is at the centre: (165 886.08 × 5804.79 + 904 778.68 × 6040) / 1 070 664.76 = **6003.56 mm**.

## Not covered

- Nozzles, manways, the top platform, stairs and insulation (ordinary vessel rows; unit-tested elsewhere).
- Column base plates, the column-to-shell pads and pins of the bracing (not in the rule; enter them as attachments).
- Entered column or bracing lengths, a stated bracing height, fewer braced bays (unit-tested in `sphere.test.ts`).
- CG (`cgMm` is refused until the kernel computes it).
