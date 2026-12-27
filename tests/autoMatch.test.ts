import { describe, expect, it } from "vitest";
import { applyBundleAutoMatchRules, matchesRule } from "../src/domain/autoMatch";
import type { Bundle, TrackedPr } from "../src/domain/types";

function makePr(overrides: Partial<TrackedPr> & { id: string }): TrackedPr {
	return {
		owner: "acme",
		repo: "api",
		nameWithOwner: "acme/api",
		number: 1,
		url: "https://github.com/acme/api/pull/1",
		title: "Implement feature",
		state: "open",
		isDraft: false,
		mergeable: "mergeable",
		author: "dev",
		baseRefName: "main",
		headRefName: "main",
		labels: [],
		additions: 0,
		deletions: 0,
		changedFiles: 0,
		createdAt: "2026-12-20T00:00:00Z",
		updatedAt: "2026-12-20T00:00:00Z",
		ciState: "none",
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

describe("autoMatch", () => {
	it("matches substring and regex across title, branch, and labels", () => {
		const pr = makePr({
			id: "a",
			title: "[PROJ-123] Add auth endpoint",
			headRefName: "feat/proj-123-auth",
			labels: ["release/2.4"],
		});

		expect(
			matchesRule(pr, {
				id: "r1",
				pattern: "proj-123",
				isRegex: false,
				matchTitle: true,
				matchBranch: false,
				matchLabels: false,
			}),
		).toBe(true);

		expect(
			matchesRule(pr, {
				id: "r2",
				pattern: "^feat\\/proj-\\d+",
				isRegex: true,
				matchTitle: false,
				matchBranch: true,
				matchLabels: false,
			}),
		).toBe(true);

		expect(
			matchesRule(pr, {
				id: "r3",
				pattern: "release/2\\.4",
				isRegex: true,
				matchTitle: false,
				matchBranch: false,
				matchLabels: true,
			}),
		).toBe(true);
	});

	it("returns false safely on invalid regex", () => {
		const pr = makePr({ id: "a", title: "Hello" });
		expect(
			matchesRule(pr, {
				id: "r",
				pattern: "[unclosed",
				isRegex: true,
				matchTitle: true,
				matchBranch: true,
				matchLabels: true,
			}),
		).toBe(false);
	});

	it("auto-assigns matching PRs while honoring excludedPrIds and archived flag", () => {
		const prs: Record<string, TrackedPr> = {
			p1: makePr({ id: "p1", title: "PROJ-99 API" }),
			p2: makePr({ id: "p2", title: "PROJ-99 Web" }),
		};
		const bundles: Record<string, Bundle> = {
			active: {
				id: "active",
				name: "Active",
				description: "",
				prIds: [],
				excludedPrIds: ["p2"],
				autoMatchRules: [
					{
						id: "r1",
						pattern: "PROJ-99",
						isRegex: false,
						matchTitle: true,
						matchBranch: true,
						matchLabels: false,
					},
				],
				archived: false,
				createdAt: "2026-12-20T00:00:00Z",
				updatedAt: "2026-12-20T00:00:00Z",
			},
			archived: {
				id: "archived",
				name: "Archived",
				description: "",
				prIds: [],
				excludedPrIds: [],
				autoMatchRules: [
					{
						id: "r2",
						pattern: "PROJ-99",
						isRegex: false,
						matchTitle: true,
						matchBranch: true,
						matchLabels: false,
					},
				],
				archived: true,
				createdAt: "2026-12-20T00:00:00Z",
				updatedAt: "2026-12-20T00:00:00Z",
			},
		};

		const added = applyBundleAutoMatchRules(prs, bundles);
		expect(added).toBe(1);
		expect(bundles.active?.prIds).toEqual(["p1"]);
		expect(bundles.archived?.prIds).toEqual([]);
	});
});
