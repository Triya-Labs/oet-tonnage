// tonnage-cli command handling, separated from the entry point so it can be unit-tested (docs/ROADMAP.md M1.12,
// docs/TESTING.md §2, ARCHITECTURE §2). `eval` evaluates a case.json or a .tonnage.zip and prints JSON; `ref`
// runs every reference case against its expected.json and never passes a case it could not check fully.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { z } from 'zod/v4';
import {
  BUCKETS,
  CORE_VERSION,
  canonicalJson,
  datasetVersions,
  evaluateProject,
  type Bucket,
  type Diagnostic,
  type EvaluationEnvironment,
  type MaterialCatalog,
  type ProjectResult,
} from '../src/index';
import {
  DEFAULT_DATASETS_DIR,
  issuesText,
  loadDatasetsDir,
  loadInput,
  loadMaterialsFile,
  type LoadedDatasets,
} from './env';

export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
}

export const USAGE = [
  'Usage: tonnage-cli <command> [args]',
  '',
  '  eval <case.json|package.zip>   evaluate every equipment and print the ProjectResult as JSON',
  '       [--summary]               print only the five weights per equipment, totals and diagnostics',
  '  ref <reference-cases dir>      check every case against its expected.json; exit 1 on any failure',
  '      [--package <file.zip>]      with one case directory: check the project in a .tonnage.zip (one',
  '                                 equipment, e.g. exported from the app) against that case instead',
  '  --version                      print the kernel version',
  '  help                           print this message',
  '',
  'Options for eval and ref:',
  '  --datasets <dir>               dataset files (*.json); default: the vendored datasets/',
  '  --materials <file>             material catalogue { families, specs } replacing the materials',
  '                                 dataset (eval only; ref uses the nearest materials.json from the case',
  '                                 directory up to the ref directory, if any)',
  '',
  'Exit codes: 0 ok; 1 eval found error diagnostics or a reference case failed; 2 usage or unreadable input.',
].join('\n');

/** Exit codes: 0 ok, 1 a check failed, 2 usage error or unreadable input. */
export function run(argv: readonly string[], io: CliIo): number {
  const [command, ...args] = argv;
  switch (command) {
    case '--version':
    case '-v':
      io.out(CORE_VERSION);
      return 0;
    case 'help':
    case '--help':
    case '-h':
      io.out(USAGE);
      return 0;
    case 'eval':
    case 'ref': {
      const parsed = parseArgs(command, args);
      if (!parsed.ok) {
        io.err(`tonnage-cli ${command}: ${parsed.message}\n\n${USAGE}`);
        return 2;
      }
      return command === 'eval' ? evalCommand(parsed.value, io) : refCommand(parsed.value, io);
    }
    default:
      io.err(command === undefined ? USAGE : `tonnage-cli: unknown command "${command}"\n\n${USAGE}`);
      return 2;
  }
}

interface Args {
  target: string;
  datasets: string;
  materials?: string;
  /** `ref` only: a package checked in place of the case's `case.json`. */
  package?: string;
  summary: boolean;
}

function parseArgs(
  command: 'eval' | 'ref',
  args: readonly string[],
): { ok: true; value: Args } | { ok: false; message: string } {
  const positional: string[] = [];
  const out: Omit<Args, 'target'> = { datasets: DEFAULT_DATASETS_DIR, summary: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (
      a === '--datasets' ||
      (a === '--materials' && command === 'eval') ||
      (a === '--package' && command === 'ref')
    ) {
      const v = args[++i];
      if (v === undefined) return { ok: false, message: `${a} needs a value` };
      if (a === '--datasets') out.datasets = v;
      else if (a === '--package') out.package = v;
      else out.materials = v;
    } else if (a === '--summary' && command === 'eval') out.summary = true;
    else if (a.startsWith('-')) return { ok: false, message: `unknown option "${a}"` };
    else positional.push(a);
  }
  const what = command === 'eval' ? '<case.json|package.zip>' : '<reference-cases dir>';
  if (positional.length === 0) return { ok: false, message: `missing ${what}` };
  if (positional.length > 1) return { ok: false, message: `expected one ${what}, got ${positional.length}` };
  return { ok: true, value: { target: positional[0]!, ...out } };
}

const isError = (d: Diagnostic): boolean => d.severity === 'error';

/** Every diagnostic of a project result: the project's, then each equipment's in project order. */
function allDiagnostics(r: ProjectResult): Diagnostic[] {
  return [...r.diagnostics, ...r.equipment.flatMap((e) => e.result.diagnostics)];
}

