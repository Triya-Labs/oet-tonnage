# drum-horizontal-cs

Horizontal carbon-steel drum, 2000 ID × 12 × 6000 TL–TL, 2:1 ellipsoidal heads, 2 saddles, 8 nozzles, 50 mm hot insulation, half full of a liquid at 800 kg/m³ in operation, hydrotested full in the shop and at site. Maturity **detailed** (allowance 4 % on steel and insulation, 0 on liquids and test water, KERNEL §9 defaults).

The expected weights below are worked by hand from the formulas in `docs/KERNEL.md` §1, §2, §5 and §16.6. `hand_calc.py` repeats the same arithmetic in plain Python, without the kernel (`python3 hand_calc.py`); every number in this file comes from it.

## Inputs (case.json)

| Item | Input |
| --- | --- |
| Shell | ID 2000, t 12, L 5900 (6000 TL–TL − 2 × 50 straight flange: elements are additive along the axis, KERNEL §16.6) |
| Heads (×2) | 2:1 ellipsoidal, ID 2000, t 12, straight flange 50 |
| Material | SA-516 Gr.70 plate, SA-106 Gr.B pipe: carbon steel, ρ = 7850 kg/m³ (PRD §14 default, `reference-cases/materials.json`) |
| Nozzles | 8 off, class 150, **no flanges** (`flangeType: none`, see "Not covered"). N1 6″ SCH 40 with pad; N2, N5 4″ SCH 40; N3, N4 2″ SCH 80; N6 2″ SCH 80 × 2; M1 24″ STD on the left head, with pad. Projection table ≤ NPS 12 → 200 mm, larger → 250 mm; pad rule OD = 2 × neck OD, t = element t; cut-out deduction on. |
| Pipe rows | `pipe.b36` 1.0.0 rows copied by script from oet-datasets (commit eb43e54) into project-scoped dataset overrides, because `datasets/` is not synced yet: 2\|80 OD 60.325 × 5.5372; 4\|40 OD 114.3 × 6.0198; 6\|40 OD 168.275 × 7.112; 24\|STD OD 609.6 × 9.525 (mm). |
| Saddles | 2 × the case part `refcase-saddle` (in `scoped.parts`; the built-in saddle is M2 item 7), D bound to shell OD = 2024, t to shell t = 12: wear plate 1.35·D × 300 × t; web 0.8·D × 0.25·D × 12; base (0.8·D + 100) × 200 × 16; 4 ribs 0.25·D × 150 × 10. Dimensions are case inputs, not a design. |
| Insulation | hot, 50 mm, ρ 120 kg/m³, cladding 5 kg/m², +10 % area, all elements |
| Liquid | level 50 % of ID, ρ 800 kg/m³ |
| Hydrotest | shop full, site full, water 1000 kg/m³ |

## 1. Shell

m = π · Dm · L · t · ρ = π × 2.012 × 5.900 × 0.012 × 7850 = **3513.02 kg**

## 2. Heads

2:1 ellipsoidal dish, inside semi-axes a = 1.000 m, b = 0.500 m.

- Inside area A₀ = π·a² + π·b²/(2e)·ln((1 + e)/(1 − e)), e = √(1 − b²/a²) = 0.8660254 → A₀ = π × (1 + 0.1443376 × 2.6339158) = **4.335941 m²**
- Area of the surface offset outwards by s (KERNEL §2.1, Steiner): A(s) = A₀ + 2·M·s + 2π·s², where M = ∫H dA over the dish. For a surface of revolution with the normal at angle φ to the axis, ∫κ_parallel dA = 2π·b and ∫κ_meridian dA = 2π·∫r dφ = 2π·(a²/c)·arcsin(c/a), c = √(a² − b²) = 0.8660254, so M = π·(b + (a²/c)·arcsin(c/a)) = π × (0.5 + 1.0471976/0.8660254) = **5.369609 m** (a sphere gives 2π·R, the hemisphere check).
- Dish solid V = ∫₀ᵗ A(s) ds = A₀·t + M·t² + (2π/3)·t³ = 0.05203129 + 0.00077322 + 0.00000362 = **0.05280814 m³**
- Straight flange: π · Dm · sf · t = π × 2.012 × 0.050 × 0.012 = **0.00379253 m³**
- One head: (0.05280814 + 0.00379253) × 7850 = **444.32 kg**; two heads **888.63 kg**

## 3. Nozzles

