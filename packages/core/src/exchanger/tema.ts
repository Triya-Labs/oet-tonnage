// TEMA type of a shell-and-tube exchanger (docs/PRD.md §9.1, docs/KERNEL.md §6, ADR-0055): the letters, what
// each rear head implies (tubesheet count and type, floating head cover, backing ring, expansion joint, OTL
// clearance rule) and the default element stack a TEMA type seeds. Pure: no weights here; the element-stack
// body builder weighs the elements. Lengths mm.
import type { Element, ExchangerBody } from '../model/equipment';
import type { Diagnostic } from '../model/lines';

/** Front (stationary) head letters, TEMA RCB Figure N-1.2. */
export const TEMA_FRONT = ['A', 'B', 'C', 'N', 'D'] as const;
/** Shell letters. */
export const TEMA_SHELL = ['E', 'F', 'G', 'H', 'J', 'K', 'X'] as const;
/** Rear head letters. */
export const TEMA_REAR = ['L', 'M', 'N', 'P', 'S', 'T', 'U', 'W'] as const;

export type TemaFront = (typeof TEMA_FRONT)[number];
export type TemaShell = (typeof TEMA_SHELL)[number];
export type TemaRear = (typeof TEMA_REAR)[number];
export type TemaLetters = ExchangerBody['tema'];
export type TubesheetType = ExchangerBody['tubesheets'][number]['type'];

/** Names for the selector (TEMA RCB Figure N-1.2 wording, shortened). */
export const TEMA_NAMES: {
  readonly front: Readonly<Record<TemaFront, string>>;
  readonly shell: Readonly<Record<TemaShell, string>>;
  readonly rear: Readonly<Record<TemaRear, string>>;
} = Object.freeze({
  front: Object.freeze({
    A: 'Channel and removable cover',
    B: 'Bonnet (integral cover)',
    C: 'Channel integral with tubesheet, removable cover (removable bundle)',
    N: 'Channel integral with tubesheet, removable cover (fixed tubesheet)',
    D: 'Special high-pressure closure',
  }),
  shell: Object.freeze({
    E: 'One-pass shell',
    F: 'Two-pass shell with longitudinal baffle',
    G: 'Split flow',
    H: 'Double split flow',
    J: 'Divided flow',
    K: 'Kettle-type reboiler',
    X: 'Cross flow',
  }),
  rear: Object.freeze({
    L: 'Fixed tubesheet, like A stationary head',
    M: 'Fixed tubesheet, like B stationary head',
    N: 'Fixed tubesheet, like N stationary head',
    P: 'Outside packed floating head',
    S: 'Floating head with backing device',
    T: 'Pull-through floating head',
    U: 'U-tube bundle',
    W: 'Externally sealed floating tubesheet',
  }),
});

/**
 * `preset.otl-clearance` row per rear head (KERNEL §6). The built-in table has `FIXED`, `U-TUBE` and, as an
 * estimate, `SPLIT-RING`; the others resolve only once a pack, library or project override supplies the row.
 */
export const OTL_PRESET_KEY: Readonly<Record<TemaRear, string>> = Object.freeze({
  L: 'FIXED',
  M: 'FIXED',
  N: 'FIXED',
  U: 'U-TUBE',
  S: 'SPLIT-RING',
  T: 'PULL-THROUGH',
  P: 'OUTSIDE-PACKED',
  W: 'EXTERNALLY-SEALED',
});

/** What a TEMA type implies for the bundle (PRD §9.1). */
export interface TemaConfig {
  /** Upper-case letters, e.g. `BEU`. */
  designation: string;
  /** L/M/N fixed tubesheets; U U-tube; P/S/T/W floating. */
  bundle: 'fixed' | 'u-tube' | 'floating';
  /** Tubesheets in front → rear order: two `fixed`; one `stationary`; `stationary` + `floating`. */
  tubesheets: TubesheetType[];
  /** Internal floating head cover (S, T): the `floatingHead` part. */
  floatingHeadCover: boolean;
  /** Split backing ring (S): the `backingRing` part. */
  backingRing: boolean;
  /** A shell expansion joint may be fitted (fixed tubesheets only); not fitted by default. */
  expansionJointApplicable: boolean;
  /** Longitudinal baffle in the shell (F, G, H). */
  longitudinalBaffle: boolean;
  /** Kettle (K): enlarged shell as a cone + larger cylinder. */
  kettle: boolean;
  /** `preset.otl-clearance` key of the rear head. */
  otlKey: string;
}

