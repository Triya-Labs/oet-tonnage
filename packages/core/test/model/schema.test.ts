/* eslint-disable @typescript-eslint/no-explicit-any -- tests mutate fixture copies freely to build invalid documents */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AllowanceMatrixSchema,
  AttachmentItemSchema,
  BODY_KIND_BY_TYPE,
  LEGACY_BODY_KINDS,
  CATEGORIES,
  CURRENT_SCHEMA_VERSION,
  EquipmentSchema,
  EvaluatedLineSchema,
  InternalItemSchema,
  NozzleRowSchema,
  PartSchema,
  PrimitiveSchema,
  ProjectDocSchema,
  ProjectSettingsSchema,
  RULE_ROWS,
  RuleMatrixSchema,
  SnapshotSchema,
} from '../../src/index';

const FIXTURE_URL = new URL(
  `../../../../reference-cases/fixtures/schema/v${CURRENT_SCHEMA_VERSION}/project.json`,
  import.meta.url,
);

/** A fresh deep copy of the archived current-version fixture for each test to mutate. */
function fixture(): Record<string, any> {
  return JSON.parse(readFileSync(FIXTURE_URL, 'utf8')) as Record<string, any>;
}

function paths(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((i) => i.path.map(String).join('.'));
}

describe('ProjectDocSchema on the archived current-version fixture', () => {
  it('accepts the fixture', () => {
    const r = ProjectDocSchema.safeParse(fixture());
    expect(paths(r)).toEqual([]);
    expect(r.success).toBe(true);
  });

  it('round-trips through JSON unchanged (parse → stringify → parse)', () => {
    const once = ProjectDocSchema.parse(fixture());
    const twice = ProjectDocSchema.parse(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
    // Nothing the fixture holds is dropped by the schema (no stripped keys).
    expect(once).toEqual(fixture());
  });

  it('pins schemaVersion to the current version', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(3); // v3: part instance material, nozzle size/class 0 (ADR-0117, ADR-0118)
    for (const v of [2, 4]) {
      const doc = fixture();
      doc.schemaVersion = v;
      expect(paths(ProjectDocSchema.safeParse(doc))).toEqual(['schemaVersion']);
    }
  });

  it('rejects null for optional fields (optional fields are omitted, never null)', () => {
    const doc = fixture();
    doc.client = null;
    expect(paths(ProjectDocSchema.safeParse(doc))).toEqual(['client']);
  });

  it('rejects ids that are not canonical UUIDs', () => {
    const doc = fixture();
    doc.id = 'project-1';
    doc.equipment[0].id = '01937A00-0000-7000-8000-000000000064';
    expect(paths(ProjectDocSchema.safeParse(doc))).toEqual(['id', 'equipment.0.id']);
  });

  it('rejects timestamps that are not ISO 8601 date-times', () => {
    const doc = fixture();
    doc.createdAt = '20/11/2026';
    expect(paths(ProjectDocSchema.safeParse(doc))).toEqual(['createdAt']);
  });
});

