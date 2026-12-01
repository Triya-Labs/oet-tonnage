"""Independent hand calculation for reference-cases/exchanger-aes (see README.md).

Plain arithmetic from docs/KERNEL.md §1, §2 and §6; it does not import the kernel. The carbon-steel density,
the BWG 14 wall of a 1 in tube (tube.tema) and the built-in floating-head cover and backing-ring part defaults
are read from the vendored datasets/, never typed in. The tube layout (used only to share the datasheet holes
between the baffle windows) comes from ../exchanger-beu/tube_layout.py, written from KERNEL §6.2.
Run: python3 -B hand_calc.py
"""
import json
import sys
from math import acos, asin, floor, log, pi, sqrt
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'exchanger-beu'))
from tube_layout import layout  # noqa: E402

DATASETS = HERE.parents[1] / 'datasets'


def rows(name):
    d = json.loads((DATASETS / f'{name}.json').read_text())
    return [dict(zip(d['columns'], r)) for r in d['rows']]


def row(name, key, col='key'):
    return next(r for r in rows(name) if r[col] == key)


def family_density(spec_id):
    spec = row('materials', spec_id, 'id')
    return spec['density'] or row('materials', spec['familyId'], 'id')['density']


def part_defaults(file):
    return {i['name']: i['default'] for i in json.loads((DATASETS / 'parts' / file).read_text())['inputs']}


# Plate SA-516-70, tube SA-179, forging SA-105: all the carbon-steel family.
RHO = family_density('sa-516-70')
assert RHO == family_density('sa-179') == family_density('sa-105')
ALLOW = 0.10  # maturity preliminary: 10 % on pressure and welded-internal (KERNEL §9 default matrix)
WATER = 1000

# ── Inputs (case.json), mm ─────────────────────────────────────────────────────────────────────────────
ID, T = 1000.0, 12.0  # channel, shell, shell cover and its head
T_COVER = 30.0  # flat channel cover
SF = 50.0
L_CHANNEL, L_SHELL, L_COVER = 500.0, 5800.0, 500.0
OD_T = 25.4
W_T = next(r for r in rows('tube.tema') if r['odIn'] == '1' and r['bwg'] == 14)['wallMm']  # 1 in, 14 BWG
L_T = 6000.0
N = 640  # datasheet tube count (wins over the estimate)
PITCH, PASSES = 31.75, 2
TS = [(1150.0, 70.0), (975.0, 70.0)]  # stationary, floating: OD, t
TS_HOLE = OD_T + 0.4
SPACING, T_BAF, CUT = 600.0, 10.0, 0.25
BAF_HOLE = OD_T + 0.8
BAF_D = ID - 5.0
N_ROD, D_ROD, L_ROD = 6, 12.0, 5700.0
N_PP, H_PP, L_PP, T_PP = 1, 1000.0, 500.0, 12.0
IMP_W, IMP_L, IMP_T = 250.0, 250.0, 10.0
OTL = ID - 50.0  # case datasheet OTL 950 mm: project override row SPLIT-RING, clearance 50 mm

MM3 = 1e-9


def kg(v_mm3):
    return v_mm3 * MM3 * RHO


def cylinder(d_in, length, t):
    return pi * (d_in + t) * length * t


def ellip_head(d_in, t, sf):
    a, b = d_in / 2, d_in / 4
    e = sqrt(1 - b**2 / a**2)
    a0 = pi * a**2 + pi * b**2 / (2 * e) * log((1 + e) / (1 - e))
    c = sqrt(a**2 - b**2)
    m = pi * (b + a**2 / c * asin(c / a))
    return a0 * t + m * t**2 + 2 * pi * t**3 / 3 + cylinder(d_in, sf, t)


def tube_vol(od, w, length):
    return pi * (od - w) * w * length


def annulus(od, id_, t):
    return pi / 4 * (od**2 - id_**2) * t


