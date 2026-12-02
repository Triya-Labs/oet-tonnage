# tank-api650-cone

Field-erected vertical storage tank, T-301 (TESTING §2): 20 000 ID × 12 000 high in 5 courses of 2400 (t 12 / 10 / 8 / 8 / 8), flat bottom with an annular ring, **supported cone roof** 1:16 on 32 rafters, 4 girders and 5 columns, top curb angle, one intermediate wind girder sized by the IS 803 default, spiral stairway to the roof and a 90° roof-edge handrail. Maturity **preliminary** (allowance 10 % on every steel category, KERNEL §9 defaults). Operating liquid to 11 000 mm at 850 kg/m³; **site hydrotest full** (to the top of the shell), no shop test (`shopFill: 'none'`, a field-erected tank). No nozzles, insulation or internal piping: this case checks the tank builders of KERNEL §7 (ADR-0066 to ADR-0075).

The name follows the TESTING §2 list; the sizes are typical of an API 650 tank of this diameter, but the rules the kernel reads (curb angle bands, wind girder modulus, stair rise/tread, roof structure counts) are IS 803:1976 rows of `rules.tank` and `preset.wind-girder`. `hand_calc.py` does the arithmetic without the kernel (`python3 -B hand_calc.py`); every number below comes from it. Densities (`materials`: SA-516 Gr.70 plate and IS 2062 sections, both family `cs`, 7850 kg/m³), section kg/m (`section.is`), the IS 803 rows, the tread grating (`preset.platform`) and the handrail (`preset.handrail`) are read from the vendored `datasets/`, never typed in.

## Inputs (case.json)

| Item | Input |
| --- | --- |
| Shell | ID 20 000; courses (bottom first) 2400 × 12, 2400 × 10, 2400 × 8, 2400 × 8, 2400 × 8 → H 12 000; plate length 8000; SA-516 Gr.70 (plate form default) |
| Bottom | flat; annular ring 600 wide × 10; sketch plates 8; lap 5 % (`settings.lapAllowancePct.bottom`) |
| Roof | `cone-supported`, t 6, slope 0.0625 (1:16), lap 5 % (`settings.lapAllowancePct.roof`); rafters 32 × ISMC 150, girders 4 × ISMB 300, columns 5 × ISMB 200 (lengths from the geometry) |
| Curb angle | ISA 75X75X10 |
| Wind girder | one at elevation 6000, no section → IS 803 default (ADR-0074) |
| Stairway | spiral, H 12 000, stringers ISMC 150, treads `BAR GRATING 25X5 MM 30X100`; width, rise, tread, clearance and handrail by default |
| Roof handrail | 90°, default handrail |
| Liquid | level 11 000 mm, ρ 850 |
| Hydrotest | shop none, site full (water 1000 kg/m³) |

The structure counts and the curb angle are the IS 803 defaults the Tank tab prefills (`tankDefaultRoofStructure`, `tankDefaultCurbAngle`); `hand_calc.py` asserts that from the `rules.tank` rows: rafters ⌈π × 20 000 / 2000⌉ = **32** (`ROOF RAFTER OUTER SPACING` 2000, actual spacing 1963.5 mm); D 20 000 > 15 000 (`ROOF CENTRE COLUMN ONLY`) → a girder ring; the fewest girders g ≥ 3 with 2 × 5004 × sin(π/g) ≤ 8500 (`ROOF GIRDER LENGTH`) is **4** (g = 3 gives 8667.2), columns g + 1 = **5**; rafter span D/4 = 5000 ≤ 7500 (`ROOF RAFTER SPAN`). Curb angle: first `TOP CURB ANGLE` band with D ≤ dMaxMm is `TOP CURB ANGLE 3` (36 000) → **ISA 75X75X10**.

## 1. Shell courses (KERNEL §7.1)

Course mass π·(D + t)·h·t·ρ:

