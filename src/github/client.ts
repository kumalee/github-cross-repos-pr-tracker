import { requestUrl } from "obsidian";
import {
	buildBatchPrQuery,
	SEARCH_PRS_QUERY,
	SINGLE_PR_QUERY,
	VIEWER_QUERY,
	type PrRef,
} from "./graphqlQueries";
import type { GraphqlPullRequestNode } from "./mapper";

const GITHUB_GRAPHQL_ENDPOINT = "https://api.github.com/graphql";
const SEARCH_PAGE_SIZE = 15;
const MIN_SEARCH_PAGE_SIZE = 5;
const BATCH_CHUNK_SIZE = 10;
const MIN_BATCH_CHUNK_SIZE = 5;
const GATEWAY_RETRY_DELAY_MS = 600;

function isTransientGatewayStatus(status?: number): boolean {
	return status === 502 || status === 503 || status === 504;
}

function isTransientGatewayError(err: unknown): boolean {
	return err instanceof GitHubApiError && isTransientGatewayStatus(err.status);
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		window.setTimeout(resolve, ms);
	});
}

export interface RateLimitInfo {
	remaining?: number;
	resetAt?: string;
}

export class GitHubApiError extends Error {
	constructor(
		message: string,
		public readonly status?: number,
		public readonly rateLimit?: RateLimitInfo,
	) {
		super(message);
		this.name = "GitHubApiError";
	}
}

interface GraphqlResponse<T> {
	data?: T;
	errors?: Array<{ message?: string; type?: string }>;
}

function parseRateLimitHeaders(
	headers: Record<string, string> | undefined,
): RateLimitInfo {
	if (!headers) {
		return {};
	}
	const getHeader = (name: string): string | undefined => {
		const target = name.toLowerCase();
		for (const [k, v] of Object.entries(headers)) {
			if (k.toLowerCase() === target) {
				return v;
			}
		}
		return undefined;
	};

	const remainingRaw = getHeader("x-ratelimit-remaining");
	const resetRaw = getHeader("x-ratelimit-reset");
	const remaining = remainingRaw ? Number.parseInt(remainingRaw, 10) : undefined;
	const resetSec = resetRaw ? Number.parseInt(resetRaw, 10) : undefined;

	return {
		remaining: Number.isFinite(remaining) ? remaining : undefined,
		resetAt:
			resetSec && Number.isFinite(resetSec)
				? new Date(resetSec * 1000).toISOString()
				: undefined,
	};
}

export class GitHubGraphQLClient {
	public lastRateLimit: RateLimitInfo = {};

	constructor(private readonly token: string) {}

	private async query<T>(
		query: string,
		variables?: Record<string, unknown>,
		retryAttempt = 0,
	): Promise<T> {
		if (!this.token.trim()) {
			throw new GitHubApiError("GitHub token is missing.", 401);
		}

		const response = await requestUrl({
			url: GITHUB_GRAPHQL_ENDPOINT,
			method: "POST",
			headers: {
				Authorization: `Bearer ${this.token.trim()}`,
				"Content-Type": "application/json",
				Accept: "application/vnd.github+json",
			},
			body: JSON.stringify({ query, variables }),
			throw: false,
		});

		const rateLimit = parseRateLimitHeaders(response.headers);
		if (rateLimit.remaining !== undefined || rateLimit.resetAt) {
			this.lastRateLimit = rateLimit;
		}

		if (isTransientGatewayStatus(response.status) && retryAttempt < 1) {
			await sleep(GATEWAY_RETRY_DELAY_MS);
			return this.query<T>(query, variables, retryAttempt + 1);
		}

		if (response.status === 401) {
			throw new GitHubApiError(
				"GitHub authentication failed (401). Check your Personal Access Token in SecretStorage.",
				401,
				rateLimit,
			);
		}

		if (response.status === 403 || response.status === 429) {
			const resetMsg = rateLimit.resetAt
				? ` Resets at ${new Date(rateLimit.resetAt).toLocaleTimeString()}.`
				: "";
			const isRateLimited =
				response.status === 429 || rateLimit.remaining === 0;
			throw new GitHubApiError(
				isRateLimited
					? `GitHub API rate limit reached (${response.status}).${resetMsg}`
					: `GitHub API forbidden (${response.status}). Ensure your token has read access and SSO authorization if needed.`,
				response.status,
				rateLimit,
			);
		}

		if (response.status < 200 || response.status >= 300) {
			throw new GitHubApiError(
				`GitHub API error (HTTP ${response.status}).`,
				response.status,
				rateLimit,
			);
		}

		const payload = response.json as GraphqlResponse<T> | undefined;
		if (!payload) {
			throw new GitHubApiError(
				"GitHub API returned an empty or invalid JSON response.",
				response.status,
				rateLimit,
			);
		}

		if (payload.errors && payload.errors.length > 0 && !payload.data) {
			const messages = payload.errors
				.map((err) => err.message ?? "Unknown GraphQL error")
				.join("; ");
			throw new GitHubApiError(messages, response.status, rateLimit);
		}

		if (!payload.data) {
			throw new GitHubApiError(
				"GitHub API response did not include data.",
				response.status,
				rateLimit,
			);
		}

		return payload.data;
	}

