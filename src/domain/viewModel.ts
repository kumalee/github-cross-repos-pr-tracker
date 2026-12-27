import type {
	Bundle,
	CiState,
	PrGroupKey,
	PrSortKey,
	SortDirection,
	TrackedPr,
	UiState,
} from "./types";

export interface PrGroupSection {
	id: string;
	label: string;
	tone: "pinned" | "error" | "warning" | "success" | "info" | "muted";
	prs: TrackedPr[];
}

const MS_PER_DAY = 86_400_000;

const CI_SORT_RANK: Record<CiState, number> = {
	failure: 0,
	pending: 1,
	none: 2,
	success: 3,
};

export function isPrOverAge(
	pr: TrackedPr,
	nowMs: number,
	staleAgeDays: number,
): boolean {
	const createdMs = Date.parse(pr.createdAt);
	if (!Number.isFinite(createdMs)) {
		return false;
	}
	return nowMs - createdMs > Math.max(1, staleAgeDays) * MS_PER_DAY;
}

export function getPrAgeDays(pr: TrackedPr, nowMs: number): number {
	const createdMs = Date.parse(pr.createdAt);
	if (!Number.isFinite(createdMs)) {
		return 0;
	}
	return Math.max(0, Math.floor((nowMs - createdMs) / MS_PER_DAY));
}

export function filterPrs(
	prs: TrackedPr[],
	ui: Pick<UiState, "searchQuery" | "approvalFilter" | "hideApprovedByMe">,
	bundles: Record<string, Bundle>,
	selfLogin?: string,
): TrackedPr[] {
	const query = ui.searchQuery.trim().toLowerCase();
	const selfLower = selfLogin?.trim().toLowerCase();

	return prs.filter((pr) => {
		const selfState = selfLower ? pr.watchedApprovals[selfLower] : undefined;

		if (ui.hideApprovedByMe && selfState === "approved") {
			return false;
		}

		switch (ui.approvalFilter) {
			case "needs_my_review":
				if (selfState !== "pending" && selfState !== "approved_stale") {
					return false;
				}
				break;
			case "approved_by_me":
				if (selfState !== "approved") {
					return false;
				}
				break;
			case "approved_by_watched":
				if (!Object.values(pr.watchedApprovals).some((s) => s === "approved")) {
					return false;
				}
				break;
			case "all":
				break;
		}

		if (!query) {
			return true;
		}

		const bundleNames = Object.values(bundles)
			.filter((b) => b.prIds.includes(pr.id))
			.map((b) => b.name)
			.join(" ");

		const haystack = [
			pr.title,
			pr.nameWithOwner,
			`#${pr.number}`,
			pr.author,
			pr.baseRefName,
			pr.headRefName,
			pr.labels.join(" "),
			bundleNames,
		]
			.join(" ")
			.toLowerCase();

		return haystack.includes(query);
	});
}

export function sortPrs(
	prs: TrackedPr[],
	sortBy: PrSortKey,
	sortDir: SortDirection,
): TrackedPr[] {
	const factor = sortDir === "asc" ? 1 : -1;
	return [...prs].sort((a, b) => {
		let cmp = 0;
		switch (sortBy) {
			case "updated":
				cmp = Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
				break;
			case "created":
				cmp = Date.parse(a.createdAt) - Date.parse(b.createdAt);
				break;
			case "author":
				cmp = a.author.localeCompare(b.author);
				break;
			case "repo":
				cmp = a.nameWithOwner.localeCompare(b.nameWithOwner);
				if (cmp === 0) {
					cmp = a.number - b.number;
				}
				break;
			case "ci":
				cmp = CI_SORT_RANK[a.ciState] - CI_SORT_RANK[b.ciState];
				break;
		}
		if (cmp === 0) {
			cmp = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
			return cmp;
		}
		return cmp * factor;
	});
}

function classifyApprovalBucket(
	pr: TrackedPr,
	selfLower?: string,
): { id: string; label: string; tone: PrGroupSection["tone"]; order: number } {
	const selfState = selfLower ? pr.watchedApprovals[selfLower] : undefined;
	const watchedValues = Object.values(pr.watchedApprovals);

	if (selfState === "approved_stale" || watchedValues.includes("approved_stale")) {
		return {
			id: "approval:re-review",
			label: "Re-review Requested",
			tone: "warning",
			order: 0,
		};
	}
	if (selfState === "pending") {
		return {
			id: "approval:needs-my-review",
			label: "Needs My Review",
			tone: "info",
			order: 1,
		};
	}
	if (
		pr.overallReviewState === "changes_requested" ||
		selfState === "changes_requested" ||
		watchedValues.includes("changes_requested")
	) {
		return {
			id: "approval:changes-requested",
			label: "Changes Requested",
			tone: "error",
			order: 2,
		};
	}
	if (selfState === "approved") {
		return {
			id: "approval:approved-by-me",
			label: "Approved by Me",
			tone: "success",
			order: 3,
		};
	}
	if (watchedValues.includes("approved")) {
		return {
			id: "approval:approved-by-watched",
			label: "Approved by Watched",
			tone: "success",
			order: 4,
		};
	}
	return {
		id: "approval:other",
		label: "Other",
		tone: "muted",
		order: 5,
	};
}

