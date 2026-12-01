# reactor-internals

Vertical carbon-steel reactor, 4000 ID × 24 × 12 000 TL–TL, 2:1 ellipsoidal heads, with three welded internals that are **custom parts** kept in the project (`scoped.parts`): an internal dome with a central hole (inside radius R 8000, hole 2000) drawn as a `revolve` profile on a seat ring, a packing support ring with beams sized by a `step` lookup table on the shell ID, and a vortex breaker sized by an `exact` lookup table on its nominal size. Liquid 7000 mm above the bottom tangent line in operation; hydrotested full in the shop and at site. Maturity **preliminary** (allowance 10 % on everything but liquids and test water, KERNEL §9 defaults). No nozzles, supports or insulation: the case checks the part pipeline (KERNEL §15) end to end — revolve, expression params and point coordinates, expression `qty`, input precedence (entered > table > binding > default) and both table modes.

The expected weights below are worked by hand from the formulas in `docs/KERNEL.md` §1, §2, §10 and §15. `hand_calc.py` repeats the same arithmetic in plain Python, without the kernel (`python3 hand_calc.py`); every number in this file comes from it. It reads the carbon-steel density from the vendored `datasets/` JSON. Every other number is a case input: the dimensions and the custom parts' lookup-table rows were invented for this case and are not catalogue data.

## Inputs (case.json)

| Item | Input |
| --- | --- |
| Shell | ID 4000, t 24, L 11 900 (12 000 TL–TL − 2 × 50 straight flange; elements are additive, KERNEL §16.6), SA-516 Gr.70 (form default) |
| Heads (×2) | 2:1 ellipsoidal, ID 4000, t 24, straight flange 50 |
| Density | `materials` 1.0.0: SA-516 Gr.70 → carbon steel family 7850 kg/m³; every part primitive is plate in the form default |
| Dome | `refcase-internal-dome` 1.0.0: D ← `shell.ID`; R 8000 and d_hole 2000 entered (part defaults 6000 and 500); t 16, w_ring 100, t_ring 20 defaults |
| Packing support | `refcase-packing-support` 1.0.0: D ← `shell.ID`; w, t, n_beams, h_beam, t_beam from table `ring_dims`; gap 10 default |
| Vortex breaker | `refcase-vortex-breaker` 1.0.0: NPS 8 entered; h, t from table `vb_dims`; n_blades 4, k_w 2 defaults |
| Liquid | level 7000 mm above the bottom tangent line, ρ 850 kg/m³ |
| Hydrotest | shop full, site full, water 1000 kg/m³; nothing flagged installed during the test (no displacement) |

All three parts are category `welded-internal` (every bucket, PRD §6).

## 1. Body

- Shell: π · Dm · L · t · ρ = π × 4.024 × 11.900 × 0.024 × 7850 = **28 342.34 kg**
- Heads: inside semi-axes a = 2.000, b = 1.000 m. A₀ = π·a² + π·b²/(2e)·ln((1 + e)/(1 − e)), e = 0.8660254 → **17.343765 m²**; M = π·(b + (a²/c)·arcsin(c/a)), c = 1.7320508 → **10.739218 m** (derivation in `drum-horizontal-cs`). Dish solid A₀·t + M·t² + (2π/3)·t³ = 0.4162504 + 0.0061858 + 0.0000290 = **0.4224651 m³**; straight flange π × 4.024 × 0.050 × 0.024 = **0.0151701 m³**; one head 0.4376352 × 7850 = **3435.44 kg**, two **6870.87 kg**

## 2. Internal dome (`refcase-internal-dome`: revolve + expressions)

The dome is a thin-wall `revolve` of an open 9-point profile on its mean surface (radius Rm = R + t/2 = 8008 mm), from the hole edge r = d_hole/2 to the shell ID r = D/2 in 8 equal radial steps. Each point is two expressions over the inputs:

```
r_i = d_hole/2 + i*(D - d_hole)/16          (i = 0 … 8)  → 1000, 1125, …, 2000 mm
z_i = sqrt((R + t/2)^2 - r_i^2)                         → 7945.317, 7928.584, 7909.840, 7889.071, 7866.261,
                                                           7841.393, 7814.446, 7785.399, 7754.229 mm
```

- Pappus on the open polyline (KERNEL §1): A = 2π · Σ r̄ᵢ·ℓᵢ = **9.614447 m²**. For comparison, the exact sphere zone 2π·Rm·h with h = √(8008² − 1000²) − √(8008² − 2000²) = 191.088 mm is 9.614752 m²: the 8 chords are 0.003 % short.
- Dome: 9.614447 × 0.016 × 7850 = **1207.58 kg**
- Seat ring: annulus(D, D − 2·w_ring, t_ring) = π/4 × (4.0² − 3.8²) × 0.020 × 7850 = **192.36 kg**
- Line **1399.93 kg**

