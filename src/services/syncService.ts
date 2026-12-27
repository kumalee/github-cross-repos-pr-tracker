import type { App } from "obsidian";
import { getPrIdsNeedingRefresh, mergeSyncedPrs } from "../domain/lifecycle";
import { parsePrUrl } from "../domain/prUrl";
import { buildDiscoveryQueries } from "../domain/queryBuilder";
import type { TrackedPr } from "../domain/types";
import { GitHubApiError, GitHubGraphQLClient } from "../github/client";
import type { PrRef } from "../github/graphqlQueries";
import { mapGraphqlPrToTrackedPr } from "../github/mapper";
import { resolveGitHubToken } from "./secretToken";
import type { PluginStore } from "./store";

const GH_TOKEN_CACHE_TTL_MS = 60_000;

export interface SyncOutcome {
	ok: boolean;
	errors: string[];
	discoveredCount: number;
	refreshedCount: number;
}

export class SyncService {
	public isSyncing = false;
	private stateListeners = new Set<() => void>();
	private cachedGhToken: { token: string; fetchedAt: number } | null = null;

	constructor(
		private readonly app: App,
		private readonly store: PluginStore,
	) {}

	public clearCachedToken(): void {
		this.cachedGhToken = null;
	}

	public onStateChange(listener: () => void): () => void {
		this.stateListeners.add(listener);
		return () => {
			this.stateListeners.delete(listener);
		};
	}

	private notifyStateChange(): void {
		for (const listener of this.stateListeners) {
			listener();
		}
	}

	private async createClient(forceRefresh = false): Promise<GitHubGraphQLClient> {
		const settings = this.store.getSettings();
		if (
			settings.authMethod === "gh_cli" &&
			!forceRefresh &&
			this.cachedGhToken &&
			Date.now() - this.cachedGhToken.fetchedAt < GH_TOKEN_CACHE_TTL_MS
		) {
			return new GitHubGraphQLClient(this.cachedGhToken.token);
		}

		let token: string;
		try {
			token = await resolveGitHubToken(this.app, settings);
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Failed to load GitHub token.";
			throw new GitHubApiError(msg);
		}

		if (settings.authMethod === "gh_cli") {
			this.cachedGhToken = { token, fetchedAt: Date.now() };
		}
		return new GitHubGraphQLClient(token);
	}

	private async withAuthRetry<T>(
		op: (client: GitHubGraphQLClient) => Promise<T>,
	): Promise<T> {
		const settings = this.store.getSettings();
		try {
			const client = await this.createClient(false);
			return await op(client);
		} catch (err) {
			if (
				settings.authMethod === "gh_cli" &&
				err instanceof GitHubApiError &&
				err.status === 401
			) {
				this.clearCachedToken();
				const freshClient = await this.createClient(true);
				return await op(freshClient);
			}
			throw err;
		}
	}

	public async testConnection(): Promise<string> {
		return this.withAuthRetry(async (client) => {
			const login = await client.fetchViewerLogin();
			const sync = this.store.getSyncMeta();
			if (sync.selfLogin !== login) {
				await this.store.applySyncResult(this.store.getData().prs, {
					selfLogin: login,
					rateLimitRemaining: client.lastRateLimit.remaining,
					rateLimitResetAt: client.lastRateLimit.resetAt,
				});
			}
			return login;
		});
	}

