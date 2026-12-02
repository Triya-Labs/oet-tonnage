"""Independent hand calculation for reference-cases/drum-horizontal-reducer (see README.md).

Plain arithmetic from docs/KERNEL.md §1 (cylinder, cone), §2 (hemispherical head; horizontal partial volumes, §2.1:
a concentric cone below a level, ADR-0099), §8 (liquid, test water) and §9 (allowance); it does not import the
kernel. The steel density is read from the vendored datasets/, never typed in. The concentric cone is computed twice:
by the closed form of KERNEL §2.1 and by midpoint integration of circle segments along the cone, which must agree.
Run: python3 -B hand_calc.py
"""
import json
from math import acos, log, pi, sqrt
from pathlib import Path

DATASETS = Path(__file__).resolve().parents[2] / 'datasets'


def rows(name):
    d = json.loads((DATASETS / f'{name}.json').read_text())
    return [dict(zip(d['columns'], r)) for r in d['rows']]


def density(spec_id):
    spec = next(r for r in rows('materials') if r['id'] == spec_id)
    return spec['density'] or next(r for r in rows('materials') if r['id'] == spec['familyId'])['density']


RHO = density('sa-516-70')  # plate form default: every element
ALLOW = 0.10  # maturity preliminary: 10 % on steel (KERNEL §9 default matrix); liquids 0 %
WATER = 1000.0
LEVEL, RHO_LIQ = 0.600, 850.0  # operating liquid: level from the bottom of the largest ID, m; kg/m³

# ── Inputs (case.json), m; all ID basis ───────────────────────────────────────────────────────────────────
D1, T1, L1 = 2.000, 0.010, 2.000  # big hemi + big shell
D2, T2, L2 = 1.000, 0.008, 1.500  # small shell + small hemi
TC, LC = 0.010, 1.000  # cone Ø2000 → Ø1000
R1, R2 = D1 / 2, D2 / 2
R = R1  # the common axis is R above the bottom of the largest ID


def seg(r, s):
    """Area of a circle of radius r below a line s above its centre, m²."""
    if s <= -r:
        return 0.0
    if s >= r:
        return pi * r * r
    return r * r * acos(-s / r) + s * sqrt(r * r - s * s)


def hemi_below(r, y):
    """Hemispherical dish, axis horizontal, below level y from the bottom of its ID: π y² (3r − y)/6."""
    y = max(0.0, min(2 * r, y))
    return pi * y * y * (3 * r - y) / 6


def cone_closed(ra, rb, L, s):
    """KERNEL §2.1 concentric cone: L/(rb − ra)·[G(rb) − G(ra)], s = level − axis height."""
    def G(r):
        if r <= abs(s):
            return pi * r**3 / 3 if s > 0 else 0.0
        w = sqrt(r * r - s * s)
        v = r**3 / 3 * acos(-s / r) + 2 * s / 3 * r * w
        return v - (s**3 / 3 * log((r + w) / abs(s)) if s != 0 else 0.0)
    return L / (rb - ra) * (G(rb) - G(ra))


def cone_numeric(ra, rb, L, s, n=200000):
    return sum(seg(ra + (rb - ra) * (i + 0.5) / n, s) for i in range(n)) * L / n


# ── Steel ─────────────────────────────────────────────────────────────────────────────────────────────────
lines = {}
lines['hemi Ø2000 × 10'] = 2 * pi / 3 * ((R1 + T1) ** 3 - R1**3) * RHO
lines['shell Ø2000 × 10 × 2000'] = pi * (D1 + T1) * L1 * T1 * RHO
slant = sqrt(LC**2 + ((D1 - D2) / 2) ** 2)  # 1.118034 m
lines['cone Ø2000/Ø1000 × 10, h 1000'] = pi * ((D1 + D2) / 2 + TC) * slant * TC * RHO  # Dm = (d1 + d2)/2 + t
lines['shell Ø1000 × 8 × 1500'] = pi * (D2 + T2) * L2 * T2 * RHO
lines['hemi Ø1000 × 8'] = 2 * pi / 3 * ((R2 + T2) ** 3 - R2**3) * RHO
steel = sum(lines.values())
lines['steel'] = steel

# ── Volumes: every element on one axis R = 1.0 m above the bottom; an element of radius r sees level y − (R − r) ──
def volume(y):
    s = y - R
    return {
        'big hemi': hemi_below(R1, y),
        'big shell': seg(R1, s) * L1,
        'cone': cone_closed(R2, R1, LC, s),
        'small shell': seg(R2, s) * L2,
        'small hemi': hemi_below(R2, y - (R - R2)),
    }


full = volume(2 * R)
part = volume(LEVEL)
check = cone_numeric(R2, R1, LC, LEVEL - R)
assert abs(check - part['cone']) < 1e-9, (check, part['cone'])
assert abs(sum(full.values()) - pi * (2 / 3 + 2 + 7 / 12 + 0.375 + 1 / 12)) < 1e-12  # 3.7083333π, see README
v_full, v_part = sum(full.values()), sum(part.values())
liquid = v_part * RHO_LIQ
water = v_full * WATER

w = {
    'fabricationKg': steel * (1 + ALLOW),
    'emptyKg': steel * (1 + ALLOW),
    'operatingKg': steel * (1 + ALLOW) + liquid,
    'shopHydroKg': steel * (1 + ALLOW) + water,
    'siteHydroKg': steel * (1 + ALLOW) + water,
}

