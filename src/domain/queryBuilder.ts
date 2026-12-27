import type { DiscoverySourceConfig } from "./types";

export interface BuiltSearchQuery {
	id: string;
	label: string;
	query: string;
	maxResults: number;
}

function normalizeScopeTokens(repos: string[], orgs: string[]): string[] {
	const tokens: string[] = [];
	const seen = new Set<string>();

	for (const rawOrg of orgs) {
		const org = rawOrg.trim().replace(/^org:/i, "");
		if (org) {
			const token = `org:${org}`;
			const key = token.toLowerCase();
			if (!seen.has(key)) {
				seen.add(key);
				tokens.push(token);
			}
		}
	}

	for (const rawRepo of repos) {
		const repo = rawRepo.trim().replace(/^repo:/i, "");
		if (repo && repo.includes("/")) {
			const token = `repo:${repo}`;
			const key = token.toLowerCase();
			if (!seen.has(key)) {
				seen.add(key);
				tokens.push(token);
			}
		}
	}

	return tokens;
}

function buildScopedQuery(baseParts: string[], scopeTokens: string[]): string {
	return [...baseParts, ...scopeTokens].join(" ").trim();
}

export function buildDiscoveryQueries(
	config: DiscoverySourceConfig,
	selfLogin: string | undefined,
	watchedReviewers: string[],
): BuiltSearchQuery[] {
	const queries: BuiltSearchQuery[] = [];
	const seenQueryStrings = new Set<string>();

	const pushUnique = (entry: BuiltSearchQuery): void => {
		const normalized = entry.query.replace(/\s+/g, " ").trim();
		if (!normalized) {
			return;
		}
		const dedupeKey = normalized.toLowerCase();
		if (seenQueryStrings.has(dedupeKey)) {
			return;
		}
		seenQueryStrings.add(dedupeKey);
		queries.push({
			...entry,
			query: normalized,
			maxResults: Math.min(200, Math.max(1, entry.maxResults)),
		});
	};

	const { guided, customQueries } = config;
	if (guided.enabled) {
		const scopeTokens = normalizeScopeTokens(guided.repos, guided.orgs);
		const maxResults = guided.maxPerQuery || 50;

		if (guided.includeAllOpenInScope && scopeTokens.length > 0) {
			pushUnique({
				id: "guided:all-open-in-scope",
				label: "All open PRs in watched repos/orgs",
				query: buildScopedQuery(["is:pr", "is:open"], scopeTokens),
				maxResults,
			});
		}

		if (guided.includeAuthored) {
			pushUnique({
				id: "guided:authored",
				label: "Authored by me",
				query: buildScopedQuery(["is:pr", "is:open", "author:@me"], scopeTokens),
				maxResults,
			});
		}

		if (guided.includeReviewRequested) {
			pushUnique({
				id: "guided:review-requested",
				label: "Review requested from me",
				query: buildScopedQuery(
					["is:pr", "is:open", "review-requested:@me"],
					scopeTokens,
				),
				maxResults,
			});
		}

		if (guided.includeAssigned) {
			pushUnique({
				id: "guided:assigned",
				label: "Assigned to me",
				query: buildScopedQuery(
					["is:pr", "is:open", "assignee:@me"],
					scopeTokens,
				),
				maxResults,
			});
		}

		if (guided.includeReviewedByWatched) {
			const reviewedLogins = new Set<string>();
			if (selfLogin?.trim()) {
				reviewedLogins.add(selfLogin.trim().toLowerCase());
			}
			for (const reviewer of watchedReviewers) {
				const clean = reviewer.trim().replace(/^@/, "").toLowerCase();
				if (clean) {
					reviewedLogins.add(clean);
				}
			}

			for (const login of reviewedLogins) {
				pushUnique({
					id: `guided:reviewed-by:${login}`,
					label: `Reviewed by @${login}`,
					query: buildScopedQuery(
						["is:pr", "is:open", `reviewed-by:${login}`],
						scopeTokens,
					),
					maxResults,
				});
			}
		}
	}

	for (const custom of customQueries) {
		if (!custom.enabled) {
			continue;
		}
		const trimmed = custom.query.trim();
		if (!trimmed) {
			continue;
		}
		const hasPrQualifier = /\b(?:is|type):pr\b/i.test(trimmed);
		const finalQuery = hasPrQualifier ? trimmed : `is:pr ${trimmed}`;
		pushUnique({
			id: `custom:${custom.id}`,
			label: custom.name || "Custom query",
			query: finalQuery,
			maxResults: custom.maxResults || 50,
		});
	}

	return queries;
}