# ── 1. Elements ───────────────────────────────────────────────────────────────────────────────────────
L = {}
L['channel cover'] = kg(pi / 4 * ID**2 * T_COVER)  # flat head: plate pi/4 D^2 t
L['channel'] = kg(cylinder(ID, L_CHANNEL, T))
L['shell'] = kg(cylinder(ID, L_SHELL, T))
L['shell cover'] = kg(cylinder(ID, L_COVER, T))
L['shell cover head'] = kg(ellip_head(ID, T, SF))

# ── 2. Tubes and tubesheets ───────────────────────────────────────────────────────────────────────────
L['tubes'] = kg(N * tube_vol(OD_T, W_T, L_T))
for i, (od, t) in enumerate(TS):
    L[f'tubesheet {i}'] = kg(pi / 4 * od**2 * t - N * pi / 4 * TS_HOLE**2 * t)

# ── 3. Baffles: count from the spacing, holes shared by the layout (KERNEL §6.4) ────────────────────────
SPAN = L_T - sum(t for _, t in TS)
N_BAF = -(-SPAN // SPACING) - 1  # ceil(span / spacing) - 1
N_BAF = int(N_BAF)
lay = layout(OTL, OD_T, PITCH, 90, PASSES, False, impingement=(IMP_W, IMP_T))
EST = lay['tubes']  # the estimate; the datasheet count scales each region


def seg(r, d):
    return r * r * acos(d / r) - d * sqrt(r * r - d * d)


R_BAF = BAF_D / 2
D_CUT = ID * (0.5 - CUT)
OUTLINE = pi * R_BAF**2 - seg(R_BAF, D_CUT)
UP, DOWN = (N_BAF + 1) // 2, N_BAF // 2
region_up = sum(1 for _, y in lay['holes'] if y <= D_CUT + 1e-9)
region_down = sum(1 for _, y in lay['holes'] if y >= -D_CUT - 1e-9)
holes_up = floor(region_up * N / EST + 0.5)  # round half up, as Math.round
holes_down = floor(region_down * N / EST + 0.5)
BAF_HOLES = UP * holes_up + DOWN * holes_down
BAF_V = N_BAF * OUTLINE * T_BAF - BAF_HOLES * pi / 4 * BAF_HOLE**2 * T_BAF
L['baffles'] = kg(BAF_V)

# ── 4. Hardware ───────────────────────────────────────────────────────────────────────────────────────
ROD_V = N_ROD * pi / 4 * D_ROD**2 * L_ROD
# Spacers: KERNEL §6.3 deducts baffles only when `baffles.count` is entered; here the count comes from the spacing,
# so the spacers run the full rod length (the kernel's basis says so).
SPACER_V = N_ROD * tube_vol(OD_T, W_T, L_ROD)
L['tie rods + spacers'] = kg(ROD_V + SPACER_V)
PP_V = N_PP * L_PP * H_PP * T_PP
L['partition plate'] = kg(PP_V)
IMP_V = IMP_W * IMP_L * IMP_T
L['impingement plate'] = kg(IMP_V)

# Floating-head cover (builtin.floating-head-cover 1.0.0, D bound to shell ID, other inputs at their defaults):
# flange annulus(D - 2c, D - 2c - 2 w_f, t_f) + dish sphere-zone(R = k_R D + t_d/2, d_top 0, d_bot = flange ID, t_d).
fh = part_defaults('floating-head-cover.json')
fh['D'] = ID
fh_od = fh['D'] - 2 * fh['c']
fh_id = fh_od - 2 * fh['w_f']
R_DISH = fh['k_R'] * fh['D'] + fh['t_d'] / 2
H_DISH = R_DISH - sqrt(R_DISH**2 - (fh_id / 2) ** 2)
FH_V = annulus(fh_od, fh_id, fh['t_f']) + 2 * pi * R_DISH * H_DISH * fh['t_d']
L['floating head cover'] = kg(FH_V)
# Split backing ring (builtin.backing-ring 1.0.0): annulus(D - 2c, D - 2c - 2w, t).
br = part_defaults('backing-ring.json')
br['D'] = ID
BR_V = annulus(br['D'] - 2 * br['c'], br['D'] - 2 * br['c'] - 2 * br['w'], br['t'])
L['backing ring'] = kg(BR_V)

BUNDLE = ['tubes', 'tubesheet 0', 'tubesheet 1', 'baffles', 'tie rods + spacers', 'partition plate',
          'impingement plate', 'floating head cover', 'backing ring']
STEEL = sum(L.values())
BUNDLE_KG = sum(L[k] for k in BUNDLE)

# ── 5. Shell side and tube side (KERNEL §6.6) ─────────────────────────────────────────────────────────
AREA = pi / 4 * ID**2
HEAD_IN = pi * ID**3 / 24 + AREA * SF
SHELL_GROSS = AREA * (L_SHELL + L_COVER) + HEAD_IN  # shell + shell cover (rear S is shell side)
TUBE_OUT = N * pi / 4 * OD_T**2 * (L_T - sum(t for _, t in TS))  # straight, one leg through both tubesheets
FLOAT_TS = pi / 4 * TS[1][0] ** 2 * TS[1][1]  # floating tubesheet: whole disc
SHELL_NET = SHELL_GROSS - TUBE_OUT - FLOAT_TS - BAF_V - ROD_V - SPACER_V - IMP_V - FH_V - BR_V
ID_T = OD_T - 2 * W_T
TUBE_GROSS = AREA * L_CHANNEL + N * pi / 4 * ID_T**2 * L_T  # flat cover holds nothing
TUBE_NET = TUBE_GROSS - PP_V

liquid = (SHELL_NET * 900 + TUBE_NET * 780) * MM3
water = (SHELL_NET + TUBE_NET) * MM3 * WATER

fab = STEEL * (1 + ALLOW)
totals = {
    'fabricationKg': fab,
    'emptyKg': fab,
    'operatingKg': fab + liquid,
    'shopHydroKg': fab + water,
    'siteHydroKg': fab + water,
    'bundleKg': BUNDLE_KG * (1 + ALLOW),
}

if __name__ == '__main__':
    print(f'rho {RHO}; tube wall BWG 14 = {W_T} mm; OTL {OTL}; Rc {lay["rc"]:.3f}; lanes {lay["lanes"]}; '
          f'impingement cut y {lay["cut"]:.4f}')
    print(f'estimate {EST} tubes; datasheet {N}')
    print(f'baffles {N_BAF} (span {SPAN}); outline {OUTLINE:.3f} mm2; layout holes up {region_up}, down {region_down} '
          f'-> scaled {holes_up} x {UP} + {holes_down} x {DOWN} = {BAF_HOLES}')
    print(f'floating head: flange {fh_od} / {fh_id} x {fh["t_f"]}, dish R {R_DISH} h {H_DISH:.4f} x {fh["t_d"]}; '
          f'backing ring {br}')
    for k, v in L.items():
        print(f'{k:22s} {v:12.3f}')
    print(f'steel {STEEL:.3f}; bundle {BUNDLE_KG:.3f}')
    print(f'shell side gross {SHELL_GROSS * MM3:.6f} m3, tubes {TUBE_OUT * MM3:.6f}, floating TS {FLOAT_TS * MM3:.6f}, '
          f'baffles {BAF_V * MM3:.6f}, rods {ROD_V * MM3:.6f}, spacers {SPACER_V * MM3:.6f}, impingement '
          f'{IMP_V * MM3:.6f}, cover {FH_V * MM3:.6f}, ring {BR_V * MM3:.6f} -> net {SHELL_NET * MM3:.6f} m3')
    print(f'tube side gross {TUBE_GROSS * MM3:.6f} m3, partition {PP_V * MM3:.6f} -> net {TUBE_NET * MM3:.6f} m3')
    print(f'liquid {liquid:.3f} kg; water {water:.3f} kg')
    for k, v in totals.items():
        print(f'{k:14s} {v:12.2f}')
