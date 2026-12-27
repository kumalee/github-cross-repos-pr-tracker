# Use GitHub GraphQL API v4 as the primary transport

We use GitHub's GraphQL API v4 instead of REST to search across repositories and fetch pull request details, diff stats, review requests, opinionated reviews, and unified Check Run plus Commit Status rollups (`statusCheckRollup`). Fetching 30 PRs with equivalent detail in REST requires ~120 HTTP calls (hitting secondary rate limits and adding mobile latency), whereas GraphQL retrieves them in 1–2 requests.

## Consequences

- Fine-grained and classic personal access tokens must allow read access to pull requests, checks, and commit statuses; organizations using SAML SSO require the token to be authorized for the organization.
- Batch lookups chunk pull requests (15 per query) to stay well within GraphQL query cost and node limits.
