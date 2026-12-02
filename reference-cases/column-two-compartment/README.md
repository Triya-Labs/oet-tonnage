# column-two-compartment

Vertical two-compartment vessel, C-601 (issue #168, ADR-0099): a 2:1 bottom head, a lower shell, a **2:1 intermediate head in mid-stack**, an upper shell and a 2:1 top head, all ID 1600 × t 10 with 40 mm straight flanges. The intermediate head divides the stack: its dish closes the lower compartment and the upper shell starts at its outside apex (info `geometry.stack-divider`). Maturity **preliminary** (allowance 10 % on steel). Two operating liquids: the lower compartment to 2000 mm from the bottom tangent line (900 kg/m³, a whole-vessel level), and the upper shell alone to 40 % (700 kg/m³, a per-element liquid). Shop and site hydrotest full: both compartments full. No nozzles, supports or insulation: this case checks the mid-stack head in the vertical stack (KERNEL §2.1, §16.8) and the 2:1 head weight.

`hand_calc.py` does the arithmetic without the kernel (`python3 -B hand_calc.py`); every number below comes from it. The density (SA-516 Gr.70, family `cs`, 7850 kg/m³) is read from the vendored `datasets/materials`.

## Inputs (case.json)

| Element | Input |
| --- | --- |
| e1 | `head-ellip`, ID 1600, t 10, sf 40 (bottom) |
| e2 | `shell`, ID 1600, t 10, length 3000 |
| e3 | `head-ellip`, ID 1600, t 10, sf 40 (intermediate) |
| e4 | `shell`, ID 1600, t 10, length 2500 |
| e5 | `head-ellip`, ID 1600, t 10, sf 40 (top) |
| Liquid 1 | "Lower compartment", level 2000 mm, 900 kg/m³ (whole vessel) |
| Liquid 2 | "Upper compartment", element e4, 40 %, 700 kg/m³ |
| Hydrotest | shop full, site full (water 1000 kg/m³) |

## 1. Steel (KERNEL §1, §2)

2:1 dish, inside semi-axes a = 0.8, b = 0.4 m: inside area A0 = πa² + πb²/(2e)·ln((1 + e)/(1 − e)) = 2.775002 m² (e = √(1 − b²/a²)), integral of the mean curvature M = π(b + a²/c·asin(c/a)) = 4.295687 m (c = √(a² − b²)); solid = A0·t + M·t² + 2πt³/3 = **0.02818169 m³**. Straight flange π × 1.610 × 0.040 × 0.010 = 0.00202319 m³. Head = 0.03020488 m³ × 7850 = **237.1083 kg** (× 3).

| Element | Formula | kg |
| --- | --- | --- |
| Heads × 3 | above | **711.3249** |
| Lower shell | π × 1.610 × 3.000 × 0.010 × 7850 | **1191.1506** |
| Upper shell | π × 1.610 × 2.500 × 0.010 × 7850 | **992.6255** |
| Steel | | **2895.1008** |

Preliminary 10 %: 2895.1008 × 1.10 = **3184.61 kg** = fabrication = empty.

## 2. Elevations and volumes (KERNEL §2.1, §16.8, ADR-0099)

Elevations from the bottom tangent line, mm: bottom dish −400 … 0; bottom sf 0 … 40; lower shell 40 … 3040; intermediate sf 3040 … 3080 (its tangent line); its dish 3080 … 3480 inside apex, 3490 outside (t 10); upper shell 3490 … 5990; top sf 5990 … 6030; top dish 6030 … 6430. A 2:1 dish holds πD³/24 = π × 4.096/24 = 0.170667π m³; the cylinder area is π × 0.8² = 0.64π m².

- **Full** (test water): three dishes 0.512π + cylinders 0.64π × (3.000 + 2.500 + 3 × 0.040) = 3.5968π → **4.1088π = 12.908176 m³** × 1000 = **12 908.176 kg**. The intermediate head's metal (3480 … 3490) and the space beyond its convex side hold nothing.
- **Liquid 1**, level 2000: bottom dish 0.170667π + 0.64π × 2.000 = 1.450667π = **4.557404 m³** × 900 = **4101.663 kg**.
- **Liquid 2**, the upper shell alone (levels 0 … 2500 from its own bottom): 40 % = 1000 mm → 0.64π × 1.000 = **2.010619 m³** × 700 = **1407.434 kg**.

Operating = 3184.61 + 4101.66 + 1407.43 = **8693.71 kg** (liquids 0 % allowance).

## Expected (expected.json, ±0.5 %)

| Bucket | kg |
| --- | --- |
| Fabrication | 3184.61 |
| Empty | 3184.61 |
| Operating | 8693.71 |
| Shop hydro | 3184.61 + 12 908.18 = 16 092.79 |
| Site hydro | 16 092.79 |

The test water dominates the hydro buckets, so `packages/core/test/cli.test.ts` also pins both liquid lines and the test-water line.
