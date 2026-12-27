import { ItemView, Menu, Notice, setIcon, type WorkspaceLeaf } from "obsidian";
import { computeBundleRollup } from "../domain/rollup";
import type {
	ApprovalFilter,
	Bundle,
	BundleRollupState,
	PrGroupKey,
	PrSortKey,
	TrackedPr,
} from "../domain/types";
import { filterPrs, groupPrs, sortPrs } from "../domain/viewModel";
import type { NoteLinkService } from "../services/noteLinkService";
import type { PluginStore } from "../services/store";
import type { SyncService } from "../services/syncService";
import {
	AddPrModal,
	AssignBundleModal,
	BundleEditorModal,
	NotePickerModal,
} from "./modals";
import { renderPrCard, type PrCardCallbacks } from "./prCard";

export const TRACKER_VIEW_TYPE = "github-cross-repos-pr-tracker-view";

const ROLLUP_LABEL: Record<BundleRollupState, string> = {
	empty: "Empty",
	blocked: "Blocked",
	in_progress: "In Progress",
	ready: "Ready",
	complete: "Complete",
	closed: "Closed",
};

const ROLLUP_CLASS: Record<BundleRollupState, string> = {
	empty: "",
	blocked: "is-blocked",
	in_progress: "is-in-progress",
	ready: "is-ready",
	complete: "is-complete",
	closed: "",
};

const APPROVAL_CHIPS: Array<{ key: ApprovalFilter; label: string }> = [
	{ key: "all", label: "All" },
	{ key: "needs_my_review", label: "Needs my review" },
	{ key: "approved_by_me", label: "Approved by me" },
	{ key: "approved_by_watched", label: "Approved by watched" },
];

function formatSyncAge(iso?: string): string {
	if (!iso) {
		return "Never synced";
	}
	const ms = Date.parse(iso);
	if (!Number.isFinite(ms)) {
		return "Never synced";
	}
	const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
	if (sec < 60) {
		return `Synced ${sec}s ago`;
	}
	const min = Math.floor(sec / 60);
	if (min < 60) {
		return `Synced ${min}m ago`;
	}
	const hours = Math.floor(min / 60);
	return `Synced ${hours}h ago`;
}

