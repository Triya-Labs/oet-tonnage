// The names of the built-in tables in words (ADR-0146). Messages and screens name a table with these; the dataset's
// own name and version stay in the stored basis and in reports, where they are the record of what was used.
import { groupOf } from './keys';

const BY_NAME: Readonly<Record<string, string>> = {
  'bolting.b1647a': 'large flange bolting table',
  'bolting.b1647b': 'large flange bolting table',
  'preset.cladding': 'cladding weights',
  'preset.demister': 'demister weights',
  'preset.dimple': 'dimple jacket weights',
  'preset.fireproofing': 'fireproofing weights',
  'preset.handrail': 'handrail weights',
  'preset.insulation': 'insulation weights',
  'preset.ladder': 'ladder weights',
  'preset.otl-clearance': 'tube bundle clearances',
  'preset.packing': 'packing weights',
  'preset.platform': 'grating weights',
  'preset.trays': 'tray weights',
  'preset.wind-girder': 'wind girder table',
  'preset.davit': 'davit weights',
  'rules.supports': 'support rules',
  'rules.tank': 'tank rules',
};

const BY_GROUP: Readonly<Record<string, string>> = {
  attach: 'attachment size table',
  bolting: 'bolting table',
  fitting: 'fittings table',
  flange: 'flange table',
  heads: 'head blank table',
  materials: 'materials table',
  pipe: 'pipe table',
  preset: 'usual weights',
  rules: 'rules',
  section: 'section table',
  stress: 'allowable stress table',
  support: 'support size table',
  tube: 'tube table',
  tubecount: 'tube count table',
};

/** `flange.texasflange` → `flange table`. An unknown name gives `table`. */
export function tableName(dataset: string): string {
  return BY_NAME[dataset] ?? BY_GROUP[groupOf(dataset)] ?? 'table';
}

/** A row key as read on a screen: `6|150|WN` → `6 / 150 / WN`; the one key that is our own word is translated. */
export const rowName = (key: string): string => (key === 'GENERIC' ? 'General' : key.replaceAll('|', ' / '));
