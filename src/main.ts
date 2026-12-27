import { Notice, Plugin, TFile, type WorkspaceLeaf } from "obsidian";
import { NoteLinkService } from "./services/noteLinkService";
import { PluginStore } from "./services/store";
import { SyncService } from "./services/syncService";
import { SettingsTab } from "./ui/settingsTab";
import { TRACKER_VIEW_TYPE, TrackerView } from "./ui/trackerView";

export default class GitHubCrossRepoPrTrackerPlugin extends Plugin {
	public store!: PluginStore;
	public syncService!: SyncService;
	public noteLinkService!: NoteLinkService;
	private pollIntervalId: number | null = null;

	override async onload(): Promise<void> {
		this.store = new PluginStore({
			load: () => this.loadData(),
			save: (data) => this.saveData(data),
		});
		await this.store.load();

		this.syncService = new SyncService(this.app, this.store);
		this.noteLinkService = new NoteLinkService(this.app, this.store);

		this.registerView(
			TRACKER_VIEW_TYPE,
			(leaf: WorkspaceLeaf) =>
				new TrackerView(leaf, this.store, this.syncService, this.noteLinkService),
		);

		this.addRibbonIcon("git-pull-request", "Open GitHub PR Tracker", () => {
			void this.activateView();
		});

		this.addCommand({
			id: "open-tracker",
			name: "Open PR tracker sidebar",
			callback: () => {
				void this.activateView();
			},
		});

		this.addCommand({
			id: "refresh-all-prs",
			name: "Refresh all tracked PRs",
			callback: async () => {
				const outcome = await this.syncService.syncAll();
				if (outcome.ok) {
					new Notice(
						`Synced ${outcome.discoveredCount} discovered, ${outcome.refreshedCount} tracked PRs.`,
					);
				} else if (outcome.errors.length > 0) {
					new Notice(`Sync errors: ${outcome.errors[0]}`);
				}
			},
		});

		this.addCommand({
			id: "track-pr-by-url",
			name: "Track PR by URL",
			callback: async () => {
				const view = await this.activateView();
				view?.openAddPrModal();
			},
		});

		this.addCommand({
			id: "create-pr-bundle",
			name: "Create cross-repo PR bundle",
			callback: async () => {
				const view = await this.activateView();
				view?.openCreateBundleModal();
			},
		});

		this.addSettingTab(
			new SettingsTab(this.app, this, () => this.configurePolling()),
		);

		// Keep plugin-side Linked Note paths synchronized on vault rename/delete.
		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				if (file instanceof TFile) {
					void this.store.handleVaultFileRename(oldPath, file.path);
				}
			}),
		);
		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				if (file instanceof TFile) {
					void this.store.handleVaultFileDelete(file.path);
				}
			}),
		);

		this.configurePolling();
	}

	override onunload(): void {
		if (this.pollIntervalId !== null) {
			window.clearInterval(this.pollIntervalId);
			this.pollIntervalId = null;
		}
	}

	public configurePolling(): void {
		if (this.pollIntervalId !== null) {
			window.clearInterval(this.pollIntervalId);
			this.pollIntervalId = null;
		}

		const minutes = this.store.getSettings().pollingIntervalMinutes;
		if (!minutes || minutes <= 0) {
			return;
		}

		const intervalMs = Math.max(1, minutes) * 60_000;
		this.pollIntervalId = this.registerInterval(
			window.setInterval(() => {
				if (this.hasVisibleTrackerLeaf() && !this.syncService.isSyncing) {
					void this.syncService.syncAll();
				}
			}, intervalMs),
		);
	}

	private hasVisibleTrackerLeaf(): boolean {
		const leaves = this.app.workspace.getLeavesOfType(TRACKER_VIEW_TYPE);
		if (leaves.length === 0) {
			return false;
		}
		if (activeDocument.hidden) {
			return false;
		}
		return true;
	}

	public async activateView(): Promise<TrackerView | null> {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(TRACKER_VIEW_TYPE)[0];
		if (!leaf) {
			const rightLeaf = workspace.getRightLeaf(false);
			if (rightLeaf) {
				leaf = rightLeaf;
				await leaf.setViewState({
					type: TRACKER_VIEW_TYPE,
					active: true,
				});
			}
		}
		if (!leaf) {
			return null;
		}
		await workspace.revealLeaf(leaf);
		return leaf.view instanceof TrackerView ? leaf.view : null;
	}
}
