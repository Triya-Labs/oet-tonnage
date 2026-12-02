"""Independent hand calculation for reference-cases/kettle-reboiler (see README.md).

Plain arithmetic from docs/KERNEL.md §1, §2 and §6; it does not import the kernel. The carbon-steel density and
the U-tube OTL clearance are read from the vendored datasets/, never typed in. The tube layout (count, U-bend
radii, baffle holes) comes from ../exchanger-beu/tube_layout.py, written from KERNEL §6.2. The partial volumes of
the flat-bottom kettle (ADR-0064) are integrated numerically slice by slice (Simpson), not taken from the
kernel's closed forms; the closed forms of KERNEL §2.1 are printed beside them as a cross-check.
Run: python3 -B hand_calc.py
"""
import json
import sys
from math import acos, asin, ceil, log, pi, radians, sqrt, tan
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


RHO = family_density('sa-516-70')  # plate (SA-516-70) and tube (SA-179) are both the carbon-steel family
assert RHO == family_density('sa-179')
ALLOW = 0.18  # maturity datasheet: 18 % on pressure and welded-internal (KERNEL §9 default matrix)
WATER = 1000  # testWaterDensity

# ── Inputs (case.json, the kettle quick-start defaults), mm ───────────────────────────────────────────
ID, KID, T = 600.0, 900.0, 10.0  # port shell / bonnet ID, kettle ID, every element 10 thick
SF = 50.0  # head straight flange
L_CHANNEL, L_PORT = 300.0, 300.0  # bonnet channel spool, port shell
L_SIDE = 6600.0  # shell side from the front tubesheet: tubes 6000 + 600 (KETTLE_SEEDS)
CONE_HALF = 30.0  # cone half-angle, deg (temaDefaultStack)
L_CONE = (KID - ID) / 2 / tan(radians(CONE_HALF))  # 259.808
L_KETTLE = L_SIDE - L_PORT - L_CONE  # 6040.192
OD_T, W_T, L_T = 19.05, 2.0, 6000.0  # U-tube OD, wall, straight leg
PITCH, PASSES = 25.0, 2
TS_T = 50.0  # stationary tubesheet; OD not entered -> port shell OD
TS_OD = ID + 2 * T
TS_HOLE = OD_T + 0.4  # DEFAULT_TUBESHEET.holeClearanceMm
T_BAF, CUT, SPACING = 6.0, 0.25, 300.0
BAF_HOLE = OD_T + 0.8  # DEFAULT_BAFFLES.holeClearanceMm
BAF_D = ID - 5.0  # DEFAULT_BAFFLES.shellClearanceMm, on the first shell (port shell)
LEVEL, RHO_LIQ = 650.0, 800.0  # shell-side liquid: level from the kettle bottom, density

otl_row = row('preset.otl-clearance', 'U-TUBE')
OTL = ID - (otl_row['clearanceSmallMm'] if ID <= otl_row['idBreakMm'] else otl_row['clearanceLargeMm'])

# The case file says the same (the cone and kettle lengths are derived, so check them against it).
case = json.loads((HERE / 'case.json').read_text())
els = case['equipment'][0]['body']['elements']
assert [e['type'] for e in els] == ['head-ellip', 'spool', 'shell', 'cone', 'shell', 'head-ellip']
assert abs(els[3]['length'] - L_CONE) < 1e-9 and abs(els[4]['length'] - L_KETTLE) < 1e-9
assert els[4]['diameter'] == KID and els[2]['length'] == L_PORT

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


def cone(d1, d2, h, t):  # frustum shell: pi * Dm * s * t, Dm = mean of the mid diameters, s = slant
    s = sqrt(h**2 + ((d2 - d1) / 2) ** 2)
    return pi * ((d1 + t) + (d2 + t)) / 2 * s * t


L = {}  # line -> kg
L['bonnet head'] = kg(ellip_head(ID, T, SF))
L['channel'] = kg(cylinder(ID, L_CHANNEL, T))
L['port shell'] = kg(cylinder(ID, L_PORT, T))
L['cone'] = kg(cone(ID, KID, L_CONE, T))
L['kettle shell'] = kg(cylinder(KID, L_KETTLE, T))
L['rear head'] = kg(ellip_head(KID, T, SF))

# ── 2. Tube layout and tubes (KERNEL §6.2, §6.5) ──────────────────────────────────────────────────────
lay = layout(OTL, OD_T, PITCH, 30, PASSES, True)
N = lay['tubes']
HOLES = len(lay['holes'])  # 2 N
R_MEAN = sum(lay['bend_radii']) / N
BEND = pi * R_MEAN


