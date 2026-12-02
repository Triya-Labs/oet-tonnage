# custom-lump

A Custom equipment (PRD §11, ADR-0081), the template for items with no builder: air cooler **AC-101**, 4 bays, from a vendor budget quote. No elements, nozzles or supports: the body is a lump weight per bucket and the equipment is tagged maturity **datasheet** (the template's default, allowance 18 % on every category, KERNEL §9). `hand_calc.py` does the arithmetic without the kernel (`python3 -B hand_calc.py`); every number below comes from it. No dataset value is used.

## Inputs (case.json)

| Bucket | Lump, kg | Source of the figure |
| --- | --- | --- |
| Fabrication | 14 200 | vendor dry weight |
| Empty | 14 200 | same as fabrication (nothing is added or left out before shipping) |
| Operating | 15 650 | dry + 1 450 kg process fluid |
| Shop hydrotest | 17 100 | dry + 2 900 kg test water |
| Site hydrotest | 17 100 | same as the shop test |

## Calculation (KERNEL §16.2, §9)

The kernel turns each lump into one `fixed` line in its own bucket (category `loose`); a bucket with no lump has no line. The maturity allowance of the `loose` row for Datasheet (0.18) is added per bucket: total = lump × 1.18.

| Bucket | Modelled | Allowance 18 % | Total |
| --- | --- | --- | --- |
| Fabrication | 14 200.00 | 2 556.00 | **16 756.00** |
| Empty | 14 200.00 | 2 556.00 | **16 756.00** |
| Operating | 15 650.00 | 2 817.00 | **18 467.00** |
| Shop hydrotest | 17 100.00 | 3 078.00 | **20 178.00** |
| Site hydrotest | 17 100.00 | 3 078.00 | **20 178.00** |

Tolerance ±0.5 %. The case checks the template's body and the allowance on lump lines; it adds no physics, so it is not a check of any formula beyond the allowance.
