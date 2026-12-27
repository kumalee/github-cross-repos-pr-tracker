import { describe, expect, it } from "vitest";
import { SEARCH_PRS_QUERY } from "../src/github/graphqlQueries";
import { mapGraphqlPrToTrackedPr, type GraphqlPullRequestNode } from "../src/github/mapper";

describe("mapGraphqlPrToTrackedPr", () => {
	it("combines CheckRun and StatusContext nodes into unified ciState and checks", () => {
		const node: GraphqlPullRequestNode = {
			number: 99,
			url: "https://github.com/acme/web/pull/99",
			title: "[FIX] Login redirect",
			state: "OPEN",
			isDraft: false,
			mergeable: "CONFLICTING",
			createdAt: "2026-11-01T00:00:00Z",
			updatedAt: "2026-12-26T00:00:00Z",
			additions: 120,
			deletions: 15,
			changedFiles: 4,
			baseRefName: "main",
			headRefName: "fix/login",
			reviewDecision: "REVIEW_REQUIRED",
			author: { login: "dev" },
			repository: {
				name: "web",
				nameWithOwner: "acme/web",
				owner: { login: "acme" },
			},
			labels: { nodes: [{ name: "bug" }] },
			reviewRequests: {
				nodes: [{ requestedReviewer: { __typename: "User", login: "kumali" } }],
			},
			latestOpinionatedReviews: {
				nodes: [
					{
						author: { login: "kumali" },
						state: "APPROVED",
						submittedAt: "2026-12-25T10:00:00Z",
					},
					{
						author: { login: "alice" },
						state: "APPROVED",
						submittedAt: "2026-12-25T11:00:00Z",
					},
				],
			},
			commits: {
				nodes: [
					{
						commit: {
							statusCheckRollup: {
								state: "FAILURE",
								contexts: {
									nodes: [
										{
											__typename: "CheckRun",
											name: "build",
											status: "COMPLETED",
											conclusion: "SUCCESS",
											detailsUrl: "https://github.com/check/1",
										},
										{
											__typename: "StatusContext",
											context: "custom-ci/e2e",
											state: "FAILURE",
											targetUrl: "https://ci.example.com/2",
										},
									],
								},
							},
						},
					},
				],
			},
		};

		const mapped = mapGraphqlPrToTrackedPr(node, {
			origin: "discovered",
			discoverySourceId: "guided:reviewed-by:kumali",
			selfLogin: "kumali",
			watchedReviewers: ["alice"],
			nowIso: "2026-12-27T00:00:00Z",
		});

		expect(mapped.id).toBe("acme/web#99");
		expect(mapped.ciState).toBe("failure");
		expect(mapped.mergeable).toBe("conflicting");
		expect(mapped.checks).toHaveLength(2);
		expect(mapped.checks[0]).toMatchObject({
			name: "build",
			kind: "check_run",
			state: "success",
		});
		expect(mapped.checks[1]).toMatchObject({
			name: "custom-ci/e2e",
			kind: "status_context",
			state: "failure",
		});
		expect(mapped.watchedApprovals).toEqual({
			kumali: "approved_stale",
			alice: "approved",
		});
	});

	it("defines cursor pagination variables and pageInfo on SEARCH_PRS_QUERY", () => {
		expect(SEARCH_PRS_QUERY).toContain("$after: String");
		expect(SEARCH_PRS_QUERY).toContain("after: $after");
		expect(SEARCH_PRS_QUERY).toContain("pageInfo");
		expect(SEARCH_PRS_QUERY).toContain("hasNextPage");
		expect(SEARCH_PRS_QUERY).toContain("endCursor");
	});
});
