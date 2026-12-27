import type { App } from "obsidian";
import type { PluginSettings } from "../domain/types";
import { fetchGhCliToken } from "./ghCliToken";

export async function getGitHubToken(
	app: App,
	secretName: string,
): Promise<string | null> {
	const id = secretName.trim();
	if (!id) {
		return null;
	}
	const raw = await Promise.resolve(app.secretStorage.getSecret(id));
	return raw && raw.trim().length > 0 ? raw.trim() : null;
}

export async function resolveGitHubToken(
	app: App,
	settings: PluginSettings,
): Promise<string> {
	if (settings.authMethod === "gh_cli") {
		return fetchGhCliToken({
			ghCliPath: settings.ghCliPath,
			hostname: settings.ghHostname,
			user: settings.ghUser,
		});
	}

	const secretName = settings.tokenSecretName;
	if (!secretName?.trim()) {
		throw new Error(
			"No GitHub token secret selected. Open plugin settings to configure Keychain (SecretStorage).",
		);
	}
	const token = await getGitHubToken(app, secretName.trim());
	if (!token) {
		throw new Error(
			`Secret "${secretName}" is empty or not found in Obsidian Keychain (SecretStorage).`,
		);
	}
	return token;
}
