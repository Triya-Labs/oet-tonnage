# Releasing Tonnage

Status: ADR-0110. Tagging and deployment are `needs-human` steps (`docs/AUTODRIVE.md` §3): a thread prepares everything up to them and never runs them.

Tonnage is one product with one version. `package.json` at the root, `apps/web` and `packages/core` carry the same number; the web app stamps it into report headers and footers, package manifests, revision snapshots and library files (`__APP_VERSION__`, ARCHITECTURE §8); the kernel reports `CORE_VERSION` in `packages/core/src/index.ts`, which must equal `packages/core/package.json` (a unit test enforces it, so bump it with the version). It is not shown on a screen yet (issue filed for 1.0.x), so the smoke test reads it from a downloaded report's footer.

## 1. Prepare a release (any thread)

Both packages are private, so `.changeset/config.json` sets `privatePackages.version`. Keep it: `@changesets/cli` 3 skips private packages without it, and `changeset version` then fails or bumps nothing.

1. Every change that users or integrators would notice has a changeset (`pnpm changeset`, pick the package, write one or two sentences). Changes with no effect on behaviour (tests, docs, CI) do not.
2. `pnpm changeset version` consumes the pending changesets, bumps `apps/web` and `packages/core`, and writes their `CHANGELOG.md`. Then, by hand: set the same version in the root `package.json` and in `CORE_VERSION` (`packages/core/src/index.ts`), add a `## <version>` entry to the root `CHANGELOG.md`, and write `docs/release-notes/<version>.md` (what is in it, quality gates, known limits, upgrading).
3. `pnpm release:check` must pass. It verifies that the three versions agree, each changelog and the release notes carry the version, no changeset is pending, `datasets/VERSION` exists, the tag does not yet exist and the working tree is clean. It does not tag, push or deploy.
4. `pnpm check` is green on `main` (CI runs the same).

`pnpm changeset status` reports "no changesets" on a branch that holds a version bump, because the bumped `package.json` files differ from `main` and the changeset files are already consumed. On `main` after the merge it is clean. That is expected.

## 2. Tag (maintainer)

From a `main` with a green CI run, either:

- **GitHub web UI:** Releases → Draft a new release → Choose a tag → type `v1.0.0` → "Create new tag: v1.0.0 on publish", target `main` → title `Tonnage 1.0.0`, paste `docs/release-notes/1.0.0.md` → Publish release. Publishing creates the tag, which starts the Deploy workflow.
- **Command line:**

  ```
  git fetch origin && git switch main && git pull --ff-only
  pnpm install --frozen-lockfile
  pnpm release:check
  git tag -a v1.0.0 -m "Tonnage 1.0.0"
  git push origin v1.0.0
  gh release create v1.0.0 --title "Tonnage 1.0.0" --notes-file docs/release-notes/1.0.0.md
  ```

A `v*` tag starts `.github/workflows/deploy.yml`: it runs `pnpm check`, uploads `dist` as the artifact `tonnage-web-v1.0.0`, and deploys it to the Cloudflare Pages project `tonnage` (tonnage.openengtools.com) if the two secrets below exist. Never rewrite or move a tag that has been pushed; fix forward with a patch release.

## 3. Deploy setup (maintainer, once)

Two Pages projects (ADR-0114): `tonnage-staging` gets every `main` commit that passed CI (`.github/workflows/deploy-staging.yml`, `noindex`), `tonnage` gets `v*` tags. `scripts/deploy-pages.sh` creates either project on its first deploy, so nothing is created by hand in Pages.

1. **`openengtools.com` on Cloudflare** (Websites → Add a domain; nameservers changed at the registrar) so Pages can create the DNS records.
2. **API token**: dashboard search (Ctrl/Cmd+K) "API tokens", or My Profile → API Tokens → Create token → start from scratch (custom token); one permission, Account → Cloudflare Pages → Edit, limited to this account. Copy it at once (it is shown only once). **Account ID**: Ctrl/Cmd+K → "Copy account ID", or Workers & Pages → Account details.
3. **Repository secrets** (Settings → Secrets and variables → Actions → New repository secret): `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. **First staging deploy**: Actions → Deploy staging → Run workflow (branch `main`). The run creates `tonnage-staging` and deploys it to `tonnage-staging.pages.dev` (Cloudflare may add a suffix if the name is taken).
5. **Custom domains**: Workers & Pages → `tonnage-staging` → Custom domains → Set up a custom domain → `tonnage-staging.openengtools.com` → Activate domain. After the first release (§2) do the same on `tonnage` with `tonnage.openengtools.com`. Do not add the CNAME by hand first; Pages adds it. The first `v1.0.0` deploy (2026-12-26) created `tonnage` at **`tonnage-2up.pages.dev`**: `tonnage.pages.dev` belongs to another Cloudflare account, so never use it as a check. Each run prints its address in the log line "Deployment complete! Take a peek over at …". A green deploy run with a custom domain that returns NXDOMAIN means this step is not done yet (or the `openengtools.com` zone is in a different Cloudflare account from the Pages projects).
6. **Smoke test** on the live URL, in a fresh browser profile:
   - Home loads and Help opens.
   - Response headers match `dist/_headers`: CSP, `frame-ancestors 'none'`, `nosniff`, `no-cache` on `sw.js`, `index.html` and the manifest, immutable caching on hashed assets (staging also sends `X-Robots-Tag: noindex`).
   - Open the sample project, edit a value, download a PDF and a workbook; the PDF footer reads `Tonnage 1.0.0`.
   - Wait for "Tonnage is ready to work offline.", go offline, reload: the app, the sample and a PDF still work.
   - The network panel shows only requests to the site's own origin.
   - Install the PWA from the browser; deploy a second build later and confirm the reload banner appears and never reloads mid-edit.
7. **After the first deploy:** update the README status line and the link in "Quick start" if the address differs, announce, and close the release milestone.

## 4. Roll back

Cloudflare Pages keeps earlier deployments: Workers & Pages → `tonnage` → Deployments → ⋯ on the previous production deployment → Rollback to this deployment. Or Actions → Deploy → Run workflow → "Use workflow from" → Tags → the previous tag, which rebuilds and redeploys it. Service workers update on the next visit, and the app shows the reload banner. Then prepare a patch release (§1); do not delete the tag.

## 5. Not part of a release

- Dataset releases are made in `oet-datasets` and enter here through `pnpm sync:datasets` (a normal PR).
- The open `Review:` issues (`needs-human`) are product-default reviews that can ship after 1.0 as patch or minor releases.