function evaluate(
  input: { project: Parameters<typeof evaluateProject>[0]; packs: EvaluationEnvironment['packs'] },
  data: Pick<LoadedDatasets, 'index' | 'parts'>,
  materials: Omit<MaterialCatalog, 'project'> | undefined,
): ProjectResult {
  return evaluateProject(input.project, {
    datasets: data.index,
    materials,
    packs: input.packs,
    parts: { builtin: data.parts },
  });
}

function evalCommand(args: Args, io: CliIo): number {
  const datasets = loadDatasetsDir(args.datasets);
  let materials: Omit<MaterialCatalog, 'project'> | undefined;
  if (args.materials !== undefined) {
    const m = loadMaterialsFile(args.materials);
    if (!m.ok) {
      io.err(`tonnage-cli eval: ${args.materials}: ${m.message}`);
      return 2;
    }
    materials = m.catalog;
  }
  const input = loadInput(args.target, datasets.index);
  if (!input.ok) {
    io.err(`tonnage-cli eval: ${args.target}: ${input.message}`);
    return 2;
  }
  const result = evaluate(input.value, datasets, materials);
  const diagnostics = [...datasets.diagnostics, ...input.value.diagnostics, ...result.diagnostics];
  const versions = datasetVersions(datasets.index);
  const out = args.summary
    ? {
        projectId: result.projectId,
        datasetVersions: versions,
        totals: result.totals,
        equipment: result.equipment.map((e, i) => {
          const eq = input.value.project.equipment[i]!;
          return {
            equipmentId: eq.id,
            tag: eq.tag,
            qty: eq.qty,
            weights: e.result.weights,
            diagnostics: e.result.diagnostics,
          };
        }),
        diagnostics,
      }
    : {
        projectId: result.projectId,
        datasetVersions: versions,
        totals: result.totals,
        subCategories: result.subCategories,
        softItems: result.softItems,
        diagnostics,
        equipment: result.equipment,
      };
  io.out(JSON.stringify(out, null, 2));
  const errors = [...diagnostics, ...result.equipment.flatMap((e) => e.result.diagnostics)].filter(
    isError,
  ).length;
  if (errors > 0) {
    io.err(`tonnage-cli eval: ${errors} error diagnostic(s); the weights are incomplete.`);
    return 1;
  }
  return 0;
}

// ── ref ─────────────────────────────────────────────────────────────────────────────────────────────

/** `expected.json` key → bucket (docs/TESTING.md §2, reference-cases/README.md). */
const EXPECTED_KEYS: Record<`${Bucket}Kg`, Bucket> = {
  fabricationKg: 'fabrication',
  emptyKg: 'empty',
  operatingKg: 'operating',
  shopHydroKg: 'shopHydro',
  siteHydroKg: 'siteHydro',
};

const Kg = z.number().nonnegative();
/**
 * `expected.json`: the five bucket totals (modelled + allowance, per unit, kg) of the case's one equipment, for an
 * exchanger optionally its bundle weight (`bundleKg`, the bundle total, KERNEL §6.6), the tolerance in % of each
 * expected value, and the warning codes the case accepts. Unknown keys are refused so a misspelt weight never
 * goes unchecked.
 */
export const ExpectedSchema = z.strictObject({
  fabricationKg: Kg,
  emptyKg: Kg,
  operatingKg: Kg,
  shopHydroKg: Kg,
  siteHydroKg: Kg,
  bundleKg: Kg.optional(),
  /**
   * Centre of gravity along the axis per bucket, mm from the layout datum (KERNEL §16.14, ADR-0111), within
   * `tolerancePct` % of the expected value; a bucket whose CG leaves a line out (no position) fails.
   */
  cgMm: z.partialRecord(z.enum(BUCKETS), z.number()).optional(),
  /** CG offset across the axis per bucket, [towards 0°, towards 90°] mm; within `tolerancePct` % of its length + 0.5 mm. */
  cgOffsetMm: z.partialRecord(z.enum(BUCKETS), z.tuple([z.number(), z.number()])).optional(),
  tolerancePct: z.number().positive(),
  allowWarnings: z.array(z.string().min(1)).optional(),
});
export type Expected = z.infer<typeof ExpectedSchema>;

const fmtKg = (v: number): string => v.toFixed(2);
function fmtPct(actual: number, expected: number): string {
  if (expected === 0) return actual === 0 ? '+0.00 %' : 'n/a';
  const p = ((actual - expected) / expected) * 100;
  return `${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(2)} %`;
}

