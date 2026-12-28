// The catalogue of attachments and internals (PRD Q35, KERNEL §21, ADR-0137): 81 items, where each is entered, on which
// equipment it is found and on which it is usual. Names are the UI's. No weight is computed here.
import type { Equipment, InternalItem } from '../model/equipment';
import type { PartInstance } from '../model/parts';

export const CATALOGUE_KINDS = ['vessel', 'column', 'reactor', 'exchanger', 'tank'] as const;
/** Equipment as an engineer sorts it; read from the equipment by `catalogueKind`. */
export type CatalogueKind = (typeof CATALOGUE_KINDS)[number];

export const CATALOGUE_GROUPS = [
  'supports',
  'outside',
  'inside',
  'column',
  'reactor',
  'exchanger',
  'tank',
] as const;
export type CatalogueGroup = (typeof CATALOGUE_GROUPS)[number];

/** How an item is entered: a part on one of three tables, a row of its own kind, or a table that already holds it. */
export type CatalogueEntry =
  | {
      to: 'part';
      section: 'supports' | 'internals' | 'attachments';
      part: string;
      inputs?: Record<string, number>;
    }
  | { to: 'internal'; kind: Exclude<InternalItem['kind'], 'part'> }
  | { to: 'loose' }
  | { to: 'tab'; tab: 'elements' | 'exchanger' | 'tank' | 'nozzles' | 'piping' | 'platforms' | 'insulation' };

interface Item {
  group: CatalogueGroup;
  kinds: readonly CatalogueKind[];
  /** Equipment on which leaving it out is worth a question. */
  usual?: (e: Equipment, kind: CatalogueKind) => boolean;
  entries: readonly CatalogueEntry[];
  /** Entered some other way than by a part of `entries`. */
  found?: (e: Equipment) => boolean;
}

// ── reading the equipment ───────────────────────────────────────────────────────────────────────

const ALL = CATALOGUE_KINDS;
const SHELLS = ['vessel', 'column', 'reactor', 'exchanger'] as const;
const VCR = ['vessel', 'column', 'reactor'] as const;
const BUILTIN = 'builtin.';

function* instances(e: Equipment): Generator<PartInstance> {
  for (const s of e.supports) yield s.part;
  for (const i of e.internals) if (i.kind === 'part') yield i.part;
  for (const a of e.attachments) if (a.part) yield a.part;
  for (const p of e.platforms) if (p.clips) yield p.clips;
  if (e.body.kind === 'exchanger')
    for (const p of [e.body.floatingHead, e.body.backingRing, e.body.expansionJoint]) if (p) yield p;
}
const hasPart = (e: Equipment, id: string): boolean => {
  for (const p of instances(e)) if (p.partId === BUILTIN + id) return true;
  return false;
};
const hasInternal = (e: Equipment, kind: InternalItem['kind']) => e.internals.some((i) => i.kind === kind);
const elements = (e: Equipment) =>
  e.body.kind === 'vessel' || e.body.kind === 'exchanger' ? e.body.elements : [];
const hasElement = (e: Equipment, type: string) => elements(e).some((x) => x.type === type);
const upright = (e: Equipment) =>
  (e.body.kind === 'vessel' || e.body.kind === 'exchanger') && e.body.orientation === 'vertical';
const shellID = (e: Equipment): number =>
  Math.max(
    0,
    ...elements(e)
      .filter((x) => x.type === 'shell')
      .map((x) => (x.diameterBasis === 'ID' ? x.diameter : x.diameter - 2 * x.thickness)),
  );
const shellLength = (e: Equipment): number =>
  elements(e)
    .filter((x) => x.type === 'shell')
    .reduce((sum, x) => sum + (x.length ?? 0), 0);
const loose = (e: Equipment, name: RegExp) =>
  e.attachments.some((a) => a.loose !== undefined && name.test(a.loose.description));
const run = (e: Equipment, location: 'internal' | 'external', name?: RegExp) =>
  e.piping.some(
    (p) => p.location === location && (name === undefined || (p.kind === 'run' && name.test(p.label ?? ''))),
  );
/** A blinded nozzle of NPS 18 or larger, or one marked as a manhole. */
const manholes = (e: Equipment) =>
  e.nozzles.filter((n) => n.nps >= 18 && (n.blind || /^(m|mh|mw)[-\s]?\d*$/i.test(n.mark.trim())));
