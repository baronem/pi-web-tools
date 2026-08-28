import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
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
	readonly searchActiveByDefault: boolean;
	readonly searchApiKey?: RedactedValue<string>;
	readonly searchConfigurationError?: string;
	readonly issues: readonly string[];
}

export interface LoadWebToolsConfigurationOptions {
	readonly cwd: string;
	readonly projectTrusted: boolean;
	readonly agentDir?: string;
	readonly env?: NodeJS.ProcessEnv;
}

interface SearchOverrides {
	activeByDefault?: boolean;
	endpoint?: string;
	apiKey?: string | null;
	timeoutSeconds?: number;
	defaultMaxResults?: number;
	defaultDepth?: SearchDepth;
}

/** Load web-tools configuration from global and trusted project Pi settings. */
export function loadWebToolsConfiguration(options: LoadWebToolsConfigurationOptions): ResolvedWebToolsConfiguration {
	const issues: string[] = [];
	const globalSettings = readJsonFile(join(options.agentDir ?? getAgentDir(), "settings.json"), "Global", issues);
	const projectSettings = options.projectTrusted
		? readJsonFile(join(options.cwd, CONFIG_DIR_NAME, "settings.json"), "Project", issues)
		: undefined;
	const resolved = resolveWebToolsConfiguration(globalSettings, projectSettings, options.env ?? process.env);
	return { ...resolved, issues: [...issues, ...resolved.issues] };
}

/** Resolve and validate web-tools settings from already-parsed Pi settings objects. */
export function resolveWebToolsConfiguration(
	globalSettings: unknown,
	projectSettings: unknown,
	env: NodeJS.ProcessEnv = process.env,
): ResolvedWebToolsConfiguration {
	const issues: string[] = [];
	const base = getWebToolsSettings();
	let search = { ...base.search };
	let activeByDefault = false;
	let apiKeySpec: string | null | undefined;

	for (const [scope, raw] of [
		["global", globalSettings],
		["project", projectSettings],
	] as const) {
		const overrides = parseSearchOverrides(raw, scope, issues);
		if (!overrides) continue;
		if (overrides.activeByDefault !== undefined) activeByDefault = overrides.activeByDefault;
		if (overrides.endpoint !== undefined) {
			const endpoint = parsePublicHttpUrl(overrides.endpoint);
			if (endpoint._tag === "ok") {
				search = { ...search, endpoint: endpoint.value };
			} else {
				issues.push(`${scope} webTools.search.endpoint must be a public HTTP(S) URL without credentials`);
			}
		}
		if (overrides.apiKey !== undefined) apiKeySpec = overrides.apiKey;
		if (overrides.timeoutSeconds !== undefined) search = { ...search, timeoutSeconds: overrides.timeoutSeconds };
		if (overrides.defaultMaxResults !== undefined) search = { ...search, defaultMaxResults: overrides.defaultMaxResults };
		if (overrides.defaultDepth !== undefined) search = { ...search, defaultDepth: overrides.defaultDepth };
	}

	const credential = resolveApiKey(apiKeySpec, env);
	if (credential.error) issues.push(credential.error);

	return {
		settings: { fetch: base.fetch, search },
		searchActiveByDefault: activeByDefault,
		...(credential.apiKey ? { searchApiKey: credential.apiKey } : {}),
		...(credential.error ? { searchConfigurationError: credential.error } : {}),
		issues,
	};
}

function parseSearchOverrides(raw: unknown, scope: string, issues: string[]): SearchOverrides | undefined {
	if (raw === undefined) return undefined;
	if (!isRecord(raw)) {
		issues.push(`${scope} Pi settings must contain a JSON object`);
		return undefined;
	}
	const webTools = raw["webTools"];
	if (webTools === undefined) return undefined;
	if (!isRecord(webTools)) {
		issues.push(`${scope} webTools setting must be an object`);
		return undefined;
	}
	const search = webTools["search"];
	if (search === undefined) return undefined;
	if (!isRecord(search)) {
		issues.push(`${scope} webTools.search setting must be an object`);
		return undefined;
	}

	const result: SearchOverrides = {};
	readBoolean(search, "activeByDefault", scope, issues, (value) => (result.activeByDefault = value));
	readString(search, "endpoint", scope, issues, (value) => (result.endpoint = value));
	readNullableString(search, "apiKey", scope, issues, (value) => (result.apiKey = value));
	readBoundedInteger(
		search,
		"timeoutSeconds",
		SEARCH_TIMEOUT_SECONDS.min,
		SEARCH_TIMEOUT_SECONDS.max,
		scope,
		issues,
		(value) => (result.timeoutSeconds = value),
	);
	readBoundedInteger(
		search,
		"defaultMaxResults",
		SEARCH_MAX_RESULTS.min,
		SEARCH_MAX_RESULTS.max,
		scope,
		issues,
		(value) => (result.defaultMaxResults = value),
	);
	const depth = search["defaultDepth"];
	if (depth !== undefined) {
		if (typeof depth === "string" && SEARCH_DEPTHS.includes(depth as SearchDepth)) {
			result.defaultDepth = depth as SearchDepth;
		} else {
			issues.push(`${scope} webTools.search.defaultDepth must be one of: ${SEARCH_DEPTHS.join(", ")}`);
		}
	}
	return result;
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

function readJsonFile(path: string, label: string, issues: string[]): unknown {
	try {
		return JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
	} catch (error: unknown) {
		if (isNodeError(error) && error.code === "ENOENT") return undefined;
		issues.push(`${label} Pi settings could not be read or parsed`);
		return undefined;
	}
}

function readBoolean(
	input: Record<string, unknown>,
	key: string,
	scope: string,
	issues: string[],
	accept: (value: boolean) => void,
): void {
	const value = input[key];
	if (value === undefined) return;
	if (typeof value === "boolean") accept(value);
	else issues.push(`${scope} webTools.search.${key} must be a boolean`);
}

function readString(
	input: Record<string, unknown>,
	key: string,
	scope: string,
	issues: string[],
	accept: (value: string) => void,
): void {
	const value = input[key];
	if (value === undefined) return;
	if (typeof value === "string" && value.trim()) accept(value.trim());
	else issues.push(`${scope} webTools.search.${key} must be a non-empty string`);
}

function readNullableString(
	input: Record<string, unknown>,
	key: string,
	scope: string,
	issues: string[],
	accept: (value: string | null) => void,
): void {
	const value = input[key];
	if (value === undefined) return;
	if (value === null || typeof value === "string") accept(value);
	else issues.push(`${scope} webTools.search.${key} must be a string or null`);
}

function readBoundedInteger(
	input: Record<string, unknown>,
	key: string,
	min: number,
	max: number,
	scope: string,
	issues: string[],
	accept: (value: number) => void,
): void {
	const value = input[key];
	if (value === undefined) return;
	if (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max) accept(value);
	else issues.push(`${scope} webTools.search.${key} must be an integer from ${min} to ${max}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
	return error instanceof Error && "code" in error;
}
