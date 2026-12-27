import type {
	OverallReviewState,
	ReviewerStatus,
	WatchedReviewerState,
} from "./types";

export interface RawReviewInput {
	authorLogin: string;
	state: string;
	submittedAt?: string;
}

export interface ResolveReviewStateInput {
	latestOpinionatedReviews: RawReviewInput[];
	recentReviews: RawReviewInput[];
	requestedReviewerLogins: string[];
	reviewDecision?: string | null;
	selfLogin?: string;
	watchedReviewers: string[];
}

export interface ResolvedReviewResult {
	overallReviewState: OverallReviewState;
	reviewers: ReviewerStatus[];
	watchedApprovals: Record<string, WatchedReviewerState>;
}

const STATE_SORT_ORDER: Record<WatchedReviewerState, number> = {
	changes_requested: 0,
	approved_stale: 1,
	approved: 2,
	pending: 3,
	commented: 4,
};

function compareTimestampAsc(a?: string, b?: string): number {
	const ta = a ? Date.parse(a) : 0;
	const tb = b ? Date.parse(b) : 0;
	return ta - tb;
}

export function resolveReviewState(
	input: ResolveReviewStateInput,
): ResolvedReviewResult {
	const requestedSet = new Set(
		input.requestedReviewerLogins.map((login) => login.toLowerCase()),
	);
	const displayLoginByLower = new Map<string, string>();
	const recordDisplay = (login: string): string => {
		const lower = login.toLowerCase();
		if (!displayLoginByLower.has(lower)) {
			displayLoginByLower.set(lower, login);
		}
		return lower;
	};

	for (const login of input.requestedReviewerLogins) {
		recordDisplay(login);
	}

	// Track latest opinionated review per user (APPROVED / CHANGES_REQUESTED / DISMISSED).
	const latestOpinionatedByLower = new Map<string, RawReviewInput>();
	for (const review of input.latestOpinionatedReviews) {
		if (!review.authorLogin) {
			continue;
		}
		const lower = recordDisplay(review.authorLogin);
		const prev = latestOpinionatedByLower.get(lower);
		if (!prev || compareTimestampAsc(prev.submittedAt, review.submittedAt) <= 0) {
			latestOpinionatedByLower.set(lower, review);
		}
	}

	// Track latest review of any type (including COMMENTED).
	const latestAnyByLower = new Map<string, RawReviewInput>();
	for (const review of input.recentReviews) {
		if (!review.authorLogin) {
			continue;
		}
		const lower = recordDisplay(review.authorLogin);
		const prev = latestAnyByLower.get(lower);
		if (!prev || compareTimestampAsc(prev.submittedAt, review.submittedAt) <= 0) {
			latestAnyByLower.set(lower, review);
		}
	}

	const allReviewerLowers = new Set<string>([
		...requestedSet,
		...latestOpinionatedByLower.keys(),
		...latestAnyByLower.keys(),
	]);

	const reviewers: ReviewerStatus[] = [];
	const stateByLower = new Map<string, WatchedReviewerState>();

	for (const lower of allReviewerLowers) {
		const login = displayLoginByLower.get(lower) ?? lower;
		const opinionated = latestOpinionatedByLower.get(lower);
		const latestAny = latestAnyByLower.get(lower);
		const isRequested = requestedSet.has(lower);

		let state: WatchedReviewerState;
		let submittedAt = opinionated?.submittedAt ?? latestAny?.submittedAt;

		const opinionState = opinionated?.state.toUpperCase();
		if (opinionState === "CHANGES_REQUESTED") {
			state = "changes_requested";
			submittedAt = opinionated?.submittedAt;
		} else if (opinionState === "APPROVED") {
			state = isRequested ? "approved_stale" : "approved";
			submittedAt = opinionated?.submittedAt;
		} else if (isRequested) {
			state = "pending";
		} else if (latestAny?.state.toUpperCase() === "COMMENTED") {
			state = "commented";
			submittedAt = latestAny.submittedAt;
		} else if (opinionState === "DISMISSED") {
			// Dismissed without re-request or comment has no actionable state.
			continue;
		} else {
			continue;
		}

		stateByLower.set(lower, state);
		reviewers.push({ login, state, submittedAt });
	}

	reviewers.sort((a, b) => {
		const orderDiff = STATE_SORT_ORDER[a.state] - STATE_SORT_ORDER[b.state];
		if (orderDiff !== 0) {
			return orderDiff;
		}
		return a.login.localeCompare(b.login);
	});

	// Build watched approvals map (normalized lowercase keys).
	const watchedSet = new Set<string>();
	if (input.selfLogin?.trim()) {
		watchedSet.add(input.selfLogin.trim().toLowerCase());
	}
	for (const login of input.watchedReviewers) {
		const trimmed = login.trim().toLowerCase();
		if (trimmed) {
			watchedSet.add(trimmed);
		}
	}

	const watchedApprovals: Record<string, WatchedReviewerState> = {};
	for (const lower of watchedSet) {
		const state = stateByLower.get(lower);
		if (state) {
			watchedApprovals[lower] = state;
		}
	}

	// Derive overall review state using GitHub reviewDecision when decisive,
	// falling back to individual reviewer statuses.
	const hasChangesRequested = reviewers.some(
		(r) => r.state === "changes_requested",
	);
	const hasActiveApproval = reviewers.some((r) => r.state === "approved");
	const hasPending = reviewers.some(
		(r) => r.state === "pending" || r.state === "approved_stale",
	);
	const hasCommented = reviewers.some((r) => r.state === "commented");

	let overallReviewState: OverallReviewState;
	const decision = input.reviewDecision?.toUpperCase();
	if (decision === "CHANGES_REQUESTED" || hasChangesRequested) {
		overallReviewState = "changes_requested";
	} else if (decision === "APPROVED" || (hasActiveApproval && !decision)) {
		overallReviewState = "approved";
	} else if (decision === "REVIEW_REQUIRED" || hasPending) {
		overallReviewState = "pending";
	} else if (hasActiveApproval) {
		overallReviewState = "approved";
	} else if (hasCommented) {
		overallReviewState = "commented";
	} else {
		overallReviewState = "none";
	}

	return {
		overallReviewState,
		reviewers,
		watchedApprovals,
	};
}
