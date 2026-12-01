// The reactor-internals reference case (reference-cases/reactor-internals, M4 item 5) without its internals:
// the bare vessel (body, liquid, hydrotest, settings) as a package to open, so the e2e authors the three custom
// parts and places them in the app. Nothing here adds a part or a weight.
import { exportPackage, type ProjectDoc } from '@oet/tonnage-core';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/** The case directory, for `tonnage-cli ref <dir> --package <zip>`. */
export const REACTOR_CASE_DIR = fileURLToPath(
  new URL('../../../reference-cases/reactor-internals', import.meta.url),
);
/** The kernel CLI and the tsx that runs it (installed with the workspace). */
export const CLI = fileURLToPath(new URL('../../../packages/core/bin/tonnage-cli.ts', import.meta.url));
export const TSX = fileURLToPath(new URL('../../../packages/core/node_modules/.bin/tsx', import.meta.url));

type FilePayload = { name: string; mimeType: string; buffer: Buffer };

/** The case as it is (three project parts on the Internals tab), for the screenshots. */
export async function reactorPackage(): Promise<FilePayload> {
  const doc = JSON.parse(await readFile(`${REACTOR_CASE_DIR}/case.json`, 'utf8')) as ProjectDoc;
  return pack({ ...doc, name: 'Reactor R-101' });
}

/** The case's vessel without internals or parts: the e2e authors and places them. */
export async function bareReactorPackage(): Promise<FilePayload> {
  const doc = JSON.parse(await readFile(`${REACTOR_CASE_DIR}/case.json`, 'utf8')) as ProjectDoc;
  return pack({
    ...doc,
    name: 'Reactor R-101 (bare vessel)',
    equipment: doc.equipment.map((e) => ({ ...e, internals: [] })),
    scoped: { ...doc.scoped, parts: [] },
  });
}

function pack(project: ProjectDoc): FilePayload {
  const out = exportPackage(
    project,
    {},
    {
      kind: 'project',
      exportedAt: '2026-12-01T10:00:00+00:00',
      appVersion: '0.0.0',
      sender: { name: 'Licensor' },
    },
  );
  if (!out.ok) throw new Error(out.diagnostics.map((d) => d.message).join('; '));
  return {
    name: 'Reactor R-101.tonnage.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(out.bytes),
  };
}
