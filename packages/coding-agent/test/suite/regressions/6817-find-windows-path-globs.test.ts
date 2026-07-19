import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFindToolDefinition } from "../../../src/core/tools/find.ts";

/**
 * Regression test for https://github.com/earendil-works/pi/issues/6817
 *
 * find returned no results for path-containing glob patterns on Windows.
 *
 * fd compiles --glob patterns with forward-slash separators but matches them
 * against OS-native absolute paths in --full-path mode, so patterns like
 * 'src/**' + '/*.spec.ts' never match backslash-separated candidates on
 * Windows (https://github.com/sharkdp/fd/issues/1227). The fix enumerates
 * with fd and matches path-containing patterns locally on win32.
 *
 * The scenarios mirror 3302-find-path-glob.test.ts and add Windows-specific
 * cases; on non-Windows platforms they exercise the unchanged fd path, so the
 * suite guards behavior parity across platforms.
 */
describe("find handles path-containing glob patterns on Windows", () => {
	let tempRoot: string;

	beforeEach(() => {
		tempRoot = mkdtempSync(join(tmpdir(), "pi-find-win-"));
		mkdirSync(join(tempRoot, "src", "foo", "bar"), { recursive: true });
		mkdirSync(join(tempRoot, "lib"), { recursive: true });
		writeFileSync(join(tempRoot, "src", "foo", "bar", "example.spec.ts"), "");
		writeFileSync(join(tempRoot, "src", "foo", "plain.ts"), "");
		writeFileSync(join(tempRoot, "src", "top.spec.ts"), "");
		writeFileSync(join(tempRoot, "lib", "other.spec.ts"), "");
	});

	afterEach(() => {
		rmSync(tempRoot, { recursive: true, force: true });
	});

	async function runFind(pattern: string, limit?: number): Promise<string[]> {
		const def = createFindToolDefinition(tempRoot);
		const ctx = {} as Parameters<typeof def.execute>[4];
		const result = (await def.execute("call-1", { pattern, limit }, undefined, undefined, ctx)) as {
			content: Array<{ type: string; text?: string }>;
		};
		const text = result.content[0]?.text ?? "";
		if (text === "No files found matching pattern") return [];
		return text
			.split("\n")
			.map((l) => l.trim())
			.filter((l) => l.length > 0 && !l.startsWith("["));
	}

	it("matches a directory-prefixed pattern with a ** segment", async () => {
		const files = await runFind("src/**/*.spec.ts");
		expect(files.sort()).toEqual(["src/foo/bar/example.spec.ts", "src/top.spec.ts"]);
	});

	it("matches a single-level directory pattern", async () => {
		const files = await runFind("lib/*.spec.ts");
		expect(files).toEqual(["lib/other.spec.ts"]);
	});

	it("matches directories with a trailing-separator-free pattern", async () => {
		const files = await runFind("src/foo/*");
		expect(files.sort()).toEqual(["src/foo/bar/", "src/foo/plain.ts"]);
	});

	it("enforces the result limit for path patterns", async () => {
		const files = await runFind("src/**", 2);
		expect(files).toHaveLength(2);
	});

	it.runIf(process.platform === "win32")("treats backslash separators as path separators", async () => {
		const files = await runFind("src\\**\\*.spec.ts");
		expect(files.sort()).toEqual(["src/foo/bar/example.spec.ts", "src/top.spec.ts"]);
	});
});
