"""Independent hand calculation for reference-cases/drum-horizontal-cs (see README.md).

Plain arithmetic from the formulas in README.md; it does not import the kernel. Catalogue rows (pipe, flange,
bolting) are read from the vendored datasets/ JSON, never typed in. Run: python3 hand_calc.py
"""
import json
from math import asin, log, pi, sqrt
from pathlib import Path

DATASETS = Path(__file__).resolve().parents[2] / 'datasets'


def dataset_rows(name, key_cols):
    """Rows of datasets/<name>.json as dicts, keyed by '|'.join of the key columns (as stored)."""
    d = json.loads((DATASETS / f'{name}.json').read_text())
    rows = (dict(zip(d['columns'], r)) for r in d['rows'])
    return {'|'.join(str(r[c]) for c in key_cols): r for r in rows}


PIPE_ROWS = dataset_rows('pipe.b36', ['nps', 'schedule'])
FLANGE_ROWS = dataset_rows('flange.texasflange', ['nps', 'cls', 'type'])
BOLTING_ROWS = dataset_rows('bolting.b165', ['nps', 'cls'])

RHO = 7850.0  # carbon steel, kg/m3 (PRD §14 default; family "cs" of the vendored materials dataset)
T = 0.012  # shell and head thickness, m
ID = 2.000  # inside diameter, m
OD = ID + 2 * T  # 2.024 m
DM = ID + T  # mean diameter, 2.012 m
L_SHELL = 5.900  # TL-TL 6000 - 2 x 50 straight flange
SF = 0.050  # head straight flange, m

# 2:1 ellipsoidal dish, inside semi-axes a = D/2, b = D/4
a, b = ID / 2, ID / 4
ecc = sqrt(1 - b**2 / a**2)
A0 = pi * a**2 + pi * b**2 / (2 * ecc) * log((1 + ecc) / (1 - ecc))  # inside area, m2
c = sqrt(a**2 - b**2)
M = pi * (b + a**2 / c * asin(c / a))  # integral of mean curvature over the dish, m


def dish_area(s):
    """Area of the dish surface offset outwards by s (m): A0 + 2 M s + 2 pi s^2."""
    return A0 + 2 * M * s + 2 * pi * s**2


def pipe_kg(od_mm, wall_mm, length_mm, qty=1):
    od, w, L = od_mm / 1000, wall_mm / 1000, length_mm / 1000
    return pi / 4 * (od**2 - (od - 2 * w) ** 2) * L * RHO * qty


def annulus_kg(od_mm, id_mm, t_mm, qty=1):
    return pi / 4 * ((od_mm / 1000) ** 2 - (id_mm / 1000) ** 2) * t_mm / 1000 * RHO * qty


def disc_kg(d_mm, t_mm, qty=1):
    return pi / 4 * (d_mm / 1000) ** 2 * t_mm / 1000 * RHO * qty


def plate_kg(w_mm, h_mm, t_mm, qty=1):
    return w_mm * h_mm * t_mm * 1e-9 * RHO * qty


lines = {}
# 1. Shell: pi * Dm * L * t
lines['shell'] = pi * DM * L_SHELL * T * RHO
# 2. Heads: dish solid = integral of dish_area over 0..t = A0 t + M t^2 + 2 pi t^3 / 3; straight flange pi Dm sf t
dish_v = A0 * T + M * T**2 + 2 * pi * T**3 / 3
sf_v = pi * DM * SF * T
lines['head'] = (dish_v + sf_v) * RHO
lines['heads x2'] = 2 * lines['head']

