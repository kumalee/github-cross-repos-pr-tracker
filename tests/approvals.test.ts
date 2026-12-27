import { describe, expect, it } from "vitest";
import { resolveReviewState } from "../src/domain/approvals";

describe("resolveReviewState", () => {
	it("marks active approval and populates watchedApprovals case-insensitively", () => {
		const res = resolveReviewState({
			latestOpinionatedReviews: [
				{
					authorLogin: "Kumali",
					state: "APPROVED",
					submittedAt: "2026-12-20T10:00:00Z",
				},
				{
					authorLogin: "Alice",
					state: "APPROVED",
					submittedAt: "2026-12-20T11:00:00Z",
				},
			],
			recentReviews: [],
			requestedReviewerLogins: [],
			reviewDecision: "APPROVED",
			selfLogin: "kumali",
			watchedReviewers: ["alice", "bob"],
		});

		expect(res.overallReviewState).toBe("approved");
		expect(res.watchedApprovals).toEqual({
			kumali: "approved",
			alice: "approved",
		});
	});

	it("detects approved_stale when reviewer is re-requested after approving", () => {
		const res = resolveReviewState({
			latestOpinionatedReviews: [
				{
					authorLogin: "kumali",
					state: "APPROVED",
					submittedAt: "2026-12-20T10:00:00Z",
				},
			],
			recentReviews: [],
			requestedReviewerLogins: ["Kumali"],
			reviewDecision: "REVIEW_REQUIRED",
			selfLogin: "kumali",
			watchedReviewers: [],
		});

		expect(res.watchedApprovals.kumali).toBe("approved_stale");
		expect(res.overallReviewState).toBe("pending");
		expect(res.reviewers).toEqual([
			{
				login: "Kumali",
				state: "approved_stale",
				submittedAt: "2026-12-20T10:00:00Z",
			},
		]);
	});

	it("lets changes_requested override overall review state", () => {
		const res = resolveReviewState({
			latestOpinionatedReviews: [
				{ authorLogin: "alice", state: "APPROVED", submittedAt: "2026-12-20T10:00:00Z" },
				{ authorLogin: "bob", state: "CHANGES_REQUESTED", submittedAt: "2026-12-20T12:00:00Z" },
			],
			recentReviews: [],
			requestedReviewerLogins: [],
			reviewDecision: "CHANGES_REQUESTED",
			selfLogin: "kumali",
			watchedReviewers: ["alice", "bob"],
		});

		expect(res.overallReviewState).toBe("changes_requested");
		expect(res.watchedApprovals).toEqual({
			alice: "approved",
			bob: "changes_requested",
		});
	});

	it("handles dismissed review with re-request as pending and without as omitted", () => {
		const withRerequest = resolveReviewState({
			latestOpinionatedReviews: [
				{ authorLogin: "alice", state: "DISMISSED", submittedAt: "2026-12-20T10:00:00Z" },
			],
			recentReviews: [],
			requestedReviewerLogins: ["alice"],
			watchedReviewers: ["alice"],
		});
		expect(withRerequest.watchedApprovals.alice).toBe("pending");

		const withoutRerequest = resolveReviewState({
			latestOpinionatedReviews: [
				{ authorLogin: "alice", state: "DISMISSED", submittedAt: "2026-12-20T10:00:00Z" },
			],
			recentReviews: [],
			requestedReviewerLogins: [],
			watchedReviewers: ["alice"],
		});
		expect(withoutRerequest.watchedApprovals.alice).toBeUndefined();
		expect(withoutRerequest.overallReviewState).toBe("none");
	});
});
