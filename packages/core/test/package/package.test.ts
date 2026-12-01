// package/: deterministic zip, self-contained export, reading and integrity (docs/KERNEL.md §18.1–18.3, PRD §18).
// Weights are those of the snapshots test: E1 support 78.5 kg (library plate), spool 4.12125π kg after the pack
// (OD 110) and library (wall 5) overrides; E2 a 100 kg loose attachment.
import { strFromU8, strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  PACKAGE_PATHS,
  PartSchema,
  buildPackage,
  createEvaluationContext,
  evaluateProject,
  exportPackage,
  isSafePackagePath,
  issueRevision,
  landPackage,
  packageContentHash,
  readPackage,
  readZip,
  verifySnapshot,
  writeZip,
  type ExportPackageOptions,
  type PackageFileMap,
  type ProjectDoc,
} from '../../src/index';
import { PACK } from '../fixtures/parts';
import {
  E1,
  E2,
  LIB_OVERRIDE,
  LIB_PLATE,
  LIB_SPEC,
  PACK_OVERRIDE,
  PROFILE,
  RECIPIENT_ENV,
  SENDER_ENV,
  SUBCAT_A,
  senderProject,
  uid,
} from '../fixtures/package';

const IMG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const OPTS: ExportPackageOptions = {
  kind: 'project',
  exportedAt: '2026-12-03T10:00:00Z',
  appVersion: '0.1.0',
  sender: PROFILE,
  assets: { 'img-1': IMG },
};

/** The sender's project with rev A of E1 issued. */
function withRevision(): ProjectDoc {
  const r = issueRevision(createEvaluationContext(senderProject(), SENDER_ENV), E1, {
    id: uid('5001'),
    issuedAt: '2026-12-02T09:30:00Z',
    preparedBy: PROFILE,
    appVersion: '0.1.0',
  });
  if (!r.ok) throw new Error('issue failed');
  return r.project;
}

function built(project = withRevision(), opts: Partial<ExportPackageOptions> = {}) {
  const b = buildPackage(project, SENDER_ENV, { ...OPTS, ...opts });
  if (!b.ok) throw new Error(JSON.stringify(b.diagnostics));
  return b;
}

const jsonOf = (files: PackageFileMap, path: string): unknown => JSON.parse(strFromU8(files[path]!));

function exported(project = withRevision(), opts: Partial<ExportPackageOptions> = {}): Uint8Array {
  const r = exportPackage(project, SENDER_ENV, { ...OPTS, ...opts });
  if (!r.ok) throw new Error(JSON.stringify(r.diagnostics));
  return r.bytes;
}

function read(bytes: Uint8Array) {
  const r = readPackage(bytes);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r;
}

describe('writeZip / readZip', () => {
  const files: PackageFileMap = { 'b.json': strToU8('{"b":1}'), 'a/x.bin': new Uint8Array([0, 255, 7]) };

  it('round-trips files and is byte-for-byte deterministic whatever the insertion order', () => {
    const one = writeZip(files);
    const two = writeZip({ 'a/x.bin': files['a/x.bin']!, 'b.json': files['b.json']! });
    expect(Buffer.from(one).equals(Buffer.from(two))).toBe(true);
    const back = readZip(one);
    expect(back).toEqual({ ok: true, files, skipped: [] });
  });

  it('skips unsafe entry names', () => {
    const evil = zipSync({ '../evil.txt': strToU8('x'), 'ok.txt': strToU8('y'), 'dir/': new Uint8Array() });
    const r = readZip(evil);
    expect(r.ok && Object.keys(r.files)).toEqual(['ok.txt']);
    expect(r.ok && r.skipped).toEqual(['../evil.txt']);
  });

  it('refuses non-zip bytes and archives that expand past the limit', () => {
    expect(readZip(strToU8('hello')).ok).toBe(false);
    const big = writeZip({ 'z.bin': new Uint8Array(10_000) });
    expect(readZip(big, 9_999)).toMatchObject({ ok: false, reason: 'too-large' });
    expect(readZip(big, 10_000).ok).toBe(true);
  });

  it.each([
    ['project.json', true],
    ['parts/a%2Fb@1.0.0.json', true],
    ['../x', false],
    ['/abs', false],
    ['a//b', false],
    ['a\\b', false],
    ['./a', false],
    ['', false],
  ])('isSafePackagePath(%j) = %s', (p, ok) => {
    expect(isSafePackagePath(p)).toBe(ok);
  });
});

