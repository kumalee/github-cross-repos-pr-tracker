import { describe, expect, it } from "vitest";
import { computeBundleRollup } from "../src/domain/rollup";
import type { Bundle, TrackedPr } from "../src/domain/types";

function makePr(overrides: Partial<TrackedPr> & { id: string }): TrackedPr {
	return {
		owner: "acme",
		repo: "web",
		nameWithOwner: "acme/web",
		number: 1,
		url: "https://github.com/acme/web/pull/1",
		title: "PR",
		state: "open",
		isDraft: false,
		mergeable: "mergeable",
		author: "dev",
		baseRefName: "main",
		headRefName: "feat/x",
		labels: [],
		additions: 10,
		deletions: 2,
		changedFiles: 1,
		createdAt: "2026-12-20T00:00:00Z",
		updatedAt: "2026-12-21T00:00:00Z",
		ciState: "success",
		checks: [],
		overallReviewState: "approved",
		reviewers: [],
		watchedApprovals: { kumali: "approved" },
		origin: "manual",
		pinned: false,
		lastSyncedAt: "2026-12-21T00:00:00Z",
		discoverySourceIds: [],
		...overrides,
	};
}

function makeBundle(prIds: string[]): Bundle {
	return {
		id: "b1",
		name: "Auth v2",
		description: "",
		prIds,
		excludedPrIds: [],
		autoMatchRules: [],
		archived: false,
		createdAt: "2026-12-20T00:00:00Z",
		updatedAt: "2026-12-20T00:00:00Z",
	};
}

describe("computeBundleRollup", () => {
	it("returns empty when bundle has no existing PRs", () => {
		expect(computeBundleRollup(makeBundle([]), {}, "kumali").state).toBe("empty");
	});

	it("returns complete when all PRs finished and at least one merged", () => {
		const prs = {
			a: makePr({ id: "a", state: "merged" }),
			b: makePr({ id: "b", state: "closed" }),
		};
		const rollup = computeBundleRollup(makeBundle(["a", "b"]), prs, "kumali");
		expect(rollup.state).toBe("complete");
		expect(rollup.mergedCount).toBe(1);
		expect(rollup.closedCount).toBe(1);
	});

	it("returns closed when all PRs closed without merging", () => {
		const prs = {
			a: makePr({ id: "a", state: "closed" }),
		};
		expect(computeBundleRollup(makeBundle(["a"]), prs, "kumali").state).toBe(
			"closed",
		);
	});

	it("returns blocked on CI failure, changes requested, or merge conflict", () => {
		expect(
			computeBundleRollup(
				makeBundle(["a"]),
				{ a: makePr({ id: "a", ciState: "failure" }) },
				"kumali",
			).state,
		).toBe("blocked");

		expect(
			computeBundleRollup(
				makeBundle(["a"]),
				{ a: makePr({ id: "a", overallReviewState: "changes_requested" }) },
				"kumali",
			).state,
		).toBe("blocked");

		expect(
			computeBundleRollup(
				makeBundle(["a"]),
				{ a: makePr({ id: "a", mergeable: "conflicting" }) },
				"kumali",
			).state,
		).toBe("blocked");
	});

	it("returns in_progress for draft, pending CI, or unapproved open PRs", () => {
		expect(
			computeBundleRollup(
				makeBundle(["a"]),
				{ a: makePr({ id: "a", isDraft: true }) },
				"kumali",
			).state,
		).toBe("in_progress");

		expect(
			computeBundleRollup(
				makeBundle(["a"]),
				{ a: makePr({ id: "a", ciState: "pending" }) },
				"kumali",
			).state,
		).toBe("in_progress");

		expect(
			computeBundleRollup(
				makeBundle(["a"]),
				{ a: makePr({ id: "a", overallReviewState: "pending" }) },
				"kumali",
			).state,
		).toBe("in_progress");
	});

	it("returns ready when all open PRs are green, approved, non-draft, and mergeable", () => {
		const prs = {
			a: makePr({ id: "a", state: "open" }),
			b: makePr({ id: "b", state: "merged" }),
		};
		const rollup = computeBundleRollup(makeBundle(["a", "b"]), prs, "kumali");
		expect(rollup.state).toBe("ready");
		expect(rollup.selfApprovedCount).toBe(2);
		expect(rollup.watchedApprovedCount).toBe(2);
	});
});
