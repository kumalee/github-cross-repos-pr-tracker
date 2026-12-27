import {
	FuzzySuggestModal,
	Modal,
	Notice,
	Setting,
	type App,
	type TFile,
} from "obsidian";
import { matchesRule } from "../domain/autoMatch";
import { extractPrUrls } from "../domain/prUrl";
import type { Bundle, BundleAutoMatchRule, TrackedPr } from "../domain/types";

export class AddPrModal extends Modal {
	private rawInput = "";
	private selectedBundleId = "";

	constructor(
		app: App,
		private readonly bundles: Bundle[],
		private readonly onSubmit: (
			urls: string[],
			targetBundleId?: string,
		) => Promise<void>,
	) {
		super(app);
	}

	override onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("h2", { text: "Track GitHub Pull Request(s)" });
		contentEl.createEl("p", {
			cls: "setting-item-description",
			text: "Paste one or more GitHub PR URLs (e.g., https://github.com/owner/repo/pull/123).",
		});

		const textarea = contentEl.createEl("textarea", {
			cls: "gpr-modal-textarea",
			attr: { placeholder: "https://github.com/owner/repo/pull/123" },
		});
		textarea.addEventListener("input", () => {
			this.rawInput = textarea.value;
		});
		textarea.focus();

		const activeBundles = this.bundles.filter((b) => !b.archived);
		if (activeBundles.length > 0) {
			new Setting(contentEl)
				.setName("Add to bundle (optional)")
				.addDropdown((dropdown) => {
					dropdown.addOption("", "None");
					for (const bundle of activeBundles) {
						dropdown.addOption(bundle.id, bundle.name);
					}
					dropdown.onChange((val) => {
						this.selectedBundleId = val;
					});
				});
		}

		const footer = contentEl.createDiv({ cls: "gpr-modal-footer" });
		const cancelBtn = footer.createEl("button", { text: "Cancel" });
		cancelBtn.addEventListener("click", () => this.close());

		const submitBtn = footer.createEl("button", {
			cls: "mod-cta",
			text: "Add PR(s)",
		});
		submitBtn.addEventListener("click", () => {
			void (async () => {
				const urls = extractPrUrls(this.rawInput);
				if (urls.length === 0) {
					new Notice("Please paste at least one valid GitHub PR URL.");
					return;
				}
				submitBtn.disabled = true;
				submitBtn.setText("Adding...");
				try {
					await this.onSubmit(urls, this.selectedBundleId || undefined);
					this.close();
				} catch (err) {
					const msg = err instanceof Error ? err.message : "Failed to add PR.";
					new Notice(msg);
					submitBtn.disabled = false;
					submitBtn.setText("Add PR(s)");
				}
			})();
		});
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

export class BundleEditorModal extends Modal {
	private name: string;
	private description: string;
	private rules: BundleAutoMatchRule[];
	private previewEl?: HTMLElement;
	private rulesContainerEl?: HTMLElement;

	constructor(
		app: App,
		private readonly allPrs: TrackedPr[],
		private readonly existing: Bundle | undefined,
		private readonly onSubmit: (result: {
			name: string;
			description: string;
			autoMatchRules: BundleAutoMatchRule[];
		}) => Promise<void>,
	) {
		super(app);
		this.name = existing?.name ?? "";
		this.description = existing?.description ?? "";
		this.rules = existing
			? existing.autoMatchRules.map((r) => ({ ...r }))
			: [];
	}

	override onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("h2", {
			text: this.existing ? "Edit Bundle" : "Create Bundle",
		});

		new Setting(contentEl).setName("Name").addText((text) =>
			text
				.setPlaceholder("e.g., Auth v2, Release 2.4")
				.setValue(this.name)
				.onChange((val) => {
					this.name = val;
				}),
		);

		new Setting(contentEl).setName("Description").addText((text) =>
			text
				.setPlaceholder("Optional notes or ticket link")
				.setValue(this.description)
				.onChange((val) => {
					this.description = val;
				}),
		);

