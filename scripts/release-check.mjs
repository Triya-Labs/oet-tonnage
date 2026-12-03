// Release readiness check (M8 Rel, ADR-0110). Run `pnpm release:check` on `main` before tagging; it is not part of
// `pnpm check` because it is only meant to pass at the moment of a release (no pending changesets, versions agree).
//
// It never tags, pushes or deploys. On success it prints the tag command for the maintainer (docs/RELEASE.md).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const failures = [];
const fail = (msg) => failures.push(msg);

const SEMVER = /^\d+\.\d+\.\d+$/;
const manifests = ['package.json', 'apps/web/package.json', 'packages/core/package.json'];
const versions = manifests.map((p) => ({ p, v: JSON.parse(read(p)).version }));
for (const { p, v } of versions) if (!SEMVER.test(v)) fail(`${p}: version "${v}" is not MAJOR.MINOR.PATCH`);
const version = versions[0].v;
for (const { p, v } of versions)
  if (v !== version) fail(`${p}: version ${v} differs from the root ${version}`);

// The kernel's own constant (cited by the CLI) follows package.json; a unit test enforces the same.
const coreSrc = read('packages/core/src/index.ts');
if (!coreSrc.includes(`CORE_VERSION = '${version}'`))
  fail(`CORE_VERSION in packages/core/src/index.ts is not '${version}'`);

// Each generated package CHANGELOG starts with this version; the root CHANGELOG and the release notes mention it.
for (const p of ['apps/web/CHANGELOG.md', 'packages/core/CHANGELOG.md']) {
  if (!existsSync(join(root, p))) fail(`${p} is missing (run \`pnpm changeset version\`)`);
  else if (!new RegExp(`^## ${version.replaceAll('.', '\\.')}$`, 'm').test(read(p)))
    fail(`${p} has no "## ${version}" entry`);
}
if (!existsSync(join(root, 'CHANGELOG.md'))) fail('CHANGELOG.md is missing');
else if (!read('CHANGELOG.md').includes(`## ${version}`)) fail(`CHANGELOG.md has no "## ${version}" entry`);
const notes = `docs/release-notes/${version}.md`;
if (!existsSync(join(root, notes))) fail(`${notes} is missing`);

// No unreleased changesets: a pending one means `changeset version` has not been run for it.
const pending = readdirSync(join(root, '.changeset')).filter((f) => f.endsWith('.md') && f !== 'README.md');
if (pending.length) fail(`pending changesets: ${pending.join(', ')} (run \`pnpm changeset version\`)`);

// Datasets are vendored from a pinned oet-datasets commit (ARCHITECTURE §8).
if (!existsSync(join(root, 'datasets/VERSION')))
  fail('datasets/VERSION is missing (run `pnpm sync:datasets`)');

const git = (...args) => {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
};
const tag = `v${version}`;
if (git('tag', '--list', tag)) fail(`tag ${tag} already exists`);
const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
const dirty = git('status', '--porcelain');
if (dirty) fail('working tree is not clean');

if (failures.length) {
  console.error(`release:check found ${failures.length} problem${failures.length === 1 ? '' : 's'}:`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(`release:check passed for ${tag} (on ${branch ?? 'unknown branch'}).`);
console.log(
  'Not run by this script: pnpm check, tagging, deploy. Next, from an up-to-date `main` (docs/RELEASE.md):',
);
console.log(`  git tag -a ${tag} -m "Tonnage ${version}" && git push origin ${tag}`);