describe('EquipmentSchema', () => {
  const drum = (): Record<string, any> => fixture().equipment[0];

  it('requires qty to be an integer ≥ 1', () => {
    for (const qty of [0, 1.5, -1]) {
      const e = drum();
      e.qty = qty;
      expect(paths(EquipmentSchema.safeParse(e))).toEqual(['qty']);
    }
  });

  it('maps every equipment type to one body kind', () => {
    expect(BODY_KIND_BY_TYPE).toEqual({
      'vessel-vertical': 'vessel',
      'vessel-horizontal': 'vessel',
      sphere: 'vessel',
      silo: 'vessel',
      reactor: 'vessel',
      exchanger: 'exchanger',
      hairpin: 'vessel',
      tank: 'tank',
      custom: 'custom',
    });
  });

  it('a hairpin takes a vessel body (ADR-0087) and still accepts the exchanger body written before it', () => {
    const e = drum();
    e.type = 'hairpin';
    expect(EquipmentSchema.safeParse(e).success).toBe(true);
    expect(LEGACY_BODY_KINDS).toEqual({ hairpin: ['exchanger'] });
    const legacy = { ...fixture().equipment[2]!, type: 'hairpin' as const };
    expect(EquipmentSchema.parse(legacy).body.kind).toBe('exchanger');
    const t = drum();
    t.type = 'hairpin';
    t.body = { kind: 'tank' } as never;
    expect(EquipmentSchema.safeParse(t).success).toBe(false);
  });

  it('rejects a body whose kind does not match the equipment type', () => {
    const e = drum();
    e.type = 'tank';
    expect(paths(EquipmentSchema.safeParse(e))).toEqual(['body.kind']);
  });

  it('rejects a vessel-vertical whose body is horizontal', () => {
    const e = drum();
    e.type = 'vessel-vertical';
    expect(paths(EquipmentSchema.safeParse(e))).toEqual(['body.orientation']);
  });

  it('keeps exchanger-only fields (the body union is discriminated, not first-match)', () => {
    const ex = fixture().equipment[2];
    const parsed = EquipmentSchema.parse(ex);
    expect(parsed.body.kind).toBe('exchanger');
    if (parsed.body.kind === 'exchanger') {
      expect(parsed.body.tubes.countEstimated).toBe(236);
      expect(parsed.body.tema).toEqual({ front: 'B', shell: 'E', rear: 'U' });
    }
  });

  it('rejects negative dimensions on elements', () => {
    const e = drum();
    e.body.elements[1].thickness = -12;
    expect(paths(EquipmentSchema.safeParse(e))).toEqual(['body.elements.1.thickness']);
  });

  it('rejects an unknown element type', () => {
    const e = drum();
    e.body.elements[0].type = 'head-conical';
    expect(paths(EquipmentSchema.safeParse(e))).toEqual(['body.elements.0.type']);
  });

  it('accepts level fractions 0…1 and rejects percentages typed as whole numbers', () => {
    const e = drum();
    e.liquids = [{ levelPct: 1, density: 1000 }];
    expect(EquipmentSchema.safeParse(e).success).toBe(true);
    e.liquids = [{ levelPct: 50, density: 1000 }];
    expect(paths(EquipmentSchema.safeParse(e))).toEqual(['liquids.0.levelPct']);
  });

  it('rejects a liquid that gives both a level in mm and a level fraction', () => {
    const e = drum();
    e.liquids = [{ levelMm: 1000, levelPct: 0.5, density: 1000 }];
    expect(paths(EquipmentSchema.safeParse(e))).toEqual(['liquids.0']);
  });

  it('accepts partial rule-matrix overrides per row', () => {
    const e = drum();
    expect(EquipmentSchema.parse(e).settingsOverride?.ruleMatrix).toEqual({
      insulation: { fabrication: false, empty: true, operating: true, shopHydro: false, siteHydro: true },
    });
  });

  it('accepts per-cell allowance overrides and rejects unknown categories', () => {
    const e = drum();
    expect(EquipmentSchema.parse(e).allowanceOverride).toEqual({ nozzle: { preliminary: 0.05 } });
    e.allowanceOverride = { nozzles: { preliminary: 0.05 } };
    expect(EquipmentSchema.safeParse(e).success).toBe(false);
  });

  it('does not take allowance matrix or form defaults inside settingsOverride (they have their own fields)', () => {
    const e = drum();
    e.settingsOverride = { allowanceMatrix: {} };
    // Unknown keys are stripped, so the override parses to nothing rather than shadowing allowanceOverride.
    expect(EquipmentSchema.parse(e).settingsOverride).toEqual({});
  });
});

