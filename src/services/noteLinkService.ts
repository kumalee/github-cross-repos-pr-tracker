import { normalizePath, Notice, TFile, type App } from "obsidian";
import {
	formatBundleClipboardSummary,
	formatBundleNoteMarkdown,
	formatPrClipboardSummary,
	formatPrNoteMarkdown,
} from "../domain/markdownSummary";
import type { Bundle, TrackedPr } from "../domain/types";
import type { PluginStore } from "./store";

function sanitizeFileName(raw: string): string {
	return raw
		.replace(/[\\/:*?"<>|#^[\]]/g, "-")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 80);
}

async function ensureUniqueFilePath(
	app: App,
	folder: string,
	baseName: string,
): Promise<string> {
	const cleanFolder = folder.trim().replace(/^\/+|\/+$/g, "");
	if (cleanFolder) {
		const exists = app.vault.getAbstractFileByPath(cleanFolder);
		if (!exists) {
			await app.vault.createFolder(cleanFolder);
		}
	}

	const prefix = cleanFolder ? `${cleanFolder}/` : "";
	let candidate = normalizePath(`${prefix}${baseName}.md`);
	let counter = 2;
	while (app.vault.getAbstractFileByPath(candidate)) {
		candidate = normalizePath(`${prefix}${baseName} (${counter}).md`);
		counter += 1;
	}
	return candidate;
}

export class NoteLinkService {
	constructor(
		private readonly app: App,
		private readonly store: PluginStore,
	) {}

	public async openNote(path: string): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) {
			new Notice(`Linked note not found: ${path}`);
			return;
		}
		const leaf = this.app.workspace.getLeaf(false);
		await leaf.openFile(file);
	}

	public async createLinkedNoteForPr(pr: TrackedPr): Promise<TFile> {
		const folder = this.store.getSettings().defaultNotesFolder;
		const baseName = sanitizeFileName(
			`PR ${pr.repo}-${pr.number} ${pr.title}`,
		);
		const filePath = await ensureUniqueFilePath(this.app, folder, baseName);
		const content = formatPrNoteMarkdown(
			pr,
			this.store.getSyncMeta().selfLogin,
		);
		const file = await this.app.vault.create(filePath, content);
		await this.store.setPrLinkedNote(pr.id, file.path);
		await this.openNote(file.path);
		new Notice(`Created linked note: ${file.basename}`);
		return file;
	}

	public async createLinkedNoteForBundle(bundle: Bundle): Promise<TFile> {
		const folder = this.store.getSettings().defaultNotesFolder;
		const baseName = sanitizeFileName(`Bundle ${bundle.name}`);
		const filePath = await ensureUniqueFilePath(this.app, folder, baseName);
		const content = formatBundleNoteMarkdown(
			bundle,
			this.store.getData().prs,
			this.store.getSyncMeta().selfLogin,
		);
		const file = await this.app.vault.create(filePath, content);
		await this.store.setBundleLinkedNote(bundle.id, file.path);
		await this.openNote(file.path);
		new Notice(`Created linked note: ${file.basename}`);
		return file;
	}

	public async copyPrSummary(pr: TrackedPr): Promise<void> {
		const text = formatPrClipboardSummary(pr);
		await navigator.clipboard.writeText(text);
		new Notice("Copied PR summary to clipboard.");
	}

	public async copyBundleSummary(bundle: Bundle): Promise<void> {
		const text = formatBundleClipboardSummary(
			bundle,
			this.store.getData().prs,
			this.store.getSyncMeta().selfLogin,
		);
		await navigator.clipboard.writeText(text);
		new Notice("Copied bundle summary to clipboard.");
	}
}
