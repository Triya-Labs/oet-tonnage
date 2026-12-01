// Syncs datasets/ from the oet-datasets repository (default: main). Records upstream commit in datasets/VERSION.
// Usage: node scripts/sync-datasets.mjs [git-url] [ref]
import { execSync } from 'node:child_process';
import { rmSync, mkdirSync, cpSync, writeFileSync } from 'node:fs';
const url = process.argv[2] ?? 'https://github.com/<owner>/oet-datasets.git';
const ref = process.argv[3] ?? 'main';
const tmp = '.tmp-oet-datasets';
rmSync(tmp, { recursive: true, force: true });
execSync(`git clone --depth 1 --branch ${ref} ${url} ${tmp}`, { stdio: 'inherit' });
const sha = execSync(`git -C ${tmp} rev-parse HEAD`).toString().trim();
rmSync('datasets', { recursive: true, force: true });
mkdirSync('datasets', { recursive: true });
cpSync(`${tmp}/datasets`, 'datasets', { recursive: true });
cpSync(`${tmp}/packs`, 'datasets/packs', { recursive: true });
writeFileSync('datasets/VERSION', `${url}@${sha}\n`);
rmSync(tmp, { recursive: true, force: true });
console.log(`synced datasets from ${url}@${sha}`);
