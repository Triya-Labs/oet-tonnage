"""Independent hand calculation for reference-cases/silo-hopper (see README.md).

Plain arithmetic from docs/KERNEL.md §1 (cone, cylinder, pipe, plate), §2 (flat head, vertical partial volumes:
a frustum below a level), §4 (legs: the builtin.leg-set part), §8 (stored material, test water) and §9 (allowance);
it does not import the kernel. Every dataset value (steel density, pipe OD and wall, the leg-set part's primitives)
is read from the vendored datasets/, never typed in. Run: python3 -B hand_calc.py
"""
import json
from math import pi, radians, sqrt, tan
from pathlib import Path

DATASETS = Path(__file__).resolve().parents[2] / 'datasets'


def rows(name):
    d = json.loads((DATASETS / f'{name}.json').read_text())
    return [dict(zip(d['columns'], r)) for r in d['rows']]


def row(name, key, col):
    return next(r for r in rows(name) if r[col] == key)


def density(spec_id):
    spec = row('materials', spec_id, 'id')
    return spec['density'] or row('materials', spec['familyId'], 'id')['density']


def pipe(nps, schedule):
    r = next(r for r in rows('pipe.b36') if r['nps'] == str(nps) and r['schedule'] == schedule)
    return r['odMm'], r['wallMm']


RHO_PLATE = density('sa-516-70')  # plate form default: cone, shell, roof, leg base plates
RHO_PIPE = density('sa-106-b')  # pipe form default: legs, bracing
ALLOW = 0.10  # maturity preliminary: 10 % on every steel category (KERNEL §9 default matrix); liquids 0 %
WATER = 1000.0  # testWaterDensity
MM3 = 1e-9

# The leg-set part: legs and bracing are Sch 40 pipe, base plates square plates (datasets/parts/leg-set.json).
LEG_PART = json.loads((DATASETS / 'parts' / 'leg-set.json').read_text())
LEG_SCHEDULE = next(p for p in LEG_PART['primitives'] if p['id'] == 'leg')['params']['schedule']
BRACE_SCHEDULE = next(p for p in LEG_PART['primitives'] if p['id'] == 'brace')['params']['schedule']

# ── Inputs (case.json), mm ─────────────────────────────────────────────────────────────────────────────
D = 4000.0  # inside diameter of the cylinder and the hopper top
OUTLET = 400.0  # hopper outlet ID
ANGLE = 60.0  # hopper wall from horizontal
CONE_T, SHELL_T, ROOF_T = 10.0, 8.0, 6.0
CYL_L = 8000.0
N_LEGS, L_LEG, NPS_LEG, A_BASE, T_BASE, L_BRACE, NPS_BRACE = 4, 5200.0, 8, 300.0, 20.0, 12000.0, 3
LEVEL, BULK = 10000.0, 1200.0  # stored material: fill level from the outlet, bulk density kg/m³

# ── Steel ──────────────────────────────────────────────────────────────────────────────────────────────
H = (D - OUTLET) / 2 * tan(radians(ANGLE))  # hopper height = 1800 tan 60° = 3117.691 mm
slant = sqrt(H**2 + ((D - OUTLET) / 2) ** 2)  # = 1800 / cos 60° = 3600 mm
Dm_cone = (D + OUTLET) / 2 + CONE_T  # ID basis: mean diameter = (d1 + d2)/2 + t (KERNEL §1 cone)
cone = pi * Dm_cone * slant * CONE_T * MM3 * RHO_PLATE
shell = pi * (D + SHELL_T) * CYL_L * SHELL_T * MM3 * RHO_PLATE
roof = pi / 4 * D**2 * ROOF_T * MM3 * RHO_PLATE  # flat head: a plate π/4·D² × t (KERNEL §2.1)

od, w = pipe(NPS_LEG, LEG_SCHEDULE)
kgm_leg = pi * RHO_PIPE * (od - w) * w * 1e-6  # KERNEL §1 pipe kg/m
od_b, w_b = pipe(NPS_BRACE, BRACE_SCHEDULE)
kgm_brace = pi * RHO_PIPE * (od_b - w_b) * w_b * 1e-6
legs = N_LEGS * L_LEG / 1000 * kgm_leg
bases = N_LEGS * A_BASE * A_BASE * T_BASE * MM3 * RHO_PLATE
brace = L_BRACE / 1000 * kgm_brace
support = legs + bases + brace

steel = cone + shell + roof + support

# ── Stored material and test water (datum = the outlet, the start of the hopper) ─────────────────────────
r1, r2 = OUTLET / 2 / 1000, D / 2 / 1000  # m


def frustum(h_m, ra, rb):
    return pi * h_m * (ra * ra + ra * rb + rb * rb) / 3


hopper_v = frustum(H / 1000, r1, r2)  # 4.6141834π m³
# Cross-check by apex cones: the wall meets the axis a = 200 tan 60° below the outlet; V = π/9 ((a+H)³ − a³)
a = OUTLET / 2 * tan(radians(ANGLE)) / 1000
assert abs(hopper_v - pi / 3 / tan(radians(ANGLE)) ** 2 * ((a + H / 1000) ** 3 - a**3)) < 1e-12
cyl_area = pi * r2 * r2
stored_v = hopper_v + cyl_area * (LEVEL - H) / 1000
full_v = hopper_v + cyl_area * CYL_L / 1000  # the flat roof holds nothing
stored = stored_v * BULK
water = full_v * WATER

modelled = steel
allowance = ALLOW * steel
empty = modelled + allowance
expected = {
    'fabricationKg': empty,
    'emptyKg': empty,
    'operatingKg': empty + stored,
    'shopHydroKg': empty,  # shopFill none
    'siteHydroKg': empty + water,
}

if __name__ == '__main__':
    print(f'hopper H = {H:.4f} mm, slant = {slant:.4f} mm, Dm = {Dm_cone:.1f} mm')
    print(f'cone   {cone:12.4f} kg')
    print(f'shell  {shell:12.4f} kg')
    print(f'roof   {roof:12.4f} kg')
    print(f'legs   {legs:12.4f} kg  (NPS {NPS_LEG} Sch {LEG_SCHEDULE}: OD {od} × {w}, {kgm_leg:.4f} kg/m)')
    print(f'bases  {bases:12.4f} kg')
    print(f'brace  {brace:12.4f} kg  (NPS {NPS_BRACE} Sch {BRACE_SCHEDULE}: OD {od_b} × {w_b}, {kgm_brace:.4f} kg/m)')
    print(f'steel  {steel:12.4f} kg; allowance 10 % {allowance:.4f} kg')
    print(f'hopper volume {hopper_v:.6f} m³; stored {stored_v:.6f} m³ × {BULK:.0f} = {stored:.4f} kg')
    print(f'full volume {full_v:.6f} m³ × {WATER:.0f} = {water:.4f} kg')
    for k, v in expected.items():
        print(f'{k:14s} {v:12.2f}')
