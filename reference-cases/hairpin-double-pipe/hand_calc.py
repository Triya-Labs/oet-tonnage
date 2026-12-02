"""Independent hand calculation for reference-cases/hairpin-double-pipe (see README.md).

Plain arithmetic from docs/KERNEL.md §1 (pipe kg/m, annulus plate), §3 (bolting solids), §16.9 (piping runs,
flanges, closures), §16.13 (hairpin sides), §8 (liquids, test water) and §9 (allowance); it does not import the
kernel. Every dataset value (densities, pipe OD and wall, fitting, flange and bolting rows) is read from the vendored
datasets/, never typed in. Run: python3 -B hand_calc.py
"""
import json
from math import pi, sqrt
from pathlib import Path

DATASETS = Path(__file__).resolve().parents[2] / 'datasets'
CASE = json.loads((Path(__file__).resolve().parent / 'case.json').read_text())


def rows(name):
    d = json.loads((DATASETS / f'{name}.json').read_text())
    return [dict(zip(d['columns'], r)) for r in d['rows']]


def row(name, **key):
    return next(r for r in rows(name) if all(r[k] == v for k, v in key.items()))


def density(spec_id):
    spec = row('materials', id=spec_id)
    return spec['density'] or row('materials', id=spec['familyId'])['density']


def nps_label(nps):
    return str(int(nps)) if float(nps).is_integer() else str(nps)


def pipe(nps, sch):
    r = row('pipe.b36', nps=nps_label(nps), schedule=sch)
    return r['odMm'], r['wallMm']


def fitting_kg(kind, nps, sch):
    return row('fitting.b169', kind=kind, nps=nps_label(nps), schedule=sch)['massKg']


def flange_kg(nps, cls, typ):
    return row('flange.texasflange', nps=nps_label(nps), cls=cls, type=typ)['massKg']


FORMS = CASE['settings']['formDefaults']
RHO_PIPE = density(FORMS['pipe'])
RHO_PLATE = density(FORMS['plate'])
RHO_BOLT = density(FORMS['bolting'])
RHO_CAT = 7850  # catalogue steel density: B36.10M 0.0246615 = π × ρ × 1e-6 → ρ = 7850.0 (KERNEL §1)
ALLOW = 0.10  # maturity preliminary: 10 % on the piping category (KERNEL §9 default matrix); liquids 0 %
WATER = CASE['settings']['testWaterDensity']
MM2, MM3 = 1e-6, 1e-9

EQ = CASE['equipment'][0]
RUNS = {r['id']: r for r in EQ['piping']}
INNER, OUTER, ANN = EQ['piping']
LIQ = {l['side']: l['density'] for l in EQ['liquids']}

L = {}  # line -> modelled kg


def kg_per_m(nps, sch):
    od, t = pipe(nps, sch)
    return pi * RHO_PIPE * (od - t) * t * MM2


def bolting_set_kg(nps, cls):
    """One flanged joint's bolting: count studs π/4·d²·L and 2·count heavy hex nuts (√3/2·AF² − π/4·d²)·H."""
    b = row('bolting.b165', nps=nps_label(nps), cls=cls)
    d, ln, af, h, n = b['boltDiaMm'], b['studLenMm'], b['nutAfMm'], b['nutHMm'], b['count']
    stud = pi / 4 * d * d * ln
    nut = (sqrt(3) / 2 * af * af - pi / 4 * d * d) * h
    return (n * stud + 2 * n * nut) * MM3 * RHO_BOLT


def run_kg(r):
    nps, sch = r['nps'], r['schedule']
    kg = kg_per_m(nps, sch) * r['length'] / 1000
    fits = r.get('fittings', {})
    for kind in ('elbow90', 'elbow45', 'tee', 'cap', 'returnBend'):
        if fits.get(kind):
            kg += fits[kind] * fitting_kg(kind, nps, sch)
    if 'flange' in r:
        f = flange_kg(nps, r['flange']['cls'], r['flange']['type'])
        kg += fits.get('flange', 0) * f
        kg += fits.get('flangePair', 0) * (2 * f + bolting_set_kg(nps, r['flange']['cls']))
    if 'closures' in r:
        od, _ = pipe(nps, sch)
        inner_od = pipe(RUNS[r['annulusOf']]['nps'], RUNS[r['annulusOf']]['schedule'])[0]
        ring = pi / 4 * (od * od - inner_od * inner_od) * r['closures']['thickness']
        kg += r['closures']['count'] * ring * MM3 * RHO_PLATE
    return kg


for r in EQ['piping']:
    L[r['label']] = run_kg(r)

# ── Sides (KERNEL §16.13): bores, the annulus, and the bends' share by the catalogue weight ─────────────
VOL = {'shell': 0.0, 'tube': 0.0}
for r in EQ['piping']:
    od, t = pipe(r['nps'], r['schedule'])
    bore = od - 2 * t
    inner_od = pipe(RUNS[r['annulusOf']]['nps'], RUNS[r['annulusOf']]['schedule'])[0] if 'annulusOf' in r else 0
    a_fluid = pi / 4 * (bore**2 - inner_od**2)
    a_metal = pi / 4 * (od**2 - bore**2)
    v = a_fluid * r['length'] * MM3
    for kind in ('elbow90', 'elbow45', 'returnBend'):
        n = r.get('fittings', {}).get(kind, 0)
        if n:
            v += n * fitting_kg(kind, r['nps'], r['schedule']) / RHO_CAT * a_fluid / a_metal
    VOL[r['side']] += v

liquid = VOL['tube'] * LIQ['tube'] + VOL['shell'] * LIQ['shell']
water = (VOL['tube'] + VOL['shell']) * WATER

STEEL = sum(L.values())
steel_total = STEEL * (1 + ALLOW)
fabrication = empty = steel_total
operating = steel_total + liquid
shop_hydro = site_hydro = steel_total + water

if __name__ == '__main__':
    print(f'rho pipe {RHO_PIPE}, plate {RHO_PLATE}, bolting {RHO_BOLT}')
    for r in EQ['piping']:
        od, t = pipe(r['nps'], r['schedule'])
        print(f"NPS {r['nps']} SCH {r['schedule']}: OD {od} x t {t}, {kg_per_m(r['nps'], r['schedule']):.4f} kg/m")
    print(f"return bend 2|40 {fitting_kg('returnBend', 2, '40')} kg; flange 2|150|WN {flange_kg(2, 150, 'WN')} kg;"
          f' bolting set 2|150 {bolting_set_kg(2, 150):.4f} kg')
    for k, v in L.items():
        print(f'{k:32s} {v:12.4f}')
    print(f'steel {STEEL:.4f} x {1 + ALLOW:.2f} = {steel_total:.4f}')
    print(f"tube side {VOL['tube']:.6f} m3 x {LIQ['tube']} = {VOL['tube'] * LIQ['tube']:.4f} kg")
    print(f"shell side {VOL['shell']:.6f} m3 x {LIQ['shell']} = {VOL['shell'] * LIQ['shell']:.4f} kg")
    print(f"test water ({VOL['tube']:.6f} + {VOL['shell']:.6f}) x {WATER} = {water:.4f} kg")
    for k, v in [
        ('fabricationKg', fabrication),
        ('emptyKg', empty),
        ('operatingKg', operating),
        ('shopHydroKg', shop_hydro),
        ('siteHydroKg', site_hydro),
    ]:
        print(f'{k:14s} {v:14.2f}')
