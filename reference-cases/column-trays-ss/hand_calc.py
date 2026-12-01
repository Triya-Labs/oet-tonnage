"""Independent hand calculation for reference-cases/column-trays-ss (see README.md).

Plain arithmetic from the formulas in README.md; it does not import the kernel. Densities, preset rates and the
built-in clip part defaults are read from the vendored datasets/ JSON, never typed in. Run: python3 hand_calc.py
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


RHO_SS = family_density('sa-240-304-304l')  # shell, heads, rings, clips (stainless 304 family)
RHO_CS = family_density('sa-516-70')  # skirt (carbon steel family)
TRAY_KG_M2 = row('preset.trays', 'GENERIC')['kgPerM2']
PACKING_KG_M3 = row('preset.packing', 'PALL RING 50 METAL')['kgPerM3']
GRATING_KG_M2 = row('preset.platform', 'BAR GRATING 30X3 MM 30X100')['kgPerM2']
HANDRAIL_KG_M = row('preset.handrail', 'PIPE RAILING 1-1/2 SCH 40')['kgPerM']
CLIP = {i['name']: i['default'] for i in json.loads((DATASETS / 'parts' / 'clip.json').read_text())['inputs']}

ID = 1.800  # m
T = 0.010  # shell and head thickness, m
OD = ID + 2 * T  # 1.820
DM = ID + T  # 1.810
L_SHELL = 23.900  # 24 000 TL-TL - 2 x 50 straight flange
SF = 0.050
SKIRT_OD, SKIRT_T, SKIRT_L = 1.820, 0.010, 3.000
U = 0.050  # insulation thickness, m
RHO_INS, CLAD, EXTRA = 120, 5, 0.10
AREA = pi / 4 * ID**2  # column cross-section, m2

a, b = ID / 2, ID / 4
ecc = sqrt(1 - b**2 / a**2)
A0 = pi * a**2 + pi * b**2 / (2 * ecc) * log((1 + ecc) / (1 - ecc))
c = sqrt(a**2 - b**2)
M = pi * (b + a**2 / c * asin(c / a))


def dish_area(s):
    return A0 + 2 * M * s + 2 * pi * s**2


L = {}  # line -> (kg, category)
L['shell'] = (pi * DM * L_SHELL * T * RHO_SS, 'pressure')
head = ((A0 * T + M * T**2 + 2 * pi * T**3 / 3) + pi * DM * SF * T) * RHO_SS
L['heads x2'] = (2 * head, 'pressure')
L['skirt'] = (pi * (SKIRT_OD - SKIRT_T) * SKIRT_L * SKIRT_T * RHO_CS, 'support')

# Trays: n = floor((18550 - 1000) / 450) + 1 = 40; deck AREA x rate; ring annulus(ID, ID - 2 x 0.060, 0.010)
N_TRAYS = int((18550 - 1000) // 450) + 1
L['tray decks'] = (N_TRAYS * AREA * TRAY_KG_M2, 'tray')
L['tray rings'] = (N_TRAYS * pi / 4 * (ID**2 - (ID - 2 * 0.060) ** 2) * 0.010 * RHO_SS, 'welded-internal')

# Packing: bed 3.0 m, hold-down 15 kg/m2, distributor 120 kg (case inputs); support grid 30 kg/m2
L['packing'] = (AREA * 3.0 * PACKING_KG_M3 + AREA * 15 + 120, 'packing')
L['support grid'] = (AREA * 30, 'welded-internal')

# Platforms: D_in = OD + 2 u + 2 clearance; D_out = D_in + 2 width
def platform(span, width, clearance):
    d_in = OD + 2 * U + 2 * clearance
    d_out = d_in + 2 * width
    f = span / 360
    return f * pi / 4 * (d_out**2 - d_in**2) * GRATING_KG_M2 + f * pi * d_out * HANDRAIL_KG_M


L['platform 1'] = (platform(180, 1.000, 0.050) + 9.0 * 15 + 9.0 * 10, 'platform')
L['platform 2'] = (platform(360, 1.200, 0.100), 'platform')
L['clips'] = (6 * CLIP['w'] * CLIP['h'] * CLIP['t'] * 1e-9 * RHO_SS, 'welded-external')

# Insulation: shell pi (OD + 2u) L + 2 heads (dish offset t + u, straight flange) x 1.1; skirt not insulated
ins_area = (pi * (OD + 2 * U) * L_SHELL + 2 * (dish_area(T + U) + pi * (OD + 2 * U) * SF)) * (1 + EXTRA)
L['insulation'] = (ins_area * (U * RHO_INS + CLAD), 'insulation')

# Liquid: level 1.000 m above the bottom tangent line (dish/straight-flange joint): dish pi D^3/24 + AREA x 1.0
V_DISH = pi * ID**3 / 24
liquid = (V_DISH + AREA * 1.000) * 750
V_FULL = 2 * V_DISH + AREA * (L_SHELL + 2 * SF)
water = V_FULL * 1000

BUCKETS = {  # PRD §6 default rule matrix rows used here
    'pressure': 'FEOSs', 'support': 'FEOSs', 'tray': 'FEOSs', 'welded-internal': 'FEOSs',
    'welded-external': 'FEOSs', 'packing': 'O', 'platform': 'Os', 'insulation': 'Os',
}
ALLOW = 0.10  # preliminary, every category except liquid and test water

totals = {}
for bucket, flag in [('fabricationKg', 'F'), ('emptyKg', 'E'), ('operatingKg', 'O'), ('shopHydroKg', 'S'), ('siteHydroKg', 's')]:
    steel = sum(kg for kg, cat in L.values() if flag in BUCKETS[cat])
    extra = (liquid if flag == 'O' else 0) + (water if flag in 'Ss' else 0)
    totals[bucket] = steel * (1 + ALLOW) + extra

if __name__ == '__main__':
    print(f'rho SS {RHO_SS}, CS {RHO_CS}; trays {TRAY_KG_M2} kg/m2 x {N_TRAYS}; packing {PACKING_KG_M3} kg/m3; '
          f'grating {GRATING_KG_M2} kg/m2; handrail {HANDRAIL_KG_M} kg/m; clip {CLIP}')
    for k, (kg, cat) in L.items():
        print(f'{k:14s} {cat:16s} {kg:12.3f}')
    print(f'insulation area {ins_area:.4f} m2')
    print(f'liquid {liquid:.3f} kg; inside volume {V_FULL:.5f} m3; test water {water:.3f} kg')
    for k, v in totals.items():
        print(f'{k:14s} {v:12.2f}')
