"""Independent hand calculation for reference-cases/column-two-compartment (see README.md).

Plain arithmetic from docs/KERNEL.md §1 (cylinder), §2 (2:1 ellipsoidal head: solid, inside volume, vertical
partial volumes; §2.1 a mid-stack head divides the stack, ADR-0099), §8 (liquids, test water) and §9 (allowance); it
does not import the kernel. The steel density is read from the vendored datasets/, never typed in.
Run: python3 -B hand_calc.py
"""
import json
from math import asin, log, pi, sqrt
from pathlib import Path

DATASETS = Path(__file__).resolve().parents[2] / 'datasets'


def rows(name):
    d = json.loads((DATASETS / f'{name}.json').read_text())
    return [dict(zip(d['columns'], r)) for r in d['rows']]


def density(spec_id):
    spec = next(r for r in rows('materials') if r['id'] == spec_id)
    return spec['density'] or next(r for r in rows('materials') if r['id'] == spec['familyId'])['density']


RHO = density('sa-516-70')  # plate form default: every element
ALLOW = 0.10  # maturity preliminary
WATER = 1000.0

# ── Inputs (case.json), m; all ID basis ───────────────────────────────────────────────────────────────────
ID, T, SF = 1.600, 0.010, 0.040  # every element: ID 1600, t 10; heads 2:1 ellipsoidal with sf 40
L_LOW, L_UP = 3.000, 2.500  # lower and upper shells
LEVEL_LOW, RHO_LOW = 2.000, 900.0  # whole-vessel liquid, level from the bottom tangent line
PCT_UP, RHO_UP = 0.40, 700.0  # upper shell alone (per-element liquid), 40 % of its length

a, b = ID / 2, ID / 4  # dish semi-axes 0.8, 0.4
DM = ID + T

# 2:1 dish solid: ∫ area of the dish offset s outward, 0 … t = A0 t + M t² + 2π t³/3 (as drum-horizontal-cs)
ecc = sqrt(1 - b**2 / a**2)
A0 = pi * a**2 + pi * b**2 / (2 * ecc) * log((1 + ecc) / (1 - ecc))
c = sqrt(a**2 - b**2)
M = pi * (b + a**2 / c * asin(c / a))
dish_v = A0 * T + M * T**2 + 2 * pi * T**3 / 3
head_kg = (dish_v + pi * DM * SF * T) * RHO

lines = {
    'bottom head': head_kg,
    'shell lower': pi * DM * L_LOW * T * RHO,
    'intermediate head': head_kg,
    'shell upper': pi * DM * L_UP * T * RHO,
    'top head': head_kg,
}
steel = sum(lines.values())

# ── Elevations from the bottom tangent line (KERNEL §16.8): a head after the first faces up (sf, then dish);
#    the next element starts at its OUTSIDE apex, b + t past its tangent line (ADR-0099).
dish = pi * ID**3 / 24  # 2:1 dish inside volume = (2/3)π a² b
area = pi * a**2
z_mid_tl = SF + L_LOW + SF  # 3.080: intermediate head's tangent line
z_up = z_mid_tl + b + T  # 3.490: upper shell starts
z_top_tl = z_up + L_UP + SF  # 6.030: top tangent line


def cap(z):
    """2:1 dish filled from the apex to z: π a² z² (3b − z)/(3 b²)."""
    z = max(0.0, min(b, z))
    return pi * a**2 * z**2 * (3 * b - z) / (3 * b**2)


def volume(y):
    """Every space below level y: lower compartment (bottom dish, sf + shell + sf, intermediate dish) and upper
    compartment (shell + sf, top dish)."""
    v = cap(y + b)  # bottom dish, apex at −b
    v += area * max(0.0, min(z_mid_tl, y))  # 0 … 3.080
    v += dish - cap(b - (y - z_mid_tl)) if y > z_mid_tl else 0.0  # intermediate dish, concave side down
    v += area * max(0.0, min(z_top_tl, y) - z_up)  # 3.490 … 6.030
    v += dish - cap(b - (y - z_top_tl)) if y > z_top_tl else 0.0
    return v


v_full = volume(z_top_tl + b)
v_low = volume(LEVEL_LOW)
v_up = area * PCT_UP * L_UP  # the upper shell alone, levels 0 … 2.500 from its own bottom
assert abs(v_full - pi * (3 * ID**3 / 24 + 0.64 * (L_LOW + L_UP + 3 * SF))) < 1e-12  # 4.1088π, README §2
liquid = v_low * RHO_LOW + v_up * RHO_UP
water = v_full * WATER

w = {
    'fabricationKg': steel * (1 + ALLOW),
    'emptyKg': steel * (1 + ALLOW),
    'operatingKg': steel * (1 + ALLOW) + liquid,
    'shopHydroKg': steel * (1 + ALLOW) + water,
    'siteHydroKg': steel * (1 + ALLOW) + water,
}

if __name__ == '__main__':
    print(f'A0 = {A0:.6f} m², M = {M:.6f} m, dish solid {dish_v:.8f} m³, head {head_kg:.4f} kg')
    for name, v in lines.items():
        print(f'{name:20s} {v:12.4f} kg')
    print(f'steel {steel:.4f} kg; elevations: mid TL {z_mid_tl:.3f}, upper shell {z_up:.3f}, top TL {z_top_tl:.3f} m')
    print(f'full {v_full:.6f} m³ ({v_full / pi:.6f}π); lower liquid {v_low:.6f} m³ ({v_low / pi:.6f}π); '
          f'upper liquid {v_up:.6f} m³ ({v_up / pi:.6f}π)')
    print(f'liquids {v_low * RHO_LOW:.3f} + {v_up * RHO_UP:.3f} kg; test water {water:.3f} kg')
    for name, v in w.items():
        print(f'{name:16s} {v:12.2f}')