| Course | t | Dm = D + t | π·Dm | Plates (8000) | kg | Ordered kg |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 12 | 20 012 | 62 869.55 | 8 | **14 213.548** | 14 469.120 |
| 2 | 10 | 20 010 | 62 863.27 | 8 | **11 843.440** | 12 057.600 |
| 3 | 8 | 20 008 | 62 856.99 | 8 | **9 473.805** | 9 646.080 |
| 4 | 8 | 20 008 | 62 856.99 | 8 | **9 473.805** | 9 646.080 |
| 5 | 8 | 20 008 | 62 856.99 | 8 | **9 473.805** | 9 646.080 |

e.g. course 1: π × 20 012 × 2400 × 12 × 10⁻⁹ = 1.810643 m³ × 7850 = 14 213.548 kg. Ordered = 8 × 8000 × 2400 × t × ρ (informative: the weight buckets take the finished mass).

## 2. Bottom (KERNEL §7.5)

- Db = D + 2·t1 + 2 × projection 50 = 20 000 + 24 + 100 = **20 124**
- Annular ring π·w·(Db − w) × t = π × 600 × 19 524 × 10 × 10⁻⁹ = 0.368019 m³ → **2888.947 kg** (butt-welded, no lap)
- Sketch plates inside the ring, Ø 20 124 − 1200 = 18 924: π/4 × 18 924² = 281.2650 m² × 1.05 × 8 × 10⁻⁶ = 2.362626 m³ → **18 546.617 kg**

## 3. Roof plates (KERNEL §7.6)

- Rr = D/2 + t_top = 10 000 + 8 = **10 008**; rise = 0.0625 × 10 008 = **625.5**; slant √(10 008² + 625.5²) = **10 027.528**
- Developed area π × 10 008 × 10 027.528 = 315.2761 m² × 1.05 × 6 × 10⁻⁶ = 1.986239 m³ → **15 591.979 kg**

## 4. Supported cone structure (KERNEL §7.7, ADR-0073)

Column ring r_g = Rr/2 = **5004**.

- Rafters 32 × slant 10.027528 m × 16.8 kg/m (ISMC 150) = **5390.799 kg**
- Girders: polygon side 2 × 5004 × sin(180°/4) = 7076.725 mm; 4 × 7.076725 × 46.0 (ISMB 300) = **1302.117 kg**
- Columns: centre H + rise = 12 625.5; ring H + rise × (1 − 5004/10 008) = 12 312.75; (12.6255 + 4 × 12.31275) × 24.2 (ISMB 200) = **1497.411 kg**

## 5. Curb angle and wind girder (KERNEL §7.3, ADR-0069, ADR-0074)