describe('buildPackage (self-containment)', () => {
  it('writes the project, the library part, the referenced pack, the used overrides, the library spec and the asset', () => {
    const { files, manifest, diagnostics } = built();
    expect(diagnostics).toEqual([]);
    expect(Object.keys(files).sort()).toEqual([
      'assets/img-1',
      'datasets/overrides.json',
      'manifest.json',
      'materials/specs.json',
      'packs/acme-supports@1.2.0.json',
      'parts/lib-plate@1.0.0.json',
      'project.json',
    ]);
    expect(jsonOf(files, 'parts/lib-plate@1.0.0.json')).toEqual(LIB_PLATE);
    expect(jsonOf(files, 'packs/acme-supports@1.2.0.json')).toEqual(PACK);
    // Only overrides of row 6|40 (used); the 1/2|STD library override is not referenced.
    expect(jsonOf(files, PACKAGE_PATHS.datasetOverrides)).toEqual({
      pack: [PACK_OVERRIDE],
      library: [LIB_OVERRIDE],
    });
    expect(jsonOf(files, PACKAGE_PATHS.specs)).toEqual([LIB_SPEC]);
    expect(Array.from(files['assets/img-1']!)).toEqual(Array.from(IMG));
    // The built-in spool is not packaged: built-in parts ship with every app.
    expect(Object.keys(files).some((p) => p.includes('test-spool'))).toBe(false);

    expect(manifest).toEqual({
      format: 'tonnage-package',
      formatVersion: 1,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      appVersion: '0.1.0',
      kind: 'project',
      exportedAt: '2026-12-03T10:00:00Z',
      sender: PROFILE,
      datasetVersions: { 'pipe.b36': '1.0.0' },
      contents: Object.keys(files)
        .filter((p) => p !== 'manifest.json')
        .sort(),
      stripped: { cost: false },
      contentHash: packageContentHash(files),
    });
    expect(jsonOf(files, 'manifest.json')).toEqual(manifest);
    expect(jsonOf(files, 'project.json')).toEqual(withRevision());
  });

  it('URI-encodes part ids into file names', () => {
    const odd = { ...LIB_PLATE, id: 'acme/lug 2' };
    const env = { ...SENDER_ENV, parts: { ...SENDER_ENV.parts, library: [odd] } };
    const p = senderProject();
    p.equipment[0]!.supports[0]!.part.partId = 'acme/lug 2';
    const b = buildPackage(p, env, OPTS);
    expect(b.ok && Object.keys(b.files)).toContain('parts/acme%2Flug%202@1.0.0.json');
  });

  it('reports a referenced pack that is not installed and an asset without bytes, and still exports', () => {
    const env = { ...SENDER_ENV, packs: [] };
    const b = buildPackage(senderProject(), env, { ...OPTS, assets: {} });
    expect(b.ok).toBe(true);
    expect(b.diagnostics.map((d) => [d.code, d.sourceId])).toEqual([
      ['package.pack-missing', 'acme-supports'],
      ['package.asset-missing', 'img-1'],
    ]);
  });

  it('strips the rate card from the project and its revisions on "strip cost data"; revision hashes still verify', () => {
    const { files, manifest } = built(withRevision(), { stripCost: true });
    const doc = jsonOf(files, 'project.json') as ProjectDoc;
    expect(doc.settings.rateCard).toBeUndefined();
    expect(doc.snapshots[0]!.resolved.settings.rateCard).toBeUndefined();
    expect(verifySnapshot(doc.snapshots[0]!).ok).toBe(true);
    expect(manifest.stripped).toEqual({ cost: true });
    expect(strFromU8(files['project.json']!)).not.toContain('rateCard');
  });

  it('an equipment package carries only the selected equipment, its revisions, sub-categories and used scoped data', () => {
    const p = withRevision();
    p.scoped.parts = [{ ...LIB_PLATE, id: 'unused-project-part', scope: 'project' }];
    p.scoped.datasetOverrides = [
      { id: uid('0f9'), dataset: 'pipe.b36', key: '1/2|STD', values: { wallMm: 3 } },
    ];
    const { files, manifest } = built(p, { kind: 'equipment', equipmentIds: [E1] });
    const doc = jsonOf(files, 'project.json') as ProjectDoc;
    expect(manifest.kind).toBe('equipment');
    expect(doc.equipment.map((e) => e.id)).toEqual([E1]);
    expect(doc.snapshots.map((s) => s.equipmentId)).toEqual([E1]);
    expect(doc.subCategories.map((s) => s.id)).toEqual([SUBCAT_A]);
    expect(doc.scoped.parts).toEqual([]);
    expect(doc.scoped.datasetOverrides).toEqual([]);
    expect(doc.scoped.packs).toEqual(p.scoped.packs);
  });

  it('an equipment package with only E2 needs no parts, overrides or specs', () => {
    const { files, manifest } = built(withRevision(), { kind: 'equipment', equipmentIds: [E2] });
    expect(Object.keys(files).sort()).toEqual([
      'manifest.json',
      'packs/acme-supports@1.2.0.json',
      'project.json',
    ]);
    expect(manifest.datasetVersions).toEqual({});
    expect((jsonOf(files, 'project.json') as ProjectDoc).snapshots).toEqual([]);
  });

  it('refuses an equipment package without equipment or with an unknown id, and unsafe report names', () => {
    const codes = (r: { diagnostics: { code: string }[] }) => r.diagnostics.map((d) => d.code);
    expect(codes(buildPackage(senderProject(), SENDER_ENV, { ...OPTS, kind: 'equipment' }))).toEqual([
      'package.no-equipment',
    ]);
    expect(
      codes(
        buildPackage(senderProject(), SENDER_ENV, { ...OPTS, kind: 'equipment', equipmentIds: [uid('fff')] }),
      ),
    ).toEqual(['package.equipment-unknown']);
    expect(
      codes(
        buildPackage(senderProject(), SENDER_ENV, { ...OPTS, reports: { '../x.pdf': new Uint8Array() } }),
      ),
    ).toEqual(['package.bad-path']);
  });

  it('writes reports under reports/', () => {
    const pdf = strToU8('%PDF-1.7');
    const { files } = built(withRevision(), { reports: { 'V-101-WT-A.pdf': pdf } });
    expect(strFromU8(files['reports/V-101-WT-A.pdf']!)).toBe('%PDF-1.7');
  });
});