describe('NozzleRowSchema', () => {
  const row = (): Record<string, any> => fixture().equipment[0].nozzles[0];

  it('accepts pad as omitted (rule default), false (no pad) or an object (overrides)', () => {
    const r = row();
    expect(NozzleRowSchema.safeParse(r).success).toBe(true);
    expect(NozzleRowSchema.safeParse({ ...r, pad: false }).success).toBe(true);
    expect(NozzleRowSchema.safeParse({ ...r, pad: { od: 400 } }).success).toBe(true);
    expect(NozzleRowSchema.safeParse({ ...r, pad: true }).success).toBe(false);
  });

  it('rejects an unknown flange type and a zero qty', () => {
    expect(paths(NozzleRowSchema.safeParse({ ...row(), flangeType: 'RF' }))).toEqual(['flangeType']);
    expect(paths(NozzleRowSchema.safeParse({ ...row(), qty: 0 }))).toEqual(['qty']);
  });

  it('rejects an empty schedule', () => {
    expect(paths(NozzleRowSchema.safeParse({ ...row(), schedule: '' }))).toEqual(['schedule']);
  });
});

describe('InternalItemSchema and AttachmentItemSchema', () => {
  it('discriminates internals by kind and keeps kind-specific fields', () => {
    const trays = fixture().equipment[1].internals[0];
    const parsed = InternalItemSchema.parse(trays);
    expect(parsed.kind).toBe('trays');
    if (parsed.kind === 'trays') expect(parsed.count).toBe(27);
    expect(InternalItemSchema.safeParse({ ...trays, kind: 'baffle' }).success).toBe(false);
  });

  it('requires exactly one of part or loose on an attachment', () => {
    const [lug, loose] = fixture().equipment[0].attachments;
    expect(AttachmentItemSchema.safeParse(lug).success).toBe(true);
    expect(AttachmentItemSchema.safeParse(loose).success).toBe(true);
    expect(AttachmentItemSchema.safeParse({ id: lug.id }).success).toBe(false);
    expect(AttachmentItemSchema.safeParse({ ...lug, loose: loose.loose }).success).toBe(false);
  });
});

describe('ProjectSettingsSchema', () => {
  const settings = (): Record<string, any> => fixture().settings;

  it('rule matrix has one row per category plus tray-site', () => {
    expect(RULE_ROWS).toEqual([...CATEGORIES, 'tray-site']);
    expect(CATEGORIES).toHaveLength(18);
    expect(RuleMatrixSchema.safeParse(settings().ruleMatrix).success).toBe(true);
  });

  it('rejects a rule matrix with a missing row', () => {
    const m = settings().ruleMatrix;
    delete m['tray-site'];
    expect(RuleMatrixSchema.safeParse(m).success).toBe(false);
  });

  it('rejects allowance fractions outside 0…1', () => {
    const m = settings().allowanceMatrix;
    m.pressure.datasheet = 18; // 18 % typed as a whole number
    expect(paths(AllowanceMatrixSchema.safeParse(m))).toEqual(['pressure.datasheet']);
  });

  it('requires the projection table to be non-empty and strictly ascending by maxNps', () => {
    const s = settings();
    s.projectionTable = [
      { maxNps: 12, projectionMm: 200 },
      { maxNps: 12, projectionMm: 250 },
    ];
    expect(paths(ProjectSettingsSchema.safeParse(s))).toEqual(['projectionTable']);
    s.projectionTable = [];
    expect(paths(ProjectSettingsSchema.safeParse(s))).toEqual(['projectionTable']);
  });

  it('requires the plate series to be strictly ascending and positive', () => {
    const s = settings();
    s.plateSeriesMm = [6, 10, 8];
    expect(paths(ProjectSettingsSchema.safeParse(s))).toEqual(['plateSeriesMm']);
  });

  it('requires fixedMm when the pad rule thickness mode is fixed', () => {
    const s = settings();
    s.padRule = { odFactor: 2, thicknessMode: 'fixed' };
    expect(paths(ProjectSettingsSchema.safeParse(s))).toEqual(['padRule.fixedMm']);
    s.padRule = { odFactor: 2, thicknessMode: 'fixed', fixedMm: 10 };
    expect(ProjectSettingsSchema.safeParse(s).success).toBe(true);
  });

  it('requires a form default and a scrap fraction for every material form', () => {
    const s = settings();
    delete s.formDefaults.casting;
    delete s.scrapPct.fitting;
    expect(paths(ProjectSettingsSchema.safeParse(s)).sort()).toEqual([
      'formDefaults.casting',
      'scrapPct.fitting',
    ]);
  });
});

