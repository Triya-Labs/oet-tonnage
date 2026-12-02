# silo-hopper

Bulk-solids silo, S-401 (TESTING §2: cylinder + 60° cone, legs): a **60° hopper cone** (wall 60° from horizontal) from a 400 ID outlet to 4000 ID, a 4000 ID × 8000 cylinder, a flat roof, on four pipe legs with bracing. Maturity **preliminary** (allowance 10 % on every steel category, KERNEL §9 defaults). The silo stores a bulk solid at 1200 kg/m³ to 10 000 mm above the outlet (the operating "liquid" of a silo is its stored material, ADR-0084); **site hydrotest full**, no shop test. No nozzles, insulation or internals: this case checks the vertical stack with a hopper cone first (KERNEL §2.1 partial volumes), the cone, cylinder and flat-head weights, the leg-set part and the stored-material line.

There are no public steel-silo rules: the hopper angle, outlet, fill and bulk density are entered values (the silo template's defaults are product choices, ADR-0084). `hand_calc.py` does the arithmetic without the kernel (`python3 -B hand_calc.py`); every number below comes from it. Densities (`materials`: SA-516 Gr.70 plate, SA-106 Gr.B pipe, both family `cs`, 7850 kg/m³), the pipe OD and wall (`pipe.b36`, NPS 8 and NPS 3, Sch 40) and the leg-set part's primitives (`parts/leg-set.json`) are read from the vendored `datasets/`, never typed in.

## Inputs (case.json)

| Item | Input |
| --- | --- |
| Hopper | `cone`, ID basis, diameter 400 (outlet, bottom) → diameter2 4000 (top), t 10, length H = (4000 − 400)/2 × tan 60° = 1800√3 = **3117.6915** |
| Cylinder | `shell`, ID 4000, t 8, length 8000 |
| Roof | `head-flat`, ID 4000, t 6 |
| Legs | `builtin.leg-set` 1.0.0: n_legs 4, L_leg 5200, NPS_leg 8, base plates 300 × 300 × 20, bracing L_brace 12 000 of NPS 3 |
| Stored material | label "Bulk solid", level 10 000 mm from the outlet, bulk density 1200 kg/m³ |
| Hydrotest | shop none, site full (water 1000 kg/m³) |

All plate is SA-516 Gr.70 (plate form default), legs and bracing SA-106 Gr.B (pipe form default). The datum (level 0) is the start of the first element, the outlet (KERNEL §16.8).

## 1. Hopper cone (KERNEL §1 `cone`)

- slant s = √(H² + 1800²) = 1800 / cos 60° = **3600.000**
- Dm = (d1 + d2)/2 + t = (400 + 4000)/2 + 10 = **2210** (ID basis)
- A = π × 2.210 × 3.600 = 24.99451 m²; × 0.010 × 7850 = **1962.0691 kg**

## 2. Cylinder and roof

- Cylinder π × (4000 + 8) × 8000 × 8 × 10⁻⁹ = 0.805856 m³ × 7850 = **6325.9713 kg**
- Flat roof π/4 × 4000² × 6 × 10⁻⁹ = 0.075398 m³ × 7850 = **591.8761 kg** (a flat head is a plate π/4·D² × t, KERNEL §2.1)

## 3. Legs (`builtin.leg-set`, KERNEL §4)

Pipe kg/m = π·ρ·(OD − t)·t × 10⁻⁶ (KERNEL §1):

| Item | Pipe | kg/m | Length | kg |
| --- | --- | --- | --- | --- |
| Legs × 4 | NPS 8 Sch 40, OD 219.075 × 8.1788 | 42.5381 | 4 × 5.200 m | **884.7920** |
| Base plates × 4 | plate 300 × 300 × 20 | — | — | 4 × 0.0018 m³ × 7850 = **56.5200** |
| Bracing | NPS 3 Sch 40, OD 88.9 × 5.4864 | 11.2861 | 12.000 m | **135.4332** |
| Support line | | | | **1076.7452** |

## 4. Steel and allowance

Steel = 1962.0691 + 6325.9713 + 591.8761 + 1076.7452 = **9956.6617 kg**; preliminary 10 % = 995.6662 kg → **10 952.33 kg**. Fabrication = empty = shop hydro (no shop test).

## 5. Stored material (KERNEL §2.1 vertical partial volume, §8.1, ADR-0084)

- Hopper volume, frustum π·H·(r1² + r1·r2 + r2²)/3 = π × 3.1176915 × (0.04 + 0.4 + 4)/3 = 4.6141834π = **14.495885 m³**; cross-check with the apex cones, the wall meeting the axis a = 200 × tan 60° = 346.410 mm below the outlet: π/9 × ((a + H)³ − a³) = π/9 × (41.569219 − 0.041569) = the same.
- Level 10 000 from the outlet: hopper full + cylinder π × 2² × (10.000 − 3.1176915) = 86.485639 m³ → **100.981524 m³**
- × 1200 kg/m³ = **121 177.829 kg**, line "Stored material (Bulk solid), whole vessel, 1200 kg/m³, level 10000 mm", category `liquid` (operating only, 0 % allowance)
- Operating = 10 952.33 + 121 177.83 = **132 130.16 kg**

## 6. Site hydrotest

Full: hopper 14.495885 + cylinder π × 2² × 8 = 100.530965 → **115.026849 m³** (the flat roof holds nothing) × 1000 = **115 026.849 kg**; site hydro = 10 952.33 + 115 026.85 = **125 979.18 kg**.

## Expected (expected.json, ±0.5 %)

| Bucket | kg |
| --- | --- |
| Fabrication | 10 952.33 |
| Empty | 10 952.33 |
| Operating | 132 130.16 |
| Shop hydro | 10 952.33 |
| Site hydro | 125 979.18 |

The stored material and the test water dominate operating and site hydro (±0.5 % is ±661 kg and ±630 kg), so `packages/core/test/cli.test.ts` also pins the stored-material line (label and 121 177.829 kg) and the test-water line (115 026.849 kg); the steel is pinned by fabrication and empty.
