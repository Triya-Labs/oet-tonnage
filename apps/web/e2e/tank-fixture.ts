// A tank project as a package to open (the Tank tab lands in M6 items 10–11, so the e2e opens one): the
// reactor-internals case's settings with its vessel replaced by a 20 m × 12 m tank — five courses, a supported
// cone roof, a curb angle, two wind girders and a spiral stairway. Nothing here is weighed by the e2e.
import { exportPackage, type ProjectDoc, type TankBody } from '@oet/tonnage-core';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const CASE = fileURLToPath(new URL('../../../reference-cases/reactor-internals/case.json', import.meta.url));

type FilePayload = { name: string; mimeType: string; buffer: Buffer };

export const TANK_BODY: TankBody = {
  kind: 'tank',
  diameter: 20000,
  courses: [
    { height: 2400, thickness: 14 },
    { height: 2400, thickness: 12 },
    { height: 2400, thickness: 10 },
    { height: 2400, thickness: 8 },
    { height: 2400, thickness: 6 },
  ],
  plateLength: 10000,
  bottom: { type: 'flat', sketchThickness: 6, annularWidth: 700, annularThickness: 8 },
  roof: { type: 'cone-supported', thickness: 5, slope: 0.0625 },
  curbAngle: { sectionId: 'ISA 75X75X10' },
  windGirders: [{ elevation: 6000 }, { elevation: 9600 }],
  stairs: { type: 'spiral', kgPerM: 45, height: 12000 },
};

export async function tankPackage(over: Partial<TankBody> = {}): Promise<FilePayload> {
  const doc = JSON.parse(await readFile(CASE, 'utf8')) as ProjectDoc;
  const project: ProjectDoc = {
    ...doc,
    name: 'Tank farm T-201',
    equipment: doc.equipment.map((e) => ({
      ...e,
      tag: 'T-201',
      service: 'Crude storage',
      type: 'tank',
      body: { ...TANK_BODY, ...over },
      internals: [],
      liquids: [],
    })),
    scoped: { ...doc.scoped, parts: [] },
  };
  const out = exportPackage(
    project,
    {},
    {
      kind: 'project',
      exportedAt: '2026-12-02T00:00:00+00:00',
      appVersion: '0.0.0',
      sender: { name: 'Test' },
    },
  );
  if (!out.ok) throw new Error(out.diagnostics.map((d) => d.message).join('; '));
  return { name: 'Tank T-201.tonnage.zip', mimeType: 'application/zip', buffer: Buffer.from(out.bytes) };
}
