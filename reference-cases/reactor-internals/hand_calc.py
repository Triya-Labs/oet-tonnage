"""Independent hand calculation for reference-cases/reactor-internals (see README.md).

Plain arithmetic from the formulas in README.md; it does not import the kernel. The carbon-steel density is read
from the vendored datasets/ JSON, never typed in. Every other number is a case input (dimensions and the custom
parts' lookup-table rows, which are invented for this case, not catalogue data). Run: python3 hand_calc.py
"""
import json
from math import asin, log, pi, sqrt
from pathlib import Path

DATASETS = Path(__file__).resolve().parents[2] / 'datasets'


def table(name):
    d = json.loads((DATASETS / f'{name}.json').read_text())
    return [dict(zip(d['columns'], r)) for r in d['rows']]


def row(name, key, col='key'):
    return next(r for r in table(name) if r[col] == key)


def family_density(spec_id):
    spec = row('materials', spec_id, 'id')
    return spec['density'] or row('materials', spec['familyId'], 'id')['density']


RHO = family_density('sa-516-70')  # every part is plate in the SA-516 Gr.70 form default (carbon steel family)

ID = 4.000  # m
T = 0.024  # shell and head thickness, m
DM = ID + T  # 4.024
SF = 0.050  # head straight flange, m
L_SHELL = 11.900  # 12 000 TL-TL - 2 x 50 straight flange (elements are additive)
AREA = pi / 4 * ID**2

# 2:1 ellipsoidal head, inside semi-axes a, b (KERNEL §2; derivation in drum-horizontal-cs)
a, b = ID / 2, ID / 4
ecc = sqrt(1 - b**2 / a**2)
A0 = pi * a**2 + pi * b**2 / (2 * ecc) * log((1 + ecc) / (1 - ecc))
c = sqrt(a**2 - b**2)
M = pi * (b + a**2 / c * asin(c / a))
V_DISH = pi * ID**3 / 24

L = {}  # line -> (kg, category)
L['shell'] = (pi * DM * L_SHELL * T * RHO, 'pressure')
head = ((A0 * T + M * T**2 + 2 * pi * T**3 / 3) + pi * DM * SF * T) * RHO
L['heads x2'] = (2 * head, 'pressure')

# --- Part 1: refcase-internal-dome (revolve) -----------------------------------------------------------------
# Inputs: D = shell.ID binding 4000; R 8000 and d_hole 2000 entered; t 16, w_ring 100, t_ring 20 defaults (mm).
D_mm, R_mm, HOLE_mm, T_DOME, W_RING, T_RING = 4000, 8000, 2000, 16, 100, 20
RM = R_mm + T_DOME / 2  # mean-surface radius of the dome, 8008 mm
N_SEG = 8  # 9 profile points
pts = []
for i in range(N_SEG + 1):
    r = HOLE_mm / 2 + i * (D_mm - HOLE_mm) / (2 * N_SEG)  # 1000 … 2000 in 125 mm steps
    pts.append((r, sqrt(RM**2 - r**2)))
# Pappus on the open polyline: A = 2π Σ r̄ᵢ ℓᵢ (KERNEL §1 revolve, sweep 360°)
A_dome_mm2 = 2 * pi * sum((r0 + r1) / 2 * sqrt((r1 - r0) ** 2 + (z1 - z0) ** 2) for (r0, z0), (r1, z1) in zip(pts, pts[1:]))
dome_kg = A_dome_mm2 * 1e-6 * T_DOME * 1e-3 * RHO
# For comparison only: the exact sphere zone 2π·Rm·h (the 8-chord profile is a hair smaller)
h_exact = sqrt(RM**2 - (HOLE_mm / 2) ** 2) - sqrt(RM**2 - (D_mm / 2) ** 2)
A_exact_mm2 = 2 * pi * RM * h_exact
seat_kg = pi / 4 * (D_mm**2 - (D_mm - 2 * W_RING) ** 2) * 1e-6 * T_RING * 1e-3 * RHO
L['dome'] = (dome_kg + seat_kg, 'welded-internal')

