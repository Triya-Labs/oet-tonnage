"""Independent hand calculation for reference-cases/jacketed-reactor (see README.md).

Plain arithmetic from docs/KERNEL.md §1 (cylinder, annulus, pipe, plate), §2 (2:1 ellipsoidal heads: inside volume,
exact offset-surface solid), §16.6 (nozzle neck, flange, pad, cut-out), §16.12 (conventional jacket with a jacket head
and a top closure ring, jacket fluid and test water), §8 (operating liquid, test water) and §9 (allowance); it does not
import the kernel. Every dataset value (steel densities, pipe OD and wall, flange mass) is read from the vendored
datasets/, never typed in. Run: python3 -B hand_calc.py
"""
import json
from math import asin, log, pi, sqrt
from pathlib import Path

DATASETS = Path(__file__).resolve().parents[2] / 'datasets'


def rows(name):
    d = json.loads((DATASETS / f'{name}.json').read_text())
    return [dict(zip(d['columns'], r)) for r in d['rows']]


def row(name, key, col):
    return next(r for r in rows(name) if r[col] == key)


def density(spec_id):
    spec = row('materials', spec_id, 'id')
    return spec['density'] or row('materials', spec['familyId'], 'id')['density']


def pipe(nps, schedule):
    r = next(r for r in rows('pipe.b36') if r['nps'] == str(nps) and r['schedule'] == schedule)
    return r['odMm'], r['wallMm']


def flange_kg(nps, cls, ftype):
    r = next(r for r in rows('flange.texasflange') if r['nps'] == str(nps) and r['cls'] == cls and r['type'] == ftype)
    return r['massKg']


RHO_PLATE = density('sa-516-70')  # plate form default: shell, heads, jacket, pad, cut-out
RHO_PIPE = density('sa-106-b')  # pipe form default: nozzle neck
ALLOW = 0.10  # maturity preliminary: 10 % on every steel and loose category (KERNEL §9); liquids 0 %
WATER = 1000.0  # testWaterDensity

# ── Inputs (case.json), metres ─────────────────────────────────────────────────────────────────────────
D, T, SF, L_SHELL = 2.400, 0.014, 0.050, 3.500  # 2:1 heads and shell, ID × t; TL–TL = 3.5 + 2 × 0.05 = 3.6
OD = D + 2 * T  # 2.428
GAP, TJ, TC, TOP = 0.075, 0.010, 0.012, 2.800  # jacket: gap, wall, closure ring, top of band (from bottom TL)
FLUID = 980.0  # jacket fluid, kg/m³
LEVEL, RHO_LIQ = 2.500, 1050.0  # operating liquid from the bottom tangent line
NPS, SCH, CLS = 8, '40', 150  # agitator nozzle A1 on the top head, WN, pad by the pad rule, no blind
PROJECTION = 0.200  # projection table: NPS ≤ 12 → 200 mm
LOOSE = 1200.0 + 900.0  # agitator + drive, loose (operating bucket only)


def ellip(Di):
    """2:1 ellipsoidal dish of inside diameter Di: inside volume and the offset-area integrals (KERNEL §2.1)."""
    a, b = Di / 2, Di / 4
    e = sqrt(1 - b**2 / a**2)
    A0 = pi * a**2 + pi * b**2 / (2 * e) * log((1 + e) / (1 - e))  # inside area
    c = sqrt(a**2 - b**2)
    M = pi * (b + a**2 / c * asin(c / a))  # ∫ mean curvature dA
    volume = pi * Di**3 / 24
    return volume, lambda t: A0 * t + M * t**2 + 2 * pi * t**3 / 3  # material volume of the dish, t thick


# ── Vessel ─────────────────────────────────────────────────────────────────────────────────────────────
v_dish_in, v_dish_solid = ellip(D)
shell = pi * (D + T) * L_SHELL * T * RHO_PLATE
head = (v_dish_solid(T) + pi * (D + T) * SF * T) * RHO_PLATE  # dish + straight flange (cylinder Dm × sf × t)

