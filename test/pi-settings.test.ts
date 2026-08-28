import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { loadWebToolsConfiguration, resolveWebToolsConfiguration } from "../pi-settings.ts";
import { Redacted } from "../redacted.ts";

test("web-tools uses official Exa defaults with search inactive", () => {
	const configuration = resolveWebToolsConfiguration(undefined, undefined, {});

	assert.equal(configuration.settings.search.endpoint, "https://mcp.exa.ai/mcp");
	assert.equal(configuration.searchActiveByDefault, false);
	assert.equal(configuration.searchApiKey, undefined);
	assert.deepEqual(configuration.issues, []);
});

test("project search settings override global settings", () => {
	const configuration = resolveWebToolsConfiguration(
		{
			webTools: {
				search: {
					activeByDefault: true,
					timeoutSeconds: 40,
					defaultMaxResults: 5,
					defaultDepth: "fast",
					apiKey: "global-secret",
				},
			},
		},
		{ webTools: { search: { timeoutSeconds: 10, apiKey: "$EXA_API_KEY" } } },
		{ EXA_API_KEY: "environment-secret" },
	);

	assert.equal(configuration.searchActiveByDefault, true);
	assert.equal(configuration.settings.search.timeoutSeconds, 10);
	assert.equal(configuration.settings.search.defaultMaxResults, 5);
	assert.equal(configuration.settings.search.defaultDepth, "fast");
	assert.ok(configuration.searchApiKey);
	assert.equal(Redacted.value(configuration.searchApiKey), "environment-secret");
	assert.equal(String(configuration.searchApiKey), "<redacted>");
});

test("invalid project values preserve valid global values", () => {
	const configuration = resolveWebToolsConfiguration(
		{ webTools: { search: { timeoutSeconds: 40, defaultDepth: "fast" } } },
		{ webTools: { search: { timeoutSeconds: 0, defaultDepth: "unsupported" } } },
		{},
	);

	assert.equal(configuration.settings.search.timeoutSeconds, 40);
	assert.equal(configuration.settings.search.defaultDepth, "fast");
	assert.equal(configuration.issues.length, 2);
});

test("missing API key environment variable is reported without a secret", () => {
	const configuration = resolveWebToolsConfiguration(
		{ webTools: { search: { apiKey: "$EXA_API_KEY" } } },
		undefined,
		{},
	);

	assert.equal(configuration.searchApiKey, undefined);
	assert.equal(configuration.searchConfigurationError, "Exa API key environment variable EXA_API_KEY is not set");
	assert.equal(JSON.stringify(configuration).includes("$EXA_API_KEY"), false);
});

test("untrusted project settings are not read", () => {
	const root = mkdtempSync(join(tmpdir(), "web-tools-settings-"));
	const agentDir = join(root, "agent");
	const cwd = join(root, "project");
	mkdirSync(agentDir, { recursive: true });
	mkdirSync(join(cwd, CONFIG_DIR_NAME), { recursive: true });
	writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ webTools: { search: { timeoutSeconds: 20 } } }));
	writeFileSync(
		join(cwd, CONFIG_DIR_NAME, "settings.json"),
		JSON.stringify({ webTools: { search: { timeoutSeconds: 60, activeByDefault: true } } }),
	);

	try {
		const untrusted = loadWebToolsConfiguration({ cwd, agentDir, projectTrusted: false, env: {} });
		const trusted = loadWebToolsConfiguration({ cwd, agentDir, projectTrusted: true, env: {} });
		assert.equal(untrusted.settings.search.timeoutSeconds, 20);
		assert.equal(untrusted.searchActiveByDefault, false);
		assert.equal(trusted.settings.search.timeoutSeconds, 60);
		assert.equal(trusted.searchActiveByDefault, true);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
