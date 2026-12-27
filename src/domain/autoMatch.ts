import type { Bundle, BundleAutoMatchRule, TrackedPr } from "./types";

function compileRuleMatcher(
	rule: BundleAutoMatchRule,
): ((value: string) => boolean) | null {
	const pattern = rule.pattern.trim();
	if (!pattern) {
		return null;
	}
	if (rule.isRegex) {
		try {
			const re = new RegExp(pattern, "i");
			return (value: string) => re.test(value);
		} catch {
			return null;
		}
	}
	const needle = pattern.toLowerCase();
	return (value: string) => value.toLowerCase().includes(needle);
}

export function matchesRule(
	pr: TrackedPr,
	rule: BundleAutoMatchRule,
): boolean {
	if (!rule.matchTitle && !rule.matchBranch && !rule.matchLabels) {
		return false;
	}
	const matcher = compileRuleMatcher(rule);
	if (!matcher) {
		return false;
	}
	if (rule.matchTitle && matcher(pr.title)) {
		return true;
	}
	if (rule.matchBranch && matcher(pr.headRefName)) {
		return true;
	}
	if (rule.matchLabels && pr.labels.some((label) => matcher(label))) {
		return true;
	}
	return false;
}

export function matchesBundleRules(pr: TrackedPr, bundle: Bundle): boolean {
	if (bundle.autoMatchRules.length === 0) {
		return false;
	}
	return bundle.autoMatchRules.some((rule) => matchesRule(pr, rule));
}

export function applyBundleAutoMatchRules(
	prs: Record<string, TrackedPr>,
	bundles: Record<string, Bundle>,
): number {
	let addedCount = 0;
	const prList = Object.values(prs);

	for (const bundle of Object.values(bundles)) {
		if (bundle.archived || bundle.autoMatchRules.length === 0) {
			continue;
		}
		const memberSet = new Set(bundle.prIds);
		const excludedSet = new Set(bundle.excludedPrIds);

		for (const pr of prList) {
			if (memberSet.has(pr.id) || excludedSet.has(pr.id)) {
				continue;
			}
			if (matchesBundleRules(pr, bundle)) {
				bundle.prIds.push(pr.id);
				memberSet.add(pr.id);
				addedCount += 1;
			}
		}
	}

	return addedCount;
}
