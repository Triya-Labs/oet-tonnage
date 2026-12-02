"""Independent hand calculation for reference-cases/tank-api650-cone (see README.md).

Plain arithmetic from docs/KERNEL.md §7 (tanks), §8 (liquids, test water, displacement) and §9 (allowance); it
does not import the kernel. Every dataset value (steel density, section kg/m, IS 803 rules rows, the IS 803
Table 7 wind-girder rows, the tread grating and handrail rates) is read from the vendored datasets/, never
typed in. Run: python3 -B hand_calc.py
"""
import json
from math import ceil, pi, sin, sqrt
from pathlib import Path

DATASETS = Path(__file__).resolve().parents[2] / 'datasets'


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


def rule(key):
    return row('rules.tank', key)


RHO_PLATE = density('sa-516-70')  # plate form default (courses, bottom, roof)
RHO_SECTION = density('is-2062')  # section form default (curb angle, girders, rafters, columns, stringers)
ALLOW = 0.10  # maturity preliminary: 10 % on every steel category (KERNEL §9 default matrix); liquids 0 %
LAP = 0.05  # settings.lapAllowancePct bottom and roof
WATER = 1000  # testWaterDensity
MM3 = 1e-9

# ── Inputs (case.json), mm ─────────────────────────────────────────────────────────────────────────────
D = 20000.0  # inside diameter
COURSES = [(2400.0, 12.0), (2400.0, 10.0), (2400.0, 8.0), (2400.0, 8.0), (2400.0, 8.0)]  # (h, t), bottom first
PLATE_L = 8000.0
ANN_W, ANN_T, SKETCH_T = 600.0, 10.0, 8.0
PROJECTION = 50.0  # DEFAULT_TANK_BOTTOM_PROJECTION_MM (KERNEL §7.5, no field)
ROOF_T, SLOPE = 6.0, 0.0625
RAFTERS, RAFTER_SEC = 32, 'ISMC 150'
GIRDERS, GIRDER_SEC = 4, 'ISMB 300'
COLUMNS, COLUMN_SEC = 5, 'ISMB 200'
CURB_SEC = 'ISA 75X75X10'
WIND_EL = 6000.0  # one wind girder, no section given -> IS 803 default (ADR-0074)
STAIR_H, STRINGER_SEC, TREAD_PRESET = 12000.0, 'ISMC 150', 'BAR GRATING 25X5 MM 30X100'
CLEARANCE = 50.0  # stairs.clearance default
ROOF_RAIL_DEG = 90.0
LIQ_LEVEL, LIQ_RHO = 11000.0, 850.0

H = sum(h for h, _ in COURSES)
T_TOP = COURSES[-1][1]
T1 = COURSES[0][1]
L = {}  # line -> modelled kg
PLATFORM = set()  # lines in the platform category (operating and site hydro only)

# ── 1. Shell courses (KERNEL §7.1) ────────────────────────────────────────────────────────────────────
course_notes = []
for i, (h, t) in enumerate(COURSES):
    dm = D + t
    n = ceil(pi * dm / PLATE_L)
    L[f'course {i + 1}'] = pi * dm * h * t * MM3 * RHO_PLATE
    course_notes.append((i + 1, t, dm, pi * dm, n, n * PLATE_L * h * t * MM3 * RHO_PLATE))

# ── 2. Bottom (KERNEL §7.5) ───────────────────────────────────────────────────────────────────────────
DB = D + 2 * T1 + 2 * PROJECTION
L['bottom annular'] = pi * ANN_W * (DB - ANN_W) * ANN_T * MM3 * RHO_PLATE  # butt-welded, no lap
D_SKETCH = DB - 2 * ANN_W
SKETCH_AREA = pi / 4 * D_SKETCH**2
L['bottom sketch'] = SKETCH_AREA * (1 + LAP) * SKETCH_T * MM3 * RHO_PLATE

# ── 3. Roof plates (KERNEL §7.6) ──────────────────────────────────────────────────────────────────────
RR = D / 2 + T_TOP  # roof edge radius at the outside of the top course
RISE = SLOPE * RR
SLANT = sqrt(RR**2 + RISE**2)
ROOF_AREA = pi * RR * SLANT
L['roof plates'] = ROOF_AREA * (1 + LAP) * ROOF_T * MM3 * RHO_PLATE

