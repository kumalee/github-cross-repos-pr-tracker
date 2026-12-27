import type {
	Bundle,
	BundleRollup,
	BundleRollupState,
	CiState,
	OverallReviewState,
	TrackedPr,
} from "./types";

function worstCiState(prs: TrackedPr[]): CiState {
	if (prs.length === 0) {
		return "none";
	}
	if (prs.some((pr) => pr.ciState === "failure")) {
		return "failure";
	}
	if (prs.some((pr) => pr.ciState === "pending")) {
		return "pending";
	}
	if (prs.some((pr) => pr.ciState === "success")) {
		return "success";
	}
	return "none";
}

function worstReviewState(prs: TrackedPr[]): OverallReviewState {
	if (prs.length === 0) {
		return "none";
	}
	if (prs.some((pr) => pr.overallReviewState === "changes_requested")) {
		return "changes_requested";
	}
	if (prs.some((pr) => pr.overallReviewState === "pending")) {
		return "pending";
	}
	if (prs.some((pr) => pr.overallReviewState === "commented")) {
		return "commented";
	}
	if (prs.every((pr) => pr.overallReviewState === "approved")) {
		return "approved";
	}
	return "none";
}

export function computeBundleRollup(
	bundle: Bundle,
	prsById: Record<string, TrackedPr>,
	selfLogin?: string,
): BundleRollup {
	const members: TrackedPr[] = [];
	const seen = new Set<string>();
	for (const prId of bundle.prIds) {
		if (seen.has(prId)) {
			continue;
		}
		seen.add(prId);
		const pr = prsById[prId];
		if (pr) {
			members.push(pr);
		}
	}

	const totalCount = members.length;
	const openPrs = members.filter((pr) => pr.state === "open");
	const openCount = openPrs.length;
	const mergedCount = members.filter((pr) => pr.state === "merged").length;
	const closedCount = members.filter((pr) => pr.state === "closed").length;
	const draftCount = openPrs.filter((pr) => pr.isDraft).length;
	const conflictingCount = openPrs.filter(
		(pr) => pr.mergeable === "conflicting",
	).length;

	const selfLower = selfLogin?.trim().toLowerCase();
	let selfApprovedCount = 0;
	let watchedApprovedCount = 0;
	for (const pr of members) {
		if (selfLower && pr.watchedApprovals[selfLower] === "approved") {
			selfApprovedCount += 1;
		}
		if (Object.values(pr.watchedApprovals).some((s) => s === "approved")) {
			watchedApprovedCount += 1;
		}
	}

	let state: BundleRollupState;
	if (totalCount === 0) {
		state = "empty";
	} else if (openCount === 0) {
		state = mergedCount > 0 ? "complete" : "closed";
	} else {
		const isBlocked = openPrs.some(
			(pr) =>
				pr.ciState === "failure" ||
				pr.overallReviewState === "changes_requested" ||
				pr.mergeable === "conflicting",
		);
		if (isBlocked) {
			state = "blocked";
		} else {
			const isInProgress = openPrs.some(
				(pr) =>
					pr.isDraft ||
					pr.ciState === "pending" ||
					pr.overallReviewState !== "approved",
			);
			state = isInProgress ? "in_progress" : "ready";
		}
	}

	return {
		state,
		totalCount,
		openCount,
		mergedCount,
		closedCount,
		draftCount,
		conflictingCount,
		ciState: worstCiState(openPrs),
		reviewState: worstReviewState(openPrs),
		selfApprovedCount,
		watchedApprovedCount,
	};
}
