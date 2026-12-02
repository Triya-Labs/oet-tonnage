# drum-horizontal-reducer

Horizontal drum with a **concentric reducer**, V-501 (issue #168, ADR-0099): a hemispherical head Ø2000, a shell Ø2000 × 2000, a concentric cone Ø2000 → Ø1000 over 1000, a shell Ø1000 × 1500 and a hemispherical head Ø1000, all inside-diameter basis, on one axis. Maturity **preliminary** (allowance 10 % on steel, KERNEL §9 defaults). Operating liquid 850 kg/m³ to **600 mm** from the bottom of the largest ID, so every element is part full; shop and site hydrotest full. No nozzles, supports or insulation: this case checks the horizontal concentric stack (KERNEL §2.1 partial volumes) and the cone weight.

`hand_calc.py` does the arithmetic without the kernel (`python3 -B hand_calc.py`); every number below comes from it. It computes the cone's volume below the level twice, by the closed form and by midpoint integration of circle segments, and asserts they agree. The density (SA-516 Gr.70, family `cs`, 7850 kg/m³) is read from the vendored `datasets/materials`.

## Inputs (case.json)

| Element | Input |
| --- | --- |
| e1 | `head-hemi`, ID 2000, t 10 |
| e2 | `shell`, ID 2000, t 10, length 2000 |
| e3 | `cone`, ID 2000 → 1000, t 10, length 1000 |
| e4 | `shell`, ID 1000, t 8, length 1500 |
| e5 | `head-hemi`, ID 1000, t 8 |
| Liquid | "Condensate", level 600 mm, 850 kg/m³ (whole vessel) |
| Hydrotest | shop full, site full (water 1000 kg/m³) |

## 1. Steel (KERNEL §1, §2.1)

| Element | Formula | kg |
| --- | --- | --- |
| Hemi Ø2000 × 10 | 2π/3 × (1.010³ − 1.000³) = 0.06346227 m³ × 7850 | **498.1788** |
| Shell Ø2000 | π × 2.010 × 2.000 × 0.010 × 7850 | **991.3924** |
| Cone | slant √(1.000² + 0.500²) = 1.118034; Dm = (2.000 + 1.000)/2 + 0.010 = 1.510; π × 1.510 × 1.118034 × 0.010 × 7850 | **416.3432** |
| Shell Ø1000 | π × 1.008 × 1.500 × 0.008 × 7850 | **298.3055** |
| Hemi Ø1000 × 8 | 2π/3 × (0.508³ − 0.500³) = 0.01276850 m³ × 7850 | **100.2328** |
| Steel | | **2304.4527** |

Preliminary 10 %: 2304.4527 × 1.10 = **2534.90 kg** = fabrication = empty.

## 2. Volumes (KERNEL §2.1, ADR-0099)

All elements share one axis, R = 1000 mm above the bottom of the largest ID; levels run 0 … 2000. An element of inside radius r sees the level y − (R − r) from the bottom of its own ID. With s = y − R the height of the level above the axis, a cylinder holds its circle segment A(r, s) = r²·acos(−s/r) + s·√(r² − s²) × length, a hemispherical dish πy′²(3r − y′)/6 at its own level y′, and the cone L/(r2 − r1)·[G(r2) − G(r1)] with G(r) = (r³/3)·acos(−s/r) + (2s/3)·r·√(r² − s²) − (s³/3)·ln((r + √(r² − s²))/|s|) (0 or πr³/3 while r ≤ |s|).

**Full** (test water): big hemi 2π/3 + big shell π × 1² × 2 + cone π × 1 × (1 + 0.5 + 0.25)/3 + small shell π × 0.5² × 1.5 + small hemi (2π/3) × 0.125 = π × (0.666667 + 2 + 0.583333 + 0.375 + 0.083333) = 3.7083333π = **11.650073 m³** → × 1000 = **11 650.073 kg**.

**At 600 mm** (s = −0.4 m):

| Element | Own level | Volume |
| --- | --- | --- |
| Big hemi | 0.6 | π × 0.36 × (3 − 0.6)/6 = 0.144π = **0.452389 m³** |
| Big shell | 0.6 | A(1, −0.4) = acos(0.4) − 0.4 × √0.84 = 1.1592795 − 0.3666061 = 0.7926734 m² × 2 = **1.585347 m³** |
| Cone | — | G(1) = 0.3864265 − 0.2444040 + 0.0334251 = 0.1754475; G(0.5) = 0.0268125 − 0.0400000 + 0.0147871 = 0.0015997; × 1/(1 − 0.5) = 2 × 0.1738479 = **0.347696 m³** (midpoint integration: 0.347695642) |
| Small shell | 0.1 | A(0.5, −0.4) = 0.25 × acos(0.8) − 0.4 × 0.3 = 0.0408753 m² × 1.5 = **0.061313 m³** |
| Small hemi | 0.1 | π × 0.01 × (1.5 − 0.1)/6 = **0.007330 m³** |
| Total | | **2.454075 m³** |

Operating liquid 2.454075 × 850 = **2085.964 kg** (0 % allowance).

## Expected (expected.json, ±0.5 %)

| Bucket | kg |
| --- | --- |
| Fabrication | 2534.90 |
| Empty | 2534.90 |
| Operating | 2534.90 + 2085.96 = 4620.86 |
| Shop hydro | 2534.90 + 11 650.07 = 14 184.97 |
| Site hydro | 14 184.97 |

The test water dominates the hydro buckets, so `packages/core/test/cli.test.ts` also pins the liquid line (2085.964 kg) and the test-water line (11 650.073 kg).
