import type { Bundle, PrOrigin, TrackedPr } from "./types";

export interface MergeSyncedPrsParams {
	existing: Record<string, TrackedPr>;
	discovered: TrackedPr[];
	refreshedManual: TrackedPr[];
	bundles: Record<string, Bundle>;
	closedGracePeriodHours: number;
	nowIso: string;
}

function collectBundledPrIds(bundles: Record<string, Bundle>): Set<string> {
	const bundled = new Set<string>();
	for (const bundle of Object.values(bundles)) {
		for (const prId of bundle.prIds) {
			bundled.add(prId);
		}
	}
	return bundled;
}

function combineOrigins(a: PrOrigin, b: PrOrigin): PrOrigin {
	if (a === b) {
		return a;
	}
	return "both";
}

function mergeLocalMetadata(
	prev: TrackedPr | undefined,
	incoming: TrackedPr,
	nextOrigin: PrOrigin,
	nowIso: string,
): TrackedPr {
	const mergedSourceIds = Array.from(
		new Set([...(prev?.discoverySourceIds ?? []), ...incoming.discoverySourceIds]),
	);

	let firstClosedSeenAt = prev?.firstClosedSeenAt;
	if (incoming.state === "open") {
		firstClosedSeenAt = undefined;
	} else if (!firstClosedSeenAt) {
		firstClosedSeenAt = incoming.mergedAt ?? incoming.closedAt ?? nowIso;
	}

	return {
		...incoming,
		origin: prev ? combineOrigins(prev.origin, nextOrigin) : nextOrigin,
		pinned: prev?.pinned ?? incoming.pinned,
		linkedNotePath: prev?.linkedNotePath ?? incoming.linkedNotePath,
		firstClosedSeenAt,
		discoverySourceIds: mergedSourceIds,
	};
}

export function getPrIdsNeedingRefresh(
	prs: Record<string, TrackedPr>,
	bundles: Record<string, Bundle>,
): string[] {
	const bundledIds = collectBundledPrIds(bundles);
	const result: string[] = [];
	for (const pr of Object.values(prs)) {
		// Closed and merged PRs stop auto-refreshing.
		if (pr.state !== "open") {
			continue;
		}
		if (
			pr.origin === "manual" ||
			pr.origin === "both" ||
			pr.pinned ||
			bundledIds.has(pr.id)
		) {
			result.push(pr.id);
		}
	}
	return result;
}

export function mergeSyncedPrs(
	params: MergeSyncedPrsParams,
): Record<string, TrackedPr> {
	const {
		existing,
		discovered,
		refreshedManual,
		bundles,
		closedGracePeriodHours,
		nowIso,
	} = params;

	const bundledIds = collectBundledPrIds(bundles);
	const nowMs = Date.parse(nowIso);
	const graceMs = Math.max(0, closedGracePeriodHours) * 3_600_000;

	const next: Record<string, TrackedPr> = {};
	const discoveredIds = new Set<string>();

	// Carry forward existing PRs first; handle discovery updates below.
	for (const [id, pr] of Object.entries(existing)) {
		next[id] = { ...pr };
	}

	// Merge freshly discovered PRs (deduplicating source IDs across queries).
	const discoveredMap = new Map<string, TrackedPr>();
	for (const incoming of discovered) {
		discoveredIds.add(incoming.id);
		const alreadyInRun = discoveredMap.get(incoming.id);
		if (alreadyInRun) {
			discoveredMap.set(incoming.id, {
				...incoming,
				discoverySourceIds: Array.from(
					new Set([
						...alreadyInRun.discoverySourceIds,
						...incoming.discoverySourceIds,
					]),
				),
			});
		} else {
			discoveredMap.set(incoming.id, incoming);
		}
	}

	for (const [id, incoming] of discoveredMap.entries()) {
		const prev = existing[id];
		next[id] = mergeLocalMetadata(prev, incoming, "discovered", nowIso);
	}

	// Merge refreshed manual / pinned / bundled PRs.
	for (const incoming of refreshedManual) {
		const prev = next[incoming.id] ?? existing[incoming.id];
		const incomingOrigin: PrOrigin = prev?.origin ?? "manual";
		next[incoming.id] = mergeLocalMetadata(prev, incoming, incomingOrigin, nowIso);
	}

	// Apply 3-tier lifecycle retention rules.
	const finalMap: Record<string, TrackedPr> = {};
	for (const [id, pr] of Object.entries(next)) {
		const isBundled = bundledIds.has(id);
		const isManual = pr.origin === "manual" || pr.origin === "both";
		const isPinned = pr.pinned;

		// Tier 1: PR in any Bundle always stays until bundle is archived/deleted or PR removed.
		if (isBundled) {
			finalMap[id] = pr;
			continue;
		}

		// Tier 2: Manually added or pinned standalone PR stays until dismissed.
		if (isManual || isPinned) {
			finalMap[id] = pr;
			continue;
		}

		// Tier 3: Unpinned standalone discovered PR.
		if (pr.state === "open") {
			// If it was still returned by discovery, keep it.
			// If it dropped out of discovery while still marked open, prune it.
			if (discoveredIds.has(id)) {
				finalMap[id] = pr;
			}
			continue;
		}

		// Closed or merged unpinned standalone discovered PR: expire after grace period.
		const closedRef = pr.firstClosedSeenAt ?? pr.mergedAt ?? pr.closedAt ?? nowIso;
		const closedMs = Date.parse(closedRef);
		if (!Number.isFinite(closedMs) || nowMs - closedMs < graceMs) {
			finalMap[id] = {
				...pr,
				firstClosedSeenAt: pr.firstClosedSeenAt ?? closedRef,
			};
		}
	}

	return finalMap;
}
