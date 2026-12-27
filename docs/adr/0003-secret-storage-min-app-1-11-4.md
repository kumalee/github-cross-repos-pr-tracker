# Require Obsidian 1.11.4+ for native SecretStorage

We store the GitHub Personal Access Token reference using Obsidian's native `SecretStorage` API and `SecretComponent` UI, setting `minAppVersion` to `1.11.4` with no plaintext token fallback in `data.json`. Keeping tokens out of vault configuration files protects credentials from accidental git commits or cloud sync leaks and lets users reuse a single secret across plugins.

## Consequences

- Users on Obsidian versions older than `1.11.4` cannot install or run this plugin.
- `data.json` stores only the secret identifier (`tokenSecretName`), never the raw token value.