# ── Centre of gravity (KERNEL §16.14, ADR-0111), mm along the axis from the big head's tangent line ────────────
# Layout (KERNEL §16.8): big hemi dish −1010 … 0 (outside), big shell 0 … 2000, cone 2000 … 3000, small shell
# 3000 … 4500, small hemi 4500 … 4508 + 500. A steel element sits at the centroid of its outside surface: a hemisphere
# of outside radius R_o half R_o beyond its tangent line (Archimedes), a cylinder mid-length, the cone frustum
# (outside radii 1010 → 510) L·(r1 + 2·r2)/(3·(r1 + r2)) from its wide end.
ro1, ro2 = (R1 + T1) * 1000, (R2 + T2) * 1000
cone_z = 2000 + LC * 1000 * (ro1 + 2 * (R2 + TC) * 1000) / (3 * (ro1 + (R2 + TC) * 1000))
steel_z = {
    'hemi Ø2000 × 10': -ro1 / 2,
    'shell Ø2000 × 10 × 2000': 1000.0,
    'cone Ø2000/Ø1000 × 10, h 1000': cone_z,
    'shell Ø1000 × 8 × 1500': 3750.0,
    'hemi Ø1000 × 8': 4500 + ro2 / 2,
}
cg_steel = sum(lines[k] * z for k, z in steel_z.items()) / steel
# The full water sits at the volume centroid of each inside space: a hemisphere 3R/8 beyond its tangent line, a
# cylinder mid-length, the frustum (r 1000 → 500) h·(r1² + 2·r1·r2 + 3·r2²)/(4·(r1² + r1·r2 + r2²)) from its wide end.
frustum_z = 2000 + 1000 * (1 + 2 * 0.5 + 3 * 0.25) / (4 * (1 + 0.5 + 0.25))
water_z = {
    'big hemi': -3 * 1000 / 8,
    'big shell': 1000.0,
    'cone': frustum_z,
    'small shell': 3750.0,
    'small hemi': 4500 + 3 * 500 / 8,
}
cg_water = sum(full[k] * z for k, z in water_z.items()) / v_full
fab = steel * (1 + ALLOW)  # the 10 % allowance is on every steel line, so the steel CG keeps it
cg_hydro = (fab * cg_steel + water * cg_water) / (fab + water)


# The operating liquid (level 600, s = −400 mm from the axis): slices across the axis, each the circle segment of
# its inside radius r(x) below the level, area A(r, s) and first moment about the axis −(2/3)·(r² − s²)^{3/2}
# (−4r/3π for a half circle), by midpoint integration along each element (every element on the one axis).
def seg_moment(r, s):
    if s <= -r or s >= r:
        return 0.0
    return -2 / 3 * (r * r - s * s) ** 1.5


def slices(r_of, x0, x1, s, n=20000):
    vol = mx = my = 0.0
    h = (x1 - x0) / n
    for i in range(n):
        x = x0 + (i + 0.5) * h
        r = r_of(x)
        a = seg(r, s)
        vol += a * h
        mx += a * x * h
        my += seg_moment(r, s) * h
    return vol, mx, my


s_op = LEVEL * 1000 - R * 1000  # −400 mm
r1, r2 = R1 * 1000, R2 * 1000
parts_op = [
    slices(lambda x: sqrt(max(0.0, r1 * r1 - x * x)), -r1, 0.0, s_op),  # big hemi, apex at −1000
    slices(lambda x: r1, 0.0, 2000.0, s_op),
    slices(lambda x: r1 + (r2 - r1) * (x - 2000) / 1000, 2000.0, 3000.0, s_op),
    slices(lambda x: r2, 3000.0, 4500.0, s_op),
    slices(lambda x: sqrt(max(0.0, r2 * r2 - (x - 4500) ** 2)), 4500.0, 5000.0, s_op),  # small hemi
]
v_op = sum(p[0] for p in parts_op)
assert abs(v_op * 1e-9 - v_part) < 1e-5 * v_part, (v_op * 1e-9, v_part)  # the slices hold the README volume
liq_z = sum(p[1] for p in parts_op) / v_op
liq_up = sum(p[2] for p in parts_op) / v_op
cg_op = (fab * cg_steel + liquid * liq_z) / (fab + liquid)
cg_op_up = liquid * liq_up / (fab + liquid)  # the steel is on the axis

if __name__ == '__main__':
    for name, v in lines.items():
        print(f'{name:36s} {v:14.4f} kg')
    for name in full:
        print(f'{name:14s} full {full[name]:10.6f} m³   at {LEVEL * 1000:.0f} mm {part[name]:10.6f} m³')
    print(f'cone by midpoint integration at {LEVEL * 1000:.0f} mm: {check:.9f} m³')
    print(f'inside volume {v_full:.6f} m³; at the level {v_part:.6f} m³')
    print(f'operating liquid {liquid:.3f} kg; test water {water:.3f} kg')
    for name, v in w.items():
        print(f'{name:16s} {v:12.2f}')
    for k, z in steel_z.items():
        print(f'CG {k:32s} {lines[k]:10.4f} kg at {z:9.2f} mm')
    print(f'CG steel (fabrication, empty) {cg_steel:.2f} mm')
    for k, z in water_z.items():
        print(f'CG water {k:12s} {full[k]:10.6f} m³ at {z:9.2f} mm')
    print(f'CG water {cg_water:.2f} mm; hydro ({fab:.2f} × {cg_steel:.2f} + {water:.3f} × {cg_water:.2f}) / {fab + water:.2f} = {cg_hydro:.2f} mm')
    print(f'CG liquid {liquid:.3f} kg at {liq_z:.2f} mm, {liq_up:.2f} mm from the axis')
    print(f'CG operating ({fab:.2f} × {cg_steel:.2f} + {liquid:.3f} × {liq_z:.2f}) / {fab + liquid:.2f} = {cg_op:.2f} mm; '
          f'{liquid:.3f} × {liq_up:.2f} / {fab + liquid:.2f} = {cg_op_up:.2f} mm from the axis')
