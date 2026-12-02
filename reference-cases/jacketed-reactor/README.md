# jacketed-reactor

Jacketed agitated reactor, R-301 (PRD §11 template row "Vessel + jacket elements + closure rings; agitator and drive as loose weights; nozzle for agitator mount"): a vertical 2400 ID × 14 shell with 2:1 heads, a **conventional jacket** round the bottom head and up the shell to 2800 mm above the bottom tangent line, closed at the top by a flat closure ring, an **agitator nozzle** on the top head, and the **agitator and its drive as loose weights**. Maturity **preliminary** (allowance 10 % on every steel and loose category, 0 % on liquids, KERNEL §9 defaults). The jacket runs full of a heat-transfer fluid in operating and full of test water in both hydrotests (ADR-0085).

This case checks the jacket model of KERNEL §16.12: the jacket ID from the host shell, the jacket head placed by the apex gap, the closure ring, the annular jacket-side volume, and the jacket fluid and test water lines in their buckets. `hand_calc.py` does the arithmetic without the kernel (`python3 -B hand_calc.py`); every number below comes from it. Densities (`materials`: SA-516 Gr.70 plate and SA-106 Gr.B pipe, family `cs`, 7850 kg/m³), the NPS 8 Sch 40 pipe row (`pipe.b36`) and the NPS 8 class 150 WN flange mass (`flange.texasflange`) are read from the vendored `datasets/`, never typed in. The agitator and drive masses are entered values (there is no dataset; a real project takes them from the agitator vendor).

## Inputs (case.json)

| Item | Input |
| --- | --- |
| Bottom head | `head-ellip`, ID 2400, t 14, straight flange 50 |
| Shell | `shell`, ID 2400, t 14, length 3500 (TL–TL 3600) |
| Top head | as the bottom head |
| Jacket | `conventional`, `bottomHead`, top 2800, gap 75, t 10, closure ring t 12, fluid 980 kg/m³, test full |
| Nozzle A1 (agitator) | NPS 8, class 150, WN, Sch 40, on the top head, pad by the pad rule, no blind |
| Loose | Agitator (shaft and impellers) 1200 kg, Agitator drive (motor and gearbox) 900 kg, both bucket `operating` |
| Operating liquid | "Reaction mass", 1050 kg/m³, level 2500 mm from the bottom tangent line |
| Hydrotest | shop full, site full (water 1000 kg/m³) |

Project settings: projection ≤ NPS 12 → 200 mm, pad OD 2 × neck OD at the element thickness, cut-out deduction on.

## 1. Vessel

- Shell π × (2.400 + 0.014) × 3.500 × 0.014 × 7850 = **2917.1105 kg**
- 2:1 head (KERNEL §2.1): dish material = A0·t + M·t² + 2π·t³/3 (exact offset surface, A0 inside area, M = ∫ mean curvature), + straight flange π × 2.414 × 0.050 × 0.014 → **737.8209 kg** each

## 2. Agitator nozzle A1 (KERNEL §16.6)

- Neck: NPS 8 Sch 40 (OD 219.075, wall 8.1788 from `pipe.b36`), L = 200 + 14 = 214 → **9.1031 kg**
- WN flange (catalogue) **19.051 kg**; pad annulus(2 × 219.075, 219.075, 14) **12.4278 kg**; cut-out −π/4 × 0.219075² × 0.014 × 7850 = **−4.1426 kg**
- Nozzle **36.4394 kg**

## 3. Jacket (KERNEL §16.12)

- Jacket ID Dj = vessel OD 2428 + 2 × 75 = **2578**
- Jacket head: 2:1 at ID 2578, t 10, no straight flange; its tangent line sits so the gap at the apex is the annular gap: z_j = −(vessel outside depth 600 + 14 + gap 75) + 2578/4 = −689 + 644.5 = **−44.5 mm**
- Jacket shell π × (2.578 + 0.010) × (2.800 + 0.0445) × 0.010 × 7850 = **1815.4728 kg**
- Jacket head (dish material at D 2.578, t 0.010) **570.9840 kg**
- Top closure ring annulus(2578, 2428, 12) = π/4 × (2.578² − 2.428²) × 0.012 × 7850 = **55.5550 kg**
- Jacket **2442.0117 kg**

Jacket side = jacket inside (2:1 dish π × 2.578³/24 + π/4 × 2.578² × 2.8445) − vessel outside (dish inside π × 2.4³/24 + dish material + π/4 × 2.428² × 2.800 over the band, the head straight flange and shell both at OD 2428) − ring π/4 × (2.578² − 2.428²) × 0.012 = **2.221065 m³**

- Jacket fluid 2.221065 × 980 = **2176.6440 kg** (operating only, the `liquid` rule row)
- Jacket test water 2.221065 × 1000 = **2221.0653 kg** in each hydrotest bucket (the `test-water` rule row; each line kept to its own bucket)

## 4. Liquids

- Operating: bottom dish full π × 2.4³/24 + cylinder π/4 × 2.4² × 2.500 = 13.119291 m³ × 1050 = **13 775.2555 kg**
- Test water, full: 2 × π × 2.4³/24 + π/4 × 2.4² × 3.600 = 19.905131 m³ × 1000 = **19 905.1311 kg** (shop and site)

## 5. Buckets

Steel = 2917.1105 + 2 × 737.8209 + 36.4394 + 2442.0117 = **6871.2033 kg**; + 10 % = **7558.32 kg**.

| Bucket | Sum | kg |
| --- | --- | --- |
| Fabrication | steel × 1.10 | **7558.32** |
| Empty | steel × 1.10 | **7558.32** |
| Operating | 7558.32 + loose 2100 × 1.10 + liquid 13 775.26 + jacket fluid 2176.64 | **25 820.22** |
| Shop hydro | 7558.32 + test water 19 905.13 + jacket 2221.07 | **29 684.52** |
| Site hydro | as shop | **29 684.52** |

The kernel matches to the cent; `packages/core/test/cli.test.ts` also pins the jacket steel, fluid and test-water lines.

Not modelled: insulation over the jacket, the agitator shaft's displacement, the drive support stool (enter it as a loose weight or a part), jacket nozzles and baffles (spiral agitation baffles: a Piping/coils or attachment item).
