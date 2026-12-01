// tonnage-cli command handling, separated from the entry point so it can be unit-tested.
// The kernel commands (`eval`, and evaluating reference cases in `ref`) arrive in M1.12
// (docs/ROADMAP.md). Until then the CLI only discovers reference cases and refuses to pass any it
// cannot evaluate: an unevaluated case must fail CI, never pass silently (docs/TESTING.md §2).
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { CORE_VERSION } from '../src/index';

export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
}

export const USAGE = [
  'Usage: tonnage-cli <command> [args]',
  '',
  '  eval <case.json|package.zip>   evaluate and print EquipmentResult/ProjectResult JSON (M1.12)',
  '  ref <reference-cases dir>      run every case against expected.json; exit 1 on failure',
  '  --version                      print the kernel version',
  '  help                           print this message',
].join('\n');

/** Exit codes: 0 ok, 1 a check failed, 2 usage error or command not available yet. */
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
      io.err('tonnage-cli eval: not implemented yet (docs/ROADMAP.md M1.12).');
      return 2;
    case 'ref':
      return ref(args[0], io);
    default:
      io.err(command === undefined ? USAGE : `tonnage-cli: unknown command "${command}"\n\n${USAGE}`);
      return 2;
  }
}

function ref(dir: string | undefined, io: CliIo): number {
  if (dir === undefined) {
    io.err('tonnage-cli ref: missing <reference-cases dir>');
    return 2;
  }
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    io.err(`tonnage-cli ref: not a directory: ${dir}`);
    return 2;
  }
  const cases = findCases(dir).map((p) => relative(dir, p) || '.');
  if (cases.length === 0) {
    io.out(`tonnage-cli ref: 0 reference cases in ${dir}`);
    return 0;
  }
  for (const c of cases) io.err(`${c}: not evaluated: the kernel cannot evaluate cases yet (M1.12)`);
  io.err(`tonnage-cli ref: ${cases.length} case(s) found, 0 evaluated`);
  return 1;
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
