import { describe, expect, it } from "vitest";
import { getPrIdsNeedingRefresh, mergeSyncedPrs } from "../src/domain/lifecycle";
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
		createdAt: "2026-12-01T00:00:00Z",
		updatedAt: "2026-12-20T00:00:00Z",
		ciState: "success",
		checks: [],
		overallReviewState: "approved",
		reviewers: [],
		watchedApprovals: {},
		origin: "discovered",
		pinned: false,
		lastSyncedAt: "2026-12-20T00:00:00Z",
		discoverySourceIds: [],
		...overrides,
	};
}

describe("lifecycle", () => {
	const nowIso = "2026-12-27T06:00:00Z";

	it("applies 3-tier retention rules on closed/merged PRs", () => {
		const bundles: Record<string, Bundle> = {
			b1: {
				id: "b1",
				name: "Bundle",
				description: "",
				prIds: ["bundled-merged"],
				excludedPrIds: [],
				autoMatchRules: [],
				archived: false,
				createdAt: nowIso,
				updatedAt: nowIso,
			},
		};

		const existing: Record<string, TrackedPr> = {
			"bundled-merged": makePr({
				id: "bundled-merged",
				state: "merged",
				mergedAt: "2026-12-01T00:00:00Z",
			}),
			"manual-closed": makePr({
				id: "manual-closed",
				origin: "manual",
				state: "closed",
				closedAt: "2026-12-01T00:00:00Z",
			}),
			"pinned-closed": makePr({
				id: "pinned-closed",
				origin: "discovered",
				pinned: true,
				state: "closed",
				closedAt: "2026-12-01T00:00:00Z",
			}),
			"expired-discovered": makePr({
				id: "expired-discovered",
				origin: "discovered",
				state: "merged",
				mergedAt: "2026-12-25T00:00:00Z",
			}),
			"recent-discovered": makePr({
				id: "recent-discovered",
				origin: "discovered",
				state: "merged",
				mergedAt: "2026-12-27T01:00:00Z",
			}),
		};

		const merged = mergeSyncedPrs({
			existing,
			discovered: [],
			refreshedManual: [],
			bundles,
			closedGracePeriodHours: 24,
			nowIso,
		});

		expect(Object.keys(merged).sort()).toEqual([
			"bundled-merged",
			"manual-closed",
			"pinned-closed",
			"recent-discovered",
		]);
	});

	it("preserves pinned, linkedNotePath, and promotes origin to both", () => {
		const existing: Record<string, TrackedPr> = {
			p1: makePr({
				id: "p1",
				origin: "manual",
				pinned: true,
				linkedNotePath: "Notes/PR-1.md",
			}),
		};

		const merged = mergeSyncedPrs({
			existing,
			discovered: [
				makePr({
					id: "p1",
					origin: "discovered",
					title: "Updated title",
					discoverySourceIds: ["guided:authored"],
				}),
			],
			refreshedManual: [],
			bundles: {},
			closedGracePeriodHours: 24,
			nowIso,
		});

		expect(merged.p1).toMatchObject({
			title: "Updated title",
			origin: "both",
			pinned: true,
			linkedNotePath: "Notes/PR-1.md",
			discoverySourceIds: ["guided:authored"],
		});
	});

	it("returns only open manual, pinned, or bundled PRs for batch refresh", () => {
		const bundles: Record<string, Bundle> = {
			b1: {
				id: "b1",
				name: "B",
				description: "",
				prIds: ["bundled-open"],
				excludedPrIds: [],
				autoMatchRules: [],
				archived: false,
				createdAt: nowIso,
				updatedAt: nowIso,
			},
		};
		const prs: Record<string, TrackedPr> = {
			"manual-open": makePr({ id: "manual-open", origin: "manual", state: "open" }),
			"manual-closed": makePr({ id: "manual-closed", origin: "manual", state: "closed" }),
			"pinned-open": makePr({ id: "pinned-open", origin: "discovered", pinned: true, state: "open" }),
			"bundled-open": makePr({ id: "bundled-open", origin: "discovered", state: "open" }),
			"discovered-open": makePr({ id: "discovered-open", origin: "discovered", state: "open" }),
		};

		expect(getPrIdsNeedingRefresh(prs, bundles).sort()).toEqual([
			"bundled-open",
			"manual-open",
			"pinned-open",
		]);
	});
});
