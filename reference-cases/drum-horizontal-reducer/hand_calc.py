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
