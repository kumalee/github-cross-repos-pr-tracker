import { describe, expect, it } from "vitest";
import { extractTitleTags } from "../src/domain/titleTags";

describe("extractTitleTags", () => {
	it("extracts leading bracket tags including chained prefixes", () => {
		expect(extractTitleTags("[FIX][API] Handle null token")).toEqual({
			tags: [
				{ label: "FIX", tone: "fix" },
				{ label: "API", tone: "default" },
			],
			cleanTitle: "Handle null token",
		});
	});

	it("extracts conventional commit prefixes with scopes and breaking bangs", () => {
		expect(extractTitleTags("feat(auth): support SSO login")).toEqual({
			tags: [{ label: "FEAT(AUTH)", tone: "feat" }],
			cleanTitle: "support SSO login",
		});
		expect(extractTitleTags("fix!: avoid crash on empty payload")).toEqual({
			tags: [{ label: "FIX!", tone: "fix" }],
			cleanTitle: "avoid crash on empty payload",
		});
	});

	it("classifies common tag tones", () => {
		expect(extractTitleTags("[IMP] Faster sync").tags[0]?.tone).toBe("imp");
		expect(extractTitleTags("[ADD] Bundle export").tags[0]?.tone).toBe("add");
		expect(extractTitleTags("[WIP] Draft refactor").tags[0]?.tone).toBe("chore");
	});

	it("returns plain title untouched when no prefix matches", () => {
		expect(extractTitleTags("Update cross-repo guide")).toEqual({
			tags: [],
			cleanTitle: "Update cross-repo guide",
		});
	});
});
