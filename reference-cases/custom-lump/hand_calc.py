"""Independent hand calculation for reference-cases/custom-lump (see README.md).

A Custom equipment weighs nothing but the lump weight typed per bucket (KERNEL §16.2); the only arithmetic is the
maturity allowance of KERNEL §9. It does not import the kernel and reads no dataset. Run: python3 -B hand_calc.py
"""
import json
from pathlib import Path

# Inputs (case.json), kg per bucket: the vendor's dry weight, dry + process fluid, dry + test water.
LUMP = {'fabrication': 14200, 'empty': 14200, 'operating': 15650, 'shopHydro': 17100, 'siteHydro': 17100}
# KERNEL §9 default matrix for maturity Datasheet, category `loose` (the lump lines' category): 18 %.
ALLOWANCE = 0.18

total = {b: round(kg * (1 + ALLOWANCE), 2) for b, kg in LUMP.items()}
for b, kg in LUMP.items():
    print(f'{b:11s} {kg:9.2f} + {kg * ALLOWANCE:8.2f} = {total[b]:9.2f}')

expected = json.loads((Path(__file__).parent / 'expected.json').read_text())
for b, kg in total.items():
    assert abs(expected[f'{b}Kg'] - kg) < 0.005, (b, expected[f'{b}Kg'], kg)
print('expected.json matches')
