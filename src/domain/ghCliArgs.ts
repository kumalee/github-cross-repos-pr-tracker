export interface GhAuthTokenOptions {
	hostname?: string;
	user?: string;
}

export function buildGhAuthTokenArgs(options: GhAuthTokenOptions): string[] {
	const args = ["auth", "token"];
	const hostname = options.hostname?.trim();
	if (hostname) {
		args.push("--hostname", hostname);
	}
	const user = options.user?.trim();
	if (user) {
		args.push("--user", user);
	}
	return args;
}

export function getGhCandidatePaths(
	customPath?: string,
	platform = "darwin",
): string[] {
	const trimmed = customPath?.trim();
	if (trimmed) {
		return [trimmed];
	}
	if (platform === "darwin") {
		return ["/opt/homebrew/bin/gh", "/usr/local/bin/gh", "/usr/bin/gh", "gh"];
	}
	if (platform === "win32") {
		return ["gh.exe", "gh"];
	}
	return ["/usr/bin/gh", "/usr/local/bin/gh", "gh"];
}
