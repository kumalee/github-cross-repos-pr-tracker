# GitHub Cross-Repo PR Tracker

An Obsidian plugin for monitoring GitHub pull requests across multiple repositories, coordinating related PRs into cross-repo bundles, and tracking CI checks and watched-reviewer approvals directly from the sidebar.

## Language

**Tracked PR**:
A GitHub pull request monitored by the plugin, whether added manually by URL or discovered automatically across repositories.
_Avoid_: item, entry, ticket

**Bundle**:
A named, coordinated set of related Tracked PRs spanning one or more repositories; a Tracked PR may belong to multiple Bundles.
_Avoid_: group, stack, collection, workstream

**Discovery Source**:
A configured repository or organization watchlist rule, or a custom GitHub search query, used to automatically find pull requests across repositories.
_Avoid_: feed, subscription, sync rule

**Watched Reviewer**:
A GitHub user—automatically including the authenticated user plus any configured usernames—whose review and approval state is explicitly tracked and highlighted.
_Avoid_: follower, approver, account

**Effective Approval**:
A Watched Reviewer's current actionable review state on a Tracked PR, distinguishing an active approval from one that was dismissed, overridden by requested changes, or made stale by a subsequent re-review request.
_Avoid_: raw approval, review, sign-off

**Rollup Status**:
The single derived readiness state of a Bundle (`Blocked`, `In Progress`, `Ready`, `Complete`, `Closed`, or `Empty`) computed from the states, checks, reviews, and mergeability of its member Tracked PRs.
_Avoid_: aggregate status, summary state

**Linked Note**:
An Obsidian vault Markdown note associated with a Tracked PR or Bundle for reference and context, without transferring source-of-truth state into the note.
_Avoid_: attached file, companion note
