// Fixtures for the library e2e and screenshots (M4 item 2, ADR-0049): a package whose project carries its own
// (project-scoped) parts and material, the way an imported vendor package lands, and a library file.
import { exportPackage, type MaterialSpec, type Part, type ProjectDoc } from '@oet/tonnage-core';
import { readFile } from 'node:fs/promises';

const lug = (over: Partial<Part> = {}): Part => ({
  id: 'acme.lug',
  name: 'ACME lifting lug',
  version: '1.0.0',
  scope: 'project',
  inputs: [{ name: 'kg', unit: 'kg', default: 50 }],
  primitives: [{ id: 'mass', kind: 'fixed', params: { kg: 'kg' }, qty: 1 }],
  category: 'welded-external',
  tags: ['lug'],
  ...over,
});

const plate = (over: Partial<MaterialSpec> = {}): MaterialSpec => ({
  id: 'acme.sa516-70',
  name: 'ACME SA-516-70 plate',
  familyId: 'cs',
  form: 'plate',
  aliases: ['ACME-516'],
  scope: 'project',
  ...over,
});

/** A one-equipment project (a custom lump with two ACME lugs) whose parts and material are project-scoped. */
export async function vendorPackage(
  opts: { lugKg?: number } = {},
): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const url = new URL('../../../reference-cases/fixtures/schema/v2/project.json', import.meta.url);
  const base = JSON.parse(await readFile(url, 'utf8')) as ProjectDoc;
  const custom = base.equipment.find((e) => e.body.kind === 'custom')!;
  const project: ProjectDoc = {
    ...base,
    name: 'Air cooler package',
    snapshots: [],
    equipment: [
      {
        ...custom,
        tag: 'A-451',
        attachments: [
          {
            id: '01937a00-0000-7000-8000-0000000002a1',
            part: { partId: 'acme.lug', partVersion: '1.0.0', qty: 2 },
          },
        ],
      },
    ],
    scoped: {
      parts: [
        lug({ inputs: [{ name: 'kg', unit: 'kg', default: opts.lugKg ?? 50 }] }),
        lug({ id: 'acme.pad', name: 'ACME reinforcing pad', category: 'welded-external' }),
      ],
      specs: [plate()],
      datasetOverrides: [],
      packs: [],
    },
  };
  const out = exportPackage(
    project,
    {},
    {
      kind: 'project',
      exportedAt: '2026-12-01T10:00:00+00:00',
      appVersion: '0.0.0',
      sender: { name: 'ACME Fabricators' },
    },
  );
  if (!out.ok) throw new Error(out.diagnostics.map((d) => d.message).join('; '));
  return {
    name: 'Air cooler package.tonnage.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(out.bytes),
  };
}

/** A library file with two parts, a material and a dataset override. */
export function libraryFile(): { name: string; mimeType: string; buffer: Buffer } {
  const file = {
    format: 'tonnage-library',
    formatVersion: 1,
    exportedAt: '2026-12-01T10:00:00.000Z',
    appVersion: '0.0.0',
    parts: [
      lug({ scope: 'library' }),
      lug({
        id: 'acme.davit',
        name: 'ACME davit arm',
        version: '1.2.0',
        category: 'welded-external',
        scope: 'library',
      }),
    ],
    specs: [plate({ scope: 'library', density: 7850 })],
    overrides: [
      {
        id: '01937a00-0000-7000-8000-0000000002b1',
        dataset: 'flange.texasflange',
        key: '6|150|WN',
        values: { kg: 12.5 },
        note: 'Vendor drawing weight',
      },
    ],
  };
  return {
    name: 'acme-library.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  };
}