const upper = (s: string) => s.trim().toUpperCase();
const isIn = <T extends string>(list: readonly T[], s: string): s is T =>
  (list as readonly string[]).includes(s);

/** The letters, trimmed and upper-cased, or `undefined` for each one that is not a TEMA letter. */
export function parseTema(tema: TemaLetters): {
  front: TemaFront | undefined;
  shell: TemaShell | undefined;
  rear: TemaRear | undefined;
} {
  const f = upper(tema.front);
  const s = upper(tema.shell);
  const r = upper(tema.rear);
  return {
    front: isIn(TEMA_FRONT, f) ? f : undefined,
    shell: isIn(TEMA_SHELL, s) ? s : undefined,
    rear: isIn(TEMA_REAR, r) ? r : undefined,
  };
}

/** Expected tubesheet types per rear head, front → rear (PRD §9.1). */
export function temaTubesheetTypes(rear: TemaRear): TubesheetType[] {
  if (rear === 'L' || rear === 'M' || rear === 'N') return ['fixed', 'fixed'];
  if (rear === 'U') return ['stationary'];
  return ['stationary', 'floating'];
}

/**
 * What a TEMA type implies (PRD §9.1, KERNEL §6); `undefined` when the shell or rear letter is not a TEMA
 * letter (the front head changes only the stack, so an unknown front still gives a config).
 */
export function temaConfig(tema: TemaLetters): TemaConfig | undefined {
  const p = parseTema(tema);
  if (!p.shell || !p.rear) return undefined;
  const rear = p.rear;
  const bundle =
    rear === 'L' || rear === 'M' || rear === 'N' ? 'fixed' : rear === 'U' ? 'u-tube' : 'floating';
  return {
    designation: `${p.front ?? upper(tema.front)}${p.shell}${rear}`,
    bundle,
    tubesheets: temaTubesheetTypes(rear),
    floatingHeadCover: rear === 'S' || rear === 'T',
    backingRing: rear === 'S',
    expansionJointApplicable: bundle === 'fixed',
    longitudinalBaffle: p.shell === 'F' || p.shell === 'G' || p.shell === 'H',
    kettle: p.shell === 'K',
    otlKey: OTL_PRESET_KEY[rear],
  };
}

/**
 * Default tubesheets of a TEMA type (PRD §9.1), all of thickness `thickness` mm, front → rear; `[]` for an
 * unknown rear letter.
 */
export function temaDefaultTubesheets(tema: TemaLetters, thickness: number): ExchangerBody['tubesheets'] {
  const rear = parseTema(tema).rear;
  if (!rear) return [];
  return temaTubesheetTypes(rear).map((type) => ({ type, thickness }));
}

/**
 * Checks an exchanger body against its TEMA type (KERNEL §6, ADR-0055). Warnings, paths equipment-relative:
 * - `tema.letter-unknown` on `body.tema.front|shell|rear` for a letter outside TEMA RCB Figure N-1.2;
 * - `tema.tubesheets-mismatch` on `body.tubesheets` when tubesheets are entered and their types (in order)
 *   differ from the rear head's (two `fixed`; `stationary`; `stationary` + `floating`);
 * - `tema.u-tube-mismatch` on `body.tubes.uTube` when `uTube` disagrees with the rear head (U ⇔ U-tubes).
 * An empty tubesheet list is not a mismatch: it has not been entered yet.
 */