export function groupPrs(
	prs: TrackedPr[],
	groupBy: PrGroupKey,
	bundles: Record<string, Bundle>,
	selfLogin: string | undefined,
	nowMs: number,
	staleAgeDays = 30,
): PrGroupSection[] {
	const sections: PrGroupSection[] = [];
	const pinned: TrackedPr[] = [];
	const unpinned: TrackedPr[] = [];

	for (const pr of prs) {
		if (pr.pinned) {
			pinned.push(pr);
		} else {
			unpinned.push(pr);
		}
	}

	if (pinned.length > 0) {
		sections.push({
			id: "pinned",
			label: "Pinned",
			tone: "pinned",
			prs: pinned,
		});
	}

	if (unpinned.length === 0) {
		return sections;
	}

	if (groupBy === "status") {
		const buckets: Record<
			"failed" | "open" | "merged" | "closed",
			PrGroupSection
		> = {
			failed: {
				id: "status:failed",
				label: "CI Failed",
				tone: "error",
				prs: [],
			},
			open: { id: "status:open", label: "Open", tone: "info", prs: [] },
			merged: {
				id: "status:merged",
				label: "Merged",
				tone: "success",
				prs: [],
			},
			closed: {
				id: "status:closed",
				label: "Closed",
				tone: "muted",
				prs: [],
			},
		};

		for (const pr of unpinned) {
			if (pr.state === "merged") {
				buckets.merged.prs.push(pr);
			} else if (pr.state === "closed") {
				buckets.closed.prs.push(pr);
			} else if (pr.ciState === "failure") {
				buckets.failed.prs.push(pr);
			} else {
				buckets.open.prs.push(pr);
			}
		}

		for (const key of ["failed", "open", "merged", "closed"] as const) {
			if (buckets[key].prs.length > 0) {
				sections.push(buckets[key]);
			}
		}
		return sections;
	}

	if (groupBy === "repo") {
		const byRepo = new Map<string, TrackedPr[]>();
		for (const pr of unpinned) {
			const list = byRepo.get(pr.nameWithOwner) ?? [];
			list.push(pr);
			byRepo.set(pr.nameWithOwner, list);
		}
		const sortedRepos = Array.from(byRepo.keys()).sort((a, b) =>
			a.localeCompare(b),
		);
		for (const repo of sortedRepos) {
			const list = byRepo.get(repo);
			if (list && list.length > 0) {
				sections.push({
					id: `repo:${repo.toLowerCase()}`,
					label: repo,
					tone: "info",
					prs: list,
				});
			}
		}
		return sections;
	}

	if (groupBy === "bundle") {
		const activeBundles = Object.values(bundles)
			.filter((b) => !b.archived)
			.sort((a, b) => a.name.localeCompare(b.name));
		const bundleBuckets = new Map<string, PrGroupSection>();
		for (const bundle of activeBundles) {
			bundleBuckets.set(bundle.id, {
				id: `bundle:${bundle.id}`,
				label: bundle.name,
				tone: "info",
				prs: [],
			});
		}
		const unbundled: TrackedPr[] = [];

		for (const pr of unpinned) {
			let matchedAny = false;
			for (const bundle of activeBundles) {
				if (bundle.prIds.includes(pr.id)) {
					bundleBuckets.get(bundle.id)?.prs.push(pr);
					matchedAny = true;
				}
			}
			if (!matchedAny) {
				unbundled.push(pr);
			}
		}

		for (const bundle of activeBundles) {
			const section = bundleBuckets.get(bundle.id);
			if (section && section.prs.length > 0) {
				sections.push(section);
			}
		}
		if (unbundled.length > 0) {
			sections.push({
				id: "bundle:unbundled",
				label: "Unbundled",
				tone: "muted",
				prs: unbundled,
			});
		}
		return sections;
	}

	if (groupBy === "approval") {
		const selfLower = selfLogin?.trim().toLowerCase();
		const byBucket = new Map<
			string,
			{ order: number; section: PrGroupSection }
		>();
		for (const pr of unpinned) {
			const meta = classifyApprovalBucket(pr, selfLower);
			const existing = byBucket.get(meta.id);
			if (existing) {
				existing.section.prs.push(pr);
			} else {
				byBucket.set(meta.id, {
					order: meta.order,
					section: {
						id: meta.id,
						label: meta.label,
						tone: meta.tone,
						prs: [pr],
					},
				});
			}
		}
		const sorted = Array.from(byBucket.values()).sort(
			(a, b) => a.order - b.order,
		);
		for (const entry of sorted) {
			sections.push(entry.section);
		}
		return sections;
	}

	// groupBy === "over_30_days"
	const days = Math.max(1, staleAgeDays);
	const over: TrackedPr[] = [];
	const within: TrackedPr[] = [];
	for (const pr of unpinned) {
		if (isPrOverAge(pr, nowMs, days)) {
			over.push(pr);
		} else {
			within.push(pr);
		}
	}
	if (over.length > 0) {
		sections.push({
			id: "age:over",
			label: `Over ${days} days`,
			tone: "warning",
			prs: over,
		});
	}
	if (within.length > 0) {
		sections.push({
			id: "age:within",
			label: `Within ${days} days`,
			tone: "muted",
			prs: within,
		});
	}
	return sections;
}