# 3. Nozzles: neck L = projection (NPS <= 12: 200, else 250) + t of the element; WN flange (catalogue massKg);
#    blind (BL row) where fitted; pad 2 x neck OD x t where fitted; cut-out = - disc(neck OD, t) per nozzle.
#    Pipe rows (OD, wall) from pipe.b36, flanges from flange.texasflange, all class 150.
NOZZLES = [  # mark, nps, schedule, qty, pad, blind
    ('N1', 6, '40', 1, True, False),
    ('N2', 4, '40', 1, False, False),
    ('N3', 2, '80', 1, False, False),
    ('N4', 2, '80', 1, False, False),
    ('N5', 4, '40', 1, False, False),
    ('N6', 2, '80', 2, False, False),
    ('M1', 24, 'STD', 1, True, True),
]
noz_total = 0.0
bolting = 0.0
for mark, nps, sch, qty, pad, blind in NOZZLES:
    p = PIPE_ROWS[f'{nps}|{sch}']
    od, w = p['odMm'], p['wallMm']
    L = (200 if nps <= 12 else 250) + 12
    neck = pipe_kg(od, w, L, qty)
    flange = FLANGE_ROWS[f'{nps}|150|WN']['massKg'] * qty
    blind_kg = FLANGE_ROWS[f'{nps}|150|BL']['massKg'] * qty if blind else 0.0
    pad_kg = annulus_kg(2 * od, od, 12, qty) if pad else 0.0
    cut = -disc_kg(od, 12, qty)
    total = neck + flange + blind_kg + pad_kg + cut
    lines[f'nozzle {mark}'] = total
    noz_total += total
    lines[f'  {mark} neck {od} x {w} L={L}'] = neck
    lines[f'  {mark} WN flange'] = flange
    if blind:
        lines[f'  {mark} blind'] = blind_kg
    if pad:
        lines[f'  {mark} pad'] = pad_kg
    lines[f'  {mark} cut-out'] = cut
    if blind:
        # Bolting for the blind joint (KERNEL §16.6, ADR-0023): count studs, 2 x count heavy hex nuts, solid
        # volumes of the bolting material (7850): stud pi/4 d^2 L; nut (sqrt(3)/2 AF^2 - pi/4 d^2) H; mm3 x 1e-9.
        b = BOLTING_ROWS[f'{nps}|150']
        n, d, Ls, af, h = b['count'], b['boltDiaMm'], b['studLenMm'], b['nutAfMm'], b['nutHMm']
        studs = n * qty * pi / 4 * d**2 * Ls * 1e-9 * RHO
        nuts = 2 * n * qty * (sqrt(3) / 2 * af**2 - pi / 4 * d**2) * h * 1e-9 * RHO
        lines[f'  {mark} studs {n} x d{d} x {Ls}'] = studs
        lines[f'  {mark} nuts {2 * n} x AF{af} x H{h}'] = nuts
        bolting += studs + nuts
lines['nozzles'] = noz_total
lines['bolting'] = bolting

# 4. Saddles (case part, D = shell OD = 2024, t = 12), x 2
D = 2024
saddle = (
    plate_kg(1.35 * D, 300, 12)  # wear plate
    + plate_kg(0.8 * D, 0.25 * D, 12)  # web
    + plate_kg(0.8 * D + 100, 200, 16)  # base
    + plate_kg(0.25 * D, 150, 10, 4)  # ribs
)
lines['saddle'] = saddle
lines['saddles x2'] = 2 * saddle

steel = lines['shell'] + lines['heads x2'] + lines['nozzles'] + lines['bolting'] + lines['saddles x2']
lines['steel (pressure + nozzle + bolting + support)'] = steel

# 5. Insulation 50 mm, rho 120, cladding 5 kg/m2, +10 % area. Shell: pi (OD + 2u) L; head: dish offset by
#    t + u from the inside surface + pi (OD + 2u) sf.
u = 0.050
a_shell = pi * (OD + 2 * u) * L_SHELL
a_head = dish_area(T + u) + pi * (OD + 2 * u) * SF
a_ins = (a_shell + 2 * a_head) * 1.10
ins = a_ins * (u * 120 + 5)
lines['insulation area m2'] = a_ins
lines['insulation'] = ins

# 6. Liquids: 50 % of the inside diameter = half the inside volume (symmetry); test water full
v_full = pi * a**2 * L_SHELL + 2 * (pi * a**2 * SF) + 2 * (pi * ID**3 / 24)
lines['inside volume m3'] = v_full
liquid = v_full / 2 * 800
water = v_full * 1000
lines['operating liquid'] = liquid
lines['test water'] = water

# 7. Buckets (default rule matrix) and allowance (detailed: 4 % on steel and insulation, 0 on liquids)
k = 1.04
w = {
    'fabricationKg': steel * k,
    'emptyKg': steel * k,
    'operatingKg': (steel + ins) * k + liquid,
    'shopHydroKg': steel * k + water,
    'siteHydroKg': (steel + ins) * k + water,
}

if __name__ == '__main__':
    print(f'A0 = {A0:.6f} m2, M = {M:.6f} m, dish solid = {dish_v:.8f} m3, straight flange solid = {sf_v:.8f} m3')
    for name, v in lines.items():
        print(f'{name:40s} {v:14.4f}')
    for name, v in w.items():
        print(f'{name:40s} {v:14.2f}')