export function temaDiagnostics(body: ExchangerBody, sourceId: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  const p = parseTema(body.tema);
  const lists = { front: TEMA_FRONT, shell: TEMA_SHELL, rear: TEMA_REAR } as const;
  for (const pos of ['front', 'shell', 'rear'] as const) {
    if (p[pos] === undefined) {
      out.push({
        severity: 'warning',
        code: 'tema.letter-unknown',
        message: `TEMA ${pos} letter "${body.tema[pos]}" is not one of ${lists[pos].join(', ')}.`,
        sourceId,
        path: `body.tema.${pos}`,
      });
    }
  }
  if (!p.rear) return out;
  const expected = temaTubesheetTypes(p.rear);
  const got = body.tubesheets.map((t) => t.type);
  if (got.length > 0 && (got.length !== expected.length || got.some((t, i) => t !== expected[i]))) {
    out.push({
      severity: 'warning',
      code: 'tema.tubesheets-mismatch',
      message: `TEMA rear head ${p.rear} has ${expected.join(' + ')} tubesheets; the body has ${got.join(' + ')}.`,
      sourceId,
      path: 'body.tubesheets',
    });
  }
  if (body.tubes.uTube !== (p.rear === 'U')) {
    out.push({
      severity: 'warning',
      code: 'tema.u-tube-mismatch',
      message: body.tubes.uTube
        ? `U-tubes need TEMA rear head U; the rear head is ${p.rear}.`
        : 'TEMA rear head U needs U-tubes; the tubes are straight.',
      sourceId,
      path: 'body.tubes.uTube',
    });
  }
  return out;
}

// ── Default stack ────────────────────────────────────────────────────────────────────────────────

/**
 * Seeds of the default stack when the caller gives none (product choices, ADR-0055, review issue): channel
 * and shell-cover cylinders 0.5 × shell ID, at least 300 mm; 2:1 heads with a 50 mm straight flange; flat
 * covers 3 × the shell thickness; kettle shell 1.5 × shell ID, reached by a cone of 30° half-angle.
 */
export const DEFAULT_TEMA_STACK = Object.freeze({
  channelLengthFactor: 0.5,
  minChannelLengthMm: 300,
  straightFlangeMm: 50,
  flatCoverThicknessFactor: 3,
  kettleDiameterFactor: 1.5,
  kettleConeHalfAngleDeg: 30,
});

/** Where an element of the default stack sits. */
export type TemaStackRole =
  | 'front-cover'
  | 'front-channel'
  | 'shell'
  | 'kettle-cone'
  | 'kettle-shell'
  | 'rear-channel'
  | 'shell-cover'
  | 'rear-cover';

/** Inputs of {@link temaDefaultStack}, mm. */
export interface TemaStackInput {
  tema: TemaLetters;
  /** Shell inside diameter (the bundle's shell; a kettle's port shell). */
  shellId: number;
  /** Shell thickness; also the channel, shell-cover, cone and 2:1 head thickness. */
  shellThickness: number;
  /** Shell length from the front tubesheet; a kettle's port shell + cone + kettle shell. */
  shellLength: number;
  /** Channel and shell-cover cylinder length; default max(300, 0.5 × shellId). */
  channelLength?: number;
  /** Flat cover thickness; default 3 × shellThickness. */
  coverThickness?: number;
  /** Straight flange of the 2:1 heads; default 50. */
  straightFlange?: number;
  /** Kettle shell inside diameter (K only); default 1.5 × shellId. */
  kettleId?: number;
}

/** The default stack: elements front → rear (left → right), the role of each, and what could not be built. */
export interface TemaStack {
  elements: Element[];
  roles: TemaStackRole[];
  diagnostics: Diagnostic[];
}

/**
 * The element stack a TEMA type seeds (PRD §9.1, KERNEL §6, ADR-0055), front → rear, every diameter on an ID
 * basis. Channels and shell covers are `spool` elements so the first `shell` stays the shell (bindings,
 * hosts). Tubesheets are not elements (`body.tubesheets`).
 *
 * | Letter | Elements |
 * | --- | --- |
 * | front A, C, N, D | flat cover (`head-flat`, t = coverThickness) + channel (`spool`, channelLength) |
 * | front B | bonnet: 2:1 head (`head-ellip`, straightFlange) + channel (`spool`) |
 * | shell E, F, G, H, J, X | `shell` (shellId × shellLength) |
 * | shell K | port `shell` (channelLength) + `cone` (shellId → kettleId, length (kettleId − shellId)/2 / tan 30°) + kettle `shell` (the rest of shellLength) |
 * | rear L, N, W | channel (`spool`) + flat cover |
 * | rear M, P | channel (`spool`) + 2:1 head (bonnet) |
 * | rear S, T | shell cover: `spool` (channelLength) + 2:1 head, on the last shell's diameter |
 * | rear U | 2:1 head on the last shell's diameter |
 *
 * D (special high-pressure closure) is seeded like A. An unknown letter leaves its part out and gives
 * `tema.letter-unknown`; a kettle whose port shell and cone exceed `shellLength` gets a kettle shell of 0 and
 * `tema.stack-length` (error, path `shellLength`). `newId` supplies element ids (the kernel creates none).
 */