function readCaseJson(path: string): { ok: true; value: unknown } | { ok: false; message: string } {
  try {
    return { ok: true, value: JSON.parse(readFileSync(path, 'utf8')) as unknown };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Where a case's material catalogue may be: the case directory, then each directory above it up to the `ref`
 * root, then the root's parent when the root is itself a case (`ref reference-cases/<slug>`). Nearest first.
 */
export function materialsCandidates(caseDir: string, root: string): string[] {
  const out: string[] = [];
  let d = resolve(caseDir);
  const top = resolve(root);
  for (;;) {
    out.push(join(d, 'materials.json'));
    if (d === top || dirname(d) === d) break;
    d = dirname(d);
  }
  if (existsSync(join(top, 'case.json'))) out.push(join(dirname(top), 'materials.json'));
  return out;
}

/**
 * Check one case directory. Returns the problems (empty = pass) and a one-line summary of the weights. With
 * `opts.input` (a `case.json` or a `.tonnage.zip`), that project is checked against the case's `expected.json`
 * and README instead of the case's own `case.json`: a package exported from the app must give the same weights.
 */
export function checkCase(
  dir: string,
  root: string,
  data: Pick<LoadedDatasets, 'index' | 'parts'>,
  opts: { input?: string } = {},
): { problems: string[]; summary: string } {
  const problems: string[] = [];
  if (!existsSync(join(dir, 'README.md')))
    problems.push('README.md missing (the hand calculation or citation)');

  let expected: Expected | undefined;
  const rawExpected = readCaseJson(join(dir, 'expected.json'));
  if (!rawExpected.ok) problems.push(`expected.json: ${rawExpected.message}`);
  else {
    const parsed = ExpectedSchema.safeParse(rawExpected.value);
    if (parsed.success) expected = parsed.data;
    else for (const i of parsed.error.issues) problems.push(`expected.json ${issuesText([i])}`);
  }

  const materialsPath = materialsCandidates(dir, root).find((p) => existsSync(p));
  let materials: Omit<MaterialCatalog, 'project'> | undefined;
  if (materialsPath) {
    const m = loadMaterialsFile(materialsPath);
    if (m.ok) materials = m.catalog;
    else problems.push(`${relative(root, materialsPath)}: ${m.message}`);
  }

  const inputPath = opts.input ?? join(dir, 'case.json');
  const inputName = opts.input === undefined ? 'case.json' : basename(opts.input);
  const input = loadInput(inputPath, data.index);
  if (!input.ok) {
    problems.push(`${inputName}: ${input.message}`);
    return { problems, summary: '' };
  }
  const count = input.value.project.equipment.length;
  if (count !== 1) {
    problems.push(`${inputName} must hold exactly one equipment, found ${count}`);
    return { problems, summary: '' };
  }

  const result = evaluate(input.value, data, materials);
  // Determinism (KERNEL §12): a second evaluation must be identical.
  if (canonicalJson(result) !== canonicalJson(evaluate(input.value, data, materials))) {
    problems.push('two evaluations differ (KERNEL §12 determinism)');
  }

  const allowed = new Set(expected?.allowWarnings ?? []);
  for (const d of [...input.value.diagnostics, ...allDiagnostics(result)]) {
    const where = d.path ? ` at ${d.path}` : '';
    if (d.severity === 'error') problems.push(`error ${d.code}${where}: ${d.message}`);
    else if (d.severity === 'warning' && !allowed.has(d.code)) {
      problems.push(
        `warning ${d.code}${where}: ${d.message} (list it in allowWarnings if the case expects it)`,
      );
    }
  }

  const weights = result.equipment[0]!.result.weights;
  const parts: string[] = [];
  for (const [key, bucket] of Object.entries(EXPECTED_KEYS) as [keyof typeof EXPECTED_KEYS, Bucket][]) {
    const actual = weights[bucket]?.total ?? 0;
    if (!expected) {
      parts.push(`${bucket} ${fmtKg(actual)} kg`);
      continue;
    }
    const exp = expected[key];
    const tol = expected.tolerancePct;
    const pct = fmtPct(actual, exp);
    parts.push(`${bucket} ${fmtKg(actual)} kg (${pct})`);
    if (Math.abs(actual - exp) > (tol / 100) * Math.abs(exp) + 1e-9) {
      problems.push(`${bucket} ${fmtKg(actual)} kg, expected ${fmtKg(exp)} kg ±${tol} % (${pct})`);
    }
  }
  const bundle = result.equipment[0]!.result.bundle;
  if (expected?.bundleKg !== undefined) {
    if (!bundle) problems.push('expected.json bundleKg, but the equipment has no bundle (not an exchanger)');
    else {
      const exp = expected.bundleKg;
      const pct = fmtPct(bundle.total, exp);
      parts.push(`bundle ${fmtKg(bundle.total)} kg (${pct})`);
      if (Math.abs(bundle.total - exp) > (expected.tolerancePct / 100) * Math.abs(exp) + 1e-9)
        problems.push(
          `bundle ${fmtKg(bundle.total)} kg, expected ${fmtKg(exp)} kg ±${expected.tolerancePct} % (${pct})`,
        );
    }
  } else if (bundle) parts.push(`bundle ${fmtKg(bundle.total)} kg`);
  const cg = result.equipment[0]!.result.cg;
  const tol = expected?.tolerancePct ?? 0;
  const cgOf = (b: Bucket): NonNullable<typeof cg>['buckets'][Bucket] | undefined => {
    const c = cg?.buckets[b];
    if (!c) problems.push(`expected.json gives a ${b} CG, but the kernel has none`);
    else if (c.placedKg < c.totalKg * (1 - 1e-9))
      problems.push(
        `${b} CG leaves ${fmtKg(c.totalKg - c.placedKg)} kg without a position (${cg!.unplacedLineIds.join(', ')})`,
      );
    return c;
  };
  for (const [b, exp] of Object.entries(expected?.cgMm ?? {}) as [Bucket, number][]) {
    const c = cgOf(b);
    if (!c) continue;
    parts.push(`${b} CG ${c.axialMm.toFixed(1)} mm (${fmtPct(c.axialMm, exp)})`);
    if (Math.abs(c.axialMm - exp) > (tol / 100) * Math.abs(exp) + 1e-9)
      problems.push(`${b} CG ${c.axialMm.toFixed(1)} mm, expected ${exp.toFixed(1)} mm ±${tol} %`);
  }
  for (const [b, exp] of Object.entries(expected?.cgOffsetMm ?? {}) as [Bucket, [number, number]][]) {
    const c = cgOf(b);
    if (!c) continue;
    const allow = (tol / 100) * Math.hypot(exp[0], exp[1]) + 0.5;
    const got = c.offsetMm.map((v) => v.toFixed(1)).join(', ');
    parts.push(`${b} CG offset [${got}] mm`);
    if (Math.abs(c.offsetMm[0] - exp[0]) > allow || Math.abs(c.offsetMm[1] - exp[1]) > allow)
      problems.push(`${b} CG offset [${got}] mm, expected [${exp.join(', ')}] mm ±${allow.toFixed(1)} mm`);
  }
  return { problems, summary: parts.join(', ') };
}

function refCommand(args: Args, io: CliIo): number {
  const dir = args.target;
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    io.err(`tonnage-cli ref: not a directory: ${dir}`);
    return 2;
  }
  if (args.package !== undefined) {
    if (!existsSync(join(dir, 'case.json'))) {
      io.err(`tonnage-cli ref: --package needs one case directory (with case.json), got ${dir}`);
      return 2;
    }
    if (!existsSync(args.package) || !statSync(args.package).isFile()) {
      io.err(`tonnage-cli ref: ${args.package}: no such file`);
      return 2;
    }
  }
  const cases = args.package !== undefined ? [dir] : findCases(dir);
  if (cases.length === 0) {
    io.out(`tonnage-cli ref: 0 reference cases in ${dir}`);
    return 0;
  }
  const datasets = loadDatasetsDir(args.datasets);
  let ok = true;
  for (const d of datasets.diagnostics) {
    io.err(`datasets: ${d.severity} ${d.code}: ${d.message}`);
    if (isError(d)) ok = false;
  }
  let passed = 0;
  for (const c of cases) {
    const name =
      args.package !== undefined
        ? `${basename(resolve(c))} from ${basename(args.package)}`
        : relative(dir, c) || '.';
    const { problems, summary } = checkCase(
      c,
      dir,
      datasets,
      args.package !== undefined ? { input: args.package } : {},
    );
    if (problems.length === 0) {
      passed++;
      io.out(`PASS ${name}: ${summary}`);
    } else {
      for (const p of problems) io.err(`FAIL ${name}: ${p}`);
    }
  }
  io.out(`tonnage-cli ref: ${passed} of ${cases.length} case(s) passed`);
  return ok && passed === cases.length ? 0 : 1;
}

/** Directories under `root` (inclusive) that contain a `case.json`, sorted for stable output. */
export function findCases(root: string): string[] {
  const found: string[] = [];
  const walk = (d: string): void => {
    if (existsSync(join(d, 'case.json'))) found.push(d);
    for (const name of readdirSync(d).sort()) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
    }
  };
  walk(root);
  return found;
}
