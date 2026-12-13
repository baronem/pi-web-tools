import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { Redacted, type Redacted as RedactedValue } from "./redacted.ts";
import {
	SEARCH_DEPTHS,
	SEARCH_MAX_RESULTS,
	SEARCH_TIMEOUT_SECONDS,
	getWebToolsSettings,
} from "./settings.ts";
import { parsePublicHttpUrl, type SearchDepth, type WebToolsSettings } from "./types.ts";

export interface ResolvedWebToolsConfiguration {
	readonly settings: WebToolsSettings;
	readonly searchApiKey?: RedactedValue<string>;
	readonly searchConfigurationError?: string;
	readonly issues: readonly string[];
}

export interface LoadWebToolsConfigurationOptions {
	readonly agentDir?: string;
	readonly env?: NodeJS.ProcessEnv;
}

/** Load the extension's user settings, creating a default file if absent. */
export function loadWebToolsConfiguration(options: LoadWebToolsConfigurationOptions = {}): ResolvedWebToolsConfiguration {
	const directory = join(options.agentDir ?? getAgentDir(), "pi-web-tools");
	const path = join(directory, "settings.json");
	const issues: string[] = [];
	const raw = readOrCreateSettings(directory, path, issues);
	const resolved = resolveWebToolsConfiguration(raw, options.env ?? process.env);
	return { ...resolved, issues: [...issues, ...resolved.issues] };
}

function readOrCreateSettings(directory: string, path: string, issues: string[]): unknown {
	const read = () => JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, "")) as unknown;
	try {
		return read();
	} catch (error: unknown) {
		if (!hasErrorCode(error, "ENOENT")) {
			issues.push(`Could not read or parse ${path}; using defaults`);
			return undefined;
		}
	}

	const { endpoint, timeoutSeconds, defaultMaxResults, defaultDepth } = getWebToolsSettings().search;
	const defaults = { search: { endpoint, apiKey: null, timeoutSeconds, defaultMaxResults, defaultDepth } };
	try {
		mkdirSync(directory, { recursive: true, mode: 0o700 });
		writeFileSync(path, `${JSON.stringify(defaults, null, 2)}\n`, { flag: "wx", mode: 0o600 });
		return defaults;
	} catch (error: unknown) {
		// Another Pi process may have created the file after our initial read.
		if (hasErrorCode(error, "EEXIST")) {
			try {
				return read();
			} catch {
				issues.push(`Could not read or parse ${path}; using defaults`);
				return undefined;
			}
		}
		issues.push(`Could not create ${path}; using defaults`);
		return undefined;
	}
}

/** Resolve and validate an already-parsed extension settings file. */
export function resolveWebToolsConfiguration(
	raw: unknown,
	env: NodeJS.ProcessEnv = process.env,
): ResolvedWebToolsConfiguration {
	const issues: string[] = [];
	const base = getWebToolsSettings();
	const search = { ...base.search };
	const overrides = getSearchSection(raw, issues);
	let apiKeySpec: string | null | undefined;

	if (overrides) {
		const endpoint = overrides["endpoint"];
		if (endpoint !== undefined) {
			const parsed = typeof endpoint === "string" ? parsePublicHttpUrl(endpoint.trim()) : undefined;
			if (parsed?._tag === "ok") search.endpoint = parsed.value;
			else issues.push("search.endpoint must be a public HTTP(S) URL without credentials");
		}

		const apiKey = overrides["apiKey"];
		if (apiKey === null || typeof apiKey === "string") apiKeySpec = apiKey;
		else if (apiKey !== undefined) issues.push("search.apiKey must be a string or null");

		search.timeoutSeconds = readBoundedInteger(overrides, "timeoutSeconds", SEARCH_TIMEOUT_SECONDS, search.timeoutSeconds, issues);
		search.defaultMaxResults = readBoundedInteger(overrides, "defaultMaxResults", SEARCH_MAX_RESULTS, search.defaultMaxResults, issues);

		const depth = overrides["defaultDepth"];
		if (depth !== undefined) {
			if (typeof depth === "string" && SEARCH_DEPTHS.includes(depth as SearchDepth)) {
				search.defaultDepth = depth as SearchDepth;
			} else {
				issues.push(`search.defaultDepth must be one of: ${SEARCH_DEPTHS.join(", ")}`);
			}
		}
	}

	const credential = resolveApiKey(apiKeySpec, env);
	if (credential.error) issues.push(credential.error);

	return {
		settings: { fetch: base.fetch, search },
		...(credential.apiKey ? { searchApiKey: credential.apiKey } : {}),
		...(credential.error ? { searchConfigurationError: credential.error } : {}),
		issues,
	};
}

function getSearchSection(raw: unknown, issues: string[]): Record<string, unknown> | undefined {
	if (raw === undefined) return undefined;
	if (!isRecord(raw)) {
		issues.push("Settings must contain a JSON object");
		return undefined;
	}
	const search = raw["search"];
	if (search === undefined) return undefined;
	if (!isRecord(search)) {
		issues.push("search settings must be an object");
		return undefined;
	}
	return search;
}

function resolveApiKey(
	spec: string | null | undefined,
	env: NodeJS.ProcessEnv,
): { readonly apiKey?: RedactedValue<string>; readonly error?: string } {
	if (spec === undefined || spec === null || spec.trim() === "") return {};
	const trimmed = spec.trim();
	const environmentReference = /^\$([A-Za-z_][A-Za-z0-9_]*)$/.exec(trimmed) ?? /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(trimmed);
	if (!environmentReference) return { apiKey: Redacted.make(trimmed) };

	const name = environmentReference[1] as string;
	const value = env[name];
	if (!value) return { error: `Exa API key environment variable ${name} is not set` };
	return { apiKey: Redacted.make(value) };
}

function readBoundedInteger(
	input: Record<string, unknown>,
	key: string,
	{ min, max }: { readonly min: number; readonly max: number },
	fallback: number,
	issues: string[],
): number {
	const value = input[key];
	if (value === undefined) return fallback;
	if (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max) return value;
	issues.push(`search.${key} must be an integer from ${min} to ${max}`);
	return fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasErrorCode(error: unknown, code: string): boolean {
	return error instanceof Error && "code" in error && error.code === code;
}