# --- Part 2: refcase-packing-support (step lookup table on D, expression qty) --------------------------------
# Table ring_dims (step, key D): 0 → w 60, t 10, n_beams 2, h_beam 150, t_beam 10;
#   2500 → w 80, t 12, n_beams 3, h_beam 200, t_beam 12; 3500 → w 100, t 16, n_beams 4, h_beam 250, t_beam 16.
RING_DIMS = [
    (0, dict(w=60, t=10, n_beams=2, h_beam=150, t_beam=10)),
    (2500, dict(w=80, t=12, n_beams=3, h_beam=200, t_beam=12)),
    (3500, dict(w=100, t=16, n_beams=4, h_beam=250, t_beam=16)),
]
GAP = 10  # default, mm
ps = [v for k, v in RING_DIMS if k <= D_mm][-1]  # step: largest key ≤ 4000 → row 3500
ring_kg = pi / 4 * (D_mm**2 - (D_mm - 2 * ps['w']) ** 2) * 1e-6 * ps['t'] * 1e-3 * RHO
beam_kg = ps['n_beams'] * (D_mm - 2 * GAP) * ps['h_beam'] * ps['t_beam'] * 1e-9 * RHO
L['packing support'] = (ring_kg + beam_kg, 'welded-internal')

# --- Part 3: refcase-vortex-breaker (exact lookup table on NPS, expression qty) ------------------------------
# Table vb_dims (exact, key NPS): 4 → h 150, t 6; 6 → h 200, t 8; 8 → h 250, t 10; 10 → h 300, t 10.
VB_DIMS = {4: dict(h=150, t=6), 6: dict(h=200, t=8), 8: dict(h=250, t=10), 10: dict(h=300, t=10)}
NPS, N_BLADES, K_W = 8, 4, 2  # NPS entered; n_blades and k_w defaults
vb = VB_DIMS[NPS]
width = K_W * NPS * 25.4  # 406.4 mm across
blade_kg = N_BLADES * (width / 2) * vb['h'] * vb['t'] * 1e-9 * RHO
cover_kg = pi / 4 * width**2 * vb['t'] * 1e-9 * RHO
L['vortex breaker'] = (blade_kg + cover_kg, 'welded-internal')

# --- Liquid and test water (level datum: bottom tangent line, ADR-0020) ---------------------------------------
LEVEL, RHO_LIQ = 7.000, 850
liquid = (V_DISH + AREA * LEVEL) * RHO_LIQ
V_FULL = 2 * V_DISH + AREA * (L_SHELL + 2 * SF)
water = V_FULL * 1000

BUCKETS = {'pressure': 'FEOSs', 'welded-internal': 'FEOSs'}  # PRD §6 default rule matrix rows used here
ALLOW = 0.10  # preliminary, every category except liquid and test water

totals = {}
for bucket, flag in [('fabricationKg', 'F'), ('emptyKg', 'E'), ('operatingKg', 'O'), ('shopHydroKg', 'S'), ('siteHydroKg', 's')]:
    steel = sum(kg for kg, cat in L.values() if flag in BUCKETS[cat])
    extra = (liquid if flag == 'O' else 0) + (water if flag in 'Ss' else 0)
    totals[bucket] = steel * (1 + ALLOW) + extra

if __name__ == '__main__':
    print(f'rho {RHO}; A0 {A0:.6f} m2, M {M:.6f} m, V_dish {V_DISH:.6f} m3; one head {head:.3f} kg')
    print('dome profile (r, z) mm: ' + ', '.join(f'({r:.0f}, {z:.3f})' for r, z in pts))
    print(f'dome A {A_dome_mm2 * 1e-6:.6f} m2 (exact zone {A_exact_mm2 * 1e-6:.6f} m2, h {h_exact:.3f} mm, '
          f'{(A_dome_mm2 / A_exact_mm2 - 1) * 100:+.5f} %); dome {dome_kg:.3f} kg; seat ring {seat_kg:.3f} kg')
    print(f'packing support row {ps}: ring {ring_kg:.3f} kg, beams {beam_kg:.3f} kg')
    print(f'vortex breaker {vb}: width {width:.1f}, blades {blade_kg:.3f} kg, cover {cover_kg:.3f} kg')
    for k, (kg, cat) in L.items():
        print(f'{k:16s} {cat:16s} {kg:12.3f}')
    print(f'liquid {liquid:.3f} kg; inside volume {V_FULL:.6f} m3; test water {water:.3f} kg')
    steel = sum(kg for kg, _ in L.values())
    print(f'steel {steel:.3f} kg; allowance {steel * ALLOW:.3f} kg')
    for k, v in totals.items():
        print(f'{k:14s} {v:12.2f}')
