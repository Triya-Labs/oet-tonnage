# column-ring-girder

Vertical column C-701 carried on a **ring girder** in a steel structure (issue #169, ADR-0106): a 2:1 bottom head, a shell ID 2000 × t 12 × 8000 and a 2:1 top head (t 12, straight flange 40), and one `builtin.ring-girder` support at 5000 mm above the bottom tangent line, entered as a **box girder** (`web = 1`) with `b = 300` and `h = 400`; every other girder input keeps the part's default (`t_r` 20, `t_g` 12, `s_g` 600, `n_g` 0 = count by spacing, `t_w` 12). Maturity **preliminary** (allowance 10 % on steel). No liquids; shop and site hydrotest full. This case checks the ring girder part end to end: the `shell.OD` binding, the gusset count by spacing, the web narrowing the gussets, and the support category in every bucket (KERNEL §4).

`hand_calc.py` does the arithmetic without the kernel (`python3 -B hand_calc.py`); every number below comes from it. The density (SA-516 Gr.70, family `cs`, 7850 kg/m³) and the girder's default inputs are read from the vendored `datasets/`; the girder formulas are written out by hand.

## Inputs (case.json)

| Item | Input |
| --- | --- |
| e1 | `head-ellip`, ID 2000, t 12, sf 40 (bottom) |
| e2 | `shell`, ID 2000, t 12, length 8000 |
| e3 | `head-ellip`, ID 2000, t 12, sf 40 (top) |
| Support | `builtin.ring-girder` 1.0.0, elevation 5000, `b=300; h=400; web=1` |
| Hydrotest | shop full, site full (water 1000 kg/m³) |

## 1. Vessel steel (KERNEL §1, §2)

2:1 dish, inside semi-axes a = 1.0, b = 0.5 m: solid = A0·t + M·t² + 2πt³/3 = **0.05280814 m³** (as `column-two-compartment`); straight flange π × 2.012 × 0.040 × 0.012. Head = **438.3610 kg** (× 2 = 876.7220). Shell π × 2.012 × 8.000 × 0.012 × 7850 = **4763.4185 kg**.

## 2. Ring girder (KERNEL §4, ADR-0106)

D = shell OD = 2000 + 2 × 12 = 2024 mm (binding `shell.OD`); outer edge D + 2b = 2624 mm.

| Primitive | Formula | kg |
| --- | --- | --- |
| Rings × 2 | π/4 × (2.624² − 2.024²) = 2.19032 m² × 0.020 × 7850 = 343.8800 | **687.7600** |
| Gussets × 16 | count 4 × ceil(π × 2624 / (4 × 600)) = 4 × ceil(3.435) = 16; width 300 − 12 = 288: 0.288 × 0.400 × 0.012 × 7850 = 10.85184 | **173.6294** |
| Web × 1 | cylinder OD 2624, mean 2612: π × 2.612 × 0.400 × 0.012 × 7850 | **309.1961** |
| Girder | | **1170.5855** |

## 3. Buckets

Steel = 876.7220 + 4763.4185 + 1170.5855 = **6810.7259 kg**; preliminary 10 %: × 1.10 = **7491.80 kg** = fabrication = empty = operating (no liquid). The support category is in every bucket (default rule matrix).

Test water, full: two 2:1 dishes 2 × π × 2³/24 + cylinder π × 1² × (8.000 + 2 × 0.040) = **27.478464 m³** × 1000 = **27 478.464 kg**. The girder is outside the shell and displaces nothing.

## Expected (expected.json, ±0.5 %)

| Bucket | kg |
| --- | --- |
| Fabrication | 7491.80 |
| Empty | 7491.80 |
| Operating | 7491.80 |
| Shop hydro | 7491.80 + 27 478.46 = 34 970.26 |
| Site hydro | 34 970.26 |
| CG (fab / empty / operating; hydro) | 4242.81; 4083.45 mm |

## 4. Centre of gravity (KERNEL §16.14, ADR-0111)

Heights above the bottom tangent line (the layout datum). The two heads are identical and mirror each other about the middle of the tangent lines, and the shell is centred there, so heads + shell sit at TL–TL / 2 = (40 + 8000 + 40) / 2 = **4040 mm**. The girder stands from its elevation up h + 2·t_r = 400 + 40 = 440 mm, so its mass is at 5000 + 220 = **5220 mm**. The 10 % allowance is on every steel line, so it cancels:

- steel: (5640.1405 × 4040 + 1170.5855 × 5220) / 6810.7259 = **4242.81 mm** (fabrication, empty, operating);
- hydrotest: the full water is symmetric, at 4040: (7491.80 × 4242.81 + 27 478.464 × 4040) / 34 970.26 = **4083.45 mm**.

`expected.json` `cgMm` holds these (±0.5 %); the CG is on the axis (no offset).

The girder is 17 % of the steel, so a missing primitive moves fabrication far outside ±0.5 %; `packages/core/test/cli.test.ts` also pins the girder line itself.
