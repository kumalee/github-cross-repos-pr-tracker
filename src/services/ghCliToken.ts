import { Platform } from "obsidian";
import {
	buildGhAuthTokenArgs,
	getGhCandidatePaths,
} from "../domain/ghCliArgs";

export interface FetchGhCliTokenOptions {
	ghCliPath?: string;
	hostname?: string;
	user?: string;
}

interface ExecFileError extends Error {
	code?: string | number;
	stderr?: string;
}

interface ChildProcessModule {
	execFile(
		file: string,
		args: string[],
		options: {
			timeout: number;
			encoding: "utf8";
			env: NodeJS.ProcessEnv;
		},
		callback: (
			error: ExecFileError | null,
			stdout: string,
			stderr: string,
		) => void,
	): void;
}

function loadChildProcess(): ChildProcessModule {
	const win = window as unknown as {
		require?: (id: string) => unknown;
	};
	const loader = typeof win.require === "function" ? win.require : require;
	return loader("child_process") as ChildProcessModule;
}

function execFilePromise(
	cp: ChildProcessModule,
	file: string,
	args: string[],
): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		cp.execFile(
			file,
			args,
			{
				timeout: 10_000,
				encoding: "utf8",
				env: {
					...process.env,
					GH_PROMPT_DISABLED: "1",
				},
			},
			(error, stdout, stderr) => {
				if (error) {
					error.stderr = stderr;
					reject(error);
					return;
				}
				resolve({ stdout, stderr });
			},
		);
	});
}

export async function fetchGhCliToken(
	options: FetchGhCliTokenOptions,
): Promise<string> {
	if (!Platform.isDesktopApp) {
		throw new Error(
			"GitHub CLI (gh auth token) is only available on Obsidian Desktop. Switch to Obsidian Keychain on mobile.",
		);
	}

	const cp = loadChildProcess();
	const args = buildGhAuthTokenArgs({
		hostname: options.hostname,
		user: options.user,
	});
	const candidates = getGhCandidatePaths(options.ghCliPath, process.platform);

	for (const candidate of candidates) {
		try {
			const { stdout } = await execFilePromise(cp, candidate, args);
			const token = stdout.trim();
			if (!token) {
				throw new Error(
					"gh auth token returned an empty token. Run 'gh auth login' in your terminal.",
				);
			}
			return token;
		} catch (err) {
			const execErr = err as ExecFileError;
			if (execErr.code === "ENOENT") {
				continue;
			}
			const detail = execErr.stderr?.trim() || execErr.message;
			const hint = /not logged into|no oauth token/i.test(detail)
				? " Run 'gh auth login' in your terminal first."
				: "";
			throw new Error(`Failed to run '${candidate} auth token': ${detail}${hint}`);
		}
	}

	const customHint = options.ghCliPath?.trim()
		? `Configured path "${options.ghCliPath.trim()}" was not found.`
		: "Could not find the 'gh' binary in common locations.";
	throw new Error(
		`${customHint} Install GitHub CLI or set the 'gh' binary path in plugin settings.`,
	);
}
