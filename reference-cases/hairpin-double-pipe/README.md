# hairpin-double-pipe

One double-pipe hairpin, E-401 (lube oil cooler), built as the hairpin template builds it (PRD §9.7, §11; ADR-0087): a **vessel body with no elements**, the whole weight on the **piping list** and the two fluids in the runs that name a side. Maturity **preliminary** (10 % on the piping category, KERNEL §9 defaults). Tube side lube oil 870 kg/m³, shell side cooling water 1000 kg/m³, both full; **shop and site hydrotest full on both sides** (water 1000 kg/m³). Checks the run flanges, flange pairs with bolting and closures of KERNEL §16.9 and the hairpin sides of KERNEL §16.13.

`hand_calc.py` does the arithmetic without the kernel (`python3 -B hand_calc.py`); every number below comes from it. It reads the inputs from `case.json` and every dataset value from the vendored `datasets/` (`materials`: SA-106 B pipe, SA-516 Gr.70 plate, SA-193 B7 bolting, all 7850 kg/m³; `pipe.b36`, `fitting.b169`, `flange.texasflange`, `bolting.b165`); nothing is typed in.

## Inputs (case.json)

| Run | Pipe | Length | Fittings | Side |
| --- | --- | --- | --- | --- |
| Inner pipe | NPS 2 SCH 40 (OD 60.325 × 3.9116) | 12 600 = 2 legs × (6000 + 2 × 150 beyond the closures) | 1 return bend, 2 flanges (inlet, outlet), 2 flange pairs (the bend bolted to each leg), class 150 WN | tube |
| Outer pipe | NPS 4 SCH 40 (OD 114.3 × 6.0198) | 12 000 = 2 legs × 6000 | `annulusOf` the inner pipe; 4 closures t 10 | shell |
| Annulus nozzles and crossover | NPS 2 SCH 40 | 600 = 4 stubs × 150 | 1 return bend (crossover), 2 flanges (inlet, outlet), class 150 WN | shell |

All runs external and shop-fitted; body horizontal, `elements: []`.

## 1. Steel (KERNEL §1, §3, §16.9)

- Pipe kg/m = π × ρ × (OD − t) × t × 1e-6: NPS 2 SCH 40 **5.441971**, NPS 4 SCH 40 **16.074987**
- Return bend NPS 2 SCH 40 **1.4515 kg**; flange NPS 2 class 150 WN **2.722 kg**
- Bolting set NPS 2 class 150 (`bolting.b165`: 4 studs Ø15.875 × 88.9, nuts AF 26.9875 × H 15.4781): stud π/4 × 15.875² × 88.9 = 17 596.209 mm³, nut (√3/2 × 26.9875² − π/4 × 15.875²) × 15.4781 = 6699.161 mm³; (4 × 17 596.209 + 8 × 6699.161) × 1e-9 × 7850 = **0.973228 kg**
- Inner pipe: 12.6 × 5.441971 = 68.568838 + bend 1.4515 + 2 flanges 5.444 + 2 pairs × (2 × 2.722 + 0.973228) = 12.834456 → **88.2988 kg**
- Outer pipe: 12.0 × 16.074987 = 192.899849 + 4 closure rings π/4 × (114.3² − 60.325²) × 10 × 1e-9 × 7850 = 4 × 0.581110 = 2.324441 → **195.2243 kg**
- Annulus nozzles: 0.6 × 5.441971 = 3.265183 + bend 1.4515 + 2 flanges 5.444 → **10.1607 kg**

Steel Σ = **293.6838 kg** (category piping, in all five buckets); × 1.10 = **323.0521 kg**.

## 2. Sides (KERNEL §16.13, ADR-0087)

Bores: inner ID 60.325 − 2 × 3.9116 = 52.5018; outer ID 114.3 − 2 × 6.0198 = 102.2604. A bend with the pipe's wall holds (fluid area / metal area) × its metal volume, and its metal volume is the catalogue mass over the catalogue steel density 7850: NPS 2 SCH 40, 52.5018² / (60.325² − 52.5018²) = 3.122854 → 1.4515 / 7850 × 3.122854 = **0.000577430 m³**.

- Tube side: π/4 × 52.5018² × 12 600 = 0.027277767 + bend 0.000577430 = **0.027855197 m³** × 870 = **24.2340 kg**
- Shell side: annulus π/4 × (102.2604² − 60.325²) × 12 000 = 0.064258926 + nozzle run π/4 × 52.5018² × 600 = 0.001298941 + crossover bend 0.000577430 = **0.066135297 m³** × 1000 = **66.1353 kg**
- Test water, both sides full, each test: (0.027855197 + 0.066135297) × 1000 = **93.9905 kg**

## 3. Five weights

| Bucket | Steel × 1.10 | Liquid / water | Total |
| --- | --- | --- | --- |
| Fabrication | 323.05 | | **323.05** |
| Empty | 323.05 | | **323.05** |
| Operating | 323.05 | 24.23 + 66.14 | **413.42** |
| Shop hydro | 323.05 | 93.99 | **417.04** |
| Site hydro | 323.05 | 93.99 | **417.04** |

Tolerance ±0.5 % (deterministic formulas, TESTING §2). The kernel and `hand_calc.py` agree to the gram on every bucket.

**What the tolerance pins.** ±1.6 kg on fabrication pins the pipe, bends, flanges and closures but not one bolting set (0.97 kg), and ±2.1 kg on operating does not pin the tube side alone; `packages/core/test/cli.test.ts` pins the inner-pipe line and both side volumes against this hand calculation.

## Not covered

- Pipe supports, saddles and guides of the hairpin, gaskets, the packing glands of a removable inner pipe (enter them as supports or attachments).
- Multi-tube hairpins (several inner tubes in one shell) and finned inner pipes: model the tubes as one run per tube or a custom part.
- Partial levels (a hairpin runs full; a level is read linearly over the bore, unit-tested in `hairpin.test.ts`).
- CG (`cgMm` is refused until the kernel computes it).