	public async fetchViewerLogin(): Promise<string> {
		const data = await this.query<{ viewer?: { login?: string | null } }>(
			VIEWER_QUERY,
		);
		const login = data.viewer?.login?.trim();
		if (!login) {
			throw new GitHubApiError("Could not determine authenticated GitHub user.");
		}
		return login;
	}

	public async searchPullRequests(
		searchQuery: string,
		maxResults: number,
	): Promise<GraphqlPullRequestNode[]> {
		const limit = Math.min(200, Math.max(1, maxResults));
		const collected: GraphqlPullRequestNode[] = [];
		let after: string | null = null;
		let pageSize = SEARCH_PAGE_SIZE;

		while (collected.length < limit) {
			const remaining = limit - collected.length;
			const first = Math.min(pageSize, remaining);
			try {
				const data: {
					search?: {
						pageInfo?: {
							hasNextPage?: boolean;
							endCursor?: string | null;
						} | null;
						nodes?: Array<GraphqlPullRequestNode | null> | null;
					} | null;
				} = await this.query(SEARCH_PRS_QUERY, {
					query: searchQuery,
					first,
					after,
				});

				const nodes = data.search?.nodes ?? [];
				for (const node of nodes) {
					if (node && node.__typename === "PullRequest" && node.repository) {
						collected.push(node);
					}
				}

				const pageInfo = data.search?.pageInfo;
				if (!pageInfo?.hasNextPage || !pageInfo.endCursor) {
					break;
				}
				after = pageInfo.endCursor;
			} catch (err) {
				if (isTransientGatewayError(err) && pageSize > MIN_SEARCH_PAGE_SIZE) {
					pageSize = Math.max(MIN_SEARCH_PAGE_SIZE, Math.floor(pageSize / 2));
					continue;
				}
				throw err;
			}
		}

		return collected.slice(0, limit);
	}

	public async fetchSinglePullRequest(
		ref: PrRef,
	): Promise<GraphqlPullRequestNode | null> {
		const data = await this.query<{
			repository?: {
				pullRequest?: GraphqlPullRequestNode | null;
			} | null;
		}>(SINGLE_PR_QUERY, {
			owner: ref.owner,
			repo: ref.repo,
			number: ref.number,
		});
		return data.repository?.pullRequest ?? null;
	}

	private async fetchBatchChunk(
		chunk: PrRef[],
	): Promise<GraphqlPullRequestNode[]> {
		try {
			const { query, aliasToIndex } = buildBatchPrQuery(chunk);
			const data = await this.query<
				Record<string, { pullRequest?: GraphqlPullRequestNode | null } | null>
			>(query);

			const results: GraphqlPullRequestNode[] = [];
			for (const { alias } of aliasToIndex) {
				const pr = data[alias]?.pullRequest;
				if (pr && pr.repository) {
					results.push(pr);
				}
			}
			return results;
		} catch (err) {
			if (isTransientGatewayError(err) && chunk.length > MIN_BATCH_CHUNK_SIZE) {
				const mid = Math.ceil(chunk.length / 2);
				const firstHalf = await this.fetchBatchChunk(chunk.slice(0, mid));
				const secondHalf = await this.fetchBatchChunk(chunk.slice(mid));
				return [...firstHalf, ...secondHalf];
			}
			throw err;
		}
	}

	public async fetchPullRequestsBatch(
		refs: PrRef[],
	): Promise<GraphqlPullRequestNode[]> {
		if (refs.length === 0) {
			return [];
		}

		const results: GraphqlPullRequestNode[] = [];
		for (let i = 0; i < refs.length; i += BATCH_CHUNK_SIZE) {
			const chunk = refs.slice(i, i + BATCH_CHUNK_SIZE);
			const chunkResults = await this.fetchBatchChunk(chunk);
			results.push(...chunkResults);
		}

		return results;
	}
}
