# Releasing Tonnage

Status: ADR-0110. Tagging and deployment are `needs-human` steps (`docs/AUTODRIVE.md` §3): a thread prepares everything up to them and never runs them.

Tonnage is one product with one version. `package.json` at the root, `apps/web` and `packages/core` carry the same number; the web app stamps it into report headers and footers, package manifests, revision snapshots and library files (`__APP_VERSION__`, ARCHITECTURE §8); the kernel reports `CORE_VERSION` in `packages/core/src/index.ts`, which must equal `packages/core/package.json` (a unit test enforces it, so bump it with the version). It is not shown on a screen yet (issue filed for 1.0.x), so the smoke test reads it from a downloaded report's footer.

## 1. Prepare a release (any thread)

1. Every change that users or integrators would notice has a changeset (`pnpm changeset`, pick the package, write one or two sentences). Changes with no effect on behaviour (tests, docs, CI) do not.
2. `pnpm changeset version` consumes the pending changesets, bumps `apps/web` and `packages/core`, and writes their `CHANGELOG.md`. Then, by hand: set the same version in the root `package.json` and in `CORE_VERSION` (`packages/core/src/index.ts`), add a `## <version>` entry to the root `CHANGELOG.md`, and write `docs/release-notes/<version>.md` (what is in it, quality gates, known limits, upgrading).
3. `pnpm release:check` must pass. It verifies that the three versions agree, each changelog and the release notes carry the version, no changeset is pending, `datasets/VERSION` exists, the tag does not yet exist and the working tree is clean. It does not tag, push or deploy.
4. `pnpm check` is green on `main` (CI runs the same).

`pnpm changeset status` reports "no changesets" on a branch that holds a version bump, because the bumped `package.json` files differ from `main` and the changeset files are already consumed. On `main` after the merge it is clean. That is expected.

## 2. Tag (maintainer)

From an up-to-date `main` with a green CI run:

```
git fetch origin && git switch main && git pull --ff-only
pnpm install --frozen-lockfile
pnpm release:check
git tag -a v1.0.0 -m "Tonnage 1.0.0"
git push origin v1.0.0
gh release create v1.0.0 --title "Tonnage 1.0.0" --notes-file docs/release-notes/1.0.0.md
```

Pushing the tag starts `.github/workflows/deploy.yml`: it runs `pnpm check`, builds `apps/web`, uploads `dist` as the artifact `tonnage-web-v1.0.0`, and deploys to Cloudflare Pages only if the two secrets below exist. Never rewrite or move a tag that has been pushed; fix forward with a patch release.

## 3. Deploy checklist (maintainer, once)

The code is merged (ADR-0044); the account side is not.

1. **Cloudflare Pages project** named `tonnage` (direct upload; the workflow deploys with wrangler, so no Git integration is needed).
2. **Secrets** in the GitHub repository (Settings → Secrets and variables → Actions): `CLOUDFLARE_API_TOKEN` (Pages: Edit on that account) and `CLOUDFLARE_ACCOUNT_ID`.
3. **Custom domain** `tonnage.openengtools.com` on the Pages project, with the DNS record in the `openengtools.com` zone.
4. Push the tag (§2), or run the Deploy workflow by hand (`workflow_dispatch`) for a dry run: without secrets it is a build-only run.
5. **Smoke test** on the live URL, in a fresh browser profile:
   - Home loads and Help opens.
   - Response headers match `dist/_headers`: CSP, `frame-ancestors 'none'`, `nosniff`, `no-cache` on `sw.js`, `index.html` and the manifest, immutable caching on hashed assets.
   - Open the sample project, edit a value, download a PDF and a workbook; the PDF footer reads `Tonnage 1.0.0`.
   - Wait for "Tonnage is ready to work offline.", go offline, reload: the app, the sample and a PDF still work.
   - The network panel shows only requests to the site's own origin.
   - Install the PWA from the browser; deploy a second build later and confirm the reload banner appears and never reloads mid-edit.
6. **After the first deploy:** update the README status line and the link in "Quick start" if the address differs, announce, and close the release milestone.

## 4. Roll back

Cloudflare Pages keeps earlier deployments: promote the previous one in the dashboard. Service workers update on the next visit, and the app shows the reload banner. Then prepare a patch release (§1); do not delete the tag.

## 5. Not part of a release

- Dataset releases are made in `oet-datasets` and enter here through `pnpm sync:datasets` (a normal PR).
- The open `Review:` issues (`needs-human`) are product-default reviews that can ship after 1.0 as patch or minor releases.