def tube_vol(od, w, length):  # tube metal: pi (OD - w) w L
    return pi * (od - w) * w * length


L['tubes'] = kg(N * tube_vol(OD_T, W_T, 2 * L_T) + N * tube_vol(OD_T, W_T, BEND))

# ── 3. Tubesheet ──────────────────────────────────────────────────────────────────────────────────────
L['tubesheet'] = kg(pi / 4 * TS_OD**2 * TS_T - HOLES * pi / 4 * TS_HOLE**2 * TS_T)


# ── 4. Baffles (KERNEL §6.4): count from the spacing ──────────────────────────────────────────────────
def seg(r, d):  # circle segment beyond a chord d from the centre
    return r * r * acos(d / r) - d * sqrt(r * r - d * d)


SPAN = L_T - TS_T  # tube length - sum of tubesheet thicknesses
N_BAF = ceil(SPAN / SPACING) - 1
R_BAF = BAF_D / 2
D_CUT = ID * (0.5 - CUT)
OUTLINE = pi * R_BAF**2 - seg(R_BAF, D_CUT)
UP, DOWN = (N_BAF + 1) // 2, N_BAF // 2  # window up first, alternating
holes_up = sum(1 for _, y in lay['holes'] if y <= D_CUT + 1e-9)
holes_down = sum(1 for _, y in lay['holes'] if y >= -D_CUT - 1e-9)
BAF_HOLES = UP * holes_up + DOWN * holes_down
BAF_V = N_BAF * OUTLINE * T_BAF - BAF_HOLES * pi / 4 * BAF_HOLE**2 * T_BAF
L['baffles'] = kg(BAF_V)

BUNDLE = ['tubes', 'tubesheet', 'baffles']
STEEL = sum(L.values())
BUNDLE_KG = sum(L[k] for k in BUNDLE)


# ── 5. Shell side: flat-bottom kettle (KERNEL §2.1, §6.6, ADR-0064) ───────────────────────────────────
def wet(r, y):  # wetted area of a circle of radius r standing on the bottom line, liquid depth y
    if y <= 0:
        return 0.0
    if y >= 2 * r:
        return pi * r * r
    return r * r * acos((r - y) / r) - (r - y) * sqrt(2 * r * y - y * y)


def simpson(f, a, b, n=20000):
    h = (b - a) / n
    s = f(a) + f(b) + sum((4 if k % 2 else 2) * f(a + k * h) for k in range(1, n))
    return s * h / 3


def side_parts(y):  # mm3 below level y from the kettle bottom; every element stands on that bottom line
    r_port, r_k = ID / 2, KID / 2
    depth = KID / 4  # 2:1 dish: the slice at x has radius r_k sqrt(1 - x^2/depth^2), on the kettle axis
    return {
        'port shell': wet(r_port, y) * L_PORT,
        'cone': simpson(lambda x: wet(r_port + (r_k - r_port) * x / L_CONE, y), 0, L_CONE),  # eccentric
        'kettle shell + sf': wet(r_k, y) * (L_KETTLE + SF),  # kettle shell + rear head straight flange
        'rear dish': simpson(lambda x: wet_axis(r_k * sqrt(max(0.0, 1 - (x / depth) ** 2)), r_k, y), 0, depth),
    }


def side_volume(y):
    return sum(side_parts(y).values())


def wet_axis(r, r_axis, y):  # circle of radius r centred on the kettle axis (height r_axis), liquid depth y
    return wet(r, y - (r_axis - r))


def frustum_flat_closed(r1, r2, length, y):  # KERNEL §2.1 horizontalFrustumVolumeM3 closed form, mm3
    def g(r):
        if r <= y / 2:
            return pi * r**3 / 3
        w = 2 * y * r - y * y
        return (r**3 / 3) * acos(1 - y / r) - w**2.5 / (12 * y * y) + (2 / 9) * w**1.5 + y * y * sqrt(w) / 12

    return length / (r2 - r1) * (g(r2) - g(r1))


def half_ellipsoid_closed(r, depth, h):  # pi * depth * h^2 (3r - h) / (6 r): half of a scaled sphere cap
    return pi * depth * h * h * (3 * r - h) / (6 * r)


