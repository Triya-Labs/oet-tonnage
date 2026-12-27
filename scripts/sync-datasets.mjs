// Syncs datasets/ from the oet-datasets repository (ADR-0007, docs/DATASETS.md).
// Copies upstream datasets/*.json into datasets/, and packs/ and parts/ (built-in parametric parts) into
// datasets/packs/ and datasets/parts/, and records the upstream commit in datasets/VERSION. Never hand-edit datasets/ here; change oet-datasets and re-run this.
// Usage: pnpm sync:datasets [git-url] [ref]      (defaults: the oet-datasets repo, main)
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DEFAULT_URL = 'https://github.com/Triya-Labs/oet-datasets.git';
const url = process.argv[2] ?? DEFAULT_URL;
const ref = process.argv[3] ?? 'main';
const tmp = '.tmp-oet-datasets';

rmSync(tmp, { recursive: true, force: true });
try {
  // execFileSync, not a shell string: url and ref come from the command line.
  execFileSync('git', ['clone', '--depth', '1', '--branch', ref, '--', url, tmp], { stdio: 'inherit' });
  const sha = execFileSync('git', ['-C', tmp, 'rev-parse', 'HEAD']).toString().trim();

  // Replace everything except this repo's own datasets/README.md.
  mkdirSync('datasets', { recursive: true });
  for (const entry of readdirSync('datasets')) {
    if (entry !== 'README.md') rmSync(join('datasets', entry), { recursive: true, force: true });
  }
  // Upstream may not have datasets/, packs/ or parts/ yet; copy whatever exists.
  const copied = [];
  for (const [from, to] of [
    ['datasets', 'datasets'],
    ['packs', join('datasets', 'packs')],
    ['parts', join('datasets', 'parts')],
  ]) {
    if (existsSync(join(tmp, from))) {
      cpSync(join(tmp, from), to, { recursive: true });
      copied.push(from);
    }
  }
  writeFileSync(join('datasets', 'VERSION'), `${url}@${sha}\n`);
  console.log(
    `synced ${copied.join(' + ') || 'nothing (upstream has no datasets/, packs/ or parts/ yet)'} from ${url}@${sha}`,
  );
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
