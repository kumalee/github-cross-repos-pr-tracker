import { Menu, setIcon } from "obsidian";
import { extractTitleTags } from "../domain/titleTags";
import type {
	Bundle,
	CiState,
	OverallReviewState,
	TrackedPr,
	WatchedReviewerState,
} from "../domain/types";
import { getPrAgeDays, isPrOverAge } from "../domain/viewModel";

export interface PrCardCallbacks {
	onRefresh(prId: string): void;
	onTogglePin(prId: string): void;
	onAssignBundle(prId: string): void;
	onRemoveFromBundle?(prId: string, bundleId: string): void;
	onOpenBundle(bundleId: string): void;
	onLinkExistingNote(pr: TrackedPr): void;
	onCreateLinkedNote(pr: TrackedPr): void;
	onOpenLinkedNote(path: string): void;
	onUnlinkNote(prId: string): void;
	onCopySummary(pr: TrackedPr): void;
	onRemovePr(prId: string): void;
}

export interface PrCardOptions {
	pr: TrackedPr;
	bundles: Bundle[];
	selfLogin?: string;
	watchedReviewers: string[];
	extractTitleTags: boolean;
	staleAgeDays: number;
	nowMs: number;
	contextBundleId?: string;
	callbacks: PrCardCallbacks;
}

function formatRelativeTime(iso: string, nowMs: number): string {
	const ms = Date.parse(iso);
	if (!Number.isFinite(ms)) {
		return "";
	}
	const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
	if (diffSec < 60) {
		return `${diffSec}s ago`;
	}
	const diffMin = Math.floor(diffSec / 60);
	if (diffMin < 60) {
		return `${diffMin}m ago`;
	}
	const diffHours = Math.floor(diffMin / 60);
	if (diffHours < 24) {
		return `${diffHours}h ago`;
	}
	const diffDays = Math.floor(diffHours / 24);
	return `${diffDays}d ago`;
}

function formatCiLabel(state: CiState): { text: string; cls: string } {
	switch (state) {
		case "success":
			return { text: "CI ✓", cls: "is-success" };
		case "failure":
			return { text: "CI ✗", cls: "is-failure" };
		case "pending":
			return { text: "CI ○", cls: "is-pending" };
		case "none":
			return { text: "CI —", cls: "" };
	}
}

function formatOverallReviewLabel(
	state: OverallReviewState,
): { text: string; cls: string } | null {
	switch (state) {
		case "approved":
			return { text: "Approved", cls: "is-approved" };
		case "changes_requested":
			return { text: "Changes req.", cls: "is-changes-requested" };
		case "pending":
			return { text: "Review pending", cls: "is-pending" };
		case "commented":
			return { text: "Commented", cls: "" };
		case "none":
			return null;
	}
}

function formatWatchedBadge(
	login: string,
	state: WatchedReviewerState,
	isSelf: boolean,
): { text: string; cls: string; title: string } {
	const name = isSelf ? "You" : `@${login}`;
	switch (state) {
		case "approved":
			return {
				text: `✓ ${name}`,
				cls: "is-approved",
				title: `${name} approved this PR`,
			};
		case "approved_stale":
			return {
				text: `↻ ${name} (stale)`,
				cls: "is-stale",
				title: `${name} previously approved, re-review requested`,
			};
		case "changes_requested":
			return {
				text: `✗ ${name}`,
				cls: "is-changes-requested",
				title: `${name} requested changes`,
			};
		case "pending":
			return {
				text: `○ ${name}`,
				cls: "is-pending",
				title: `Review requested from ${name}`,
			};
		case "commented":
			return {
				text: `💬 ${name}`,
				cls: "",
				title: `${name} commented`,
			};
	}
}

function formatReviewerGlyph(state: WatchedReviewerState): string {
	switch (state) {
		case "approved":
			return "✓";
		case "approved_stale":
			return "↻";
		case "changes_requested":
			return "✗";
		case "pending":
			return "○";
		case "commented":
			return "💬";
	}
}

function openExternalUrl(url: string): void {
	window.open(url, "_blank", "noopener,noreferrer");
}

function buildChecksTooltip(pr: TrackedPr): string {
	if (pr.checks.length === 0) {
		return "No status checks reported";
	}
	const failing = pr.checks.filter((c) => c.state === "failure");
	const pending = pr.checks.filter((c) => c.state === "pending");
	const passing = pr.checks.filter((c) => c.state === "success");
	const lines: string[] = [];
	if (failing.length > 0) {
		lines.push(`Failing (${failing.length}): ${failing.map((c) => c.name).slice(0, 6).join(", ")}`);
	}
	if (pending.length > 0) {
		lines.push(`Pending (${pending.length}): ${pending.map((c) => c.name).slice(0, 6).join(", ")}`);
	}
	if (passing.length > 0) {
		lines.push(`Passing (${passing.length})`);
	}
	return lines.join("\n");
}

