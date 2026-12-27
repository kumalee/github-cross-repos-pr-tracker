import { describe, expect, it } from "vitest";
import { buildDiscoveryQueries } from "../src/domain/queryBuilder";
import type { DiscoverySourceConfig } from "../src/domain/types";

describe("buildDiscoveryQueries", () => {
	it("builds scoped guided queries including reviewed-by for self and watched reviewers", () => {
		const config: DiscoverySourceConfig = {
			guided: {
				enabled: true,
				orgs: ["acme"],
				repos: ["other/lib"],
				includeAllOpenInScope: false,
				includeAuthored: true,
				includeReviewRequested: true,
				includeReviewedByWatched: true,
				includeAssigned: false,
				maxPerQuery: 30,
			},
			customQueries: [
				{
					id: "q1",
					name: "Urgent",
					query: "is:open label:urgent org:acme",
					enabled: true,
					maxResults: 20,
				},
				{
					id: "q2",
					name: "Disabled",
					query: "is:pr is:open org:ignored",
					enabled: false,
					maxResults: 10,
				},
			],
		};

		const queries = buildDiscoveryQueries(config, "Kumali", ["@alice", "kumali"]);
		expect(queries.map((q) => q.query)).toEqual([
			"is:pr is:open author:@me org:acme repo:other/lib",
			"is:pr is:open review-requested:@me org:acme repo:other/lib",
			"is:pr is:open reviewed-by:kumali org:acme repo:other/lib",
			"is:pr is:open reviewed-by:alice org:acme repo:other/lib",
			"is:pr is:open label:urgent org:acme",
		]);
	});

	it("emits all-open-in-scope query when repos or orgs are listed", () => {
		const config: DiscoverySourceConfig = {
			guided: {
				enabled: true,
				orgs: [],
				repos: ["efcloud/ai-tutor-conversation-frontend"],
				includeAllOpenInScope: true,
				includeAuthored: false,
				includeReviewRequested: false,
				includeReviewedByWatched: false,
				includeAssigned: false,
				maxPerQuery: 50,
			},
			customQueries: [],
		};

		const queries = buildDiscoveryQueries(config, "kumali-ef", []);
		expect(queries).toEqual([
			{
				id: "guided:all-open-in-scope",
				label: "All open PRs in watched repos/orgs",
				query: "is:pr is:open repo:efcloud/ai-tutor-conversation-frontend",
				maxResults: 50,
			},
		]);
	});

	it("does not emit unscoped all-open query when both repos and orgs are empty", () => {
		const config: DiscoverySourceConfig = {
			guided: {
				enabled: true,
				orgs: [],
				repos: [],
				includeAllOpenInScope: true,
				includeAuthored: false,
				includeReviewRequested: false,
				includeReviewedByWatched: false,
				includeAssigned: false,
				maxPerQuery: 50,
			},
			customQueries: [],
		};

		expect(buildDiscoveryQueries(config, "kumali-ef", [])).toEqual([]);
	});

	it("deduplicates identical query strings", () => {
		const config: DiscoverySourceConfig = {
			guided: {
				enabled: true,
				orgs: [],
				repos: [],
				includeAllOpenInScope: false,
				includeAuthored: true,
				includeReviewRequested: false,
				includeReviewedByWatched: false,
				includeAssigned: false,
				maxPerQuery: 50,
			},
			customQueries: [
				{
					id: "dup",
					name: "Dup",
					query: "is:pr is:open author:@me",
					enabled: true,
					maxResults: 50,
				},
			],
		};

		expect(buildDiscoveryQueries(config, "kumali", [])).toHaveLength(1);
	});

	it("clamps maxResults cleanly between 1 and 200", () => {
		const config: DiscoverySourceConfig = {
			guided: {
				enabled: true,
				orgs: [],
				repos: ["acme/a"],
				includeAllOpenInScope: true,
				includeAuthored: false,
				includeReviewRequested: false,
				includeReviewedByWatched: false,
				includeAssigned: false,
				maxPerQuery: 150,
			},
			customQueries: [
				{
					id: "big",
					name: "Big",
					query: "is:pr is:open org:acme",
					enabled: true,
					maxResults: 500,
				},
			],
		};

		const queries = buildDiscoveryQueries(config, "kumali", []);
		expect(queries[0]?.maxResults).toBe(150);
		expect(queries[1]?.maxResults).toBe(200);
	});
});
