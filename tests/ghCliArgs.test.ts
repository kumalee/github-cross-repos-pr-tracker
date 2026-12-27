import { describe, expect, it } from "vitest";
import {
	buildGhAuthTokenArgs,
	getGhCandidatePaths,
} from "../src/domain/ghCliArgs";

describe("ghCliArgs", () => {
	it("builds default auth token args", () => {
		expect(buildGhAuthTokenArgs({})).toEqual(["auth", "token"]);
		expect(buildGhAuthTokenArgs({ hostname: "  ", user: "" })).toEqual([
			"auth",
			"token",
		]);
	});

	it("appends trimmed hostname and user flags when provided", () => {
		expect(
			buildGhAuthTokenArgs({
				hostname: " github.example.com ",
				user: " kumali ",
			}),
		).toEqual([
			"auth",
			"token",
			"--hostname",
			"github.example.com",
			"--user",
			"kumali",
		]);
	});

	it("prefers custom path when set", () => {
		expect(getGhCandidatePaths(" /custom/bin/gh ", "darwin")).toEqual([
			"/custom/bin/gh",
		]);
	});

	it("returns platform-appropriate fallback paths", () => {
		expect(getGhCandidatePaths("", "darwin")).toEqual([
			"/opt/homebrew/bin/gh",
			"/usr/local/bin/gh",
			"/usr/bin/gh",
			"gh",
		]);
		expect(getGhCandidatePaths(undefined, "linux")).toEqual([
			"/usr/bin/gh",
			"/usr/local/bin/gh",
			"gh",
		]);
		expect(getGhCandidatePaths(undefined, "win32")).toEqual(["gh.exe", "gh"]);
	});
});
