"""Independent hand calculation for reference-cases/exchanger-beu (see README.md).

Plain arithmetic from docs/KERNEL.md §1, §2 and §6; it does not import the kernel. The carbon-steel density
is read from the vendored datasets/materials.json, never typed in. The tube layout (count, U-bend radii and
baffle holes) comes from tube_layout.py, written from the rules of KERNEL §6.2. Run: python3 -B hand_calc.py
"""
import json
from math import acos, asin, log, pi, sqrt
from pathlib import Path

from tube_layout import layout

DATASETS = Path(__file__).resolve().parents[2] / 'datasets'


def row(name, key, col='key'):
    d = json.loads((DATASETS / f'{name}.json').read_text())
    return next(dict(zip(d['columns'], r)) for r in d['rows'] if dict(zip(d['columns'], r))[col] == key)


def family_density(spec_id):
    spec = row('materials', spec_id, 'id')
    return spec['density'] or row('materials', spec['familyId'], 'id')['density']


RHO = family_density('sa-516-70')  # plate (SA-516-70) and tube (SA-179) are both the carbon-steel family
assert RHO == family_density('sa-179')
ALLOW = 0.18  # maturity datasheet: 18 % on pressure and welded-internal (KERNEL §9 default matrix)
WATER = 1000  # testWaterDensity

# ── Inputs (case.json), mm ─────────────────────────────────────────────────────────────────────────────
ID, T = 700.0, 10.0  # bonnet, channel, shell and rear head: ID 700 x 10
SF = 50.0  # head straight flange
L_CHANNEL, L_SHELL = 350.0, 6200.0
OD_T, W_T, L_T = 19.05, 2.11, 6000.0  # U-tube OD, wall, straight leg length
PITCH, PASSES = 25.4, 4
TS_OD, TS_T = 840.0, 60.0  # stationary tubesheet
TS_HOLE = OD_T + 0.4  # tubesheet hole (DEFAULT_TUBESHEET.holeClearanceMm)
N_BAF, T_BAF, CUT = 9, 6.0, 0.25
BAF_HOLE = OD_T + 0.8  # baffle hole (DEFAULT_BAFFLES.holeClearanceMm)
BAF_D = ID - 5.0  # baffle disc (DEFAULT_BAFFLES.shellClearanceMm)
N_ROD, D_ROD, L_ROD = 4, 10.0, 5600.0
N_PP, H_PP, L_PP, T_PP = 2, 700.0, 350.0, 10.0
OTL = ID - 24.0  # preset.otl-clearance U-TUBE: ID > 600 -> clearance 24 mm (read below)
otl_row = row('preset.otl-clearance', 'U-TUBE')
assert ID > otl_row['idBreakMm'] and OTL == ID - otl_row['clearanceLargeMm']

MM3 = 1e-9  # mm3 -> m3


def kg(v_mm3):
    return v_mm3 * MM3 * RHO


# ── 1. Elements ───────────────────────────────────────────────────────────────────────────────────────
def cylinder(d_in, length, t):  # pi * Dm * L * t
    return pi * (d_in + t) * length * t


def ellip_head(d_in, t, sf):  # 2:1 head (KERNEL §2): dish A0 t + M t^2 + 2 pi t^3 / 3, + straight flange
    a, b = d_in / 2, d_in / 4
    e = sqrt(1 - b**2 / a**2)
    a0 = pi * a**2 + pi * b**2 / (2 * e) * log((1 + e) / (1 - e))
    c = sqrt(a**2 - b**2)
    m = pi * (b + a**2 / c * asin(c / a))
    return a0 * t + m * t**2 + 2 * pi * t**3 / 3 + cylinder(d_in, sf, t)


L = {}  # line -> kg
L['bonnet head'] = kg(ellip_head(ID, T, SF))
L['channel'] = kg(cylinder(ID, L_CHANNEL, T))
L['shell'] = kg(cylinder(ID, L_SHELL, T))
L['rear head'] = kg(ellip_head(ID, T, SF))

# ── 2. Tube layout and tubes ──────────────────────────────────────────────────────────────────────────
lay = layout(OTL, OD_T, PITCH, 30, PASSES, True)
N = lay['tubes']
HOLES = len(lay['holes'])  # 2 N
R_SUM = sum(lay['bend_radii'])
R_MEAN = R_SUM / N
BEND = pi * R_MEAN  # bend length per tube


def tube_vol(od, w, length):  # tube metal: pi (OD - w) w L
    return pi * (od - w) * w * length


L['tubes'] = kg(N * tube_vol(OD_T, W_T, 2 * L_T) + N * tube_vol(OD_T, W_T, BEND))

