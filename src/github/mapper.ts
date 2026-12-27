import { resolveReviewState } from "../domain/approvals";
import { makePrId } from "../domain/prUrl";
import type {
	CheckItem,
	CiState,
	MergeableState,
	PrOrigin,
	PrState,
	TrackedPr,
} from "../domain/types";

export interface GraphqlReviewNode {
	author?: { login?: string | null } | null;
	state?: string | null;
	submittedAt?: string | null;
}

export interface GraphqlReviewRequestNode {
	requestedReviewer?: {
		__typename?: string;
		login?: string | null;
	} | null;
}

export interface GraphqlCheckRunNode {
	__typename: "CheckRun";
	name?: string | null;
	status?: string | null;
	conclusion?: string | null;
	detailsUrl?: string | null;
}

export interface GraphqlStatusContextNode {
	__typename: "StatusContext";
	context?: string | null;
	state?: string | null;
	targetUrl?: string | null;
}

export type GraphqlCheckContextNode =
	| GraphqlCheckRunNode
	| GraphqlStatusContextNode
	| { __typename?: string };

export interface GraphqlPullRequestNode {
	__typename?: string;
	number: number;
	url: string;
	title: string;
	state: string;
	isDraft?: boolean | null;
	mergeable?: string | null;
	createdAt: string;
	updatedAt: string;
	closedAt?: string | null;
	mergedAt?: string | null;
	additions?: number | null;
	deletions?: number | null;
	changedFiles?: number | null;
	baseRefName: string;
	headRefName: string;
	reviewDecision?: string | null;
	author?: { login?: string | null } | null;
	repository: {
		name: string;
		nameWithOwner: string;
		owner: {
			login: string;
		};
	};
	labels?: {
		nodes?: Array<{ name?: string | null } | null> | null;
	} | null;
	reviewRequests?: {
		nodes?: Array<GraphqlReviewRequestNode | null> | null;
	} | null;
	latestOpinionatedReviews?: {
		nodes?: Array<GraphqlReviewNode | null> | null;
	} | null;
	reviews?: {
		nodes?: Array<GraphqlReviewNode | null> | null;
	} | null;
	commits?: {
		nodes?: Array<{
			commit?: {
				statusCheckRollup?: {
					state?: string | null;
					contexts?: {
						nodes?: Array<GraphqlCheckContextNode | null> | null;
					} | null;
				} | null;
			} | null;
		} | null> | null;
	} | null;
}

export interface MapPrOptions {
	origin: PrOrigin;
	discoverySourceId?: string;
	selfLogin?: string;
	watchedReviewers: string[];
	nowIso: string;
}

function mapPrState(raw: string): PrState {
	const upper = raw.toUpperCase();
	if (upper === "MERGED") {
		return "merged";
	}
	if (upper === "CLOSED") {
		return "closed";
	}
	return "open";
}

function mapMergeableState(raw?: string | null): MergeableState {
	const upper = raw?.toUpperCase();
	if (upper === "MERGEABLE") {
		return "mergeable";
	}
	if (upper === "CONFLICTING") {
		return "conflicting";
	}
	return "unknown";
}

function mapCheckRunState(status?: string | null, conclusion?: string | null): CiState {
	const upperStatus = status?.toUpperCase();
	if (upperStatus && upperStatus !== "COMPLETED") {
		return "pending";
	}
	const upperConclusion = conclusion?.toUpperCase();
	switch (upperConclusion) {
		case "SUCCESS":
		case "NEUTRAL":
		case "SKIPPED":
			return "success";
		case "FAILURE":
		case "ERROR":
		case "TIMED_OUT":
		case "ACTION_REQUIRED":
		case "CANCELLED":
		case "STARTUP_FAILURE":
		case "STALE":
			return "failure";
		default:
			return "pending";
	}
}

function mapStatusContextState(state?: string | null): CiState {
	switch (state?.toUpperCase()) {
		case "SUCCESS":
			return "success";
		case "FAILURE":
		case "ERROR":
			return "failure";
		case "PENDING":
		case "EXPECTED":
			return "pending";
		default:
			return "none";
	}
}

function mapRollupState(raw?: string | null): CiState {
	switch (raw?.toUpperCase()) {
		case "SUCCESS":
			return "success";
		case "FAILURE":
		case "ERROR":
			return "failure";
		case "PENDING":
		case "EXPECTED":
			return "pending";
		default:
			return "none";
	}
}

