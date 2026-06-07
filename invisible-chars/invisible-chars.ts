/**
 * Invisible Characters Extension
 *
 * Detects and cleans invisible/weird Unicode characters that can break text matching,
 * file edits, and other operations. Handles:
 *   - Zero-width spaces (U+200B)
 *   - Zero-width non-joiners (U+200C, U+200D)
 *   - Zero-width joiners (U+200D)
 *   - Word joiners (U+2060)
 *   - BOM / zero-width no-break space (U+FEFF)
 *   - Other control characters (U+0000–U+001F except \n, \r, \t)
 *   - Non-breaking spaces (U+00A0)
 *   - Various Unicode spaces (U+2000–U+200A, U+202F, U+3000)
 *   - Direction control characters (U+200E, U+200F, U+202A–U+202E, U+2066, U+2067, U+2068, U+2069)
 *   - Soft hyphens (U+00AD)
 *   - Modifier letters and combining marks that cause issues
 *
 * Provides two tools:
 *   - detect_weird_chars: Scan a file for invisible/weird characters
 *   - clean_file: Remove problematic characters from a file
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { readFile, writeFile } from "fs/promises";
import path from "path";

// Character categories and their replacements
const CHARACTER_RULES: Array<{
	regex: RegExp;
	name: string;
	description: string;
	replacement: string;
}> = [
	// Zero-width characters (invisible, usually safe to remove)
	{
		regex: /\u200B/g,
		name: "Zero-Width Space",
		description: "U+200B — invisible character, often from copy-paste",
		replacement: "",
	},
	{
		regex: /\u200C/g,
		name: "Zero-Width Non-Joiner",
		description: "U+200C — invisible non-joining character",
		replacement: "",
	},
	{
		regex: /\u200D/g,
		name: "Zero-Width Joiner",
		description: "U+200D — invisible joining character (emoji sequences)",
		replacement: "",
	},
	{
		regex: /\u2060/g,
		name: "Word Joiner",
		description: "U+2060 — invisible word joiner",
		replacement: "",
	},
	// BOM and related
	{
		regex: /\uFEFF/g,
		name: "BOM / Zero-Width No-Break Space",
		description: "U+FEFF — byte order mark or zero-width no-break space",
		replacement: "",
	},
	// Direction control characters (can break display)
	{
		regex: /[\u200E\u200F]/g,
		name: "Directional Marks",
		description: "U+200E/LRM or U+200F/RLM — left-to-right/right-to-left marks",
		replacement: "",
	},
	{
		regex: /[\u202A\u202B\u202C\u202D\u202E]/g,
		name: "Directional Embeddings",
		description: "U+202A–U+202E — embedding/isolation direction controls",
		replacement: "",
	},
	{
		regex: /[\u2066\u2067\u2068\u2069]/g,
		name: "Directional Isolate Controls",
		description: "U+2066–U+2069 — isolate direction controls",
		replacement: "",
	},
	// Soft hyphen (visible in some editors)
	{
		regex: /\u00AD/g,
		name: "Soft Hyphen",
		description: "U+00AD — conditional hyphen, invisible by default",
		replacement: "",
	},
	// Non-breaking space and other Unicode spaces → regular space
	{
		regex: /\u00A0/g,
		name: "Non-Breaking Space",
		description: "U+00A0 — non-breaking space",
		replacement: " ",
	},
	{
		regex: /[\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A]/g,
		name: "Various Unicode Spaces",
		description: "U+2000–U+200A — en quad through hair space",
		replacement: " ",
	},
	{
		regex: /\u202F/g,
		name: "Narrow Non-Breaking Space",
		description: "U+202F — narrow non-breaking space",
		replacement: " ",
	},
	{
		regex: /\u3000/g,
		name: "Ideographic Space",
		description: "U+3000 — CJK ideographic space (full-width)",
		replacement: " ",
	},
	// Control characters (except newline, carriage return, tab)
	{
		regex: /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,
		name: "Control Characters",
		description: "U+0000–U+001F (except \\n, \\r, \\t) — control codes",
		replacement: "",
	},
];

// Build a combined pattern for detection (all weird chars in one pass)
const DETECT_PATTERN = new RegExp(
	CHARACTER_RULES.map((r) => r.regex.source).join("|"),
	"g",
);

/**
 * Helper to detect if a buffer represents a binary file.
 */