describe('PrimitiveSchema', () => {
  it('accepts numbers, expressions, labels and point lists as params', () => {
    const r = PrimitiveSchema.safeParse({
      id: 'p',
      kind: 'revolve',
      params: {
        profile: [
          [0, 0],
          ['R', 'H/2'],
        ],
        sweepDeg: 360,
        t: 't',
        basis: 'ID',
      },
      qty: 1,
    });
    expect(r.success).toBe(true);
  });

  it('accepts negative qty (holes) and rejects non-finite numbers', () => {
    const base = { id: 'h', kind: 'plate-circle', params: { d: 100, t: 10 } };
    expect(PrimitiveSchema.safeParse({ ...base, qty: -2 }).success).toBe(true);
    expect(paths(PrimitiveSchema.safeParse({ ...base, qty: Number.POSITIVE_INFINITY }))).toEqual(['qty']);
    expect(paths(PrimitiveSchema.safeParse({ ...base, qty: 1, params: { d: Number.NaN } }))).toEqual([
      'params.d',
    ]);
  });

  it('rejects an unknown primitive kind', () => {
    expect(PrimitiveSchema.safeParse({ id: 'x', kind: 'sphere', params: {}, qty: 1 }).success).toBe(false);
  });
});

describe('PartSchema', () => {
  const part = (): Record<string, any> => fixture().scoped.parts[0];

  it('accepts the fixture part', () => {
    expect(PartSchema.safeParse(part()).success).toBe(true);
  });

  it('requires a semver version', () => {
    expect(paths(PartSchema.safeParse({ ...part(), version: '1.0' }))).toEqual(['version']);
  });

  it('requires input names to be identifiers and unique', () => {
    const p = part();
    p.inputs[1].name = 'shell ID';
    expect(paths(PartSchema.safeParse(p))).toEqual(['inputs.1.name']);
    const q = part();
    q.inputs[1].name = 'NPS';
    expect(paths(PartSchema.safeParse(q))).toEqual(['inputs']);
  });

  it('rejects an unknown binding', () => {
    const p = part();
    p.inputs[0].binding = 'nozzle.OD';
    expect(paths(PartSchema.safeParse(p))).toEqual(['inputs.0.binding']);
  });
  it('accepts a part primitive qty that is an expression (v2), but not on a plain primitive', () => {
    const p = part();
    p.primitives[0].qty = '2*t';
    expect(PartSchema.safeParse(p).success).toBe(true);
    p.primitives[0].qty = '';
    expect(paths(PartSchema.safeParse(p))).toEqual(['primitives.0.qty']);
    // Line items (builders, expanded parts) keep a numeric qty.
    expect(paths(PrimitiveSchema.safeParse({ ...part().primitives[0], qty: 'n' }))).toEqual(['qty']);
  });
});

describe('EvaluatedLineSchema and SnapshotSchema', () => {
  const snapshot = (): Record<string, any> => fixture().snapshots[0];

  it('accepts the fixture snapshot and its evaluated line', () => {
    expect(SnapshotSchema.safeParse(snapshot()).success).toBe(true);
    expect(EvaluatedLineSchema.safeParse(snapshot().result.lines[0]).success).toBe(true);
  });

  it('rejects a negative finishedKg (line mass is floored at 0 with a diagnostic, KERNEL §1)', () => {
    const line = snapshot().result.lines[0];
    line.finishedKg = -1;
    expect(paths(EvaluatedLineSchema.safeParse(line))).toEqual(['finishedKg']);
  });

  it('requires contentHash as sha256-<64 lowercase hex>', () => {
    expect(paths(SnapshotSchema.safeParse({ ...snapshot(), contentHash: 'abc' }))).toEqual(['contentHash']);
  });

  it('keeps result fields added later by evaluate/ (result is loose until M1.10 fixes it)', () => {
    const s = snapshot();
    s.result.cgMm = 1234;
    expect((SnapshotSchema.parse(s).result as Record<string, unknown>).cgMm).toBe(1234);
  });
});
