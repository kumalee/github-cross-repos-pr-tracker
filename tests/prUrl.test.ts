import { describe, expect, it } from "vitest";
import { extractPrUrls, makePrId, parsePrUrl } from "../src/domain/prUrl";

describe("prUrl", () => {
	it("parses standard GitHub PR URLs", () => {
		const parsed = parsePrUrl("https://github.com/Acme/Api-Server/pull/42");
		expect(parsed).toEqual({
			owner: "Acme",
			repo: "Api-Server",
			number: 42,
			id: "acme/api-server#42",
			url: "https://github.com/Acme/Api-Server/pull/42",
		});
	});

	it("strips trailing PR subpaths, query params, and hashes", () => {
		expect(
			parsePrUrl("https://github.com/org/repo/pull/123/files?diff=split#diff-1"),
		)?.toMatchObject({
			owner: "org",
			repo: "repo",
			number: 123,
			id: "org/repo#123",
			url: "https://github.com/org/repo/pull/123",
		});
	});

	it("rejects non-PR URLs and invalid input", () => {
		expect(parsePrUrl("https://github.com/org/repo/issues/12")).toBeNull();
		expect(parsePrUrl("https://gitlab.com/org/repo/pull/12")).toBeNull();
		expect(parsePrUrl("not a url")).toBeNull();
		expect(parsePrUrl("https://github.com/org/repo/pull/0")).toBeNull();
	});

	it("builds canonical lowercase PR IDs", () => {
		expect(makePrId("MyOrg", "MyRepo", 7)).toBe("myorg/myrepo#7");
	});

	it("extracts and deduplicates multiple PR URLs from pasted text", () => {
		const text = `
      Check https://github.com/org/a/pull/1 and
      https://github.com/org/a/pull/1/commits
      plus (https://github.com/org/b/pull/22)
    `;
		expect(extractPrUrls(text)).toEqual([
			"https://github.com/org/a/pull/1",
			"https://github.com/org/b/pull/22",
		]);
	});
});