# ── 3. Tubesheet ──────────────────────────────────────────────────────────────────────────────────────
L['tubesheet'] = kg(pi / 4 * TS_OD**2 * TS_T - HOLES * pi / 4 * TS_HOLE**2 * TS_T)


# ── 4. Baffles (KERNEL §6.4) ──────────────────────────────────────────────────────────────────────────
def seg(r, d):
    return r * r * acos(d / r) - d * sqrt(r * r - d * d)


R_BAF = BAF_D / 2
D_CUT = ID * (0.5 - CUT)  # window chord 175 mm from the axis
OUTLINE = pi * R_BAF**2 - seg(R_BAF, D_CUT)
UP, DOWN = (N_BAF + 1) // 2, N_BAF // 2  # window up (plate y <= d) first, alternating
holes_up = sum(1 for _, y in lay['holes'] if y <= D_CUT + 1e-9)
holes_down = sum(1 for _, y in lay['holes'] if y >= -D_CUT - 1e-9)
BAF_HOLES = UP * holes_up + DOWN * holes_down
L['baffles'] = kg(N_BAF * OUTLINE * T_BAF - BAF_HOLES * pi / 4 * BAF_HOLE**2 * T_BAF)

# ── 5. Tie rods, spacers, partition plates ────────────────────────────────────────────────────────────
ROD_V = N_ROD * pi / 4 * D_ROD**2 * L_ROD
L_SPACER = L_ROD - N_BAF * T_BAF
SPACER_V = N_ROD * tube_vol(OD_T, W_T, L_SPACER)
L['tie rods + spacers'] = kg(ROD_V + SPACER_V)
PP_V = N_PP * L_PP * H_PP * T_PP
L['partition plates'] = kg(PP_V)

BUNDLE = ['tubes', 'tubesheet', 'tie rods + spacers', 'partition plates', 'baffles']
STEEL = sum(L.values())
BUNDLE_KG = sum(L[k] for k in BUNDLE)


# ── 6. Shell side and tube side (KERNEL §6.6) ─────────────────────────────────────────────────────────
def head_inside(d_in, sf):  # 2:1 dish pi D^3 / 24 + straight flange
    return pi * d_in**3 / 24 + pi / 4 * d_in**2 * sf


AREA = pi / 4 * ID**2
SHELL_GROSS = AREA * L_SHELL + head_inside(ID, SF)  # shell + rear U head (shell side)
TUBE_OUT = N * pi / 4 * OD_T**2 * (2 * L_T + BEND - 2 * TS_T)  # legs 2, one tubesheet
BAF_V = N_BAF * OUTLINE * T_BAF - BAF_HOLES * pi / 4 * BAF_HOLE**2 * T_BAF
SHELL_NET = SHELL_GROSS - TUBE_OUT - BAF_V - ROD_V - SPACER_V
ID_T = OD_T - 2 * W_T
TUBE_GROSS = head_inside(ID, SF) + AREA * L_CHANNEL + N * pi / 4 * ID_T**2 * (2 * L_T + BEND)
TUBE_NET = TUBE_GROSS - PP_V

liquid = (SHELL_NET * 850 + TUBE_NET * 990) * MM3  # operating, both sides full
water = (SHELL_NET + TUBE_NET) * MM3 * WATER

# Every steel line here is `pressure` or `welded-internal`: in all five buckets, allowance 18 %.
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
    print(f'rho {RHO}; OTL {OTL}; Rc {lay["rc"]:.3f}; lanes {lay["lanes"]}')
    print(f'U-tubes {N}, holes {HOLES}; bend radii min {min(lay["bend_radii"]):.4f} max {max(lay["bend_radii"]):.4f} '
          f'sum {R_SUM:.4f} mean {R_MEAN:.6f} mm; bend length {BEND:.4f} mm')
    print(f'baffle outline {OUTLINE:.3f} mm2; holes up {holes_up} x {UP}, down {holes_down} x {DOWN} = {BAF_HOLES}')
    for k, v in L.items():
        print(f'{k:22s} {v:12.3f}')
    print(f'steel {STEEL:.3f}; bundle {BUNDLE_KG:.3f}')
    print(f'shell side gross {SHELL_GROSS * MM3:.6f} m3, tubes outside {TUBE_OUT * MM3:.6f}, baffles {BAF_V * MM3:.6f}, '
          f'rods {ROD_V * MM3:.6f}, spacers {SPACER_V * MM3:.6f} -> net {SHELL_NET * MM3:.6f} m3')
    print(f'tube side gross {TUBE_GROSS * MM3:.6f} m3, partition plates {PP_V * MM3:.6f} -> net {TUBE_NET * MM3:.6f} m3')
    print(f'liquid {liquid:.3f} kg; water {water:.3f} kg')
    for k, v in totals.items():
        print(f'{k:14s} {v:12.2f}')
