"""Independent hand calculation for reference-cases/column-ring-girder (see README.md).

Plain arithmetic from docs/KERNEL.md §1 (cylinder, annulus, plate), §2 (2:1 ellipsoidal head solid and inside
volume), §4 (ring girder: the builtin.ring-girder part, ADR-0106), §8 (test water) and §9 (allowance); it does not
import the kernel. The steel density and the part's unchanged input defaults are read from the vendored datasets/,
never typed in; the girder's formulas below are written out by hand, not evaluated from the part's expressions.
Run: python3 -B hand_calc.py
"""
import json
from math import asin, ceil, log, pi, sqrt
from pathlib import Path

DATASETS = Path(__file__).resolve().parents[2] / 'datasets'


def rows(name):
    d = json.loads((DATASETS / f'{name}.json').read_text())
    return [dict(zip(d['columns'], r)) for r in d['rows']]


def density(spec_id):
    spec = next(r for r in rows('materials') if r['id'] == spec_id)
    return spec['density'] or next(r for r in rows('materials') if r['id'] == spec['familyId'])['density']


RHO = density('sa-516-70')  # plate form default: heads, shell and every girder plate
ALLOW = 0.10  # maturity preliminary, on steel (support category included)
WATER = 1000.0

# ── Inputs (case.json), m; ID basis ───────────────────────────────────────────────────────────────────────
ID, T, SF, L = 2.000, 0.012, 0.040, 8.000  # heads 2:1 ellipsoidal ID 2000 t 12 sf 40; shell 8000
OD = ID + 2 * T  # 2.024: the girder's D binds to shell.OD

# Ring girder: entered b 300, h 400, web 1 (box); the rest are the part's defaults (datasets/parts/ring-girder.json).
DEFAULTS = {i['name']: i['default'] for i in json.loads((DATASETS / 'parts' / 'ring-girder.json').read_text())['inputs']}
B, H, WEB = 0.300, 0.400, 1
T_R, T_G, T_W = DEFAULTS['t_r'] / 1000, DEFAULTS['t_g'] / 1000, DEFAULTS['t_w'] / 1000
S_G, N_G = DEFAULTS['s_g'] / 1000, DEFAULTS['n_g']

# ── Steel ─────────────────────────────────────────────────────────────────────────────────────────────────
a, b = ID / 2, ID / 4  # dish semi-axes 1.0, 0.5
DM = ID + T
ecc = sqrt(1 - b**2 / a**2)
A0 = pi * a**2 + pi * b**2 / (2 * ecc) * log((1 + ecc) / (1 - ecc))
c = sqrt(a**2 - b**2)
M = pi * (b + a**2 / c * asin(c / a))
dish_v = A0 * T + M * T**2 + 2 * pi * T**3 / 3  # 2:1 dish solid (as column-two-compartment)
head_kg = (dish_v + pi * DM * SF * T) * RHO
shell_kg = pi * DM * L * T * RHO

# Ring girder (KERNEL §4, ADR-0106): two annular rings OD … OD + 2b; gussets b − web·t_w wide, h high, count =
# 4·ceil(π·(OD + 2b) / (4·s_g)) when n_g = 0; outer web = cylinder of outside diameter OD + 2b (mean OD + 2b − t_w).
D_OUT = OD + 2 * B
ring_kg = pi / 4 * (D_OUT**2 - OD**2) * T_R * RHO
n_gusset = N_G if N_G > 0 else 4 * ceil(pi * D_OUT / (4 * S_G))
gusset_kg = (B - WEB * T_W) * H * T_G * RHO
web_kg = pi * (D_OUT - T_W) * H * T_W * RHO
girder = 2 * ring_kg + n_gusset * gusset_kg + WEB * web_kg

steel = 2 * head_kg + shell_kg + girder
fab = steel * (1 + ALLOW)

# ── Test water: full (the girder is outside the shell and displaces nothing) ────────────────────────────────
full_m3 = 2 * (pi * ID**3 / 24) + pi * a**2 * (L + 2 * SF)
water = full_m3 * WATER

# ── Centre of gravity (KERNEL §16.14, ADR-0111), mm above the bottom tangent line ─────────────────────────────
# The two heads are the same and mirror each other about the middle of the tangent lines, and the shell is centred
# there: heads + shell sit at (0 + TL_top) / 2 with TL_top = sf + L + sf. The ring girder stands from its elevation
# up h + 2·t_r: its mass at 5000 + (400 + 2 × 20)/2 = 5220. The full test water is symmetric too: TL_top / 2.
# The 10 % allowance is the same on every steel line, so it cancels; the water has none.
TL_TOP = (SF + L + SF) * 1000
mid = TL_TOP / 2
girder_z = 5000 + (H + 2 * T_R) * 1000 / 2
cg_steel = ((2 * head_kg + shell_kg) * mid + girder * girder_z) / steel
cg_hydro = (fab * cg_steel + water * mid) / (fab + water)

if __name__ == '__main__':
    print(f'heads  2 × {head_kg:.4f} = {2 * head_kg:.4f} kg  (dish solid {dish_v:.8f} m³)')
    print(f'shell  {shell_kg:.4f} kg')
    print(f'girder rings  2 × {ring_kg:.4f} = {2 * ring_kg:.4f} kg  (Ø{OD * 1000:.0f} … Ø{D_OUT * 1000:.0f} × {T_R * 1000:.0f})')
    print(f'girder gussets {n_gusset} × {gusset_kg:.6f} = {n_gusset * gusset_kg:.4f} kg  '
          f'(ceil(π × {D_OUT * 1000:.0f} / {4 * S_G * 1000:.0f}) = {ceil(pi * D_OUT / (4 * S_G))})')
    print(f'girder web    {web_kg:.4f} kg')
    print(f'girder total  {girder:.4f} kg')
    print(f'steel  {steel:.4f} kg × 1.10 = fabrication = empty = operating {fab:.2f} kg')
    print(f'water  {full_m3:.6f} m³ × 1000 = {water:.3f} kg')
    print(json.dumps({
        'fabricationKg': round(fab, 2),
        'emptyKg': round(fab, 2),
        'operatingKg': round(fab, 2),
        'shopHydroKg': round(fab + water, 2),
        'siteHydroKg': round(fab + water, 2),
    }, indent=2))
    print(f'CG steel ({2 * head_kg + shell_kg:.4f} × {mid:.1f} + {girder:.4f} × {girder_z:.1f}) / {steel:.4f} = {cg_steel:.2f} mm')
    print(f'CG hydro ({fab:.2f} × {cg_steel:.2f} + {water:.3f} × {mid:.1f}) / {fab + water:.2f} = {cg_hydro:.2f} mm')