const exchanger = (e: Equipment) => (e.body.kind === 'exchanger' ? e.body : undefined);
const tank = (e: Equipment) => (e.body.kind === 'tank' ? e.body : undefined);
/** Rear heads of a bundle that comes out: outside packed, floating and U-tube. */
const pulls = (e: Equipment) =>
  ['P', 'S', 'T', 'U', 'W'].includes(exchanger(e)?.tema.rear.toUpperCase() ?? '');
const catalytic = (e: Equipment) =>
  hasInternal(e, 'packing') ||
  ['catalyst-bed', 'catalyst-grid', 'outlet-collector'].some((p) => hasPart(e, p));

const on = (
  section: 'supports' | 'internals' | 'attachments',
  part: string,
  inputs?: Record<string, number>,
) => ({ to: 'part', section, part, ...(inputs ? { inputs } : {}) }) as const;
const tab = (name: Extract<CatalogueEntry, { to: 'tab' }>['tab']) => ({ to: 'tab', tab: name }) as const;
const always = () => true;

// ── the items ───────────────────────────────────────────────────────────────────────────────────

/** Keeps the keys and widens the rest: the literal type of 81 items is too large to write out. */
const listOf = <K extends string>(items: Record<K, Item>): Record<K, Item> => items;

const ITEMS = listOf({
  // Supports. That a support is there at all is a check of its own (ADR-0120).
  saddles: {
    group: 'supports',
    kinds: ['vessel', 'reactor', 'exchanger'],
    entries: [on('supports', 'saddle-set')],
  },
  skirt: {
    group: 'supports',
    kinds: VCR,
    entries: [tab('elements'), on('supports', 'skirt-base'), on('attachments', 'skirt-openings')],
    // A skirt without its base ring is the case worth asking about.
    usual: (e) => hasElement(e, 'skirt'),
    found: (e) => hasPart(e, 'skirt-base') || hasPart(e, 'base-ring') || hasPart(e, 'anchor-chairs'),
  },
  brackets: { group: 'supports', kinds: SHELLS, entries: [on('supports', 'support-lugs')] },
  ringGirder: { group: 'supports', kinds: VCR, entries: [on('supports', 'ring-girder')] },
  legs: {
    group: 'supports',
    kinds: ['vessel', 'reactor', 'exchanger'],
    entries: [on('supports', 'leg-set')],
  },
  legBracing: {
    group: 'supports',
    kinds: ['vessel', 'reactor'],
    entries: [on('supports', 'leg-set', { bracing: 1 })],
    found: (e) =>
      e.supports.some(
        (s) =>
          s.part.partId === `${BUILTIN}leg-set` &&
          ((s.part.inputValues?.['bracing'] ?? 0) > 0 || (s.part.inputValues?.['L_brace'] ?? 0) > 0),
      ),
  },
  stackingSaddles: {
    group: 'supports',
    kinds: ['exchanger'],
    entries: [on('attachments', 'stacking-saddles')],
  },
  tankAnchors: { group: 'supports', kinds: ['tank'], entries: [on('attachments', 'tank-anchors')] },

  // Outside
  stiffenerRings: {
    group: 'outside',
    kinds: SHELLS,
    entries: [on('attachments', 'stiffener-ring')],
  },
  liftingLugs: {
    group: 'outside',
    kinds: ALL,
    entries: [on('attachments', 'lifting-lug')],
    usual: (_e, kind) => kind !== 'tank',
    found: (e) => hasPart(e, 'lifting-lug') || hasPart(e, 'trunnion'),
  },
  liftingTrunnions: { group: 'outside', kinds: VCR, entries: [on('attachments', 'trunnion')] },
  tailingLug: {
    group: 'outside',
    kinds: VCR,
    entries: [on('attachments', 'tailing-lug')],
    usual: (e, kind) => kind === 'column' || (upright(e) && shellLength(e) >= 6000),
  },
  platforms: {
    group: 'outside',
    kinds: ALL,
    entries: [tab('platforms')],
    usual: (e, kind) => kind === 'column' || (upright(e) && kind !== 'exchanger' && shellLength(e) >= 3000),
    found: (e) => e.platforms.length > 0,
  },
  platformClips: {
    group: 'outside',
    kinds: ALL,
    entries: [on('attachments', 'platform-clips'), on('attachments', 'clip')],
    usual: (e) => e.platforms.length > 0,
  },
  pipeSupports: {
    group: 'outside',
    kinds: SHELLS,
    entries: [on('attachments', 'pipe-support'), on('attachments', 'pipe-guide')],
    usual: (e, kind) => kind === 'column' || (upright(e) && shellLength(e) >= 6000),
  },
  insulationRings: {
    group: 'outside',
    kinds: ALL,
    entries: [on('attachments', 'insulation-support-ring')],
    usual: (e) => e.insulation.length > 0,
  },
  fireproofing: {
    group: 'outside',
    kinds: VCR,
    entries: [tab('insulation'), on('attachments', 'fireproofing-fixings')],
    usual: (e) => hasElement(e, 'skirt'),
  },
  nameplateEarthing: {
    group: 'outside',
    kinds: ALL,
    entries: [on('attachments', 'nameplate-bracket'), on('attachments', 'earthing-lug')],
    usual: always,
  },
  manholeDavit: {
    group: 'outside',
    kinds: ALL,
    entries: [on('attachments', 'manway-davit'), on('attachments', 'manway-hinge'), tab('nozzles')],
    usual: (e) => manholes(e).length > 0,
    found: (e) => hasPart(e, 'manway-davit') || hasPart(e, 'manway-hinge') || e.nozzles.some((n) => n.davit),
  },
  topDavit: {
    group: 'outside',
    kinds: ['column'],
    entries: [on('attachments', 'top-davit')],
    usual: always,
  },
  nozzleGussets: { group: 'outside', kinds: SHELLS, entries: [on('attachments', 'nozzle-gussets')] },
  jacket: {
    group: 'outside',
    kinds: ['vessel', 'reactor'],
    entries: [tab('elements')],
    found: (e) =>
      (e.body.kind === 'vessel' && (e.body.jackets?.length ?? 0) > 0) ||
      e.piping.some((p) => p.kind === 'limpet'),
  },
  externalPiping: {
    group: 'outside',
    kinds: ALL,
    entries: [tab('piping')],
    found: (e) => run(e, 'external'),
  },

  // Inside
  vortexBreaker: {
    group: 'inside',
    kinds: ALL,
    entries: [on('internals', 'vortex-breaker')],
    usual: (e, kind) => (kind === 'vessel' && e.type !== 'silo') || kind === 'column',
  },
  vortexBreakerGrating: {
    group: 'inside',
    kinds: ['vessel', 'column', 'reactor', 'tank'],
    entries: [on('internals', 'vortex-breaker', { type: 2 })],
    found: (e) => {
      for (const p of instances(e))
        if (p.partId === `${BUILTIN}vortex-breaker` && p.inputValues?.['type'] === 2) return true;
      return false;
    },
  },
  demister: {
    group: 'inside',
    kinds: ['vessel', 'column'],
    entries: [{ to: 'internal', kind: 'demister' }],
    usual: (e, kind) => kind === 'vessel' && e.type === 'vessel-vertical',
    found: (e) => hasInternal(e, 'demister'),
  },
  demisterSupport: {
    group: 'inside',
    kinds: ['vessel', 'column'],
    entries: [on('internals', 'demister-support')],
    usual: (e) => hasInternal(e, 'demister'),
  },
  inletDeflector: {
    group: 'inside',
    kinds: ['vessel', 'column'],
    entries: [on('internals', 'inlet-deflector')],
    usual: (e, kind) => kind === 'vessel' && (e.type === 'vessel-vertical' || e.type === 'vessel-horizontal'),
    found: (e) => hasPart(e, 'inlet-deflector') || hasPart(e, 'vane-inlet'),
  },
  vaneInlet: { group: 'inside', kinds: ['vessel', 'column'], entries: [on('internals', 'vane-inlet')] },
  weirBaffles: {
    group: 'inside',
    kinds: ['vessel', 'column', 'exchanger', 'tank'],
    entries: [on('internals', 'baffle-plate')],
    usual: (e, kind) => kind === 'vessel' && e.type === 'vessel-horizontal',
  },
  compartmentHeads: {
    group: 'inside',
    kinds: ['vessel', 'column'],
    entries: [tab('elements')],
    // A head with a shell on both sides.
    found: (e) => {
      const list = elements(e);
      return list.some(
        (x, i) =>
          x.type.startsWith('head-') &&
          list.slice(0, i).some((y) => y.type === 'shell') &&
          list.slice(i + 1).some((y) => y.type === 'shell'),
      );
    },
  },
  internalPiping: {
    group: 'inside',
    kinds: ['vessel', 'column', 'reactor', 'tank'],
    entries: [tab('piping')],
    usual: (_e, kind) => kind === 'column',
    found: (e) => run(e, 'internal'),
  },
  heatingCoils: {
    group: 'inside',
    kinds: ['vessel', 'reactor', 'tank'],
    entries: [tab('piping')],
    found: (e) => e.piping.some((p) => p.kind === 'coil' && p.location === 'internal'),
  },
  coilSupports: {
    group: 'inside',
    kinds: ['vessel', 'column', 'reactor', 'tank'],
    entries: [on('internals', 'coil-supports')],
    usual: (e) => run(e, 'internal'),
  },
  ladderRungs: {
    group: 'inside',
    kinds: ['vessel', 'column', 'reactor', 'tank'],
    entries: [on('internals', 'ladder-rungs')],
    usual: (e, kind) => kind !== 'tank' && manholes(e).length > 0,
  },
  lining: {
    group: 'inside',
    kinds: ALL,
    entries: [tab('insulation')],
    found: (e) => e.lining.length > 0,
  },
  liningAnchors: {
    group: 'inside',
    kinds: VCR,
    entries: [on('internals', 'lining-anchors')],
    // Refractory is held by anchors; a weld overlay of a few millimetres is not.
    usual: (e) => e.lining.some((l) => (l.thickness ?? 0) >= 25),
  },
  thermowell: {
    group: 'inside',
    kinds: VCR,
    entries: [on('internals', 'thermowell')],
    usual: (_e, kind) => kind === 'reactor',
  },

  // Columns
  trays: {
    group: 'column',
    kinds: ['column'],
    entries: [{ to: 'internal', kind: 'trays' }],
    usual: (e) => !hasInternal(e, 'packing'),
    found: (e) => hasInternal(e, 'trays'),
  },
  trayRings: {
    group: 'column',
    kinds: ['column'],
    entries: [on('internals', 'tray-support-ring')],
    usual: (e) => hasInternal(e, 'trays'),
    found: (e) =>
      hasPart(e, 'tray-support-ring') ||
      e.internals.some((i) => i.kind === 'trays' && i.supportRing !== false),
  },
  downcomerBars: {
    group: 'column',
    kinds: ['column'],
    entries: [on('internals', 'downcomer-bars')],
    usual: (e) => hasInternal(e, 'trays'),
  },
  trayBeams: {
    group: 'column',
    kinds: ['column'],
    entries: [on('internals', 'tray-beams')],
    // Smaller trays carry themselves between the rings.
    usual: (e) => hasInternal(e, 'trays') && shellID(e) >= 2500,
  },
  packing: {
    group: 'column',
    kinds: ['column'],
    entries: [{ to: 'internal', kind: 'packing' }],
    usual: (e) => !hasInternal(e, 'trays'),
    found: (e) => hasInternal(e, 'packing'),
  },
  packingGrids: {
    group: 'column',
    kinds: ['column'],
    entries: [on('internals', 'packing-support-ring'), { to: 'internal', kind: 'packing' }],
    usual: (e) => hasInternal(e, 'packing'),
    found: (e) =>
      hasPart(e, 'packing-support-ring') || e.internals.some((i) => i.kind === 'packing' && !!i.supportGrid),
  },
  distributor: {
    group: 'column',
    kinds: ['column'],
    entries: [{ to: 'internal', kind: 'packing' }],
    usual: (e) => hasInternal(e, 'packing'),
    found: (e) =>
      e.internals.some((i) => i.kind === 'packing' && (i.distributors?.length ?? 0) > 0) ||
      loose(e, /distributor/i),
  },
  drawOffSump: {
    group: 'column',
    kinds: ['column'],
    entries: [on('internals', 'draw-off-sump')],
    usual: (e) => hasInternal(e, 'trays'),
  },
  dividingWall: { group: 'column', kinds: ['column'], entries: [on('internals', 'dividing-wall')] },
  reboilerBaffle: {
    group: 'column',
    kinds: ['column'],
    entries: [on('internals', 'reboiler-baffle')],
    usual: always,
  },

  // Reactors
  internalDome: { group: 'reactor', kinds: ['reactor'], entries: [on('internals', 'internal-dome')] },
  catalystGrid: {
    group: 'reactor',
    kinds: ['reactor'],
    entries: [on('internals', 'catalyst-grid')],
    usual: catalytic,
  },
  catalystBalls: {
    group: 'reactor',
    kinds: ['reactor'],
    entries: [on('internals', 'catalyst-bed')],
    usual: catalytic,
    found: (e) => hasPart(e, 'catalyst-bed') || hasInternal(e, 'packing'),
  },
  distributorQuench: {
    group: 'reactor',
    kinds: ['reactor'],
    entries: [on('internals', 'distributor-tray'), on('internals', 'quench-box')],
    usual: catalytic,
  },
  outletCollector: {
    group: 'reactor',
    kinds: ['reactor'],
    entries: [on('internals', 'outlet-collector')],
    usual: catalytic,
  },
  centrePipe: { group: 'reactor', kinds: ['reactor'], entries: [on('internals', 'centre-pipe-scallops')] },
  mixingBaffles: {
    group: 'reactor',
    kinds: ['reactor'],
    entries: [on('internals', 'mixing-baffles')],
    usual: (e) => !catalytic(e),
  },
  agitator: {
    group: 'reactor',
    kinds: ['reactor'],
    entries: [{ to: 'loose' }],
    usual: (e) => !catalytic(e),
    found: (e) => loose(e, /agitator|mixer|stirrer|impeller/i),
  },

  // Exchangers. The first ones are on the Exchanger tab, which asks for its own sizes.
  tubes: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [tab('exchanger'), on('attachments', 'locking-studs')],
    found: (e) => (exchanger(e)?.tubesheets.length ?? 0) > 0,
  },
  baffles: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [tab('exchanger')],
    found: (e) => ['single', 'double', 'ntiw', 'support'].includes(exchanger(e)?.baffles.type ?? ''),
  },
  helicalBaffles: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [tab('exchanger')],
    found: (e) => exchanger(e)?.baffles.type === 'helical',
  },
  rodBaffles: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [tab('exchanger')],
    found: (e) => exchanger(e)?.baffles.type === 'rod',
  },
  tieRods: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [tab('exchanger')],
    usual: (e) => exchanger(e) !== undefined,
    found: (e) => !!exchanger(e)?.tieRods,
  },
  passPartitions: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [tab('exchanger')],
    usual: (e) => (exchanger(e)?.tubes.passes ?? 1) > 1,
    found: (e) => !!exchanger(e)?.partitionPlates,
  },
  impingement: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [tab('exchanger')],
    usual: (e) => exchanger(e) !== undefined,
    found: (e) => !!exchanger(e)?.impingement,
  },
  longitudinalBaffle: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [tab('exchanger')],
    usual: (e) => ['F', 'G', 'H'].includes(exchanger(e)?.tema.shell.toUpperCase() ?? ''),
    found: (e) => !!exchanger(e)?.longitudinalBaffle,
  },
  floatingHead: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [tab('exchanger')],
    usual: (e) => ['S', 'T'].includes(exchanger(e)?.tema.rear.toUpperCase() ?? ''),
    found: (e) => !!exchanger(e)?.floatingHead,
  },
  bellows: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [tab('exchanger')],
    usual: (e) => ['L', 'M', 'N'].includes(exchanger(e)?.tema.rear.toUpperCase() ?? ''),
    found: (e) => !!exchanger(e)?.expansionJoint,
  },
  sealingStrips: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [on('internals', 'sealing-strips')],
    usual: (e) => ['S', 'T'].includes(exchanger(e)?.tema.rear.toUpperCase() ?? ''),
  },
  slideBars: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [on('internals', 'bundle-slide-bars')],
    usual: pulls,
  },
  kettleWeir: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [on('internals', 'kettle-weir')],
    usual: (e) => exchanger(e)?.tema.shell.toUpperCase() === 'K',
  },
  channelDavit: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [on('attachments', 'channel-davit')],
    // A flat cover that is unbolted to clean the tubes, once it is too heavy to lift by hand.
    usual: (e) =>
      ['A', 'C', 'N', 'D'].includes(exchanger(e)?.tema.front.toUpperCase() ?? '') && shellID(e) >= 600,
  },
  pullingLugs: {
    group: 'exchanger',
    kinds: ['exchanger'],
    entries: [on('internals', 'pulling-lugs')],
    usual: pulls,
  },

  // Tanks. The first ones are on the Tank tab.
  tankShell: {
    group: 'tank',
    kinds: ['tank'],
    entries: [tab('tank')],
    found: (e) => (tank(e)?.courses.length ?? 0) > 0,
  },
  tankRoof: { group: 'tank', kinds: ['tank'], entries: [tab('tank')], found: (e) => tank(e) !== undefined },
  roofSteel: {
    group: 'tank',
    kinds: ['tank'],
    entries: [tab('tank')],
    usual: (e) => ['cone-supported', 'flat'].includes(tank(e)?.roof.type ?? ''),
    found: (e) => {
      const r = tank(e)?.roof;
      return !!(r?.rafters ?? r?.girders ?? r?.columns ?? r?.stiffeners);
    },
  },
  curbAngle: {
    group: 'tank',
    kinds: ['tank'],
    entries: [tab('tank')],
    usual: always,
    found: (e) => !!tank(e)?.curbAngle || (tank(e)?.windGirders.length ?? 0) > 0,
  },
  tankStairs: {
    group: 'tank',
    kinds: ['tank'],
    entries: [tab('tank')],
    usual: always,
    found: (e) => !!tank(e)?.stairs || e.platforms.some((p) => p.ladder),
  },
  floatingRoof: { group: 'tank', kinds: ['tank'], entries: [on('attachments', 'floating-roof')] },
  cleanoutDoor: {
    group: 'tank',
    kinds: ['tank'],
    entries: [on('attachments', 'cleanout-door')],
    usual: always,
  },
  bottomSump: { group: 'tank', kinds: ['tank'], entries: [on('attachments', 'bottom-sump')], usual: always },
  stillingWell: {
    group: 'tank',
    kinds: ['tank'],
    entries: [on('attachments', 'stilling-well')],
    usual: always,
    found: (e) => hasPart(e, 'stilling-well') || run(e, 'internal', /still|gauge/i),
  },
  foamChamber: {
    group: 'tank',
    kinds: ['tank'],
    entries: [on('attachments', 'foam-chamber')],
    usual: always,
  },
});