/** `value` with every object's keys in reverse order, recursively: same content, different key order. */
function reversedKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map(reversedKeys) as T;
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(value).reverse()) out[k] = reversedKeys((value as Record<string, unknown>)[k]);
  return out as T;
}

describe('buildPackage (key order, issue #58)', () => {
  it('writes the same bytes and content hash whatever the key order of the project and library data', () => {
    const a = built();
    const env = {
      ...SENDER_ENV,
      materials: { ...SENDER_ENV.materials!, library: [reversedKeys(LIB_SPEC)] },
      parts: { ...SENDER_ENV.parts, library: [reversedKeys(LIB_PLATE)] },
      packs: [reversedKeys(PACK)],
      datasetOverrides: reversedKeys(SENDER_ENV.datasetOverrides),
    };
    const b = buildPackage(reversedKeys(withRevision()), env, OPTS);
    if (!b.ok) throw new Error(JSON.stringify(b.diagnostics));
    // Hand-derived: reversing keys changes no value, so every hashed file must be byte-identical and the
    // manifest hash (over the file bytes) equal.
    for (const path of Object.keys(a.files)) {
      expect(strFromU8(b.files[path]!), path).toBe(strFromU8(a.files[path]!));
    }
    expect(b.manifest.contentHash).toBe(a.manifest.contentHash);
  });

  it('writes project.json with sorted keys, pretty-printed', () => {
    const text = strFromU8(built().files['project.json']!);
    const top = Object.keys(JSON.parse(text) as object);
    expect(top).toEqual([...top].sort());
    expect(text.startsWith('{\n  "')).toBe(true);
    expect(text.endsWith('}\n')).toBe(true);
  });
});

describe('exportPackage → readPackage round trip (TESTING.md)', () => {
  it('is deterministic: the same project and options give the same bytes', () => {
    expect(Buffer.from(exported()).equals(Buffer.from(exported()))).toBe(true);
  });

  it('reads back every file, typed, with no diagnostics', () => {
    const { package: pkg, diagnostics } = read(
      exported(withRevision(), { reports: { 'r.pdf': strToU8('pdf') } }),
    );
    expect(diagnostics).toEqual([]);
    expect(pkg.project).toEqual(withRevision());
    expect(pkg.parts).toEqual([LIB_PLATE]);
    expect(pkg.packs).toEqual([PACK]);
    expect(pkg.datasetOverrides).toEqual({ pack: [PACK_OVERRIDE], library: [LIB_OVERRIDE] });
    expect(pkg.specs).toEqual([LIB_SPEC]);
    expect(Object.keys(pkg.assets)).toEqual(['img-1']);
    expect(strFromU8(pkg.reports['r.pdf']!)).toBe('pdf');
    expect(pkg.manifest.datasetVersions).toEqual({ 'pipe.b36': '1.0.0' });
  });

  it('opens on a machine without the sender’s library or pack and gives the same weights', () => {
    // Sender: E1 fabrication modelled 78.5 + 4.12125π = 91.447288… kg; E2 100 kg loose (operating only).
    const sender = evaluateProject(withRevision(), SENDER_ENV);
    const landed = landPackage(read(exported()).package);
    expect(landed.diagnostics).toEqual([]);
    const recipient = evaluateProject(landed.project, { ...RECIPIENT_ENV, packs: landed.packs });
    expect(recipient.diagnostics).toEqual([]);
    expect(recipient.totals).toEqual(sender.totals);
    expect(recipient.totals.fabrication.modelled).toBeCloseTo(78.5 + 4.12125 * Math.PI, 9);
    expect(recipient.totals.operating.modelled).toBeCloseTo(78.5 + 4.12125 * Math.PI + 2 * 100, 9);
    for (const [i, ev] of recipient.equipment.entries()) {
      expect(ev.result.weights).toEqual(sender.equipment[i]!.result.weights);
      expect(ev.result.lines.map((l) => l.finishedKg)).toEqual(
        sender.equipment[i]!.result.lines.map((l) => l.finishedKg),
      );
    }
    // The issued revision travels intact.
    expect(landed.project.snapshots[0]!.contentHash).toBe(withRevision().snapshots[0]!.contentHash);
    expect(verifySnapshot(landed.project.snapshots[0]!).ok).toBe(true);
  });

  it('gives the same revision hash on both machines when the project needs nothing from outside it', () => {
    // No library part, override or spec: E2 only, on both sides.
    const p = senderProject();
    p.equipment = [p.equipment[1]!];
    p.scoped.packs = [];
    const meta = {
      id: uid('5002'),
      issuedAt: '2026-12-02T09:30:00Z',
      preparedBy: PROFILE,
      appVersion: '0.1.0',
    };
    const sent = issueRevision(createEvaluationContext(p, SENDER_ENV), E2, meta);
    const landed = landPackage(read(exported(p)).package).project;
    const there = issueRevision(createEvaluationContext(landed, RECIPIENT_ENV), E2, meta);
    expect(sent.ok && there.ok).toBe(true);
    expect(there.ok && there.snapshot.contentHash).toBe(sent.ok && sent.snapshot.contentHash);
  });
});

