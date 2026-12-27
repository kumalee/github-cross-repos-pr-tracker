import { applyBundleAutoMatchRules } from "../domain/autoMatch";
import {
	createDefaultPluginData,
	DEFAULT_SETTINGS,
	DEFAULT_UI_STATE,
	type Bundle,
	type BundleAutoMatchRule,
	type PluginData,
	type PluginSettings,
	type SyncMeta,
	type TrackedPr,
	type UiState,
} from "../domain/types";

export interface StorageAdapter {
	load(): Promise<unknown>;
	save(data: PluginData): Promise<void>;
}

type StoreListener = () => void;

function makeId(prefix: string): string {
	return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function hydrateData(raw: unknown): PluginData {
	const fallback = createDefaultPluginData();
	if (!raw || typeof raw !== "object") {
		return fallback;
	}
	const record = raw as Partial<PluginData>;
	const rawSettings = (record.settings ?? {}) as Partial<PluginSettings>;
	const rawDiscovery = rawSettings.discovery;

	return {
		version: 1,
		settings: {
			...DEFAULT_SETTINGS,
			...rawSettings,
			authMethod:
				rawSettings.authMethod === "gh_cli" ? "gh_cli" : "secret_storage",
			watchedReviewers: Array.isArray(rawSettings.watchedReviewers)
				? rawSettings.watchedReviewers
				: [],
			discovery: {
				guided: {
					...DEFAULT_SETTINGS.discovery.guided,
					...(rawDiscovery?.guided ?? {}),
					repos: Array.isArray(rawDiscovery?.guided?.repos)
						? rawDiscovery.guided.repos
						: [],
					orgs: Array.isArray(rawDiscovery?.guided?.orgs)
						? rawDiscovery.guided.orgs
						: [],
				},
				customQueries: Array.isArray(rawDiscovery?.customQueries)
					? rawDiscovery.customQueries
					: [],
			},
		},
		ui: {
			...DEFAULT_UI_STATE,
			...(record.ui ?? {}),
			collapsedGroups: Array.isArray(record.ui?.collapsedGroups)
				? record.ui.collapsedGroups
				: [],
			collapsedBundles: Array.isArray(record.ui?.collapsedBundles)
				? record.ui.collapsedBundles
				: [],
		},
		sync: {
			lastSyncedAt: record.sync?.lastSyncedAt,
			selfLogin: record.sync?.selfLogin,
			lastErrors: Array.isArray(record.sync?.lastErrors)
				? record.sync.lastErrors
				: [],
			rateLimitRemaining: record.sync?.rateLimitRemaining,
			rateLimitResetAt: record.sync?.rateLimitResetAt,
		},
		prs: record.prs && typeof record.prs === "object" ? record.prs : {},
		bundles:
			record.bundles && typeof record.bundles === "object"
				? record.bundles
				: {},
	};
}

export class PluginStore {
	private data: PluginData = createDefaultPluginData();
	private listeners = new Set<StoreListener>();

	constructor(private readonly adapter: StorageAdapter) {}

	public async load(): Promise<void> {
		const raw = await this.adapter.load();
		this.data = hydrateData(raw);
	}

	public getData(): PluginData {
		return this.data;
	}

	public getSettings(): PluginSettings {
		return this.data.settings;
	}

	public getUiState(): UiState {
		return this.data.ui;
	}

	public getSyncMeta(): SyncMeta {
		return this.data.sync;
	}

	public subscribe(listener: StoreListener): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	private async commit(): Promise<void> {
		await this.adapter.save(this.data);
		for (const listener of this.listeners) {
			listener();
		}
	}

	public async updateSettings(
		updater: (settings: PluginSettings) => void,
	): Promise<void> {
		updater(this.data.settings);
		await this.commit();
	}

	public async updateUiState(patch: Partial<UiState>): Promise<void> {
		this.data.ui = {
			...this.data.ui,
			...patch,
		};
		await this.commit();
	}

	public async toggleCollapsedGroup(groupId: string): Promise<void> {
		const set = new Set(this.data.ui.collapsedGroups);
		if (set.has(groupId)) {
			set.delete(groupId);
		} else {
			set.add(groupId);
		}
		this.data.ui.collapsedGroups = Array.from(set);
		await this.commit();
	}

	public async toggleCollapsedBundle(bundleId: string): Promise<void> {
		const set = new Set(this.data.ui.collapsedBundles);
		if (set.has(bundleId)) {
			set.delete(bundleId);
		} else {
			set.add(bundleId);
		}
		this.data.ui.collapsedBundles = Array.from(set);
		await this.commit();
	}

	public async applySyncResult(
		nextPrs: Record<string, TrackedPr>,
		syncPatch: Partial<SyncMeta>,
	): Promise<void> {
		this.data.prs = nextPrs;
		applyBundleAutoMatchRules(this.data.prs, this.data.bundles);
		this.data.sync = {
			...this.data.sync,
			...syncPatch,
		};
		await this.commit();
	}

	public async setSyncErrors(errors: string[]): Promise<void> {
		this.data.sync.lastErrors = errors;
		await this.commit();
	}

	public async upsertManualPr(
		incoming: TrackedPr,
		targetBundleId?: string,
	): Promise<TrackedPr> {
		const prev = this.data.prs[incoming.id];
		const merged: TrackedPr = {
			...incoming,
			origin: prev
				? prev.origin === "discovered"
					? "both"
					: prev.origin
				: "manual",
			pinned: prev?.pinned ?? incoming.pinned,
			linkedNotePath: prev?.linkedNotePath ?? incoming.linkedNotePath,
			discoverySourceIds: Array.from(
				new Set([
					...(prev?.discoverySourceIds ?? []),
					...incoming.discoverySourceIds,
				]),
			),
		};
		this.data.prs[merged.id] = merged;

		if (targetBundleId && this.data.bundles[targetBundleId]) {
			const bundle = this.data.bundles[targetBundleId];
			if (!bundle.prIds.includes(merged.id)) {
				bundle.prIds.push(merged.id);
			}
			bundle.excludedPrIds = bundle.excludedPrIds.filter(
				(id) => id !== merged.id,
			);
			bundle.updatedAt = new Date().toISOString();
		}

		applyBundleAutoMatchRules(this.data.prs, this.data.bundles);
		await this.commit();
		return merged;
	}

	public async updateSinglePr(incoming: TrackedPr): Promise<void> {
		const prev = this.data.prs[incoming.id];
		if (!prev) {
			this.data.prs[incoming.id] = incoming;
		} else {
			this.data.prs[incoming.id] = {
				...incoming,
				origin: prev.origin,
				pinned: prev.pinned,
				linkedNotePath: prev.linkedNotePath,
				discoverySourceIds: prev.discoverySourceIds,
				firstClosedSeenAt:
					incoming.state === "open"
						? undefined
						: (prev.firstClosedSeenAt ?? incoming.firstClosedSeenAt),
			};
		}
		applyBundleAutoMatchRules(this.data.prs, this.data.bundles);
		await this.commit();
	}

	public async removePr(prId: string): Promise<void> {
		delete this.data.prs[prId];
		for (const bundle of Object.values(this.data.bundles)) {
			if (bundle.prIds.includes(prId)) {
				bundle.prIds = bundle.prIds.filter((id) => id !== prId);
				if (bundle.autoMatchRules.length > 0 && !bundle.excludedPrIds.includes(prId)) {
					bundle.excludedPrIds.push(prId);
				}
				bundle.updatedAt = new Date().toISOString();
			}
		}
		await this.commit();
	}

	public async togglePin(prId: string): Promise<void> {
		const pr = this.data.prs[prId];
		if (!pr) {
			return;
		}
		pr.pinned = !pr.pinned;
		await this.commit();
	}

	public async createBundle(input: {
		name: string;
		description: string;
		autoMatchRules: BundleAutoMatchRule[];
		initialPrIds?: string[];
	}): Promise<Bundle> {
		const now = new Date().toISOString();
		const id = makeId("bundle");
		const bundle: Bundle = {
			id,
			name: input.name.trim(),
			description: input.description.trim(),
			prIds: Array.from(new Set(input.initialPrIds ?? [])),
			excludedPrIds: [],
			autoMatchRules: input.autoMatchRules,
			archived: false,
			createdAt: now,
			updatedAt: now,
		};
		this.data.bundles[id] = bundle;
		applyBundleAutoMatchRules(this.data.prs, this.data.bundles);
		await this.commit();
		return bundle;
	}

	public async updateBundle(
		bundleId: string,
		patch: {
			name: string;
			description: string;
			autoMatchRules: BundleAutoMatchRule[];
		},
	): Promise<void> {
		const bundle = this.data.bundles[bundleId];
		if (!bundle) {
			return;
		}
		bundle.name = patch.name.trim();
		bundle.description = patch.description.trim();
		bundle.autoMatchRules = patch.autoMatchRules;
		bundle.updatedAt = new Date().toISOString();
		applyBundleAutoMatchRules(this.data.prs, this.data.bundles);
		await this.commit();
	}

	public async deleteBundle(bundleId: string): Promise<void> {
		delete this.data.bundles[bundleId];
		this.data.ui.collapsedBundles = this.data.ui.collapsedBundles.filter(
			(id) => id !== bundleId,
		);
		await this.commit();
	}

	public async toggleArchiveBundle(bundleId: string): Promise<void> {
		const bundle = this.data.bundles[bundleId];
		if (!bundle) {
			return;
		}
		bundle.archived = !bundle.archived;
		bundle.updatedAt = new Date().toISOString();
		await this.commit();
	}

	public async assignPrToBundle(prId: string, bundleId: string): Promise<void> {
		const bundle = this.data.bundles[bundleId];
		if (!bundle) {
			return;
		}
		if (!bundle.prIds.includes(prId)) {
			bundle.prIds.push(prId);
		}
		bundle.excludedPrIds = bundle.excludedPrIds.filter((id) => id !== prId);
		bundle.updatedAt = new Date().toISOString();
		await this.commit();
	}

	public async removePrFromBundle(
		prId: string,
		bundleId: string,
	): Promise<void> {
		const bundle = this.data.bundles[bundleId];
		if (!bundle) {
			return;
		}
		bundle.prIds = bundle.prIds.filter((id) => id !== prId);
		if (
			bundle.autoMatchRules.length > 0 &&
			!bundle.excludedPrIds.includes(prId)
		) {
			bundle.excludedPrIds.push(prId);
		}
		bundle.updatedAt = new Date().toISOString();
		await this.commit();
	}

	public async setPrLinkedNote(
		prId: string,
		notePath: string | undefined,
	): Promise<void> {
		const pr = this.data.prs[prId];
		if (!pr) {
			return;
		}
		pr.linkedNotePath = notePath;
		await this.commit();
	}

	public async setBundleLinkedNote(
		bundleId: string,
		notePath: string | undefined,
	): Promise<void> {
		const bundle = this.data.bundles[bundleId];
		if (!bundle) {
			return;
		}
		bundle.linkedNotePath = notePath;
		bundle.updatedAt = new Date().toISOString();
		await this.commit();
	}

	public async handleVaultFileRename(
		oldPath: string,
		newPath: string,
	): Promise<void> {
		let changed = false;
		for (const pr of Object.values(this.data.prs)) {
			if (pr.linkedNotePath === oldPath) {
				pr.linkedNotePath = newPath;
				changed = true;
			}
		}
		for (const bundle of Object.values(this.data.bundles)) {
			if (bundle.linkedNotePath === oldPath) {
				bundle.linkedNotePath = newPath;
				changed = true;
			}
		}
		if (changed) {
			await this.commit();
		}
	}

	public async handleVaultFileDelete(deletedPath: string): Promise<void> {
		let changed = false;
		for (const pr of Object.values(this.data.prs)) {
			if (pr.linkedNotePath === deletedPath) {
				pr.linkedNotePath = undefined;
				changed = true;
			}
		}
		for (const bundle of Object.values(this.data.bundles)) {
			if (bundle.linkedNotePath === deletedPath) {
				bundle.linkedNotePath = undefined;
				changed = true;
			}
		}
		if (changed) {
			await this.commit();
		}
	}
}
