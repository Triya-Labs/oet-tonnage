"""Independent hand calculation for reference-cases/sphere-storage (see README.md).

Plain arithmetic from docs/KERNEL.md §1 (sphere-zone), §2.2 (sphere liquid volume), §4.1 (sphere columns and
bracing), §8 (liquids, test water) and §9 (allowance); it does not import the kernel. Every dataset value (steel
densities, section kg/m) is read from the vendored datasets/, never typed in. Run: python3 -B hand_calc.py
"""
import json
from math import ceil, hypot, pi, sin
from pathlib import Path

DATASETS = Path(__file__).resolve().parents[2] / 'datasets'
CASE = json.loads((Path(__file__).resolve().parent / 'case.json').read_text())


def rows(name):
    d = json.loads((DATASETS / f'{name}.json').read_text())
    return [dict(zip(d['columns'], r)) for r in d['rows']]


def row(name, key, col='key'):
    return next(r for r in rows(name) if r[col] == key)


def density(spec_id):
    spec = row('materials', spec_id, 'id')
    return spec['density'] or row('materials', spec['familyId'], 'id')['density']


def kg_per_m(designation):
    return row('section.is', designation, 'designation')['kgPerM']


FORMS = CASE['settings']['formDefaults']
RHO_PLATE = density(FORMS['plate'])  # sphere shell (plate form default)
ALLOW = 0.10  # maturity preliminary: 10 % on every steel category (KERNEL §9 default matrix); liquids 0 %
WATER = CASE['settings']['testWaterDensity']
MM3, MM2 = 1e-9, 1e-6

# ── Inputs (case.json), mm ─────────────────────────────────────────────────────────────────────────────
EQ = CASE['equipment'][0]
SHELL = EQ['body']['elements'][0]
SUP = EQ['body']['sphere']
ID, T = SHELL['diameter'], SHELL['thickness']  # ID basis
HE = SUP['equatorHeight']
N, COL_SEC = SUP['columns']['count'], SUP['columns']['sectionId']
BRACE_SEC = SUP['bracing']['sectionId']
LIQ_PCT, LIQ_RHO = EQ['liquids'][0]['levelPct'], EQ['liquids'][0]['density']

L = {}  # line -> modelled kg

# ── 1. Sphere shell (KERNEL §1 sphere-zone over −R … R) ───────────────────────────────────────────────
R_MEAN = (ID + T) / 2
AREA = 4 * pi * R_MEAN**2  # mm²
L['sphere shell'] = AREA * T * MM3 * RHO_PLATE

# ── 2. Columns and bracing (KERNEL §4.1) ──────────────────────────────────────────────────────────────
OD = ID + 2 * T
RO = OD / 2  # column centrelines on the outside radius
COL_L = HE  # base plates to the equator
L['columns'] = N * kg_per_m(COL_SEC) * COL_L / 1000
CHORD = 2 * RO * sin(pi / N)  # between neighbouring column centrelines
BRACE_H = HE - CHORD / 2  # the sphere's lowest point in the bay plane
DIAG = hypot(CHORD, BRACE_H)
BAYS = N
L['bracing'] = 2 * BAYS * kg_per_m(BRACE_SEC) * DIAG / 1000

# Template default check (ADR-0083): smallest even n ≥ 4 with π·OD/n ≤ 5000; equator OD/2 + 2500.
N_DEFAULT = max(4, 2 * ceil(pi * OD / (2 * 5000)))
HE_DEFAULT = OD / 2 + 2500

# ── 3. Liquid and test water (KERNEL §2.2, §8) ───────────────────────────────────────────────────────
# Levels are body-layout elevations: the inside runs from t to t + ID; levelPct p → t + p·ID.
R_IN = ID / 2


def cap_m3(y):
    y = min(max(y, 0.0), ID)
    return pi * y * y * (3 * R_IN - y) / 3 * MM3


