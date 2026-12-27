export type TitleTagTone = "fix" | "feat" | "imp" | "add" | "chore" | "default";

export interface TitleTag {
	label: string;
	tone: TitleTagTone;
}

export interface ParsedTitle {
	tags: TitleTag[];
	cleanTitle: string;
}

function classifyTone(rawLabel: string): TitleTagTone {
	const normalized = rawLabel.toLowerCase().replace(/!$/, "");
	const base = normalized.split("(")[0]?.trim() ?? normalized;

	if (base === "fix" || base === "bug" || base === "bugfix" || base === "hotfix" || base === "revert") {
		return "fix";
	}
	if (base === "feat" || base === "feature") {
		return "feat";
	}
	if (base === "imp" || base === "perf" || base === "refactor" || base === "improve" || base === "improvement") {
		return "imp";
	}
	if (base === "add") {
		return "add";
	}
	if (base === "chore" || base === "docs" || base === "doc" || base === "test" || base === "ci" || base === "build" || base === "style" || base === "wip" || base === "draft" || base === "rem") {
		return "chore";
	}
	return "default";
}

const BRACKET_PREFIX_RE = /^\s*\[([^\]]{1,24})\]\s*/;
const CONVENTIONAL_PREFIX_RE =
	/^\s*([a-zA-Z]{2,12}(?:\([^)]{1,24}\))?!?)(\s*:\s+)/;

export function extractTitleTags(title: string): ParsedTitle {
	const tags: TitleTag[] = [];
	let rest = title;

	// Extract one or more chained leading [TAG] prefixes.
	while (true) {
		const bracketMatch = BRACKET_PREFIX_RE.exec(rest);
		if (!bracketMatch?.[1]) {
			break;
		}
		const label = bracketMatch[1].trim();
		if (label.length > 0) {
			tags.push({
				label: label.toUpperCase(),
				tone: classifyTone(label),
			});
		}
		rest = rest.slice(bracketMatch[0].length);
	}

	// If no bracket prefixes matched, try conventional commit prefix (e.g. feat(ui):).
	if (tags.length === 0) {
		const convMatch = CONVENTIONAL_PREFIX_RE.exec(rest);
		if (convMatch?.[1]) {
			const rawPrefix = convMatch[1];
			tags.push({
				label: rawPrefix.toUpperCase(),
				tone: classifyTone(rawPrefix),
			});
			rest = rest.slice(convMatch[0].length);
		}
	}

	const cleanTitle = rest.trim() || title.trim();
	return { tags, cleanTitle };
}