# ── 4. Supported cone structure (KERNEL §7.7, ADR-0073) ───────────────────────────────────────────────
R_G = RR / 2  # column ring
GIRDER_L = 2 * R_G * sin(pi / GIRDERS)
COL_CENTRE = H + RISE
COL_RING = H + RISE * (1 - R_G / RR)
L['roof rafters'] = RAFTERS * SLANT / 1000 * kg_per_m(RAFTER_SEC)
L['roof girders'] = GIRDERS * GIRDER_L / 1000 * kg_per_m(GIRDER_SEC)
COLUMN_KG = (COL_CENTRE + (COLUMNS - 1) * COL_RING) / 1000 * kg_per_m(COLUMN_SEC)
L['roof columns'] = COLUMN_KG
spacing = pi * D / RAFTERS  # IS 803 6.4.4 e check: outer rafter centres along the circumference
assert spacing <= rule('ROOF RAFTER OUTER SPACING')['value']
# The counts entered are the IS 803 defaults the Tank tab prefills (KERNEL §7.7 default counts): rafters
# ceil(pi D / spacing); D above the centre-column-only band -> the fewest girders g >= 3 with a polygon side
# <= the girder length row, columns g + 1.
assert RAFTERS == ceil(pi * D / rule('ROOF RAFTER OUTER SPACING')['value'])
assert D > rule('ROOF CENTRE COLUMN ONLY')['dMaxMm']
assert GIRDERS == next(g for g in range(3, 100) if 2 * R_G * sin(pi / g) <= rule('ROOF GIRDER LENGTH')['value'])
assert COLUMNS == GIRDERS + 1
assert D / 4 <= rule('ROOF RAFTER SPAN')['value']  # rafter span with the ring

# ── 5. Curb angle and wind girder (KERNEL §7.3, ADR-0069, ADR-0074) ───────────────────────────────────
OD_TOP = D + 2 * T_TOP
# The curb angle entered is the IS 803 default for this diameter (first TOP CURB ANGLE band with D <= dMaxMm).
curb_rows = [r for r in rows('rules.tank') if r['key'].startswith('TOP CURB ANGLE ')]
assert CURB_SEC == next(r for r in curb_rows if r['dMaxMm'] is None or D <= r['dMaxMm'])['section']
L['curb angle'] = pi * OD_TOP / 1000 * kg_per_m(CURB_SEC)


def course_at(el):  # bottom <= el < top; a seam goes to the upper course; at or above the top -> top course
    z = 0.0
    for h, t in COURSES:
        if z <= el < z + h:
            return t
        z += h
    return T_TOP


T_WIND = course_at(WIND_EL)
Z_REQ = rule('WIND GIRDER Z COEFFICIENT')['value'] * (D / 1000) ** 2 * (H / 1000)  # cm3, IS 803 6.3.8.2
Z_COL = 'zCm3Shell5' if T_WIND < 6 else 'zCm3Shell6'
SECTION_KEYS = {r['designation'] for r in rows('section.is')}
candidates = []
for r in rows('preset.wind-girder'):
    if r['detail'] not in ('C', 'D') or r[Z_COL] is None or r[Z_COL] < Z_REQ:
        continue
    if r['member'] not in SECTION_KEYS:  # IS 803 size not rolled in section.is: skipped
        continue
    members = 1 if r['detail'] == 'C' else 2
    candidates.append((members * kg_per_m(r['member']), r['key'], r, members))
WIND_KGM, WIND_KEY, WIND_ROW, WIND_MEMBERS = min(candidates)
OD_WIND = D + 2 * T_WIND
L['wind girder'] = pi * OD_WIND / 1000 * WIND_KGM

# ── 6. Spiral stairway and roof handrail (KERNEL §7.4, ADR-0070) ──────────────────────────────────────
OD_BOTTOM = D + 2 * T1
W = rule('STAIR WIDTH')['value']
RISE_STEP, TREAD = rule('STAIR RISE')['value'], rule('STAIR TREAD WIDTH')['value']
D_I = OD_BOTTOM + 2 * CLEARANCE  # no insulation
D_C, D_O = D_I + W, D_I + 2 * W
RUN_C = STAIR_H * TREAD / RISE_STEP  # centreline run at rise/tread
TURNS = RUN_C / (pi * D_C)


def helix(d):
    return sqrt((pi * d * TURNS) ** 2 + STAIR_H**2)


L_I, L_C, L_O = helix(D_I), helix(D_C), helix(D_O)
N_TREADS = ceil(STAIR_H / RISE_STEP) - 1
TREAD_KGM2 = row('preset.platform', TREAD_PRESET)['kgPerM2']
RAIL_KGM = rows('preset.handrail')[0]['kgPerM']  # the only (default) row, PIPE RAILING 1-1/2 SCH 40
INNER_RAIL = CLEARANCE > rule('STAIR INNER HANDRAIL CLEARANCE')['value']
STAIR_PARTS = {
    'stringer inner': L_I / 1000 * kg_per_m(STRINGER_SEC),
    'stringer outer': L_O / 1000 * kg_per_m(STRINGER_SEC),
    'treads': N_TREADS * W * TREAD * 1e-6 * TREAD_KGM2,
    'handrail outer': L_O / 1000 * RAIL_KGM,
}
if INNER_RAIL:
    STAIR_PARTS['handrail inner'] = L_I / 1000 * RAIL_KGM