export type CatalogueKey = keyof typeof ITEMS;
export interface CatalogueItem extends Item {
  key: CatalogueKey;
}
export const CATALOGUE: readonly CatalogueItem[] = Object.entries<Item>(ITEMS).map(([key, item]) => ({
  ...item,
  key: key as CatalogueKey,
}));

/** Slenderness from which an upright vessel is taken for a column when it has no trays or packing yet. */
const COLUMN_L_OVER_D = 6;

/** The kind of equipment as the catalogue sorts it; `undefined` for a packaged item, which has nothing to miss. */
export function catalogueKind(e: Equipment): CatalogueKind | undefined {
  if (e.body.kind === 'custom') return undefined;
  if (e.body.kind === 'tank') return 'tank';
  if (e.body.kind === 'exchanger' || e.type === 'hairpin') return 'exchanger';
  if (e.type === 'reactor') return 'reactor';
  if (hasInternal(e, 'trays') || (e.type === 'vessel-vertical' && hasInternal(e, 'packing'))) return 'column';
  const id = shellID(e);
  return e.type === 'vessel-vertical' && id > 0 && shellLength(e) / id >= COLUMN_L_OVER_D
    ? 'column'
    : 'vessel';
}

/** Whether the equipment has the item, entered in any way the app can tell. */
export const hasCatalogueItem = (e: Equipment, item: CatalogueItem): boolean =>
  item.found?.(e) ?? item.entries.some((x) => x.to === 'part' && hasPart(e, x.part));

export type UsualState = 'included' | 'not-needed' | 'open';
export interface UsualItem {
  item: CatalogueItem;
  state: UsualState;
  /** The user said so; the equipment does not show it. */
  marked: boolean;
}

/**
 * The missed-item check (KERNEL §21): the items that are usual on this equipment and whether each is included, marked as
 * not needed, or still open. An item on the equipment is included whatever was marked before.
 */
export function usualItems(e: Equipment): UsualItem[] {
  const kind = catalogueKind(e);
  // A hairpin is a list of pipes; the items of a shell-and-tube exchanger do not apply to it.
  if (!kind || e.type === 'hairpin') return [];
  return CATALOGUE.filter((item) => item.kinds.includes(kind) && item.usual?.(e, kind)).map((item) => {
    if (hasCatalogueItem(e, item)) return { item, state: 'included', marked: false };
    const mark = e.itemMarks?.[item.key];
    return { item, state: mark ?? 'open', marked: mark !== undefined };
  });
}
