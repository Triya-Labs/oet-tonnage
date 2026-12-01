# Setup guide — GitHub repos + Claude Code project in autodrive

Total time ≈ 45 minutes once. After that your involvement is the 30-minute weekly routine in `docs/AUTODRIVE.md` §8.

## 0. Before you start

- A Claude Pro or Max account with **Projects** visible at https://claude.ai/code (sidebar → Projects, or under **More**). Projects are in public beta on Pro/Max and roll out gradually; if you don't see it, join the waitlist at https://claude.com/form/projects and use plain cloud sessions with the same prompts in the meantime.
- A GitHub account (personal is fine; an org works too but only an org owner can install the GitHub App).
- Node 22 + pnpm 9 locally (`corepack enable && corepack prepare pnpm@9.12.0 --activate`) for the one-time initial push and the occasional local check. Everything else runs in the cloud.

## 1. Create the two repositories

```bash
# in the folder containing oet-tonnage/ and oet-datasets/ from the zip
gh auth login                               # once
gh repo create oet-tonnage --public --description "Tonnage — fabrication weight, BOM, MTO & cost for static equipment (Open Engineering Tools)"
gh repo create oet-datasets --public --description "Datasets and standard packs for Tonnage (Open Engineering Tools)"

cd oet-tonnage
sed -i 's/<owner>/YOUR_GITHUB_USERNAME/g' README.md CONTRIBUTING.md .github/CODEOWNERS scripts/sync-datasets.mjs
git init -b main && git add -A && git commit -m "chore: bootstrap Tonnage from PRD and architecture docs"
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/oet-tonnage.git && git push -u origin main

cd ../oet-datasets
sed -i 's/<owner>/YOUR_GITHUB_USERNAME/g' README.md CONTRIBUTING.md
git init -b main && git add -A && git commit -m "chore: bootstrap oet-datasets"
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/oet-datasets.git && git push -u origin main
```

## 2. Protect `main` and enable auto-merge (both repos)

GitHub → repo → **Settings → General**: tick **Allow auto-merge**, tick **Allow squash merging** only (untick merge commits and rebase), tick **Automatically delete head branches**.

**Settings → Branches → Add branch ruleset** (or classic protection) for `main`:
- Require a pull request before merging; required approvals **0** (CODEOWNERS review is enforced separately), tick **Require review from Code Owners**.
- Require status checks to pass: add `check` and `datasets-provenance` (they appear after the first CI run; come back and add them after the M0 PR).
- Require linear history. Do not allow force pushes or deletions.
- Tick "Do not allow bypassing" only if you don't want yourself to bypass; leaving it unticked keeps you able to fix things manually.

**Settings → Actions → General → Workflow permissions**: Read and write; tick "Allow GitHub Actions to create and approve pull requests".

Create the labels (run once per repo):

```bash
for l in "type:feature" "type:bug" "type:dataset" "type:validation-case" "autodrive:ready" "needs-human" "area:kernel" "area:datasets" "area:ui" "area:reports" "area:packages" "area:docs" milestone:M0 milestone:M1 milestone:M2 milestone:M3 milestone:M4 milestone:M5 milestone:M6 milestone:M7 milestone:M8; do gh label create "$l" --force; done
```

## 3. Connect GitHub to Claude and install the Claude GitHub App

1. Go to https://claude.ai/code. On first visit it walks you through connecting GitHub; otherwise connect from your account's GitHub settings there.
2. Install the **Claude GitHub App** at https://github.com/apps/claude and grant it **both** repositories (`oet-tonnage`, `oet-datasets`). For a personal account you can grant "All repositories". Projects need this App installed — a `/web-setup` terminal token is not enough.
3. Check at https://github.com/settings/installations that both repos are listed under **Repository access**.

## 4. Create the Claude Code project

1. https://claude.ai/code → **Projects** → **New project**.
2. **Name**: `Tonnage`. **Goal**: `Ship Tonnage v1.0 per docs/ROADMAP.md with every milestone's acceptance checks green on main.`
3. **Context → Add**: repository `oet-tonnage` (add `oet-datasets` too so dataset threads start with it; or leave it off and threads add it when needed).
4. **Create project**. If Claude posts **Setup recommendations**, review them; switch off anything odd; click **Update setup**.
5. Gear icon → **Project settings → Memory → Project instructions**: paste the full text of `prompts/00-project-instructions.md` (it is under the 16,000-character limit). Save.
6. **Project settings → General**: Thread model **Opus**, Thread effort **High**; Coordinator model **Opus**, effort **Low** (defaults). You will tell the coordinator to use Sonnet for lighter tasks in the kickoff prompt.
7. **Project settings → Environment**: leave the default Anthropic-hosted environment (it reaches npm). Nothing else is needed; no secrets.
8. (Optional) **Project settings → Plugins**: none required.

## 5. Kick off

Paste `prompts/01-kickoff.md` as your first message. Claude will start the M0 bootstrap thread, then M1 threads as M0 merges, plus the `pipe.b36` dataset thread, and will set up the three scheduled tasks (nightly review, weekly integrator, issue triage). Leave the tab; cloud threads keep running after you close your laptop.

After the M0 PR merges (first CI run), go back to GitHub branch protection and add the `check` and `datasets-provenance` status checks as required.

## 6. Your weekly 30 minutes

1. Open the project; read the weekly digest (Sunday 20:00 IST).
2. **Overview → Waiting on you**: answer each in one line.
3. Review `needs-human` PRs: dataset spot-checks (open the catalogue PDF, tick the sampled rows in the PR, approve), PRD changes, workflow changes.
4. Reply "continue" or adjust.

## 7. Steering phrases you'll use

- "Propose threads and wait for my go-ahead before starting them" — when you want control for a while.
- "Run at most two threads at a time" / "use Sonnet for this".
- "Tell me what's wrong in the repo and don't fix anything yet".
- "Remember: <correction>" — goes into project memory for all later threads.
- "Give me a status update on every thread".
- "Pause the project" — Project settings → General → Pause (stops everything).

## 8. Usage expectations and safeguards

- A project draws on your plan faster than single sessions; threads that hit the five-hour/weekly limit wait and resume automatically. The hard cap is 200 new threads/day across projects — the 3/5 concurrency rule keeps you far below.
- If cost matters more than speed: set Thread model to Sonnet in Project settings and tell the coordinator "Opus only for `packages/core` kernel and model threads".
- Everything lands as PRs; nothing deploys until you push a `v*` tag (deploy workflow). The site cannot change without you.

## 9. Troubleshooting

- *Repository access errors* → the Claude GitHub App isn't on that repo or isn't linked to the connected account: use the message's **Install GitHub App** / reconnect link, then **Check again**.
- *Threads guessed instead of asking* → ask "For every open thread, list what you asked it to do, what it assumed or couldn't reach, and what it's waiting on", fix the gap once in project instructions, resend one thread.
- *A thread looks stuck* → open it; it is usually still working or waiting on a permission prompt inside the thread.
- *Claude hasn't responded* banner → **Restart Claude** in Project settings → General.