# Nozzle A1 on the top head (t = 14): neck L = projection + t; WN flange (catalogue); pad annulus(2·OD, OD, t);
# cut-out −disc(OD, t)
od_mm, w_mm = pipe(NPS, SCH)
od, w = od_mm / 1000, w_mm / 1000
neck = pi / 4 * (od**2 - (od - 2 * w) ** 2) * (PROJECTION + T) * RHO_PIPE
flange = flange_kg(NPS, CLS, 'WN')
pad = pi / 4 * ((2 * od) ** 2 - od**2) * T * RHO_PLATE
cut = -pi / 4 * od**2 * T * RHO_PLATE
nozzle = neck + flange + pad + cut

# ── Jacket (conventional, round the bottom head) ───────────────────────────────────────────────────────
DJ = OD + 2 * GAP  # jacket ID 2.578
j_dish_in, j_dish_solid = ellip(DJ)
# Jacket head tangent: apex gap = GAP → z_j = −(vessel outside depth D/4 + T + GAP) + DJ/4
z_j = -(D / 4 + T + GAP) + DJ / 4  # −0.0445 m
L_J = TOP - z_j  # jacket shell 2.8445 m
j_shell = pi * (DJ + TJ) * L_J * TJ * RHO_PLATE
j_head = j_dish_solid(TJ) * RHO_PLATE  # no straight flange
j_ring = pi / 4 * (DJ**2 - OD**2) * TC * RHO_PLATE  # top closure ring inside the jacket at the band top
jacket = j_shell + j_head + j_ring
# Jacket side: jacket inside − vessel outside (bottom dish inside + its material, the band 0 … TOP at OD) − ring
v_jacket = (
    j_dish_in
    + pi / 4 * DJ**2 * L_J
    - (v_dish_in + v_dish_solid(T) + pi / 4 * OD**2 * TOP)
    - pi / 4 * (DJ**2 - OD**2) * TC
)

# ── Liquids ────────────────────────────────────────────────────────────────────────────────────────────
v_liquid = v_dish_in + pi / 4 * D**2 * LEVEL  # bottom dish full + cylinder to the level (sf is cylinder)
v_full = 2 * v_dish_in + pi / 4 * D**2 * (L_SHELL + 2 * SF)

steel = shell + 2 * head + nozzle + jacket
empty = steel * (1 + ALLOW)
expected = {
    'fabricationKg': empty,
    'emptyKg': empty,
    'operatingKg': empty + LOOSE * (1 + ALLOW) + v_liquid * RHO_LIQ + v_jacket * FLUID,
    'shopHydroKg': empty + (v_full + v_jacket) * WATER,
    'siteHydroKg': empty + (v_full + v_jacket) * WATER,
}

if __name__ == '__main__':
    print(f'shell        {shell:12.4f} kg')
    print(f'head (each)  {head:12.4f} kg')
    print(f'nozzle A1    {nozzle:12.4f} kg  (neck {od_mm} × {w_mm}: {neck:.4f}, WN {flange}, pad {pad:.4f}, cut-out {cut:.4f})')
    print(f'jacket       {jacket:12.4f} kg  (Dj {DJ * 1000:.0f}, z_j {z_j * 1000:.1f} mm, L {L_J * 1000:.1f} mm;')
    print(f'             shell {j_shell:.4f}, head {j_head:.4f}, ring {j_ring:.4f})')
    print(f'steel        {steel:12.4f} kg; allowance 10 % {steel * ALLOW:.4f} kg')
    print(f'jacket side  {v_jacket:.6f} m³ → fluid {v_jacket * FLUID:.4f} kg, test water {v_jacket * WATER:.4f} kg')
    print(f'liquid       {v_liquid:.6f} m³ × {RHO_LIQ:.0f} = {v_liquid * RHO_LIQ:.4f} kg')
    print(f'test water   {v_full:.6f} m³ × {WATER:.0f} = {v_full * WATER:.4f} kg')
    print(f'loose        {LOOSE:.1f} kg + 10 % = {LOOSE * (1 + ALLOW):.1f} kg')
    for k, v in expected.items():
        print(f'{k:14s} {v:12.2f}')