Neck = pipe(OD, wall, L), m = π/4 · (OD² − (OD − 2w)²) · L · ρ, L = projection + t of the element (12). Pad = annulus(2·OD, OD, 12). Cut-out = − π/4 · OD² · 12 · ρ per nozzle.

| Mark | Row | L | Neck | Pad | Cut-out | Total kg |
| --- | --- | --- | --- | --- | --- | --- |
| N1 | 6\|40 | 212 | 5.9926 | 6.2849 | −2.0950 | 10.1825 |
| N2 | 4\|40 | 212 | 3.4079 | — | −0.9666 | 2.4413 |
| N3 | 2\|80 | 212 | 1.5861 | — | −0.2692 | 1.3169 |
| N4 | 2\|80 | 212 | 1.5861 | — | −0.2692 | 1.3169 |
| N5 | 4\|40 | 212 | 3.4079 | — | −0.9666 | 2.4413 |
| N6 × 2 | 2\|80 | 212 | 3.1722 | — | −0.5385 | 2.6337 |
| M1 | 24\|STD | 262 | 36.9310 | 82.4806 | −27.4935 | 91.9181 |
| | | | | | | **112.25** |

For example N1: π/4 × (0.168275² − 0.154051²) × 0.212 × 7850 = 5.9926; pad π/4 × (0.33655² − 0.168275²) × 0.012 × 7850 = 6.2849; cut-out π/4 × 0.168275² × 0.012 × 7850 = 2.0950.

## 4. Saddles

D = 2024, t = 12 (plate-rect: w × h × t × ρ):

- wear 2732.4 × 300 × 12 → 77.218 kg
- web 1619.2 × 506 × 12 → 77.179 kg
- base 1719.2 × 200 × 16 → 43.186 kg
- ribs 4 × 506 × 150 × 10 → 23.833 kg
- one saddle **221.42 kg**; two **442.83 kg**

## 5. Insulation

Area offset by u = 50 mm from the outside (KERNEL §5, §16.6):

- shell π × (2.024 + 0.100) × 5.900 = 39.3692 m²
- each head: dish offset by t + u = 0.062 m from the inside, A(0.062) = 4.335941 + 2 × 5.369609 × 0.062 + 2π × 0.062² = 5.025925 m², plus straight flange π × 2.124 × 0.050 = 0.333637 m² → 5.359562 m²
- total (39.3692 + 2 × 5.359562) × 1.10 = **55.0971 m²**
- mass = area × (0.050 × 120 + 5) = 55.0971 × 11 = **606.07 kg**

## 6. Liquid and test water

Inside volume = π·a²·L + 2·π·a²·sf + 2·π·D³/24 = 5.9π + 0.1π + 2π/3 = 20π/3 = **20.9440 m³**

- operating liquid at 50 % of the inside diameter: by symmetry half the volume, 10π/3 × 800 = **8377.58 kg**
- test water full: 20π/3 × 1000 = **20943.95 kg** (nothing is installed during the test, so no displacement)

## 7. Five weights

Steel = shell + heads + nozzles + saddles = 3513.02 + 888.63 + 112.25 + 442.83 = **4956.73 kg** (categories pressure, nozzle, support: in every bucket). Insulation is in operating and site hydro only; the liquid in operating only; test water in both hydrotests (PRD §6 default rule matrix). Allowance: × 1.04 on steel and insulation.

| Weight | Arithmetic | kg |
| --- | --- | --- |
| Fabrication | 4956.73 × 1.04 | 5155.00 |
| Empty | 4956.73 × 1.04 | 5155.00 |
| Operating | (4956.73 + 606.07) × 1.04 + 8377.58 | 14162.90 |
| Shop hydro | 4956.73 × 1.04 + 20943.95 | 26098.95 |
| Site hydro | (4956.73 + 606.07) × 1.04 + 20943.95 | 26729.27 |

Tolerance ±0.5 % (deterministic formulas, TESTING §2).

## Not covered yet

- **Flanges, blinds and bolting.** `flange.texasflange` and `bolting.b165` are not extracted yet (ROADMAP M2 items 2–3), and a reference case must not carry made-up catalogue rows. When they are synced, the nozzles get flanges and this hand calculation adds their catalogue weights.
- **Pipe rows** come from project overrides until `datasets/` is synced from oet-datasets; then the overrides should be removed (the values are the same rows).
- Head ordered (blank) weight is not one of the five weights; it is reported on the head lines but not checked here.