		const rulesHeader = new Setting(contentEl)
			.setName("Auto-match rules")
			.setDesc(
				"Automatically assign tracked PRs matching these patterns during sync. Manually removed PRs stay excluded.",
			)
			.addButton((btn) =>
				btn.setButtonText("+ Add rule").onClick(() => {
					this.rules.push({
						id: `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
						pattern: "",
						isRegex: false,
						matchTitle: true,
						matchBranch: true,
						matchLabels: false,
					});
					this.renderRules();
				}),
			);
		rulesHeader.settingEl.addClass("gpr-rules-heading");

		this.rulesContainerEl = contentEl.createDiv();
		this.previewEl = contentEl.createDiv({
			cls: "setting-item-description",
		});
		this.renderRules();

		const footer = contentEl.createDiv({ cls: "gpr-modal-footer" });
		const cancelBtn = footer.createEl("button", { text: "Cancel" });
		cancelBtn.addEventListener("click", () => this.close());

		const saveBtn = footer.createEl("button", {
			cls: "mod-cta",
			text: this.existing ? "Save Bundle" : "Create Bundle",
		});
		saveBtn.addEventListener("click", () => {
			void (async () => {
				if (!this.name.trim()) {
					new Notice("Bundle name is required.");
					return;
				}
				const cleanRules = this.rules.filter((r) => r.pattern.trim().length > 0);
				saveBtn.disabled = true;
				try {
					await this.onSubmit({
						name: this.name.trim(),
						description: this.description.trim(),
						autoMatchRules: cleanRules,
					});
					this.close();
				} finally {
					saveBtn.disabled = false;
				}
			})();
		});
	}

	private renderRules(): void {
		if (!this.rulesContainerEl) {
			return;
		}
		this.rulesContainerEl.empty();

		this.rules.forEach((rule, idx) => {
			const box = this.rulesContainerEl!.createDiv({ cls: "gpr-modal-rule" });
			const top = box.createDiv({ cls: "gpr-modal-rule-row" });

			const input = top.createEl("input", {
				type: "text",
				value: rule.pattern,
				attr: { placeholder: rule.isRegex ? "e.g., ^feat/proj-\\d+" : "e.g., PROJ-123" },
			});
			input.addEventListener("input", () => {
				rule.pattern = input.value;
				this.updatePreview();
			});

			const delBtn = top.createEl("button", { text: "Remove" });
			delBtn.addEventListener("click", () => {
				this.rules.splice(idx, 1);
				this.renderRules();
			});

			const flags = box.createDiv({ cls: "gpr-modal-rule-row" });
			const addCheck = (
				label: string,
				checked: boolean,
				onToggle: (v: boolean) => void,
			) => {
				const lbl = flags.createEl("label");
				const cb = lbl.createEl("input", { type: "checkbox" });
				cb.checked = checked;
				cb.addEventListener("change", () => {
					onToggle(cb.checked);
					this.updatePreview();
				});
				lbl.appendText(` ${label}`);
			};

			addCheck("Title", rule.matchTitle, (v) => {
				rule.matchTitle = v;
			});
			addCheck("Branch", rule.matchBranch, (v) => {
				rule.matchBranch = v;
			});
			addCheck("Labels", rule.matchLabels, (v) => {
				rule.matchLabels = v;
			});
			addCheck("Regex", rule.isRegex, (v) => {
				rule.isRegex = v;
				input.placeholder = v ? "e.g., ^feat/proj-\\d+" : "e.g., PROJ-123";
			});
		});

		this.updatePreview();
	}

	private updatePreview(): void {
		if (!this.previewEl) {
			return;
		}
		const activeRules = this.rules.filter((r) => r.pattern.trim().length > 0);
		if (activeRules.length === 0) {
			this.previewEl.setText("");
			return;
		}
		const matchCount = this.allPrs.filter((pr) =>
			activeRules.some((rule) => matchesRule(pr, rule)),
		).length;
		this.previewEl.setText(
			`Currently matches ${matchCount} tracked PR${matchCount === 1 ? "" : "s"}.`,
		);
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

export class AssignBundleModal extends Modal {
	constructor(
		app: App,
		private readonly pr: TrackedPr,
		private readonly bundles: Bundle[],
		private readonly onToggle: (
			bundleId: string,
			assigned: boolean,
		) => Promise<void>,
		private readonly onCreateBundle: () => void,
	) {
		super(app);
	}

	override onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("h2", { text: "Assign to Bundles" });
		contentEl.createEl("p", {
			cls: "setting-item-description",
			text: `${this.pr.nameWithOwner}#${this.pr.number} — ${this.pr.title}`,
		});

		const activeBundles = this.bundles
			.filter((b) => !b.archived)
			.sort((a, b) => a.name.localeCompare(b.name));

		if (activeBundles.length === 0) {
			contentEl.createDiv({
				cls: "gpr-empty",
				text: "No active bundles yet. Create one to group PRs across repos.",
			});
		} else {
			for (const bundle of activeBundles) {
				const row = contentEl.createDiv({ cls: "gpr-assign-row" });
				const cb = row.createEl("input", { type: "checkbox" });
				cb.checked = bundle.prIds.includes(this.pr.id);
				cb.addEventListener("change", () => {
					void this.onToggle(bundle.id, cb.checked);
				});
				const info = row.createDiv();
				info.createEl("strong", { text: bundle.name });
				if (bundle.description) {
					info.createDiv({
						cls: "setting-item-description",
						text: bundle.description,
					});
				}
			}
		}

		const footer = contentEl.createDiv({ cls: "gpr-modal-footer" });
		const createBtn = footer.createEl("button", {
			text: "+ Create new bundle",
		});
		createBtn.addEventListener("click", () => {
			this.close();
			this.onCreateBundle();
		});
		const doneBtn = footer.createEl("button", {
			cls: "mod-cta",
			text: "Done",
		});
		doneBtn.addEventListener("click", () => this.close());
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

export class NotePickerModal extends FuzzySuggestModal<TFile> {
	constructor(
		app: App,
		private readonly onSelect: (file: TFile) => void,
	) {
		super(app);
		this.setPlaceholder("Select a Markdown note to link...");
	}

	override getItems(): TFile[] {
		return this.app.vault.getMarkdownFiles();
	}

	override getItemText(item: TFile): string {
		return item.path;
	}

	override onChooseItem(item: TFile): void {
		this.onSelect(item);
	}
}
