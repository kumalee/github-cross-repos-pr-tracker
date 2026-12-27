export type PrState = "open" | "closed" | "merged";

export type CiState = "success" | "failure" | "pending" | "none";

export type MergeableState = "mergeable" | "conflicting" | "unknown";

export type OverallReviewState =
	| "approved"
	| "changes_requested"
	| "commented"
	| "pending"
	| "none";

export type WatchedReviewerState =
	| "approved"
	| "approved_stale"
	| "changes_requested"
	| "commented"
	| "pending";

export interface ReviewerStatus {
	login: string;
	state: WatchedReviewerState;
	submittedAt?: string;
}

export interface CheckItem {
	name: string;
	kind: "check_run" | "status_context";
	state: CiState;
	url?: string;
	conclusion?: string;
}

export type PrOrigin = "manual" | "discovered" | "both";

export interface TrackedPr {
	id: string;
	owner: string;
	repo: string;
	nameWithOwner: string;
	number: number;
	url: string;
	title: string;
	state: PrState;
	isDraft: boolean;
	mergeable: MergeableState;
	author: string;
	baseRefName: string;
	headRefName: string;
	labels: string[];
	additions: number;
	deletions: number;
	changedFiles: number;
	createdAt: string;
	updatedAt: string;
	closedAt?: string;
	mergedAt?: string;
	ciState: CiState;
	checks: CheckItem[];
	overallReviewState: OverallReviewState;
	reviewers: ReviewerStatus[];
	watchedApprovals: Record<string, WatchedReviewerState>;
	origin: PrOrigin;
	pinned: boolean;
	linkedNotePath?: string;
	firstClosedSeenAt?: string;
	lastSyncedAt: string;
	discoverySourceIds: string[];
}

export interface BundleAutoMatchRule {
	id: string;
	pattern: string;
	isRegex: boolean;
	matchTitle: boolean;
	matchBranch: boolean;
	matchLabels: boolean;
}

export interface Bundle {
	id: string;
	name: string;
	description: string;
	prIds: string[];
	excludedPrIds: string[];
	autoMatchRules: BundleAutoMatchRule[];
	archived: boolean;
	linkedNotePath?: string;
	createdAt: string;
	updatedAt: string;
}

export type BundleRollupState =
	| "empty"
	| "blocked"
	| "in_progress"
	| "ready"
	| "complete"
	| "closed";

export interface BundleRollup {
	state: BundleRollupState;
	totalCount: number;
	openCount: number;
	mergedCount: number;
	closedCount: number;
	draftCount: number;
	conflictingCount: number;
	ciState: CiState;
	reviewState: OverallReviewState;
	selfApprovedCount: number;
	watchedApprovedCount: number;
}

export interface GuidedWatchlistConfig {
	enabled: boolean;
	repos: string[];
	orgs: string[];
	includeAllOpenInScope: boolean;
	includeAuthored: boolean;
	includeReviewRequested: boolean;
	includeReviewedByWatched: boolean;
	includeAssigned: boolean;
	maxPerQuery: number;
}

export interface CustomSearchQuery {
	id: string;
	name: string;
	query: string;
	enabled: boolean;
	maxResults: number;
}

export interface DiscoverySourceConfig {
	guided: GuidedWatchlistConfig;
	customQueries: CustomSearchQuery[];
}

export type ApprovalFilter =
	| "all"
	| "needs_my_review"
	| "approved_by_me"
	| "approved_by_watched";

export type PrSortKey = "updated" | "created" | "author" | "repo" | "ci";

export type SortDirection = "asc" | "desc";

export type PrGroupKey =
	| "status"
	| "repo"
	| "bundle"
	| "approval"
	| "over_30_days";

export type SidebarTab = "prs" | "bundles";

export interface UiState {
	activeTab: SidebarTab;
	searchQuery: string;
	approvalFilter: ApprovalFilter;
	hideApprovedByMe: boolean;
	sortBy: PrSortKey;
	sortDir: SortDirection;
	groupBy: PrGroupKey;
	collapsedGroups: string[];
	collapsedBundles: string[];
	showArchivedBundles: boolean;
}

export type AuthMethod = "secret_storage" | "gh_cli";

export interface PluginSettings {
	authMethod: AuthMethod;
	tokenSecretName: string;
	ghCliPath: string;
	ghHostname: string;
	ghUser: string;
	watchedReviewers: string[];
	discovery: DiscoverySourceConfig;
	pollingIntervalMinutes: number;
	closedGracePeriodHours: number;
	staleAgeDays: number;
	defaultNotesFolder: string;
	extractTitleTags: boolean;
}

export interface SyncMeta {
	lastSyncedAt?: string;
	selfLogin?: string;
	lastErrors: string[];
	rateLimitRemaining?: number;
	rateLimitResetAt?: string;
}

export interface PluginData {
	version: number;
	settings: PluginSettings;
	ui: UiState;
	sync: SyncMeta;
	prs: Record<string, TrackedPr>;
	bundles: Record<string, Bundle>;
}

export const DEFAULT_SETTINGS: PluginSettings = {
	authMethod: "secret_storage",
	tokenSecretName: "github-pr-tracker-token",
	ghCliPath: "",
	ghHostname: "",
	ghUser: "",
	watchedReviewers: [],
	discovery: {
		guided: {
			enabled: true,
			repos: [],
			orgs: [],
			includeAllOpenInScope: true,
			includeAuthored: true,
			includeReviewRequested: true,
			includeReviewedByWatched: true,
			includeAssigned: false,
			maxPerQuery: 50,
		},
		customQueries: [],
	},
	pollingIntervalMinutes: 5,
	closedGracePeriodHours: 24,
	staleAgeDays: 30,
	defaultNotesFolder: "",
	extractTitleTags: true,
};

export const DEFAULT_UI_STATE: UiState = {
	activeTab: "prs",
	searchQuery: "",
	approvalFilter: "all",
	hideApprovedByMe: false,
	sortBy: "updated",
	sortDir: "desc",
	groupBy: "status",
	collapsedGroups: [],
	collapsedBundles: [],
	showArchivedBundles: false,
};

export function createDefaultPluginData(): PluginData {
	return {
		version: 1,
		settings: structuredClone(DEFAULT_SETTINGS),
		ui: structuredClone(DEFAULT_UI_STATE),
		sync: {
			lastErrors: [],
		},
		prs: {},
		bundles: {},
	};
}