LEVEL = T + LIQ_PCT * ID
LIQ_M3 = cap_m3(LEVEL - T)
liquid = LIQ_M3 * LIQ_RHO
FULL_M3 = pi * ID**3 / 6 * MM3
water = FULL_M3 * WATER  # site test full; shop test none (field-erected)

# ── 4. Buckets (PRD §6 rule matrix; pressure and support in all five) ─────────────────────────────────
STEEL = sum(L.values())
steel_total = STEEL * (1 + ALLOW)
fabrication = steel_total
empty = steel_total
operating = steel_total + liquid
shop_hydro = steel_total  # no shop water
site_hydro = steel_total + water

# ── Centre of gravity (KERNEL §16.14, ADR-0111), mm above the sphere's outside bottom (the layout datum) ───────────
CENTRE = RO  # equator
BASE = CENTRE - HE  # column base plates
Z = {
    'sphere shell': CENTRE,
    'columns': BASE + COL_L / 2,  # base to equator
    'bracing': BASE + BRACE_H / 2,  # base up to h
}
cg_steel = sum(L[k] * Z[k] for k in L) / STEEL  # the 10 % allowance is on every line
# A liquid cap of depth h in a sphere of inside radius r: moment ∫₀ʰ z·π(2rz − z²) dz = π(2rh³/3 − h⁴/4) over
# V = πh²(3r − h)/3 → z̄ = h·(8r − 3h) / (4·(3r − h)) above the inside bottom, which is t above the datum.
h = LIQ_PCT * ID
liquid_z = T + h * (8 * R_IN - 3 * h) / (4 * (3 * R_IN - h))
cg_operating = (steel_total * cg_steel + liquid * liquid_z) / operating
cg_site = (steel_total * cg_steel + water * CENTRE) / site_hydro  # full water at the centre

if __name__ == '__main__':
    print(f'rho plate {RHO_PLATE}; R mean {R_MEAN:.1f}, area {AREA * MM2:.4f} m2')
    print(f'OD {OD:.0f}, R_o {RO:.0f}; chord 2 x {RO:.0f} x sin(180/{N}) = {CHORD:.4f}')
    print(f'bracing h = {HE:.0f} - {CHORD / 2:.4f} = {BRACE_H:.4f}; diagonal {DIAG:.4f}')
    print(f'{COL_SEC} {kg_per_m(COL_SEC)} kg/m, {BRACE_SEC} {kg_per_m(BRACE_SEC)} kg/m')
    print(f'template defaults: {N_DEFAULT} columns, equator {HE_DEFAULT:.0f}')
    for k, v in L.items():
        print(f'{k:14s} {v:12.3f}')
    print(f'steel {STEEL:.3f} x 1.10 = {steel_total:.3f}')
    print(f'liquid level {LEVEL:.0f} (y {LEVEL - T:.0f}): {LIQ_M3:.4f} m3 x {LIQ_RHO:g} = {liquid:.3f} kg')
    print(f'test water {FULL_M3:.4f} m3 = {water:.3f} kg')
    for k, v in [
        ('fabricationKg', fabrication),
        ('emptyKg', empty),
        ('operatingKg', operating),
        ('shopHydroKg', shop_hydro),
        ('siteHydroKg', site_hydro),
    ]:
        print(f'{k:14s} {v:14.2f}')
    for k in L:
        print(f'CG {k:14s} {L[k]:12.3f} kg at {Z[k]:10.2f} mm')
    print(f'CG steel {cg_steel:.2f} mm; liquid h {h:.0f}: {T:.0f} + {h:.0f} x ({8 * R_IN:.0f} - {3 * h:.0f}) / (4 x ({3 * R_IN:.0f} - {h:.0f})) = {liquid_z:.2f} mm')
    print(f'CG operating ({steel_total:.2f} x {cg_steel:.2f} + {liquid:.2f} x {liquid_z:.2f}) / {operating:.2f} = {cg_operating:.2f} mm')
    print(f'CG site hydro ({steel_total:.2f} x {cg_steel:.2f} + {water:.2f} x {CENTRE:.0f}) / {site_hydro:.2f} = {cg_site:.2f} mm')