describe('readPackage (integrity and refusals)', () => {
  function rezip(mutate: (files: PackageFileMap) => void): Uint8Array {
    const z = readZip(exported());
    if (!z.ok) throw new Error('zip');
    mutate(z.files);
    return writeZip(z.files);
  }
  const setJson = (files: PackageFileMap, path: string, f: (v: Record<string, unknown>) => unknown) => {
    files[path] = strToU8(JSON.stringify(f(JSON.parse(strFromU8(files[path]!)) as Record<string, unknown>)));
  };

  it('flags files changed after export (package hash) and a tampered revision (snapshot hash)', () => {
    const bytes = rezip((files) =>
      setJson(files, 'project.json', (p) => {
        const doc = p as unknown as ProjectDoc;
        doc.snapshots[0]!.result.weights.fabrication.total = 1;
        return doc;
      }),
    );
    const r = read(bytes);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['package.hash-mismatch', 'snapshot.hash-mismatch']);
  });

  it('flags files missing from or not listed in the manifest', () => {
    const r = read(
      rezip((files) => {
        delete files['materials/specs.json'];
        files['extra.txt'] = strToU8('x');
      }),
    );
    expect(r.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ['package.file-missing', 'materials/specs.json'],
      ['package.file-unlisted', 'extra.txt'],
      ['package.hash-mismatch', 'manifest.json'],
    ]);
    expect(r.package.specs).toEqual([]);
  });

  it('skips a side file that does not parse and reports it', () => {
    const r = read(
      rezip((files) => setJson(files, 'parts/lib-plate@1.0.0.json', (p) => ({ ...p, version: 'one' }))),
    );
    expect(r.package.parts).toEqual([]);
    expect(r.diagnostics.map((d) => d.code)).toContain('package.part-invalid');
    expect(PartSchema.safeParse(LIB_PLATE).success).toBe(true);
  });

  it.each([
    ['not a zip', () => strToU8('PK nope'), 'package.not-a-zip'],
    ['no manifest', () => rezip((f) => delete f['manifest.json']), 'package.manifest-missing'],
    [
      'manifest not JSON',
      () => rezip((f) => (f['manifest.json'] = strToU8('{'))),
      'package.manifest-invalid',
    ],
    [
      'another format',
      () => rezip((f) => setJson(f, 'manifest.json', (m) => ({ ...m, format: 'zip' }))),
      'package.bad-format',
    ],
    [
      'a newer format version',
      () => rezip((f) => setJson(f, 'manifest.json', (m) => ({ ...m, formatVersion: 2 }))),
      'package.newer-format',
    ],
    [
      'an invalid manifest',
      () => rezip((f) => setJson(f, 'manifest.json', (m) => ({ ...m, kind: 'vessel' }))),
      'package.manifest-invalid',
    ],
    ['no project', () => rezip((f) => delete f['project.json']), 'package.project-missing'],
    [
      'a project from a newer app',
      () => rezip((f) => setJson(f, 'project.json', (p) => ({ ...p, schemaVersion: 99 }))),
      'package.project-invalid',
    ],
  ])('refuses %s', (_name, bytes, code) => {
    const r = readPackage(bytes());
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.code).toBe(code);
  });
});
