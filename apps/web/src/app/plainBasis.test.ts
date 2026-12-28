import { describe, expect, it } from 'vitest';
import { plainBasis } from './plainBasis';

const ID = '88b94aa4-8a7f-4cf7-87d2-d9af9dcef1f0';

describe('plainBasis: the basis as a screen shows it (ADR-0146)', () => {
  it('names the table and the row, without the id and the version', () => {
    expect(
      plainBasis(
        'neck: pipe NPS 6 SCH 40 (OD 168.275 × 7.112) × 212 L, SA-106 Gr.B, ρ 7850, 28.27 kg/m → 5.993 kg ' +
          '[pipe.b36 v1.0.0 row 6|40]; flange: fixed 11.79 kg [flange.texasflange v1.0.0 row 6|150|WN]; ' +
          'cutout: plate-circle Ø168.275 × t 12 mm, ρ 7850 → 2.095 kg × -1 = -2.095 kg ⇒ 15.69 kg',
      ),
    ).toBe(
      'neck: pipe NPS 6 SCH 40 (OD 168.275 × 7.112) × 212 L, SA-106 Gr.B, ρ 7850, 28.27 kg/m → 5.993 kg ' +
        '[pipe table: 6 / 40]; flange: 11.79 kg [flange table: 6 / 150 / WN]; ' +
        'cutout: round plate Ø168.275 × t 12 mm, ρ 7850 → 2.095 kg × -1 = -2.095 kg · total 15.69 kg',
    );
  });

  it('says whose value it is when the engineer changed the table', () => {
    expect(plainBasis('fixed 12 kg [flange.texasflange v1.0.0 row 6|150|WN (project override)]')).toBe(
      '12 kg [flange table: 6 / 150 / WN, value of this project]',
    );
    expect(plainBasis('fixed 12 kg [flange.mine row 6|150|WN (library override)]')).toBe(
      '12 kg [flange table: 6 / 150 / WN, your value]',
    );
  });

  it('puts several tables and our own row names into words', () => {
    expect(plainBasis('4 kg [section.is v1.1.0 row ISMC 150; heads.blank v1.0.0 row HEAD-ELLIP]')).toBe(
      '4 kg [section table: ISMC 150; head blank table: 2:1 ellipsoidal]',
    );
  });

  it('drops item ids and writes piece names as words', () => {
    expect(
      plainBasis(
        `displaced: displaced by ${ID}:tubes 1.9 m³, ${ID}:tie-rods 0.009 m³, ${ID}:roof:columns 2 m³`,
      ),
    ).toBe('displaced: displaced by tubes 1.9 m³, tie rods 0.009 m³, roof columns 2 m³');
    expect(plainBasis('returnBend: 2 kg; closure-top: 3 kg; p2: plate-rect 5 × 5 × t 2 mm')).toBe(
      'return bend: 2 kg; closure top: 3 kg; plate 5 × 5 × t 2 mm',
    );
  });

  it('names the stress table in a thickness calculation', () => {
    expect(
      plainBasis('S 138 MPa (SA-516-70 at 100 °C, stress.sec2d-small v1.1.0 (project override): row 200F)'),
    ).toBe('S 138 MPa (SA-516-70 at 100 °C, allowable stress table, value of this project: row 200F)');
  });

  it('leaves a text with nothing to change as it is, numbers above all', () => {
    const text = 'cylinder Ø2000 ID × 5900 L × t 12 mm (Dm 2012), SA-516 Gr.70, ρ 7850 → 3,513 kg';
    expect(plainBasis(text)).toBe(text);
  });
});
