// The basis of a weight as a screen shows it (ADR-0146). The kernel writes one basis text per item and keeps it in
// results, issued revisions and reports, where the table versions and the piece names are the record a checker needs
// (KERNEL §11). On a screen the same text is read by an engineer, so ids, versions and the kernel's own names are put
// into words here. Only the text changes; every number stays as the kernel wrote it.
import { kindName, rowName, tableName } from '@oet/tonnage-core';

const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?::|\b)/gi;
/** `flange.texasflange v1.0.0 row 6|150|WN (project override)`, as `describeProvenance` writes it. */
const SOURCE =
  /\b([a-z]+(?:\.[a-z0-9-]+)?) v\d+\.\d+\.\d+[\w.-]*(?: row ([^;\]]+?))?(?: \((pack|library|project|item) override\))?(?=[;\],]|$)/g;
const NO_VERSION =
  /(?<=[[;] ?)([a-z]+\.[a-z0-9-]+) row ([^;\]]+?)(?: \((pack|library|project|item) override\))?(?=[;\]])/g;
/** A table named in running text, `stress.sec2d-small v1.1.0 (project override): row 100F`. */
const NAMED = /\b([a-z]+\.[a-z0-9-]+) v\d+\.\d+\.\d+[\w-]*(?: \((pack|library|project) override\))?/g;
const KINDS = /\b(plate-rect|plate-circle|plate-polygon|annulus|sphere-zone|helicoid)\b/g;

const OWNER: Readonly<Record<string, string>> = {
  pack: 'company standard',
  library: 'your value',
  project: 'value of this project',
  item: 'typed here',
};

/** Rows whose key is a name of our own, not one from a catalogue or a standard. */
const ROWS: Readonly<Record<string, string>> = {
  'HEAD-ELLIP': '2:1 ellipsoidal',
  'HEAD-TORI': 'torispherical',
  'HEAD-HEMI': 'hemispherical',
  'HEAD-FLAT': 'flat',
  ELBOW90: '90° elbow',
  ELBOW45: '45° elbow',
  TEE: 'tee',
  CAP: 'cap',
  RETURNBEND: 'return bend',
};
const rowWords = (row: string): string =>
  row
    .split('|')
    .map((k) => ROWS[k] ?? k)
    .join('|');

const source = (_: string, name: string, row?: string, owner?: string): string =>
  `${tableName(name)}${row ? `: ${rowName(rowWords(row))}` : ''}${owner ? `, ${OWNER[owner]}` : ''}`;

/** `returnBend` → `return bend`, `closure-top` → `closure top`, `roof:columns` → `roof columns`. */
const words = (id: string): string =>
  id
    .replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`)
    .replace(/[-:_]/g, ' ');

/** The names of an item's pieces: at the start of the text or after `; `, before `: `. */
const PIECE =
  /(^|; |, |displaced by )([a-z][A-Za-z]*(?:[-:][A-Za-z0-9]+)+|[a-z]+[A-Z][A-Za-z]*)(?=: | [\d.,]+ m³)/g;

export function plainBasis(text: string): string {
  return text
    .replace(UUID, '')
    .replace(SOURCE, source)
    .replace(NO_VERSION, source)
    .replace(NAMED, (_, name: string, owner?: string) => source(_, name, undefined, owner))
    .replace(PIECE, (_, before: string, id: string) => `${before}${words(id)}`)
    .replace(KINDS, (kind) => kindName(kind))
    .replace(/(^|: )p\d+: /g, '$1')
    .replace(/; p\d+: /g, '; ')
    .replace(/(^|: )fixed (?=-?[\d.,]+ kg)/g, '$1')
    .replace(/\bkg_m\b/g, 'kg/m')
    .replace(/ ⇒ /g, ' · total ');
}
