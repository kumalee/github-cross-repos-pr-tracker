# Support GitHub CLI (`gh auth token`) as a Desktop-only auth mode

Some GitHub organizations disable Personal Access Tokens or enforce short-lived OAuth tokens while permitting GitHub CLI (`gh`) OAuth tokens. We add `gh auth token` as an optional Desktop-only authentication mode alongside Obsidian's native `SecretStorage` (Keychain), caching the resolved token strictly in memory with a short TTL and retrying once on HTTP 401.

To avoid breaking mobile vaults, `child_process` is loaded lazily behind a `Platform.isDesktopApp` guard, and common Homebrew/system paths (`/opt/homebrew/bin/gh`, `/usr/local/bin/gh`, `/usr/bin/gh`, `gh`) are probed automatically because macOS GUI apps do not inherit Homebrew's `PATH`.

## Consequences

- Mobile Obsidian cannot use `gh auth token`; `manifest.json` sets `"isDesktopOnly": true` to comply with Obsidian Community Plugin automated review checks for `child_process`.
