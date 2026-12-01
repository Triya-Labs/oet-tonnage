"""Independent hand calculation for reference-cases/drum-horizontal-cs (see README.md).

Plain arithmetic from the formulas in README.md; it does not import the kernel. Run: python3 hand_calc.py
"""
from math import asin, log, pi, sqrt

RHO = 7850.0  # carbon steel, kg/m3 (PRD §14 default; reference-cases/materials.json)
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

# 3. Nozzles: neck L = projection (NPS <= 12: 200, else 250) + t of the element; pad 2 x neck OD x t where
#    fitted; cut-out = - disc(neck OD, t) per nozzle. Pipe rows (OD, wall) from pipe.b36 1.0.0.
PIPE = {'2|80': (60.325, 5.5372), '4|40': (114.3, 6.0198), '6|40': (168.275, 7.112), '24|STD': (609.6, 9.525)}
NOZZLES = [  # mark, key, nps, qty, pad
    ('N1', '6|40', 6, 1, True),
    ('N2', '4|40', 4, 1, False),
    ('N3', '2|80', 2, 1, False),
    ('N4', '2|80', 2, 1, False),
    ('N5', '4|40', 4, 1, False),
    ('N6', '2|80', 2, 2, False),
    ('M1', '24|STD', 24, 1, True),
]
noz_total = 0.0
for mark, key, nps, qty, pad in NOZZLES:
    od, w = PIPE[key]
    L = (200 if nps <= 12 else 250) + 12
    neck = pipe_kg(od, w, L, qty)
    pad_kg = annulus_kg(2 * od, od, 12, qty) if pad else 0.0
    cut = -disc_kg(od, 12, qty)
    lines[f'nozzle {mark}'] = neck + pad_kg + cut
    noz_total += neck + pad_kg + cut
    lines[f'  {mark} neck L={L}'] = neck
    if pad:
        lines[f'  {mark} pad'] = pad_kg
    lines[f'  {mark} cut-out'] = cut
lines['nozzles'] = noz_total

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

steel = lines['shell'] + lines['heads x2'] + lines['nozzles'] + lines['saddles x2']
lines['steel (pressure + nozzle + support)'] = steel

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