function createIconButton(
	parent: HTMLElement,
	icon: string,
	tooltip: string,
	onClick: (event: MouseEvent) => void,
	isActive = false,
): HTMLButtonElement {
	const btn = parent.createEl("button", {
		cls: `gpr-icon-btn${isActive ? " is-active" : ""}`,
		attr: { type: "button", "aria-label": tooltip, title: tooltip },
	});
	setIcon(btn, icon);
	btn.addEventListener("click", (event) => {
		event.stopPropagation();
		onClick(event);
	});
	return btn;
}

export function renderPrCard(
	container: HTMLElement,
	options: PrCardOptions,
): HTMLElement {
	const { pr, bundles, selfLogin, callbacks, nowMs, staleAgeDays } = options;
	const selfLower = selfLogin?.trim().toLowerCase();

	const card = container.createDiv({
		cls: `gpr-card${pr.isDraft ? " is-draft" : ""}`,
	});

	// Top row: badges + title + quick actions
	const topRow = card.createDiv({ cls: "gpr-card-top" });
	const titleWrap = topRow.createDiv({ cls: "gpr-card-title-wrap" });

	if (options.extractTitleTags) {
		const parsed = extractTitleTags(pr.title);
		for (const tag of parsed.tags) {
			titleWrap.createSpan({
				cls: `gpr-badge${tag.tone !== "default" ? ` is-${tag.tone}` : ""}`,
				text: tag.label,
			});
		}
		const titleLink = titleWrap.createEl("a", {
			cls: "gpr-card-title",
			text: parsed.cleanTitle,
			attr: { href: pr.url, title: pr.title },
		});
		titleLink.addEventListener("click", (e) => {
			e.preventDefault();
			openExternalUrl(pr.url);
		});
	} else {
		const titleLink = titleWrap.createEl("a", {
			cls: "gpr-card-title",
			text: pr.title,
			attr: { href: pr.url, title: pr.title },
		});
		titleLink.addEventListener("click", (e) => {
			e.preventDefault();
			openExternalUrl(pr.url);
		});
	}

	if (pr.isDraft) {
		titleWrap.createSpan({ cls: "gpr-badge", text: "Draft" });
	}
	if (pr.state === "merged") {
		titleWrap.createSpan({ cls: "gpr-badge is-complete", text: "Merged" });
	} else if (pr.state === "closed") {
		titleWrap.createSpan({ cls: "gpr-badge", text: "Closed" });
	}
	if (pr.state === "open" && pr.mergeable === "conflicting") {
		titleWrap.createSpan({
			cls: "gpr-badge is-conflict",
			text: "Conflict",
		});
	}
	if (pr.state === "open" && isPrOverAge(pr, nowMs, staleAgeDays)) {
		const ageDays = getPrAgeDays(pr, nowMs);
		titleWrap.createSpan({
			cls: "gpr-badge is-age",
			text: `${ageDays}d`,
			attr: { title: `Opened ${ageDays} days ago` },
		});
	}

	const actions = topRow.createDiv({ cls: "gpr-card-actions" });
	createIconButton(
		actions,
		pr.pinned ? "pin-off" : "pin",
		pr.pinned ? "Unpin PR" : "Pin PR",
		() => callbacks.onTogglePin(pr.id),
		pr.pinned,
	);
	createIconButton(
		actions,
		"folder-plus",
		"Assign to bundles",
		() => callbacks.onAssignBundle(pr.id),
	);
	createIconButton(
		actions,
		pr.linkedNotePath ? "file-check" : "file-plus",
		pr.linkedNotePath ? `Open note: ${pr.linkedNotePath}` : "Link or create note",
		(event) => {
			const menu = new Menu();
			if (pr.linkedNotePath) {
				menu.addItem((item) =>
					item
						.setTitle("Open linked note")
						.setIcon("file-text")
						.onClick(() => callbacks.onOpenLinkedNote(pr.linkedNotePath!)),
				);
				menu.addItem((item) =>
					item
						.setTitle("Change linked note...")
						.setIcon("link")
						.onClick(() => callbacks.onLinkExistingNote(pr)),
				);
				menu.addItem((item) =>
					item
						.setTitle("Unlink note")
						.setIcon("unlink")
						.onClick(() => callbacks.onUnlinkNote(pr.id)),
				);
			} else {
				menu.addItem((item) =>
					item
						.setTitle("Link existing note...")
						.setIcon("link")
						.onClick(() => callbacks.onLinkExistingNote(pr)),
				);
				menu.addItem((item) =>
					item
						.setTitle("Create linked note")
						.setIcon("file-plus")
						.onClick(() => callbacks.onCreateLinkedNote(pr)),
				);
			}
			menu.showAtMouseEvent(event);
		},
		Boolean(pr.linkedNotePath),
	);
	createIconButton(actions, "more-horizontal", "More actions", (event) => {
		const menu = new Menu();
		menu.addItem((item) =>
			item
				.setTitle("Refresh PR")
				.setIcon("refresh-cw")
				.onClick(() => callbacks.onRefresh(pr.id)),
		);
		menu.addItem((item) =>
			item
				.setTitle("Copy Markdown summary")
				.setIcon("copy")
				.onClick(() => callbacks.onCopySummary(pr)),
		);
		menu.addItem((item) =>
			item
				.setTitle("Open in browser")
				.setIcon("external-link")
				.onClick(() => openExternalUrl(pr.url)),
		);
		if (options.contextBundleId && callbacks.onRemoveFromBundle) {
			const bundleId = options.contextBundleId;
			menu.addItem((item) =>
				item
					.setTitle("Remove from this bundle")
					.setIcon("folder-minus")
					.onClick(() => callbacks.onRemoveFromBundle!(pr.id, bundleId)),
			);
		}
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle("Dismiss / stop tracking PR")
				.setIcon("trash-2")
				.onClick(() => callbacks.onRemovePr(pr.id)),
		);
		menu.showAtMouseEvent(event);
	});

	// Meta row
	const metaRow = card.createDiv({ cls: "gpr-card-meta" });
	const repoRef = metaRow.createSpan({
		cls: "gpr-repo-ref",
		text: `${pr.nameWithOwner}#${pr.number}`,
		attr: { title: "Open pull request in browser" },
	});
	repoRef.addEventListener("click", () => openExternalUrl(pr.url));

	metaRow.createSpan({ text: `@${pr.author}` });
	metaRow.createSpan({ text: `→ ${pr.baseRefName}` });
	const diffSpan = metaRow.createSpan();
	diffSpan.createSpan({ cls: "gpr-diff-add", text: `+${pr.additions}` });
	diffSpan.createSpan({ text: "/" });
	diffSpan.createSpan({ cls: "gpr-diff-del", text: `-${pr.deletions}` });
	metaRow.createSpan({
		text: formatRelativeTime(pr.updatedAt, nowMs),
		attr: { title: `Updated ${pr.updatedAt}\nCreated ${pr.createdAt}` },
	});

	// Status row: CI + watched approvals + overall review + bundle pills
	const statusRow = card.createDiv({ cls: "gpr-card-status" });
	const ci = formatCiLabel(pr.ciState);
	statusRow.createSpan({
		cls: `gpr-badge${ci.cls ? ` ${ci.cls}` : ""}`,
		text: ci.text,
		attr: { title: buildChecksTooltip(pr) },
	});

	const watchedEntries = Object.entries(pr.watchedApprovals);
	for (const [login, state] of watchedEntries) {
		const isSelf = Boolean(selfLower && login === selfLower);
		const badge = formatWatchedBadge(login, state, isSelf);
		statusRow.createSpan({
			cls: `gpr-badge is-watched${badge.cls ? ` ${badge.cls}` : ""}`,
			text: badge.text,
			attr: { title: badge.title },
		});
	}

	const overall = formatOverallReviewLabel(pr.overallReviewState);
	if (overall && watchedEntries.length === 0) {
		statusRow.createSpan({
			cls: `gpr-badge${overall.cls ? ` ${overall.cls}` : ""}`,
			text: overall.text,
		});
	}

	for (const bundle of bundles) {
		if (!options.contextBundleId || bundle.id !== options.contextBundleId) {
			const pill = statusRow.createSpan({
				cls: "gpr-badge is-bundle",
				text: bundle.name,
				attr: { title: `Open bundle: ${bundle.name}` },
			});
			pill.addEventListener("click", (e) => {
				e.stopPropagation();
				callbacks.onOpenBundle(bundle.id);
			});
		}
	}

	// Compact non-watched reviewer list (matches David Monnom's inline reviewer view)
	const watchedSet = new Set(Object.keys(pr.watchedApprovals));
	const otherReviewers = pr.reviewers.filter(
		(r) => !watchedSet.has(r.login.toLowerCase()),
	);
	if (otherReviewers.length > 0) {
		const revRow = card.createDiv({ cls: "gpr-reviewers-row" });
		for (const rev of otherReviewers.slice(0, 6)) {
			revRow.createSpan({
				text: `${formatReviewerGlyph(rev.state)} ${rev.login}`,
				attr: { title: `${rev.login}: ${rev.state.replace("_", " ")}` },
			});
		}
		if (otherReviewers.length > 6) {
			revRow.createSpan({ text: `+${otherReviewers.length - 6} more` });
		}
	}

	return card;
}