- Curb angle on the top course: OD = 20 000 + 2 × 8 = 20 016, L = π × 20 016 = 62 882.12 mm × 11.0 kg/m (ISA 75X75X10) = **691.703 kg**
- Wind girder at 6000 → course 3 (4800 ≤ 6000 < 7200), t 8 ≥ 6 → column `zCm3Shell6`. Required Z = 0.059 (`WIND GIRDER Z COEFFICIENT`) × 20² × 12 = **283.2 cm³**. Table 7 details C/D with Z ≥ 283.2: D ISA 125X75X10 (309.5; 2 × 14.9 = 29.8 kg/m), **D ISA 125X95X8 (296.0; 2 × 13.4 = 26.8 kg/m)**, D ISA 125X95X10 (356.2; 33.0 kg/m); D ISA 150X115X10 (518.9) has no `section.is` row and is skipped (its Z is above the chosen row's, so no `tank.girder-default-section-missing`). Lightest: 2 × ISA 125X95X8. Ring OD 20 016: 62.882119 m × 26.8 = **1685.241 kg**

## 6. Spiral stairway and roof handrail (KERNEL §7.4, ADR-0070)

- Rules rows: `STAIR WIDTH` 800, `STAIR RISE` 200, `STAIR TREAD WIDTH` 250, `STAIR INNER HANDRAIL CLEARANCE` 200
- D_i = bottom-course OD 20 024 + 2 × 50 = **20 124**; D_c = 20 924; D_o = 21 724
- No turns given: centreline run = 12 000 × 250/200 = 15 000 mm, turns = 15 000 / (π × 20 924) = **0.228190** (info `tank.stairs-turns-from-rise`)
- Helix lengths √((π·D·turns)² + 12 000²): L_i = 18 764.962, L_c = 19 209.373, L_o = 19 660.469 mm
- Stringers (ISMC 150, 16.8 kg/m): inner 18.764962 × 16.8 = 315.251 kg; outer 19.660469 × 16.8 = 330.296 kg
- Treads ⌈12 000/200⌉ − 1 = 59 × 0.8 × 0.25 = 11.8 m² × 27.5 kg/m² = 324.500 kg
- Outer handrail 19.660469 × 9.859 kg/m = 193.833 kg; clearance 50 ≤ 200 → no inner handrail
- Stairway Σ **1163.880 kg**
- Roof handrail 90/360 × π × 20 016 = 15.7205 m × 9.859 = **154.989 kg**

Steel Σ = 102 073.218 kg (courses, bottom, roof, structure, curb, wind girder: categories pressure, welded-internal, welded-external) + 1318.868 kg (stairway and roof handrail: category platform) = **103 392.086 kg**.

## 7. Liquid and test water (KERNEL §7.1, §7.8, §8.1, ADR-0075)

- Compartment: cylinder of the inside diameter, π/4 × 20² = 314.159 m² per metre; the roof space is not filled at full.
- The columns stand in the liquid (`installedDuringTest`, level range 0 … tallest column 12 625.5): volume 1497.411 / 7850 = 0.190753 m³, submerged fraction level / 12 625.5.
- Operating, level 11 000: 314.159 × 11 = 3455.7519 m³ − 0.190753 × 11 000/12 625.5 = 0.166194 → 3455.5857 m³ × 850 = **2 937 247.866 kg**
- Site test full = to the top of the shell, 12 000: 3769.9112 m³ − 0.190753 × 12 000/12 625.5 = 0.181303 → 3769.7299 m³ × 1000 = **3 769 729.882 kg**
- Shop test: none (`shopFill: 'none'`), so no shop test water.

## 8. Five weights

Pressure, welded-internal and welded-external lines are in all five buckets; platform lines (stairway, roof handrail) in operating and site hydro only (PRD §6 default matrix). Allowance 10 % on steel, 0 % on liquid and water.

| Bucket | Structure × 1.10 | Access × 1.10 | Liquid / water | Total |
| --- | --- | --- | --- | --- |
| Fabrication | 112 280.54 | | | **112 280.54** |
| Empty | 112 280.54 | | | **112 280.54** |
| Operating | 112 280.54 | 1450.75 | 2 937 247.87 | **3 050 979.16** |
| Shop hydro | 112 280.54 | | (no shop test) | **112 280.54** |
| Site hydro | 112 280.54 | 1450.75 | 3 769 729.88 | **3 883 461.18** |

Tolerance ±0.5 % (deterministic formulas, TESTING §2). The kernel and `hand_calc.py` agree to the gram on every bucket.

**What the tolerance pins.** Fabrication, empty and shop hydro pin the structure steel (±561 kg, less than the lightest structure line, the curb angle at 692 kg). In operating and site hydro the liquid dominates: ±0.5 % is ±15 t and ±19 t, so those buckets pin the liquid and water volumes but not the access steel (1.45 t) or the column displacement (0.18 m³). `packages/core/test/cli.test.ts` pins them line by line against this hand calculation (stairway, roof handrail, columns and their displaced volume, liquid and test-water lines).

## Not covered

- Nozzles, manways, insulation, coils and dip pipes (KERNEL §7.10; the hosting rules are unit-tested in `tank-hosting.test.ts`).
- A double bottom, bottom stiffeners, dome and flat roofs (unit-tested per area).
- A stated hydrotest level into the roof space (ADR-0075; unit-tested).
- Platforms on the shell, ladder and cage.
- CG (`cgMm` is refused until the kernel computes it).
