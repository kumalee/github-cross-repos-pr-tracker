# GitHub Cross-Repo PR Tracker

An Obsidian Desktop plugin (`v1.11.4+`) for monitoring GitHub pull requests across multiple repositories, coordinating related PRs into cross-repo **Bundles**, and syncing read-only CI and **Watched Reviewer** approval status directly in the sidebar.

## Features

- **Cross-repo auto-discovery**: Guided watchlist (`owner/repo`, `org`, all open PRs in listed repos/orgs, authored, review-requested, assigned, and `reviewed-by` watched reviewers) plus custom GitHub Search queries with cursor pagination.
- **Manual PR tracking**: Paste one or multiple GitHub PR URLs to track alongside discovered PRs.
- **Cross-repo Bundles**: Group related PRs across multiple repos (many-to-many) with rolled-up readiness (`Blocked`, `In Progress`, `Ready`, `Complete`, `Closed`, `Empty`), merge progress counters, and optional substring/regex auto-match rules (with sticky exclusions when you remove a PR manually).
- **Watched Reviewer approvals**: Automatically tracks your own login (`@me`) plus configured usernames, distinguishing active approvals (`✓ You`) from stale approvals where re-review was requested (`↻ You (stale)`) and requested changes (`✗ @alice`).
- **Unified CI checks**: Aggregates both GitHub Check Runs (Actions / Apps) and Commit Statuses (external CI) via GitHub GraphQL API v4.
- **Sidebar tabs & grouping**: Switch between `PRs` and `Bundles`, pin important PRs, filter by approval chips (`All`, `Needs my review`, `Approved by me`, `Approved by watched`, `Hide approved by me`), sort, and group by `Status`, `Repo`, `Bundle`, `Approval`, or **`Over 30 days`**.
- **Linked Notes**: Associate existing or newly created static Markdown notes with PRs or Bundles. Links live in plugin data and follow vault renames/deletes without mutating your Markdown files.
- **Read-only & secure**: Supports Obsidian's native **Keychain (`SecretStorage`)** or **GitHub CLI (`gh auth token`)** (for orgs that disable Personal Access Tokens). Raw tokens are never saved in `data.json`.

## Installation

### From Obsidian Community Plugins
Once approved in the directory: **Settings → Community plugins → Browse → GitHub Cross-Repo PR Tracker**.

### Via BRAT (Beta)
1. Install the **BRAT** community plugin.
2. Add `kumalee/github-cross-repos-pr-tracker` in BRAT settings.
3. Enable **GitHub Cross-Repo PR Tracker** under **Settings → Community plugins**.

### Manual Installation
1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release.
2. Copy them into `<your-vault>/.obsidian/plugins/github-cross-repos-pr-tracker/`.
3. Reload Obsidian and enable the plugin under **Settings → Community plugins**.

## Setup

Choose one authentication method in **Settings → Community plugins → GitHub Cross-Repo PR Tracker**:

- **Option A — GitHub CLI (`gh auth token`, Desktop only)**: Recommended if your org disables PATs or rotates temporary tokens. Authenticate once in your terminal (`gh auth login`, and `gh auth refresh -s read:org` if org repos require org scope), then select **GitHub CLI (`gh auth token`)** in settings. The plugin fetches the token on demand, caches it only in memory (60s), and auto-retries once on HTTP `401`.
- **Option B — Obsidian Keychain (`SecretStorage`)**: Create a read-only GitHub Personal Access Token (pull requests, checks, and commit statuses; authorize SSO if needed), add it in **Settings → Keychain**, and select the secret ID in the plugin settings.

Then:
1. Click **Test** connection to verify your GitHub login.
2. Configure optional **Watched reviewers**, **Guided discovery watchlist** (repos/orgs), or **Custom search queries**.
3. Open the sidebar via the PR ribbon icon or command palette (**Open PR tracker sidebar**) and click **Refresh**.

## Network & Privacy

- Makes **read-only** GraphQL requests exclusively to `https://api.github.com/graphql`.
- No telemetry, analytics, or third-party servers.
- Credentials are never written to `data.json` (only the Keychain secret ID or `gh` CLI configuration flags are stored).

## Development

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

See [GLOSSARY.md](./GLOSSARY.md) for domain terminology and [docs/adr/](./docs/adr/) for key architectural decisions.

## License

MIT — see [LICENSE](./LICENSE).