## 3. Packing support (`refcase-packing-support`: step table + expression qty)

Table `ring_dims`, `step`, keyed on D (case inputs):

| D ≥ | w | t | n_beams | h_beam | t_beam |
| --- | --- | --- | --- | --- | --- |
| 0 | 60 | 10 | 2 | 150 | 10 |
| 2500 | 80 | 12 | 3 | 200 | 12 |
| 3500 | 100 | 16 | 4 | 250 | 16 |

D = 4000 (bound to the shell ID) → largest key ≤ 4000 is **row 3500**: w 100, t 16, n_beams 4, h_beam 250, t_beam 16 (table beats default).

- Ring: π/4 × (4.0² − 3.8²) × 0.016 × 7850 = **153.89 kg**
- Beams: qty `n_beams` = 4 × plate-rect(D − 2·gap = 3980, 250, 16) = 4 × 3.980 × 0.250 × 0.016 × 7850 = **499.89 kg** (each beam spans the full ID less the gaps, a conservative simplification of the chord lengths)
- Line **653.78 kg**

## 4. Vortex breaker (`refcase-vortex-breaker`: exact table)

Table `vb_dims`, `exact`, keyed on NPS (case inputs): 4 → h 150, t 6; 6 → h 200, t 8; **8 → h 250, t 10**; 10 → h 300, t 10. NPS 8 is entered, so the row 8 drives h = 250 and t = 10 (table beats the defaults 100 and 6).

- Width across = k_w · NPS · 25.4 = 2 × 8 × 25.4 = 406.4 mm
- Blades: qty `n_blades` = 4 × plate-rect(406.4/2 = 203.2, 250, 10) = 4 × 0.2032 × 0.250 × 0.010 × 7850 = **15.95 kg**
- Cover: plate-circle(406.4, 10) = π/4 × 0.4064² × 0.010 × 7850 = **10.18 kg**
- Line **26.13 kg**

## 5. Liquid and test water

Level datum: the bottom tangent line (the joint of the dish and its straight flange, ADR-0020).

- Dish π·D³/24 = **8.377580 m³**; cross-section π/4 × 4.0² = 12.566371 m²
- Liquid at 7000 mm: (8.377580 + 12.566371 × 7.000) × 850 = **81 890.85 kg**
- Inside volume: 2 × 8.377580 + 12.566371 × (11.900 + 2 × 0.050) = **167.551608 m³**; test water **167 551.61 kg** (no displacement)

## 6. Five weights

Steel: 28 342.34 + 6870.87 + 1399.93 + 653.78 + 26.13 = **37 293.06 kg**, every line in every bucket; allowance 10 % = 3729.31 kg.

| Bucket | Σ modelled steel | Total (× 1.10, + liquid/water) |
| --- | --- | --- |
| Fabrication | 37 293.06 | **41 022.36** |
| Empty | 37 293.06 | **41 022.36** |
| Operating | 37 293.06 | 41 022.36 + 81 890.85 = **122 913.21** |
| Shop hydro | 37 293.06 | 41 022.36 + 167 551.61 = **208 573.97** |
| Site hydro | 37 293.06 | 41 022.36 + 167 551.61 = **208 573.97** |

Tolerance ±0.5 % (deterministic formulas, TESTING §2).

## Package path

`packages/core/test/cli.test.ts` exports this case with the kernel's `exportPackage` twice — parts in the project, and parts in the sender's user library (carried under `parts/` and landed back as project parts) — and checks that `tonnage-cli eval` of each `.tonnage.zip` gives the same totals as `case.json`.

M4 acceptance, **from a package authored in the UI** (`apps/web/e2e/reactor-internals.spec.ts`, ADR-0054): the bare vessel is opened from a package; the three parts are authored in the part editor (inputs pasted, the dome profile as text, `ring_dims` and `vb_dims` imported from CSV), the dome and the packing support saved to the project and the vortex breaker to the user library; they are placed on the Internals tab with the entered inputs above; the package exported from the app is then checked by `tonnage-cli ref reference-cases/reactor-internals --package <zip>` against this `expected.json`.

## Not covered yet

- Nozzles (the vortex breaker is not bound to an outlet nozzle's `nozzle.NPS`), supports, insulation.
- Internals installed during the hydrotest (displacement) and the liquid hold-up on the dome.
- Head ordered (blank) weight, bundle weight and CG.
