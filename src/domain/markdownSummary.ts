import { computeBundleRollup } from "./rollup";
import type { Bundle, TrackedPr, WatchedReviewerState } from "./types";

function formatWatchedState(state: WatchedReviewerState): string {
	switch (state) {
		case "approved":
			return "approved";
		case "approved_stale":
			return "re-review requested (stale approval)";
		case "changes_requested":
			return "changes requested";
		case "commented":
			return "commented";
		case "pending":
			return "pending";
	}
}

export function formatPrClipboardSummary(pr: TrackedPr): string {
	const ci = pr.ciState === "none" ? "no checks" : `CI ${pr.ciState}`;
	const review =
		pr.overallReviewState === "none"
			? "no reviews"
			: `review ${pr.overallReviewState.replace("_", " ")}`;
	const stateLabel = pr.isDraft ? "draft" : pr.state;
	return `- [${pr.nameWithOwner}#${pr.number}](${pr.url}) — ${pr.title} (${stateLabel}, ${ci}, ${review})`;
}

export function formatPrNoteMarkdown(
	pr: TrackedPr,
	selfLogin?: string,
	snapshotDate = new Date().toISOString().slice(0, 10),
): string {
	const selfLower = selfLogin?.trim().toLowerCase();
	const lines: string[] = [
		`# ${pr.title}`,
		"",
		`- **PR**: [${pr.nameWithOwner}#${pr.number}](${pr.url})`,
		`- **Author**: @${pr.author}`,
		`- **Branch**: \`${pr.headRefName}\` → \`${pr.baseRefName}\``,
		`- **State**: ${pr.isDraft ? "draft" : pr.state}`,
		`- **CI**: ${pr.ciState}`,
		`- **Review**: ${pr.overallReviewState.replace("_", " ")}`,
		`- **Diff**: +${pr.additions} / -${pr.deletions} (${pr.changedFiles} files)`,
		`- **Snapshot date**: ${snapshotDate}`,
	];

	const watchedEntries = Object.entries(pr.watchedApprovals);
	if (watchedEntries.length > 0) {
		lines.push("", "## Watched Reviewers", "");
		for (const [login, state] of watchedEntries) {
			const label = selfLower && login === selfLower ? `You (@${login})` : `@${login}`;
			lines.push(`- ${label}: ${formatWatchedState(state)}`);
		}
	}

	lines.push("", "## Notes", "", "");
	return lines.join("\n");
}

export function formatBundleClipboardSummary(
	bundle: Bundle,
	prsById: Record<string, TrackedPr>,
	selfLogin?: string,
): string {
	const rollup = computeBundleRollup(bundle, prsById, selfLogin);
	const lines: string[] = [
		`### ${bundle.name} (${rollup.state.replace("_", " ")} — ${rollup.mergedCount}/${rollup.totalCount} merged)`,
	];
	if (bundle.description.trim()) {
		lines.push(bundle.description.trim());
	}
	lines.push("");
	for (const prId of bundle.prIds) {
		const pr = prsById[prId];
		if (pr) {
			lines.push(formatPrClipboardSummary(pr));
		}
	}
	return lines.join("\n");
}

export function formatBundleNoteMarkdown(
	bundle: Bundle,
	prsById: Record<string, TrackedPr>,
	selfLogin?: string,
	snapshotDate = new Date().toISOString().slice(0, 10),
): string {
	const rollup = computeBundleRollup(bundle, prsById, selfLogin);
	const lines: string[] = [
		`# ${bundle.name}`,
		"",
		bundle.description.trim() || "_No description provided._",
		"",
		`- **Rollup status**: ${rollup.state.replace("_", " ")}`,
		`- **Progress**: ${rollup.mergedCount}/${rollup.totalCount} merged (${rollup.openCount} open)`,
		`- **Snapshot date**: ${snapshotDate}`,
		"",
		"## Pull Requests",
		"",
	];

	for (const prId of bundle.prIds) {
		const pr = prsById[prId];
		if (pr) {
			lines.push(formatPrClipboardSummary(pr));
		}
	}

	lines.push("", "## Notes", "", "");
	return lines.join("\n");
}
