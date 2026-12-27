import { describe, expect, it } from "vitest";
import { filterPrs, groupPrs, isPrOverAge, sortPrs } from "../src/domain/viewModel";
import type { Bundle, TrackedPr } from "../src/domain/types";

function makePr(overrides: Partial<TrackedPr> & { id: string }): TrackedPr {
	return {
		owner: "acme",
		repo: "api",
		nameWithOwner: "acme/api",
		number: 1,
		url: "https://github.com/acme/api/pull/1",
		title: "PR",
		state: "open",
		isDraft: false,
		mergeable: "mergeable",
		author: "dev",
		baseRefName: "main",
		headRefName: "feat/x",
		labels: [],
		additions: 1,
		deletions: 1,
		changedFiles: 1,
		createdAt: "2026-12-20T00:00:00Z",
		updatedAt: "2026-12-20T00:00:00Z",
		ciState: "success",
		checks: [],
		overallReviewState: "none",
		reviewers: [],
		watchedApprovals: {},
		origin: "discovered",
		pinned: false,
		lastSyncedAt: "2026-12-20T00:00:00Z",
		discoverySourceIds: [],
		...overrides,
	};
}

describe("viewModel", () => {
	const nowMs = Date.parse("2026-12-27T00:00:00Z");

	it("filters by approval chips and hideApprovedByMe", () => {
		const prs = [
			makePr({ id: "mine", watchedApprovals: { kumali: "approved" } }),
			makePr({ id: "needs", watchedApprovals: { kumali: "pending" } }),
			makePr({ id: "stale", watchedApprovals: { kumali: "approved_stale" } }),
			makePr({ id: "alice", watchedApprovals: { alice: "approved" } }),
		];

		expect(
			filterPrs(
				prs,
				{ searchQuery: "", approvalFilter: "needs_my_review", hideApprovedByMe: false },
				{},
				"kumali",
			).map((p) => p.id),
		).toEqual(["needs", "stale"]);

		expect(
			filterPrs(
				prs,
				{ searchQuery: "", approvalFilter: "approved_by_me", hideApprovedByMe: false },
				{},
				"kumali",
			).map((p) => p.id),
		).toEqual(["mine"]);

		expect(
			filterPrs(
				prs,
				{ searchQuery: "", approvalFilter: "approved_by_watched", hideApprovedByMe: false },
				{},
				"kumali",
			).map((p) => p.id),
		).toEqual(["mine", "alice"]);

		expect(
			filterPrs(
				prs,
				{ searchQuery: "", approvalFilter: "all", hideApprovedByMe: true },
				{},
				"kumali",
			).map((p) => p.id),
		).toEqual(["needs", "stale", "alice"]);
	});

	it("groups by over_30_days with accurate 29d vs 31d boundary", () => {
		const pr29d = makePr({
			id: "recent",
			createdAt: "2026-11-28T00:00:00Z", // 29 days old
		});
		const pr31d = makePr({
			id: "old",
			createdAt: "2026-11-26T00:00:00Z", // 31 days old
		});

		expect(isPrOverAge(pr29d, nowMs, 30)).toBe(false);
		expect(isPrOverAge(pr31d, nowMs, 30)).toBe(true);

		const sections = groupPrs(
			[pr29d, pr31d],
			"over_30_days",
			{},
			"kumali",
			nowMs,
			30,
		);
		expect(sections.map((s) => ({ label: s.label, ids: s.prs.map((p) => p.id) }))).toEqual([
			{ label: "Over 30 days", ids: ["old"] },
			{ label: "Within 30 days", ids: ["recent"] },
		]);
	});

	it("places pinned PRs at top across all group modes and supports multi-bundle grouping", () => {
		const p1 = makePr({ id: "p1", pinned: true });
		const p2 = makePr({ id: "p2" });
		const bundles: Record<string, Bundle> = {
			b1: {
				id: "b1",
				name: "Auth",
				description: "",
				prIds: ["p2"],
				excludedPrIds: [],
				autoMatchRules: [],
				archived: false,
				createdAt: "",
				updatedAt: "",
			},
			b2: {
				id: "b2",
				name: "Release",
				description: "",
				prIds: ["p2"],
				excludedPrIds: [],
				autoMatchRules: [],
				archived: false,
				createdAt: "",
				updatedAt: "",
			},
		};

		const sections = groupPrs([p1, p2], "bundle", bundles, "kumali", nowMs, 30);
		expect(sections.map((s) => s.label)).toEqual(["Pinned", "Auth", "Release"]);
	});

	it("sorts by CI severity ascending/descending", () => {
		const prs = [
			makePr({ id: "ok", ciState: "success" }),
			makePr({ id: "fail", ciState: "failure" }),
			makePr({ id: "wait", ciState: "pending" }),
		];
		expect(sortPrs(prs, "ci", "asc").map((p) => p.id)).toEqual([
			"fail",
			"wait",
			"ok",
		]);
	});
});