export function temaDefaultStack(input: TemaStackInput, newId: () => string): TemaStack {
  const d = DEFAULT_TEMA_STACK;
  const D = input.shellId;
  const t = input.shellThickness;
  const L = input.channelLength ?? Math.max(d.minChannelLengthMm, d.channelLengthFactor * D);
  const tCover = input.coverThickness ?? d.flatCoverThicknessFactor * t;
  const sf = input.straightFlange ?? d.straightFlangeMm;
  const p = parseTema(input.tema);

  const elements: Element[] = [];
  const roles: TemaStackRole[] = [];
  const diagnostics: Diagnostic[] = [];
  const push = (role: TemaStackRole, e: Omit<Element, 'id' | 'diameterBasis'>) => {
    elements.push({ id: newId(), diameterBasis: 'ID', ...e });
    roles.push(role);
  };
  const flat = (role: TemaStackRole, dia: number) =>
    push(role, { type: 'head-flat', diameter: dia, thickness: tCover });
  const ellip = (role: TemaStackRole, dia: number) =>
    push(role, { type: 'head-ellip', diameter: dia, thickness: t, straightFlange: sf });
  const spool = (role: TemaStackRole, dia: number) =>
    push(role, { type: 'spool', diameter: dia, thickness: t, length: L });

  for (const pos of ['front', 'shell', 'rear'] as const) {
    if (p[pos] === undefined) {
      diagnostics.push({
        severity: 'warning',
        code: 'tema.letter-unknown',
        message: `TEMA ${pos} letter "${input.tema[pos]}" is not a TEMA letter; that part of the stack is left out.`,
        path: `tema.${pos}`,
      });
    }
  }

  // Front head.
  if (p.front === 'B') ellip('front-cover', D);
  else if (p.front) flat('front-cover', D);
  if (p.front) spool('front-channel', D);

  // Shell.
  let rearD = D;
  if (p.shell === 'K') {
    const Dk = input.kettleId ?? d.kettleDiameterFactor * D;
    const cone = (Dk - D) / 2 / Math.tan((d.kettleConeHalfAngleDeg * Math.PI) / 180);
    const rest = input.shellLength - L - cone;
    if (rest < 0) {
      diagnostics.push({
        severity: 'error',
        code: 'tema.stack-length',
        message: `Kettle port shell ${L} mm + cone ${Math.round(cone)} mm exceed the shell length ${input.shellLength} mm.`,
        path: 'shellLength',
      });
    }
    push('shell', { type: 'shell', diameter: D, thickness: t, length: L });
    push('kettle-cone', { type: 'cone', diameter: D, diameter2: Dk, thickness: t, length: cone });
    push('kettle-shell', { type: 'shell', diameter: Dk, thickness: t, length: Math.max(0, rest) });
    rearD = Dk;
  } else if (p.shell) {
    push('shell', { type: 'shell', diameter: D, thickness: t, length: input.shellLength });
  }

  // Rear head.
  switch (p.rear) {
    case 'L':
    case 'N':
    case 'W':
      spool('rear-channel', D);
      flat('rear-cover', D);
      break;
    case 'M':
    case 'P':
      spool('rear-channel', D);
      ellip('rear-cover', D);
      break;
    case 'S':
    case 'T':
      spool('shell-cover', rearD);
      ellip('rear-cover', rearD);
      break;
    case 'U':
      ellip('rear-cover', rearD);
      break;
    case undefined:
      break;
  }
  return { elements, roles, diagnostics };
}
