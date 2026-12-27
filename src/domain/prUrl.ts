export interface ParsedPrUrl {
	owner: string;
	repo: string;
	number: number;
	id: string;
	url: string;
}

const PR_URL_REGEX =
	/https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)(?:[/?#][^\s)]*)?/i;

const PR_URL_GLOBAL_REGEX =
	/https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+(?:[/?#][^\s)]*)?/gi;

export function makePrId(owner: string, repo: string, number: number): string {
	return `${owner.toLowerCase()}/${repo.toLowerCase()}#${number}`;
}

export function parsePrUrl(input: string): ParsedPrUrl | null {
	const trimmed = input.trim();
	const match = PR_URL_REGEX.exec(trimmed);
	if (!match) {
		return null;
	}
	const owner = match[1];
	const repo = match[2];
	const numStr = match[3];
	if (!owner || !repo || !numStr) {
		return null;
	}
	const number = Number.parseInt(numStr, 10);
	if (!Number.isFinite(number) || number <= 0) {
		return null;
	}
	return {
		owner,
		repo,
		number,
		id: makePrId(owner, repo, number),
		url: `https://github.com/${owner}/${repo}/pull/${number}`,
	};
}

export function extractPrUrls(text: string): string[] {
	const matches = text.match(PR_URL_GLOBAL_REGEX);
	if (!matches) {
		return [];
	}
	const seen = new Set<string>();
	const result: string[] = [];
	for (const raw of matches) {
		const parsed = parsePrUrl(raw);
		if (parsed && !seen.has(parsed.id)) {
			seen.add(parsed.id);
			result.push(parsed.url);
		}
	}
	return result;
}