function extractChecks(node: GraphqlPullRequestNode): {
	ciState: CiState;
	checks: CheckItem[];
} {
	const rollup = node.commits?.nodes?.[0]?.commit?.statusCheckRollup;
	if (!rollup) {
		return { ciState: "none", checks: [] };
	}

	const checks: CheckItem[] = [];
	const rawContexts = rollup.contexts?.nodes ?? [];
	for (const ctx of rawContexts) {
		if (!ctx) {
			continue;
		}
		if (ctx.__typename === "CheckRun") {
			const run = ctx as GraphqlCheckRunNode;
			checks.push({
				name: run.name ?? "Check run",
				kind: "check_run",
				state: mapCheckRunState(run.status, run.conclusion),
				url: run.detailsUrl ?? undefined,
				conclusion: run.conclusion ?? run.status ?? undefined,
			});
		} else if (ctx.__typename === "StatusContext") {
			const status = ctx as GraphqlStatusContextNode;
			checks.push({
				name: status.context ?? "Status context",
				kind: "status_context",
				state: mapStatusContextState(status.state),
				url: status.targetUrl ?? undefined,
				conclusion: status.state ?? undefined,
			});
		}
	}

	let ciState: CiState;
	if (checks.length > 0) {
		if (checks.some((c) => c.state === "failure")) {
			ciState = "failure";
		} else if (checks.some((c) => c.state === "pending")) {
			ciState = "pending";
		} else if (checks.some((c) => c.state === "success")) {
			ciState = "success";
		} else {
			ciState = mapRollupState(rollup.state);
		}
	} else {
		ciState = mapRollupState(rollup.state);
	}

	return { ciState, checks };
}

export function mapGraphqlPrToTrackedPr(
	node: GraphqlPullRequestNode,
	options: MapPrOptions,
): TrackedPr {
	const owner = node.repository.owner.login;
	const repo = node.repository.name;
	const nameWithOwner = node.repository.nameWithOwner || `${owner}/${repo}`;
	const id = makePrId(owner, repo, node.number);

	const labels = (node.labels?.nodes ?? [])
		.map((l) => l?.name?.trim())
		.filter((name): name is string => Boolean(name));

	const requestedReviewerLogins = (node.reviewRequests?.nodes ?? [])
		.map((req) =>
			req?.requestedReviewer?.__typename === "User"
				? req.requestedReviewer.login?.trim()
				: undefined,
		)
		.filter((login): login is string => Boolean(login));

	const latestOpinionatedReviews = (node.latestOpinionatedReviews?.nodes ?? [])
		.filter((r): r is GraphqlReviewNode => Boolean(r?.author?.login && r.state))
		.map((r) => ({
			authorLogin: r.author!.login!,
			state: r.state!,
			submittedAt: r.submittedAt ?? undefined,
		}));

	const recentReviews = (node.reviews?.nodes ?? [])
		.filter((r): r is GraphqlReviewNode => Boolean(r?.author?.login && r.state))
		.map((r) => ({
			authorLogin: r.author!.login!,
			state: r.state!,
			submittedAt: r.submittedAt ?? undefined,
		}));

	const { overallReviewState, reviewers, watchedApprovals } = resolveReviewState({
		latestOpinionatedReviews,
		recentReviews,
		requestedReviewerLogins,
		reviewDecision: node.reviewDecision,
		selfLogin: options.selfLogin,
		watchedReviewers: options.watchedReviewers,
	});

	const { ciState, checks } = extractChecks(node);
	const state = mapPrState(node.state);

	return {
		id,
		owner,
		repo,
		nameWithOwner,
		number: node.number,
		url: node.url,
		title: node.title,
		state,
		isDraft: Boolean(node.isDraft),
		mergeable: mapMergeableState(node.mergeable),
		author: node.author?.login ?? "ghost",
		baseRefName: node.baseRefName,
		headRefName: node.headRefName,
		labels,
		additions: node.additions ?? 0,
		deletions: node.deletions ?? 0,
		changedFiles: node.changedFiles ?? 0,
		createdAt: node.createdAt,
		updatedAt: node.updatedAt,
		closedAt: node.closedAt ?? undefined,
		mergedAt: node.mergedAt ?? undefined,
		ciState,
		checks,
		overallReviewState,
		reviewers,
		watchedApprovals,
		origin: options.origin,
		pinned: false,
		firstClosedSeenAt:
			state !== "open"
				? (node.mergedAt ?? node.closedAt ?? options.nowIso)
				: undefined,
		lastSyncedAt: options.nowIso,
		discoverySourceIds: options.discoverySourceId
			? [options.discoverySourceId]
			: [],
	};
}