	public async syncAll(): Promise<SyncOutcome> {
		if (this.isSyncing) {
			return {
				ok: false,
				errors: ["Sync already in progress."],
				discoveredCount: 0,
				refreshedCount: 0,
			};
		}

		this.isSyncing = true;
		this.notifyStateChange();

		const errors: string[] = [];
		let discoveredCount = 0;
		let refreshedCount = 0;

		try {
			const settings = this.store.getSettings();
			const data = this.store.getData();
			const nowIso = new Date().toISOString();

			const { selfLogin, lastRateLimit } = await this.withAuthRetry(
				async (client) => {
					const login = await client.fetchViewerLogin();
					const queries = buildDiscoveryQueries(
						settings.discovery,
						login,
						settings.watchedReviewers,
					);

					const discovered: TrackedPr[] = [];
					const discoveredIds = new Set<string>();

					for (const built of queries) {
						try {
							const nodes = await client.searchPullRequests(
								built.query,
								built.maxResults,
							);
							for (const node of nodes) {
								const mapped = mapGraphqlPrToTrackedPr(node, {
									origin: "discovered",
									discoverySourceId: built.id,
									selfLogin: login,
									watchedReviewers: settings.watchedReviewers,
									nowIso,
								});
								discovered.push(mapped);
								discoveredIds.add(mapped.id);
							}
						} catch (err) {
							const message =
								err instanceof Error ? err.message : "Unknown search error";
							errors.push(`${built.label}: ${message}`);
						}
					}
					discoveredCount = discoveredIds.size;

					// Batch-refresh open manual/pinned/bundled PRs not already fetched by discovery.
					const needingRefreshIds = getPrIdsNeedingRefresh(
						data.prs,
						data.bundles,
					).filter((id) => !discoveredIds.has(id));

					const refsToRefresh: PrRef[] = [];
					for (const id of needingRefreshIds) {
						const pr = data.prs[id];
						if (pr) {
							refsToRefresh.push({
								owner: pr.owner,
								repo: pr.repo,
								number: pr.number,
							});
						}
					}

					const refreshedManual: TrackedPr[] = [];
					if (refsToRefresh.length > 0) {
						try {
							const nodes = await client.fetchPullRequestsBatch(refsToRefresh);
							for (const node of nodes) {
								refreshedManual.push(
									mapGraphqlPrToTrackedPr(node, {
										origin: "manual",
										selfLogin: login,
										watchedReviewers: settings.watchedReviewers,
										nowIso,
									}),
								);
							}
							refreshedCount = refreshedManual.length;
						} catch (err) {
							const message =
								err instanceof Error ? err.message : "Batch refresh failed";
							errors.push(`Tracked PR refresh: ${message}`);
						}
					}

					const nextPrs = mergeSyncedPrs({
						existing: data.prs,
						discovered,
						refreshedManual,
						bundles: data.bundles,
						closedGracePeriodHours: settings.closedGracePeriodHours,
						nowIso,
					});

					await this.store.applySyncResult(nextPrs, {
						lastSyncedAt: nowIso,
						selfLogin: login,
						lastErrors: errors,
						rateLimitRemaining: client.lastRateLimit.remaining,
						rateLimitResetAt: client.lastRateLimit.resetAt,
					});

					return { selfLogin: login, lastRateLimit: client.lastRateLimit };
				},
			);
			void selfLogin;
			void lastRateLimit;

			return {
				ok: errors.length === 0,
				errors,
				discoveredCount,
				refreshedCount,
			};
		} catch (err) {
			const message = err instanceof Error ? err.message : "Sync failed.";
			errors.push(message);
			await this.store.setSyncErrors(errors);
			return {
				ok: false,
				errors,
				discoveredCount,
				refreshedCount,
			};
		} finally {
			this.isSyncing = false;
			this.notifyStateChange();
		}
	}

	public async addPrByUrl(
		rawUrl: string,
		targetBundleId?: string,
	): Promise<TrackedPr> {
		const parsed = parsePrUrl(rawUrl);
		if (!parsed) {
			throw new Error(`Invalid GitHub PR URL: ${rawUrl}`);
		}

		const settings = this.store.getSettings();
		return this.withAuthRetry(async (client) => {
			let selfLogin = this.store.getSyncMeta().selfLogin;
			if (!selfLogin) {
				selfLogin = await client.fetchViewerLogin();
			}

			const node = await client.fetchSinglePullRequest({
				owner: parsed.owner,
				repo: parsed.repo,
				number: parsed.number,
			});
			if (!node) {
				throw new Error(
					`Pull request not found or inaccessible: ${parsed.owner}/${parsed.repo}#${parsed.number}`,
				);
			}

			const mapped = mapGraphqlPrToTrackedPr(node, {
				origin: "manual",
				selfLogin,
				watchedReviewers: settings.watchedReviewers,
				nowIso: new Date().toISOString(),
			});

			const saved = await this.store.upsertManualPr(mapped, targetBundleId);
			if (this.store.getSyncMeta().selfLogin !== selfLogin) {
				await this.store.applySyncResult(this.store.getData().prs, {
					selfLogin,
					rateLimitRemaining: client.lastRateLimit.remaining,
					rateLimitResetAt: client.lastRateLimit.resetAt,
				});
			}
			return saved;
		});
	}

	public async refreshSinglePr(prId: string): Promise<void> {
		const existing = this.store.getData().prs[prId];
		if (!existing) {
			return;
		}
		const settings = this.store.getSettings();
		await this.withAuthRetry(async (client) => {
			let selfLogin = this.store.getSyncMeta().selfLogin;
			if (!selfLogin) {
				selfLogin = await client.fetchViewerLogin();
			}

			const node = await client.fetchSinglePullRequest({
				owner: existing.owner,
				repo: existing.repo,
				number: existing.number,
			});
			if (!node) {
				throw new Error(`Could not refresh ${existing.nameWithOwner}#${existing.number}.`);
			}

			const mapped = mapGraphqlPrToTrackedPr(node, {
				origin: existing.origin,
				selfLogin,
				watchedReviewers: settings.watchedReviewers,
				nowIso: new Date().toISOString(),
			});
			await this.store.updateSinglePr(mapped);
		});
	}
}
