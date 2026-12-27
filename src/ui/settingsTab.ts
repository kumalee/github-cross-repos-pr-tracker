import {
	Notice,
	Platform,
	PluginSettingTab,
	SecretComponent,
	Setting,
	type App,
} from "obsidian";
import type GitHubCrossRepoPrTrackerPlugin from "../main";
import type { AuthMethod, CustomSearchQuery } from "../domain/types";

function parseLines(raw: string): string[] {
	return raw
		.split(/[\n,]/)
		.map((s) => s.trim())
		.filter((s) => s.length > 0);
}

export class SettingsTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: GitHubCrossRepoPrTrackerPlugin,
		private readonly onPollingConfigChanged: () => void,
	) {
		super(app, plugin);
	}

	override display(): void {
		const { containerEl } = this;
		containerEl.empty();

		const settings = this.plugin.store.getSettings();

		// 1. GitHub Authentication
		new Setting(containerEl).setName("GitHub authentication").setHeading();

		new Setting(containerEl)
			.setName("Authentication method")
			.setDesc(
				"Choose Obsidian Keychain (works on desktop and mobile) or GitHub CLI (`gh auth token`) for orgs that disable PATs (desktop only, token kept in memory).",
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption("secret_storage", "Obsidian Keychain (SecretStorage)")
					.addOption(
						"gh_cli",
						"GitHub CLI (gh auth token) — Desktop only",
					)
					.setValue(settings.authMethod)
					.onChange(async (value) => {
						await this.plugin.store.updateSettings((s) => {
							s.authMethod = value as AuthMethod;
						});
						this.plugin.syncService.clearCachedToken();
						this.display();
					}),
			);

		if (settings.authMethod === "secret_storage") {
			new Setting(containerEl)
				.setName("Personal Access Token secret")
				.setDesc(
					"Stored securely in Obsidian's Keychain (SecretStorage). Only the secret name is saved in data.json. Read-only scopes for pull requests, checks, and commit statuses are sufficient.",
				)
				.addComponent((el) =>
					new SecretComponent(this.app, el)
						.setValue(settings.tokenSecretName)
						.onChange(async (value) => {
							await this.plugin.store.updateSettings((s) => {
								s.tokenSecretName = value ?? "";
							});
						}),
				);
		} else {
			if (!Platform.isDesktopApp) {
				containerEl.createDiv({
					cls: "gpr-error-banner",
					text: "GitHub CLI (gh auth token) is only available on Obsidian Desktop. Switch to Obsidian Keychain on mobile.",
				});
			}

			new Setting(containerEl)
				.setName("GitHub CLI (gh) binary path")
				.setDesc(
					"Optional full path to the gh binary. Leave blank to auto-detect (/opt/homebrew/bin/gh, /usr/local/bin/gh, gh).",
				)
				.addText((text) =>
					text
						.setPlaceholder("Auto-detect (/opt/homebrew/bin/gh, /usr/local/bin/gh, gh)")
						.setValue(settings.ghCliPath)
						.onChange(async (value) => {
							await this.plugin.store.updateSettings((s) => {
								s.ghCliPath = value.trim();
							});
							this.plugin.syncService.clearCachedToken();
						}),
				);

			new Setting(containerEl)
				.setName("GitHub CLI hostname")
				.setDesc(
					"Optional --hostname flag passed to gh auth token. Leave blank for github.com.",
				)
				.addText((text) =>
					text
						.setPlaceholder("github.com (default)")
						.setValue(settings.ghHostname)
						.onChange(async (value) => {
							await this.plugin.store.updateSettings((s) => {
								s.ghHostname = value.trim();
							});
							this.plugin.syncService.clearCachedToken();
						}),
				);

			new Setting(containerEl)
				.setName("GitHub CLI user")
				.setDesc(
					"Optional --user flag if multiple GitHub accounts are logged into gh. Leave blank for the active account.",
				)
				.addText((text) =>
					text
						.setPlaceholder("Active gh account (default)")
						.setValue(settings.ghUser)
						.onChange(async (value) => {
							await this.plugin.store.updateSettings((s) => {
								s.ghUser = value.trim();
							});
							this.plugin.syncService.clearCachedToken();
						}),
				);
		}

		new Setting(containerEl)
			.setName("Test connection")
			.setDesc(
				"Verify the active authentication method against GitHub GraphQL API v4 and detect your login.",
			)
			.addButton((btn) =>
				btn.setButtonText("Test").onClick(async () => {
					btn.setDisabled(true);
					btn.setButtonText("Testing...");
					try {
						const login = await this.plugin.syncService.testConnection();
						new Notice(`Connected to GitHub as @${login}`);
					} catch (err) {
						new Notice(
							err instanceof Error
								? err.message
								: "GitHub connection test failed.",
						);
					} finally {
						btn.setDisabled(false);
						btn.setButtonText("Test");
					}
				}),
			);

		// 2. Watched Reviewers
		new Setting(containerEl).setName("Watched reviewers").setHeading();

		new Setting(containerEl)
			.setName("Additional watched GitHub usernames")
			.setDesc(
				"Comma or newline separated logins (e.g., alice, bob). Your own login (@me) is always automatically included. Approvals and stale re-review requests for these users are highlighted and synced.",
			)
			.addTextArea((area) => {
				area.inputEl.addClass("gpr-settings-textarea");
				area
					.setPlaceholder("alice\nbob")
					.setValue(settings.watchedReviewers.join("\n"))
					.onChange(async (value) => {
						await this.plugin.store.updateSettings((s) => {
							s.watchedReviewers = parseLines(value).map((login) =>
								login.replace(/^@/, ""),
							);
						});
					});
			});

		// 3. Guided Discovery Watchlist
		new Setting(containerEl)
			.setName("Guided discovery watchlist")
			.setHeading();

		const guided = settings.discovery.guided;

		new Setting(containerEl)
			.setName("Enable guided watchlist")
			.setDesc(
				"Automatically discover open PRs matching the toggles and scopes below.",
			)
			.addToggle((toggle) =>
				toggle.setValue(guided.enabled).onChange(async (value) => {
					await this.plugin.store.updateSettings((s) => {
						s.discovery.guided.enabled = value;
					});
				}),
			);

		new Setting(containerEl)
			.setName("Repositories")
			.setDesc(
				"Optional owner/repo list (one per line). Leave both Repositories and Organizations empty to search across all accessible repos.",
			)
			.addTextArea((area) => {
				area.inputEl.addClass("gpr-settings-textarea");
				area
					.setPlaceholder("acme/api\nacme/web")
					.setValue(guided.repos.join("\n"))
					.onChange(async (value) => {
						await this.plugin.store.updateSettings((s) => {
							s.discovery.guided.repos = parseLines(value);
						});
					});
			});

		new Setting(containerEl)
			.setName("Organizations")
			.setDesc("Optional GitHub org names (one per line).")
			.addTextArea((area) => {
				area.inputEl.addClass("gpr-settings-textarea");
				area
					.setPlaceholder("acme")
					.setValue(guided.orgs.join("\n"))
					.onChange(async (value) => {
						await this.plugin.store.updateSettings((s) => {
							s.discovery.guided.orgs = parseLines(value);
						});
					});
			});

		new Setting(containerEl)
			.setName("All open PRs in listed repos/orgs")
			.setDesc(
				"Include every open PR in the Repositories / Organizations listed above (ignored if both lists are empty).",
			)
			.addToggle((toggle) =>
				toggle
					.setValue(guided.includeAllOpenInScope)
					.onChange(async (value) => {
						await this.plugin.store.updateSettings((s) => {
							s.discovery.guided.includeAllOpenInScope = value;
						});
					}),
			);

		new Setting(containerEl)
			.setName("Authored by me")
			.setDesc("Include open PRs authored by @me.")
			.addToggle((toggle) =>
				toggle.setValue(guided.includeAuthored).onChange(async (value) => {
					await this.plugin.store.updateSettings((s) => {
						s.discovery.guided.includeAuthored = value;
					});
				}),
			);

		new Setting(containerEl)
			.setName("Review requested from me")
			.setDesc("Include open PRs where your review is currently requested.")
			.addToggle((toggle) =>
				toggle
					.setValue(guided.includeReviewRequested)
					.onChange(async (value) => {
						await this.plugin.store.updateSettings((s) => {
							s.discovery.guided.includeReviewRequested = value;
						});
					}),
			);

		new Setting(containerEl)
			.setName("Reviewed/approved by me & watched reviewers")
			.setDesc(
				"Queries reviewed-by:<login> so PRs stay synced even after GitHub removes them from review-requested.",
			)
			.addToggle((toggle) =>
				toggle
					.setValue(guided.includeReviewedByWatched)
					.onChange(async (value) => {
						await this.plugin.store.updateSettings((s) => {
							s.discovery.guided.includeReviewedByWatched = value;
						});
					}),
			);

		new Setting(containerEl)
			.setName("Assigned to me")
			.setDesc("Include open PRs assigned to @me.")
			.addToggle((toggle) =>
				toggle.setValue(guided.includeAssigned).onChange(async (value) => {
					await this.plugin.store.updateSettings((s) => {
						s.discovery.guided.includeAssigned = value;
					});
				}),
			);

		new Setting(containerEl)
			.setName("Max results per query")
			.setDesc("Upper limit (1–200) for each guided discovery search query.")
			.addText((text) =>
				text.setValue(String(guided.maxPerQuery)).onChange(async (value) => {
					const num = Number.parseInt(value, 10);
					if (Number.isFinite(num) && num >= 1 && num <= 200) {
						await this.plugin.store.updateSettings((s) => {
							s.discovery.guided.maxPerQuery = num;
						});
					}
				}),
			);

		// 4. Custom Search Queries
		new Setting(containerEl)
			.setName("Custom search queries")
			.setHeading()
			.addButton((btn) =>
				btn.setButtonText("+ Add query").onClick(async () => {
					const next: CustomSearchQuery = {
						id: `q_${Date.now().toString(36)}`,
						name: "New query",
						query: "is:pr is:open ",
						enabled: true,
						maxResults: 50,
					};
					await this.plugin.store.updateSettings((s) => {
						s.discovery.customQueries.push(next);
					});
					this.display();
				}),
			);

		settings.discovery.customQueries.forEach((cq, index) => {
			const card = containerEl.createDiv({ cls: "gpr-settings-query-card" });

			new Setting(card)
				.setName(`Query #${index + 1}`)
				.addToggle((toggle) =>
					toggle
						.setTooltip("Enabled")
						.setValue(cq.enabled)
						.onChange(async (val) => {
							await this.plugin.store.updateSettings((s) => {
								const target = s.discovery.customQueries[index];
								if (target) {
									target.enabled = val;
								}
							});
						}),
				)
				.addButton((btn) =>
					btn
						.setWarning()
						.setButtonText("Delete")
						.onClick(async () => {
							await this.plugin.store.updateSettings((s) => {
								s.discovery.customQueries.splice(index, 1);
							});
							this.display();
						}),
				);

			new Setting(card).setName("Name").addText((text) =>
				text.setValue(cq.name).onChange(async (val) => {
					await this.plugin.store.updateSettings((s) => {
						const target = s.discovery.customQueries[index];
						if (target) {
							target.name = val;
						}
					});
				}),
			);

			new Setting(card)
				.setName("GitHub search query")
				.addText((text) => {
					text.inputEl.addClass("gpr-full-width-input");
					text
						.setPlaceholder("is:pr is:open org:acme label:needs-triage")
						.setValue(cq.query)
						.onChange(async (val) => {
							await this.plugin.store.updateSettings((s) => {
								const target = s.discovery.customQueries[index];
								if (target) {
									target.query = val;
								}
							});
						});
				});

			new Setting(card).setName("Max results").addText((text) =>
				text.setValue(String(cq.maxResults)).onChange(async (val) => {
					const num = Number.parseInt(val, 10);
					if (Number.isFinite(num) && num >= 1 && num <= 200) {
						await this.plugin.store.updateSettings((s) => {
							const target = s.discovery.customQueries[index];
							if (target) {
								target.maxResults = num;
							}
						});
					}
				}),
			);
		});

		// 5. Sync & Lifecycle
		new Setting(containerEl).setName("Sync and lifecycle").setHeading();

		new Setting(containerEl)
			.setName("Auto-poll interval (minutes)")
			.setDesc(
				"Refresh automatically while the sidebar view is visible. Set to 0 for manual refresh only.",
			)
			.addText((text) =>
				text
					.setValue(String(settings.pollingIntervalMinutes))
					.onChange(async (value) => {
						const num = Number.parseInt(value, 10);
						if (Number.isFinite(num) && num >= 0 && num <= 240) {
							await this.plugin.store.updateSettings((s) => {
								s.pollingIntervalMinutes = num;
							});
							this.onPollingConfigChanged();
						}
					}),
			);

		new Setting(containerEl)
			.setName("Closed/merged grace period (hours)")
			.setDesc(
				"How long unpinned standalone auto-discovered PRs stay visible after closing/merging. Bundled, manual, and pinned PRs are always retained.",
			)
			.addText((text) =>
				text
					.setValue(String(settings.closedGracePeriodHours))
					.onChange(async (value) => {
						const num = Number.parseInt(value, 10);
						if (Number.isFinite(num) && num >= 0 && num <= 720) {
							await this.plugin.store.updateSettings((s) => {
								s.closedGracePeriodHours = num;
							});
						}
					}),
			);

		new Setting(containerEl)
			.setName("Stale PR age threshold (days)")
			.setDesc(
				"Threshold for the 'Over N days' group-by option and age warning badge (default: 30).",
			)
			.addText((text) =>
				text
					.setValue(String(settings.staleAgeDays))
					.onChange(async (value) => {
						const num = Number.parseInt(value, 10);
						if (Number.isFinite(num) && num >= 1 && num <= 365) {
							await this.plugin.store.updateSettings((s) => {
								s.staleAgeDays = num;
							});
						}
					}),
			);

		// 6. Notes & Display
		new Setting(containerEl).setName("Notes and display").setHeading();

		new Setting(containerEl)
			.setName("Default linked notes folder")
			.setDesc(
				"Vault folder where 'Create linked note' saves static snapshots. Leave blank for the vault root.",
			)
			.addText((text) =>
				text
					.setPlaceholder("PR Notes")
					.setValue(settings.defaultNotesFolder)
					.onChange(async (value) => {
						await this.plugin.store.updateSettings((s) => {
							s.defaultNotesFolder = value.trim();
						});
					}),
			);

		new Setting(containerEl)
			.setName("Extract title tag badges")
			.setDesc(
				"Extract leading [FIX]/[IMP] or conventional prefixes (feat:, fix:) into styled badges.",
			)
			.addToggle((toggle) =>
				toggle
					.setValue(settings.extractTitleTags)
					.onChange(async (value) => {
						await this.plugin.store.updateSettings((s) => {
							s.extractTitleTags = value;
						});
					}),
			);
	}
}