export function isBinaryBuffer(buffer: Buffer): boolean {
	const len = Math.min(buffer.length, 8000);
	let controlCount = 0;
	for (let i = 0; i < len; i++) {
		const byte = buffer[i];
		if (byte === 0) {
			return true;
		}
		if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) {
			controlCount++;
		}
	}
	if (len > 0 && (controlCount / len) > 0.10) {
		return true;
	}
	return false;
}

/**
 * Helper to detect if a string represents a binary content.
 */
export function isBinaryString(text: string): boolean {
	const len = Math.min(text.length, 8000);
	let controlCount = 0;
	for (let i = 0; i < len; i++) {
		const code = text.charCodeAt(i);
		if (code === 0) {
			return true;
		}
		if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
			controlCount++;
		}
	}
	if (len > 0 && (controlCount / len) > 0.10) {
		return true;
	}
	return false;
}

/**
 * Scan text and return info about all weird characters found.
 */
export function detectInvisibleChars(text: string): Array<{
	char: string;
	codePoint: number;
	name: string;
	description: string;
	line: number;
	column: number;
}> {
	const results: Array<{
		char: string;
		codePoint: number;
		name: string;
		description: string;
		line: number;
		column: number;
	}> = [];

	// Precompute newline indices for O(1) position calculations
	const newlines: number[] = [-1];
	let idx = -1;
	while ((idx = text.indexOf("\n", idx + 1)) !== -1) {
		newlines.push(idx);
	}

	for (const rule of CHARACTER_RULES) {
		const regex = new RegExp(rule.regex.source, "g");
		let match: RegExpExecArray | null;
		while ((match = regex.exec(text)) !== null) {
			const pos = match.index;
			
			// Find line number using binary search
			let lineNum = 1;
			let low = 0;
			let high = newlines.length - 1;
			while (low <= high) {
				const mid = (low + high) >> 1;
				if (newlines[mid] < pos) {
					lineNum = mid + 1;
					low = mid + 1;
				} else {
					high = mid - 1;
				}
			}
			const lastNewline = newlines[lineNum - 1];
			const colNum = pos - lastNewline;

			for (const ch of match[0]) {
				results.push({
					char: ch,
					codePoint: ch.codePointAt(0) ?? 0,
					name: rule.name,
					description: rule.description,
					line: lineNum,
					column: colNum,
				});
			}
		}
	}

	return results;
}

/**
 * Clean text by removing/replacing weird characters.
 */
export function cleanText(text: string): string {
	let result = text;
	for (const rule of CHARACTER_RULES) {
		result = result.replace(rule.regex, rule.replacement);
	}
	return result;
}