export class TrackerView extends ItemView {
	private unsubStore?: () => void;
	private unsubSync?: () => void;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly store: PluginStore,
		private readonly syncService: SyncService,
		private readonly noteLinkService: NoteLinkService,
	) {
		super(leaf);
	}

	override getViewType(): string {
		return TRACKER_VIEW_TYPE;
	}

	override getDisplayText(): string {
		return "GitHub PR Tracker";
	}

	override getIcon(): string {
		return "git-pull-request";
	}

	override async onOpen(): Promise<void> {
		this.unsubStore = this.store.subscribe(() => this.render());
		this.unsubSync = this.syncService.onStateChange(() => this.render());
		this.render();
	}

	override async onClose(): Promise<void> {
		this.unsubStore?.();
		this.unsubSync?.();
		this.contentEl.empty();
	}

	public openAddPrModal(): void {
		const bundles = Object.values(this.store.getData().bundles);
		new AddPrModal(this.app, bundles, async (urls, targetBundleId) => {
			let added = 0;
			const failures: string[] = [];
			for (const url of urls) {
				try {
					await this.syncService.addPrByUrl(url, targetBundleId);
					added += 1;
				} catch (err) {
					failures.push(err instanceof Error ? err.message : url);
				}
			}
			if (added > 0) {
				new Notice(`Added ${added} pull request${added === 1 ? "" : "s"}.`);
			}
			if (failures.length > 0) {
				new Notice(`Failed: ${failures.join("; ")}`);
			}
		}).open();
	}

	public openCreateBundleModal(initialPrId?: string): void {
		const allPrs = Object.values(this.store.getData().prs);
		new BundleEditorModal(this.app, allPrs, undefined, async (result) => {
			await this.store.createBundle({
				...result,
				initialPrIds: initialPrId ? [initialPrId] : [],
			});
			new Notice(`Created bundle "${result.name}".`);
		}).open();
	}

	private openEditBundleModal(bundle: Bundle): void {
		const allPrs = Object.values(this.store.getData().prs);
		new BundleEditorModal(this.app, allPrs, bundle, async (result) => {
			await this.store.updateBundle(bundle.id, result);
			new Notice(`Updated bundle "${result.name}".`);
		}).open();
	}

	private makePrCardCallbacks(): PrCardCallbacks {
		return {
			onRefresh: (prId) => {
				void this.syncService
					.refreshSinglePr(prId)
					.then(() => new Notice("PR refreshed."))
					.catch((err) =>
						new Notice(
							err instanceof Error ? err.message : "Failed to refresh PR.",
						),
					);
			},
			onTogglePin: (prId) => {
				void this.store.togglePin(prId);
			},
			onAssignBundle: (prId) => {
				const pr = this.store.getData().prs[prId];
				if (!pr) {
					return;
				}
				const bundles = Object.values(this.store.getData().bundles);
				new AssignBundleModal(
					this.app,
					pr,
					bundles,
					async (bundleId, assigned) => {
						if (assigned) {
							await this.store.assignPrToBundle(prId, bundleId);
						} else {
							await this.store.removePrFromBundle(prId, bundleId);
						}
					},
					() => this.openCreateBundleModal(prId),
				).open();
			},
			onRemoveFromBundle: (prId, bundleId) => {
				void this.store.removePrFromBundle(prId, bundleId);
			},
			onOpenBundle: (bundleId) => {
				void this.store.updateUiState({ activeTab: "bundles" });
				const collapsed = this.store.getUiState().collapsedBundles;
				if (collapsed.includes(bundleId)) {
					void this.store.toggleCollapsedBundle(bundleId);
				}
			},
			onLinkExistingNote: (pr) => {
				new NotePickerModal(this.app, (file) => {
					void this.store.setPrLinkedNote(pr.id, file.path);
					new Notice(`Linked note: ${file.basename}`);
				}).open();
			},
			onCreateLinkedNote: (pr) => {
				void this.noteLinkService.createLinkedNoteForPr(pr);
			},
			onOpenLinkedNote: (path) => {
				void this.noteLinkService.openNote(path);
			},
			onUnlinkNote: (prId) => {
				void this.store.setPrLinkedNote(prId, undefined);
			},
			onCopySummary: (pr) => {
				void this.noteLinkService.copyPrSummary(pr);
			},
			onRemovePr: (prId) => {
				void this.store.removePr(prId);
			},
		};
	}

	public render(): void {
		const activeEl = activeDocument.activeElement;
		const restoreSearchFocus =
			activeEl !== null &&
			activeEl.instanceOf(HTMLInputElement) &&
			activeEl.classList.contains("gpr-search-input");
		const selectionStart =
			restoreSearchFocus && activeEl.instanceOf(HTMLInputElement)
				? activeEl.selectionStart
				: null;

		const root = this.contentEl;
		root.empty();
		root.addClass("gpr-root");

		const data = this.store.getData();
		const { ui, settings, sync } = data;
		const nowMs = Date.now();

		// Shared header
		const header = root.createDiv({ cls: "gpr-header" });
		const topRow = header.createDiv({ cls: "gpr-header-row" });

		const tabs = topRow.createDiv({ cls: "gpr-tabs" });
		const prsTabBtn = tabs.createEl("button", {
			cls: `gpr-tab${ui.activeTab === "prs" ? " is-active" : ""}`,
			text: `PRs (${Object.keys(data.prs).length})`,
		});
		prsTabBtn.addEventListener("click", () => {
			void this.store.updateUiState({ activeTab: "prs" });
		});

		const activeBundleCount = Object.values(data.bundles).filter(
			(b) => !b.archived,
		).length;
		const bundlesTabBtn = tabs.createEl("button", {
			cls: `gpr-tab${ui.activeTab === "bundles" ? " is-active" : ""}`,
			text: `Bundles (${activeBundleCount})`,
		});
		bundlesTabBtn.addEventListener("click", () => {
			void this.store.updateUiState({ activeTab: "bundles" });
		});

		const actions = topRow.createDiv({ cls: "gpr-header-actions" });
		const addPrBtn = actions.createEl("button", {
			cls: "gpr-icon-btn",
			attr: { title: "Track PR by URL", "aria-label": "Track PR by URL" },
		});
		setIcon(addPrBtn, "plus");
		addPrBtn.addEventListener("click", () => this.openAddPrModal());

		const addBundleBtn = actions.createEl("button", {
			cls: "gpr-icon-btn",
			attr: { title: "Create Bundle", "aria-label": "Create Bundle" },
		});
		setIcon(addBundleBtn, "folder-plus");
		addBundleBtn.addEventListener("click", () => this.openCreateBundleModal());

		const refreshBtn = actions.createEl("button", {
			cls: `gpr-icon-btn${this.syncService.isSyncing ? " is-spinning" : ""}`,
			attr: { title: "Refresh all PRs", "aria-label": "Refresh all PRs" },
		});
		setIcon(refreshBtn, "refresh-cw");
		refreshBtn.disabled = this.syncService.isSyncing;
		refreshBtn.addEventListener("click", () => {
			void this.syncService.syncAll().then((outcome) => {
				if (outcome.ok) {
					new Notice(
						`Synced ${outcome.discoveredCount} discovered, ${outcome.refreshedCount} tracked PRs.`,
					);
				} else if (outcome.errors.length > 0) {
					new Notice(`Sync finished with errors: ${outcome.errors[0]}`);
				}
			});
		});

		const metaRow = header.createDiv({ cls: "gpr-sync-meta" });
		metaRow.createSpan({
			text: this.syncService.isSyncing
				? "Syncing..."
				: formatSyncAge(sync.lastSyncedAt),
		});
		if (sync.selfLogin) {
			metaRow.createSpan({ text: `@${sync.selfLogin}` });
		}

		if (sync.lastErrors.length > 0) {
			const banner = header.createDiv({ cls: "gpr-error-banner" });
			for (const err of sync.lastErrors.slice(0, 3)) {
				banner.createDiv({ text: err });
			}
			if (sync.lastErrors.length > 3) {
				banner.createDiv({
					text: `+${sync.lastErrors.length - 3} more error(s)`,
				});
			}
		}

		if (ui.activeTab === "prs") {
			this.renderPrsTab(root, nowMs, restoreSearchFocus, selectionStart);
		} else {
			this.renderBundlesTab(root, nowMs);
		}

		void settings;
	}

	private renderPrsTab(
		root: HTMLElement,
		nowMs: number,
		restoreSearchFocus: boolean,
		selectionStart: number | null,
	): void {
		const data = this.store.getData();
		const { ui, settings, sync } = data;

		const controls = root.createDiv({ cls: "gpr-controls" });
		const searchInput = controls.createEl("input", {
			cls: "gpr-search-input",
			type: "search",
			value: ui.searchQuery,
			attr: {
				placeholder: "Filter by title, repo, author, branch, bundle...",
			},
		});
		searchInput.addEventListener("input", () => {
			void this.store.updateUiState({ searchQuery: searchInput.value });
		});
		if (restoreSearchFocus) {
			searchInput.focus();
			if (selectionStart !== null) {
				searchInput.setSelectionRange(selectionStart, selectionStart);
			}
		}

		const chipRow = controls.createDiv({ cls: "gpr-chip-row" });
		for (const chip of APPROVAL_CHIPS) {
			const btn = chipRow.createEl("button", {
				cls: `gpr-chip${ui.approvalFilter === chip.key ? " is-active" : ""}`,
				text: chip.label,
			});
			btn.addEventListener("click", () => {
				void this.store.updateUiState({ approvalFilter: chip.key });
			});
		}

		const hideApprovedBtn = chipRow.createEl("button", {
			cls: `gpr-chip${ui.hideApprovedByMe ? " is-active" : ""}`,
			text: "Hide approved by me",
		});
		hideApprovedBtn.addEventListener("click", () => {
			void this.store.updateUiState({
				hideApprovedByMe: !ui.hideApprovedByMe,
			});
		});

		const selectRow = controls.createDiv({ cls: "gpr-select-row" });
		const staleDays = settings.staleAgeDays || 30;

		const groupSelect = selectRow.createEl("select", { cls: "gpr-select" });
		const groupOptions: Array<{ value: PrGroupKey; label: string }> = [
			{ value: "status", label: "Group: Status" },
			{ value: "repo", label: "Group: Repo" },
			{ value: "bundle", label: "Group: Bundle" },
			{ value: "approval", label: "Group: Approval" },
			{ value: "over_30_days", label: `Group: Over ${staleDays} days` },
		];
		for (const opt of groupOptions) {
			const el = groupSelect.createEl("option", {
				value: opt.value,
				text: opt.label,
			});
			el.selected = ui.groupBy === opt.value;
		}
		groupSelect.addEventListener("change", () => {
			void this.store.updateUiState({
				groupBy: groupSelect.value as PrGroupKey,
			});
		});

		const sortSelect = selectRow.createEl("select", { cls: "gpr-select" });
		const sortOptions: Array<{ value: PrSortKey; label: string }> = [
			{ value: "updated", label: "Sort: Updated" },
			{ value: "created", label: "Sort: Created" },
			{ value: "author", label: "Sort: Author" },
			{ value: "repo", label: "Sort: Repo" },
			{ value: "ci", label: "Sort: CI status" },
		];
		for (const opt of sortOptions) {
			const el = sortSelect.createEl("option", {
				value: opt.value,
				text: opt.label,
			});
			el.selected = ui.sortBy === opt.value;
		}
		sortSelect.addEventListener("change", () => {
			void this.store.updateUiState({
				sortBy: sortSelect.value as PrSortKey,
			});
		});

		const dirBtn = selectRow.createEl("button", {
			cls: "gpr-icon-btn",
			attr: {
				title: ui.sortDir === "asc" ? "Sort ascending" : "Sort descending",
			},
		});
		setIcon(dirBtn, ui.sortDir === "asc" ? "arrow-up" : "arrow-down");
		dirBtn.addEventListener("click", () => {
			void this.store.updateUiState({
				sortDir: ui.sortDir === "asc" ? "desc" : "asc",
			});
		});

		// Filter, sort, group
		const allPrs = Object.values(data.prs);
		const filtered = filterPrs(allPrs, ui, data.bundles, sync.selfLogin);
		const sorted = sortPrs(filtered, ui.sortBy, ui.sortDir);
		const sections = groupPrs(
			sorted,
			ui.groupBy,
			data.bundles,
			sync.selfLogin,
			nowMs,
			staleDays,
		);

		const listEl = root.createDiv({ cls: "gpr-list" });
		if (sections.length === 0) {
			listEl.createDiv({
				cls: "gpr-empty",
				text:
					allPrs.length === 0
						? "No tracked PRs yet. Configure your GitHub token in settings and click Refresh, or paste a PR URL with +."
						: "No PRs match the current filter.",
			});
			return;
		}

		const callbacks = this.makePrCardCallbacks();
		const activeBundles = Object.values(data.bundles).filter((b) => !b.archived);

		for (const section of sections) {
			const isCollapsed = ui.collapsedGroups.includes(section.id);
			const groupEl = listEl.createDiv({ cls: "gpr-group" });
			const headerEl = groupEl.createDiv({
				cls: `gpr-group-header is-${section.tone}`,
			});

			const chevron = headerEl.createSpan({ cls: "gpr-group-chevron" });
			setIcon(chevron, isCollapsed ? "chevron-right" : "chevron-down");
			headerEl.createSpan({ cls: "gpr-group-title", text: section.label });
			headerEl.createSpan({
				cls: "gpr-group-count",
				text: String(section.prs.length),
			});
			headerEl.addEventListener("click", () => {
				void this.store.toggleCollapsedGroup(section.id);
			});

			if (!isCollapsed) {
				const bodyEl = groupEl.createDiv({ cls: "gpr-group-body" });
				for (const pr of section.prs) {
					const prBundles = activeBundles.filter((b) =>
						b.prIds.includes(pr.id),
					);
					renderPrCard(bodyEl, {
						pr,
						bundles: prBundles,
						selfLogin: sync.selfLogin,
						watchedReviewers: settings.watchedReviewers,
						extractTitleTags: settings.extractTitleTags,
						staleAgeDays: staleDays,
						nowMs,
						callbacks,
					});
				}
			}
		}
	}

	private renderBundlesTab(root: HTMLElement, nowMs: number): void {
		const data = this.store.getData();
		const { ui, settings, sync } = data;
		const staleDays = settings.staleAgeDays || 30;

		const controls = root.createDiv({ cls: "gpr-chip-row" });
		const newBtn = controls.createEl("button", {
			cls: "gpr-chip is-active",
			text: "+ New Bundle",
		});
		newBtn.addEventListener("click", () => this.openCreateBundleModal());

		const archivedToggle = controls.createEl("button", {
			cls: `gpr-chip${ui.showArchivedBundles ? " is-active" : ""}`,
			text: "Show archived",
		});
		archivedToggle.addEventListener("click", () => {
			void this.store.updateUiState({
				showArchivedBundles: !ui.showArchivedBundles,
			});
		});

		const bundles = Object.values(data.bundles)
			.filter((b) => (ui.showArchivedBundles ? true : !b.archived))
			.sort((a, b) => {
				if (a.archived !== b.archived) {
					return a.archived ? 1 : -1;
				}
				return a.name.localeCompare(b.name);
			});

		const listEl = root.createDiv({ cls: "gpr-list" });
		if (bundles.length === 0) {
			listEl.createDiv({
				cls: "gpr-empty",
				text: "No bundles yet. Group related PRs across repositories into a Bundle to track rolled-up readiness.",
			});
			return;
		}

		const callbacks = this.makePrCardCallbacks();
		const activeBundles = Object.values(data.bundles).filter((b) => !b.archived);

		for (const bundle of bundles) {
			const rollup = computeBundleRollup(bundle, data.prs, sync.selfLogin);
			const isCollapsed = ui.collapsedBundles.includes(bundle.id);

			const card = listEl.createDiv({ cls: "gpr-bundle-card" });
			const header = card.createDiv({ cls: "gpr-bundle-header" });
			const titleRow = header.createDiv({ cls: "gpr-bundle-title-row" });

			const chevron = titleRow.createSpan({ cls: "gpr-group-chevron" });
			setIcon(chevron, isCollapsed ? "chevron-right" : "chevron-down");
			titleRow.createSpan({ cls: "gpr-bundle-name", text: bundle.name });
			titleRow.createSpan({
				cls: `gpr-badge ${ROLLUP_CLASS[rollup.state]}`,
				text: ROLLUP_LABEL[rollup.state],
			});
			if (bundle.archived) {
				titleRow.createSpan({ cls: "gpr-badge", text: "Archived" });
			}
			titleRow.addEventListener("click", () => {
				void this.store.toggleCollapsedBundle(bundle.id);
			});

			if (bundle.description) {
				header.createDiv({
					cls: "gpr-bundle-desc",
					text: bundle.description,
				});
			}

			const metrics = header.createDiv({ cls: "gpr-bundle-metrics" });
			metrics.createSpan({
				cls: "gpr-badge",
				text: `${rollup.mergedCount}/${rollup.totalCount} merged`,
			});
			if (rollup.openCount > 0) {
				const ciCls =
					rollup.ciState === "failure"
						? "is-failure"
						: rollup.ciState === "pending"
							? "is-pending"
							: rollup.ciState === "success"
								? "is-success"
								: "";
				metrics.createSpan({
					cls: `gpr-badge ${ciCls}`,
					text: `CI: ${rollup.ciState}`,
				});
			}
			if (rollup.watchedApprovedCount > 0) {
				metrics.createSpan({
					cls: "gpr-badge is-approved",
					text: `✓ ${rollup.watchedApprovedCount}/${rollup.totalCount} watched`,
				});
			}
			if (bundle.autoMatchRules.length > 0) {
				metrics.createSpan({
					cls: "gpr-badge is-feat",
					text: `Auto (${bundle.autoMatchRules.length})`,
					attr: {
						title: bundle.autoMatchRules.map((r) => r.pattern).join(", "),
					},
				});
			}

			const bundleActions = header.createDiv({ cls: "gpr-bundle-actions" });
			const noteBtn = bundleActions.createEl("button", {
				cls: `gpr-icon-btn${bundle.linkedNotePath ? " is-active" : ""}`,
				attr: {
					title: bundle.linkedNotePath
						? `Linked note: ${bundle.linkedNotePath}`
						: "Link or create note",
				},
			});
			setIcon(noteBtn, bundle.linkedNotePath ? "file-check" : "file-plus");
			noteBtn.addEventListener("click", (event) => {
				const menu = new Menu();
				if (bundle.linkedNotePath) {
					menu.addItem((item) =>
						item
							.setTitle("Open linked note")
							.setIcon("file-text")
							.onClick(() =>
								void this.noteLinkService.openNote(bundle.linkedNotePath!),
							),
					);
					menu.addItem((item) =>
						item
							.setTitle("Change linked note...")
							.setIcon("link")
							.onClick(() => {
								new NotePickerModal(this.app, (file) => {
									void this.store.setBundleLinkedNote(bundle.id, file.path);
								}).open();
							}),
					);
					menu.addItem((item) =>
						item
							.setTitle("Unlink note")
							.setIcon("unlink")
							.onClick(() =>
								void this.store.setBundleLinkedNote(bundle.id, undefined),
							),
					);
				} else {
					menu.addItem((item) =>
						item
							.setTitle("Link existing note...")
							.setIcon("link")
							.onClick(() => {
								new NotePickerModal(this.app, (file) => {
									void this.store.setBundleLinkedNote(bundle.id, file.path);
								}).open();
							}),
					);
					menu.addItem((item) =>
						item
							.setTitle("Create linked note")
							.setIcon("file-plus")
							.onClick(
								() => void this.noteLinkService.createLinkedNoteForBundle(bundle),
							),
					);
				}
				menu.showAtMouseEvent(event);
			});

			const copyBtn = bundleActions.createEl("button", {
				cls: "gpr-icon-btn",
				attr: { title: "Copy Markdown summary" },
			});
			setIcon(copyBtn, "copy");
			copyBtn.addEventListener("click", () => {
				void this.noteLinkService.copyBundleSummary(bundle);
			});

			const editBtn = bundleActions.createEl("button", {
				cls: "gpr-icon-btn",
				attr: { title: "Edit bundle" },
			});
			setIcon(editBtn, "pencil");
			editBtn.addEventListener("click", () => this.openEditBundleModal(bundle));

			const moreBtn = bundleActions.createEl("button", {
				cls: "gpr-icon-btn",
				attr: { title: "More bundle actions" },
			});
			setIcon(moreBtn, "more-horizontal");
			moreBtn.addEventListener("click", (event) => {
				const menu = new Menu();
				menu.addItem((item) =>
					item
						.setTitle(bundle.archived ? "Unarchive bundle" : "Archive bundle")
						.setIcon("archive")
						.onClick(() => void this.store.toggleArchiveBundle(bundle.id)),
				);
				menu.addSeparator();
				menu.addItem((item) =>
					item
						.setTitle("Delete bundle")
						.setIcon("trash-2")
						.onClick(() => void this.store.deleteBundle(bundle.id)),
				);
				menu.showAtMouseEvent(event);
			});

			if (!isCollapsed) {
				const memberPrs: TrackedPr[] = bundle.prIds
					.map((id) => data.prs[id])
					.filter((pr): pr is TrackedPr => Boolean(pr));

				const prsContainer = card.createDiv({ cls: "gpr-bundle-prs" });
				if (memberPrs.length === 0) {
					prsContainer.createDiv({
						cls: "gpr-empty",
						text: "No PRs in this bundle yet.",
					});
				} else {
					for (const pr of memberPrs) {
						const otherBundles = activeBundles.filter((b) =>
							b.prIds.includes(pr.id),
						);
						renderPrCard(prsContainer, {
							pr,
							bundles: otherBundles,
							selfLogin: sync.selfLogin,
							watchedReviewers: settings.watchedReviewers,
							extractTitleTags: settings.extractTitleTags,
							staleAgeDays: staleDays,
							nowMs,
							contextBundleId: bundle.id,
							callbacks,
						});
					}
				}
			}
		}
	}
}