FULL = side_volume(KID)
AT_LEVEL = side_volume(LEVEL)
# Cross-checks: full = right volumes; closed forms at the level.
full_right = (pi / 4 * ID**2 * L_PORT + pi * L_CONE * ((ID / 2) ** 2 + ID * KID / 4 + (KID / 2) ** 2) / 3
              + pi / 4 * KID**2 * (L_KETTLE + SF) + pi * KID**3 / 24)
closed = (wet(ID / 2, LEVEL) * L_PORT + frustum_flat_closed(ID / 2, KID / 2, L_CONE, LEVEL)
          + wet(KID / 2, LEVEL) * (L_KETTLE + SF) + half_ellipsoid_closed(KID / 2, KID / 4, LEVEL))
assert abs(FULL / full_right - 1) < 1e-7 and abs(AT_LEVEL / closed - 1) < 1e-7

# The bundle lies in the port shell from the bottom (0 ... 600 mm); the 650 mm level covers it, so it
# displaces in full: tube outsides (legs less the one tubesheet), baffles.
assert LEVEL >= ID
TUBE_OUT = N * pi / 4 * OD_T**2 * (2 * L_T + BEND - 2 * TS_T)
DISPLACED = TUBE_OUT + BAF_V
SHELL_LIQ = AT_LEVEL - DISPLACED
SHELL_WATER = FULL - DISPLACED


# ── 6. Tube side: bonnet + channel + bores ────────────────────────────────────────────────────────────
def head_inside(d_in, sf):  # 2:1 dish pi D^3 / 24 + straight flange
    return pi * d_in**3 / 24 + pi / 4 * d_in**2 * sf


ID_T = OD_T - 2 * W_T
TUBE_SIDE = head_inside(ID, SF) + pi / 4 * ID**2 * L_CHANNEL + N * pi / 4 * ID_T**2 * (2 * L_T + BEND)

liquid = SHELL_LIQ * MM3 * RHO_LIQ  # operating: shell side at the weir level; tube side not given
water = (SHELL_WATER + TUBE_SIDE) * MM3 * WATER  # shop and site: both sides full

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
    print(f'cone length {L_CONE:.4f}, kettle shell {L_KETTLE:.4f}')
    print(f'U-tubes {N}, holes {HOLES}; bend radii min {min(lay["bend_radii"]):.4f} max {max(lay["bend_radii"]):.4f} '
          f'mean {R_MEAN:.6f} mm; bend length {BEND:.4f} mm')
    print(f'baffles {N_BAF} (span {SPAN}); outline {OUTLINE:.3f} mm2; holes up {holes_up} x {UP}, '
          f'down {holes_down} x {DOWN} = {BAF_HOLES}')
    for k, v in L.items():
        print(f'{k:16s} {v:12.3f}')
    print(f'steel {STEEL:.3f}; bundle {BUNDLE_KG:.3f}')
    print(f'tube metal {tube_vol(OD_T, W_T, 1000) * MM3 * RHO:.6f} kg/m; tubesheet plate '
          f'{kg(pi / 4 * TS_OD**2 * TS_T):.3f} - holes {kg(HOLES * pi / 4 * TS_HOLE**2 * TS_T):.3f}; baffle plates '
          f'{kg(N_BAF * OUTLINE * T_BAF):.3f} - holes {kg(BAF_HOLES * pi / 4 * BAF_HOLE**2 * T_BAF):.3f}')
    print(f'wetted kettle section at {LEVEL:.0f} mm {wet(KID / 2, LEVEL) * 1e-6:.6f} m2')
    for k, v in side_parts(LEVEL).items():
        print(f'  shell side at level, {k:18s} {v * MM3:.6f} m3')
    print(f'shell side full {FULL * MM3:.6f} m3 (right volumes {full_right * MM3:.6f}); at {LEVEL:.0f} mm '
          f'{AT_LEVEL * MM3:.6f} m3 (closed forms {closed * MM3:.6f})')
    print(f'displaced: tubes {TUBE_OUT * MM3:.6f}, baffles {BAF_V * MM3:.6f} m3 -> liquid {SHELL_LIQ * MM3:.6f}, '
          f'water {SHELL_WATER * MM3:.6f} m3')
    print(f'tube side {TUBE_SIDE * MM3:.6f} m3 (bonnet {head_inside(ID, SF) * MM3:.6f}, channel '
          f'{pi / 4 * ID**2 * L_CHANNEL * MM3:.6f}, bores {N * pi / 4 * ID_T**2 * (2 * L_T + BEND) * MM3:.6f})')
    print(f'liquid {liquid:.3f} kg; water {water:.3f} kg')
    for k, v in totals.items():
        print(f'{k:14s} {v:12.2f}')