L['spiral stairway'] = sum(STAIR_PARTS.values())
L['roof handrail'] = ROOF_RAIL_DEG / 360 * pi * OD_TOP / 1000 * RAIL_KGM
PLATFORM |= {'spiral stairway', 'roof handrail'}

# ── 7. Liquids and hydrotest (KERNEL §7.1, §7.7 liquids, §8.1) ────────────────────────────────────────
AREA = pi / 4 * D**2
COLUMN_M3 = COLUMN_KG / RHO_SECTION  # section rate primitive: displaced volume = kg / rho
COL_TOP = COL_CENTRE  # columns' level range 0 ... tallest column


def displaced(level):
    return COLUMN_M3 * min(max(level / COL_TOP, 0), 1)


LIQ_M3 = AREA * LIQ_LEVEL * MM3
LIQ_DISP = displaced(LIQ_LEVEL)
liquid = (LIQ_M3 - LIQ_DISP) * LIQ_RHO
TEST_M3 = AREA * H * MM3  # full = to the top of the shell (no roof space)
TEST_DISP = displaced(H)
water = (TEST_M3 - TEST_DISP) * WATER  # site test only: shopFill none (field-erected)

# ── 8. Five weights ───────────────────────────────────────────────────────────────────────────────────
STEEL = sum(L.values())
STRUCT = sum(v for k, v in L.items() if k not in PLATFORM)  # pressure, welded-internal, welded-external
ACCESS = sum(L[k] for k in PLATFORM)
fab = STRUCT * (1 + ALLOW)
access = ACCESS * (1 + ALLOW)
totals = {
    'fabricationKg': fab,
    'emptyKg': fab,
    'operatingKg': fab + access + liquid,
    'shopHydroKg': fab,  # no shop test: the steel shipped, without access steel (platform row)
    'siteHydroKg': fab + access + water,
}

if __name__ == '__main__':
    print(f'rho plate {RHO_PLATE}, section {RHO_SECTION}; H {H:.0f}')
    for i, t, dm, per, n, ordered in course_notes:
        print(f'course {i}: t {t:g}, Dm {dm:.0f}, pi*Dm {per:.3f}, {n} plates, ordered {ordered:.3f} kg')
    print(f'Db {DB:.0f}; sketch disc {D_SKETCH:.0f}, covered {SKETCH_AREA * 1e-6:.4f} m2')
    print(f'roof Rr {RR:.0f}, rise {RISE:.4f}, slant {SLANT:.4f}, area {ROOF_AREA * 1e-6:.4f} m2')
    print(f'structure r_g {R_G:.0f}, girder {GIRDER_L:.4f}, columns centre {COL_CENTRE:.2f} ring {COL_RING:.2f}; '
          f'rafter spacing {spacing:.2f} mm')
    print(f'wind girder on t {T_WIND:g}: Z req {Z_REQ:.2f} cm3 ({Z_COL}); chosen {WIND_KEY} Z {WIND_ROW[Z_COL]}, '
          f'{WIND_MEMBERS} x {kg_per_m(WIND_ROW["member"])} = {WIND_KGM:.2f} kg/m, OD {OD_WIND:.0f}')
    print(f'stairs D_i {D_I:.0f} D_c {D_C:.0f} D_o {D_O:.0f}; run {RUN_C:.0f}, turns {TURNS:.6f}; '
          f'L_i {L_I:.3f} L_c {L_C:.3f} L_o {L_O:.3f} mm; {N_TREADS} treads x {TREAD_KGM2} kg/m2; '
          f'rail {RAIL_KGM} kg/m; inner rail {INNER_RAIL}')
    for k, v in STAIR_PARTS.items():
        print(f'  {k:16s} {v:10.3f}')
    for k, v in L.items():
        print(f'{k:18s} {v:12.3f}')
    print(f'steel {STEEL:.3f} = structure {STRUCT:.3f} + access {ACCESS:.3f}')
    print(f'columns {COLUMN_M3:.6f} m3 over 0 ... {COL_TOP:.1f} mm')
    print(f'liquid {LIQ_M3:.4f} m3 - {LIQ_DISP:.6f} = {LIQ_M3 - LIQ_DISP:.4f} m3 x {LIQ_RHO:g} = {liquid:.3f} kg')
    print(f'test water {TEST_M3:.4f} m3 - {TEST_DISP:.6f} = {TEST_M3 - TEST_DISP:.4f} m3 = {water:.3f} kg')
    for k, v in totals.items():
        print(f'{k:14s} {v:14.2f}')