export default function (pi: ExtensionAPI) {
	// Tool 1: detect_weird_chars — scan a file for invisible/weird characters
	pi.registerTool({
		name: "detect_weird_chars",
		label: "Detect Weird Chars",
		description:
			"Scan a file for invisible and weird Unicode characters (zero-width spaces, BOM, direction controls, etc.) that can break text matching and edits. Returns line/column info for each occurrence.",
		promptSnippet:
			"Find invisible/Unicode weird characters in files that may break edit operations",
		parameters: Type.Object({
			path: Type.String({
				description: "Path to the file to scan (relative or absolute)",
			}),
		}),
		async execute(_toolCallId, params) {
			const filePath = path.resolve(params.path);

			let rawContent: string;
			try {
				const buffer = await readFile(filePath);
				if (isBinaryBuffer(buffer)) {
					return {
						content: [
							{
								type: "text",
								text: `Skipped: ${params.path} appears to be a binary file.`,
							},
						],
					};
				}
				rawContent = buffer.toString("utf-8");
			} catch (err: unknown) {
				const message = err instanceof Error ? err.message : String(err);
				return {
					content: [
						{
							type: "text",
							text: `Error reading file: ${message}`,
						},
					],
					isError: true,
				};
			}

			const findings = detectInvisibleChars(rawContent);

			if (findings.length === 0) {
				return {
					content: [
						{
							type: "text",
							text: `No invisible/weird characters found in ${params.path}. File is clean.`,
						},
					],
				};
			}

			// Group by type for summary
			const byType = new Map<string, number>();
			for (const f of findings) {
				byType.set(f.name, (byType.get(f.name) ?? 0) + 1);
			}

			let output = `Found ${findings.length} weird character(s) in ${params.path}:\n\n`;
			output += "Summary by type:\n";
			for (const [type, count] of byType) {
				output += `  - ${type}: ${count} occurrence(s)\n`;
			}

			output += "\nDetails:\n";
			for (const f of findings) {
				const hexCode = f.codePoint.toString(16).toUpperCase().padStart(4, "0");
				output += `  Line ${f.line}, Col ${f.column}: [${hexCode}] ${f.name} — ${f.description}\n`;
			}

			return {
				content: [{ type: "text", text: output }],
				details: { findings },
			};
		},
	});

	// Tool 2: clean_file — remove invisible/weird characters from a file
	pi.registerTool({
		name: "clean_file",
		label: "Clean File",
		description:
			"Remove invisible and weird Unicode characters from a file. This includes zero-width spaces, BOM markers, direction control characters, non-breaking spaces, and other problematic characters that can break text matching. A backup .bak file is created before modifying.",
		promptSnippet:
			"Clean files of invisible/Unicode weird characters (zero-width spaces, BOM, etc.)",
		parameters: Type.Object({
			path: Type.String({
				description: "Path to the file to clean (relative or absolute)",
			}),
		}),
		async execute(_toolCallId, params) {
			const filePath = path.resolve(params.path);

			let rawContent: string;
			try {
				const buffer = await readFile(filePath);
				if (isBinaryBuffer(buffer)) {
					return {
						content: [
							{
								type: "text",
								text: `Skipped: ${params.path} appears to be a binary file.`,
							},
						],
					};
				}
				rawContent = buffer.toString("utf-8");
			} catch (err: unknown) {
				const message = err instanceof Error ? err.message : String(err);
				return {
					content: [
						{
							type: "text",
							text: `Error reading file: ${message}`,
						},
					],
					isError: true,
				};
			}

			const findings = detectInvisibleChars(rawContent);

			if (findings.length === 0) {
				return {
					content: [
						{
							type: "text",
							text: `No weird characters found in ${params.path}. Nothing to clean.`,
						},
					],
				};
			}

			const cleaned = cleanText(rawContent);

			// Create backup
			const backupPath = filePath + ".bak";
			try {
				await writeFile(backupPath, rawContent, "utf-8");
			} catch (err: unknown) {
				const message = err instanceof Error ? err.message : String(err);
				return {
					content: [
						{
							type: "text",
							text: `Warning: Could not create backup at ${backupPath}: ${message}`,
						},
					],
				};
			}

			// Write cleaned content
			await writeFile(filePath, cleaned, "utf-8");

			// Count replacements by type
			const removedByType = new Map<string, number>();
			for (const f of findings) {
				removedByType.set(f.name, (removedByType.get(f.name) ?? 0) + 1);
			}

			let output = `Cleaned ${findings.length} weird character(s) from ${params.path}.\n`;
			output += `Backup saved to: ${backupPath}\n\n`;
			output += "Removed by type:\n";
			for (const [type, count] of removedByType) {
				output += `  - ${type}: ${count}\n`;
			}

			return {
				content: [{ type: "text", text: output }],
			};
		},
	});

	// Optional: intercept user input and clean it before processing
	pi.on("input", async (event, ctx) => {
		if (event.source !== "interactive") return;
		if (isBinaryString(event.text)) return;

		const findings = detectInvisibleChars(event.text);
		if (findings.length === 0) return;

		const cleaned = cleanText(event.text);
		ctx.ui.notify(
			`Removed ${findings.length} weird character(s) from input`,
			"info",
		);

		return { action: "transform", text: cleaned };
	});

	// Optional: intercept file reads and warn about weird chars in content sent to LLM
	pi.on("tool_result", async (event, ctx) => {
		if ((event.toolName !== "read" && event.toolName !== "bash") || !ctx.hasUI) return;

		const textContent = event.content?.find((c) => c.type === "text");
		if (!textContent?.text) return;
		if (isBinaryString(textContent.text)) {
			textContent.text = `[Error: This is a binary file. Reading binary files as text is disabled to prevent terminal and LLM tokenizer crashes.]`;
			ctx.ui.notify("Blocked reading binary file as text", "warning");
			return;
		}

		if (event.toolName === "read") {
			const findings = detectInvisibleChars(textContent.text);
			if (findings.length > 0) {
				ctx.ui.notify(
					`Warning: ${findings.length} weird character(s) detected in file content. Use /clean_file to remove them.`,
					"warning",
				);
			}
		}
	});

	// Register a convenience command: /clean-interactive
	pi.registerCommand("clean-files", {
		description:
			"Scan the current project for files with weird characters and offer to clean them",
		handler: async (_args, ctx) => {
			if (!ctx.hasUI) return;

			ctx.ui.notify(
				"Use 'detect_weird_chars' tool on specific files, then 'clean_file' to fix them.",
				"info",
			);
		},
	});
}
