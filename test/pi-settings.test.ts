import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWebToolsConfiguration, resolveWebToolsConfiguration } from "../pi-settings.ts";
import { Redacted } from "../redacted.ts";
import { getWebToolsSettings } from "../settings.ts";

function temporaryAgentDir(t: TestContext): string {
	const agentDir = mkdtempSync(join(tmpdir(), "web-tools-settings-"));
	t.after(() => rmSync(agentDir, { recursive: true, force: true }));
	return agentDir;
}

test("first load creates a config matching the documented defaults and ignores main Pi settings", (t) => {
	const agentDir = temporaryAgentDir(t);
	const piSettingsPath = join(agentDir, "settings.json");
	const piSettings = JSON.stringify({ webTools: { search: { timeoutSeconds: 99 } } });
	writeFileSync(piSettingsPath, piSettings);

	const configuration = loadWebToolsConfiguration({ agentDir, env: {} });
	const generated = JSON.parse(readFileSync(join(agentDir, "pi-web-tools", "settings.json"), "utf8"));
	const example = JSON.parse(readFileSync(new URL("../settings.example.json", import.meta.url), "utf8"));

	assert.deepEqual(generated, example);
	assert.deepEqual(configuration.settings, getWebToolsSettings());
	assert.equal(configuration.searchApiKey, undefined);
	assert.deepEqual(configuration.issues, []);
	assert.equal(readFileSync(piSettingsPath, "utf8"), piSettings);
});

test("existing extension settings are loaded without rewriting the file", (t) => {
	const agentDir = temporaryAgentDir(t);
	const directory = join(agentDir, "pi-web-tools");
	const path = join(directory, "settings.json");
	mkdirSync(directory);
	const existing = ' { "search": { "timeoutSeconds": 40, "defaultMaxResults": 5, "defaultDepth": "fast", "apiKey": "$EXA_API_KEY" } }\n';
	writeFileSync(path, existing);

	const configuration = loadWebToolsConfiguration({ agentDir, env: { EXA_API_KEY: "test-secret" } });
	assert.equal(configuration.settings.search.timeoutSeconds, 40);
	assert.equal(configuration.settings.search.defaultMaxResults, 5);
	assert.equal(configuration.settings.search.defaultDepth, "fast");
	assert.ok(configuration.searchApiKey);
	assert.equal(Redacted.value(configuration.searchApiKey), "test-secret");
	assert.equal(String(configuration.searchApiKey), "<redacted>");
	assert.deepEqual(configuration.issues, []);
	assert.equal(readFileSync(path, "utf8"), existing);
});

test("invalid JSON is not replaced and defaults are used", (t) => {
	const agentDir = temporaryAgentDir(t);
	const directory = join(agentDir, "pi-web-tools");
	const path = join(directory, "settings.json");
	mkdirSync(directory);
	writeFileSync(path, "{ invalid");

	const configuration = loadWebToolsConfiguration({ agentDir, env: {} });
	assert.deepEqual(configuration.settings, getWebToolsSettings());
	assert.match(configuration.issues.join("\n"), /Could not read or parse/);
	assert.equal(readFileSync(path, "utf8"), "{ invalid");
});

test("an unavailable settings path does not prevent use of the defaults", (t) => {
	const agentDir = temporaryAgentDir(t);
	writeFileSync(join(agentDir, "pi-web-tools"), "not a directory");

	const configuration = loadWebToolsConfiguration({ agentDir, env: {} });
	assert.deepEqual(configuration.settings, getWebToolsSettings());
	assert.equal(configuration.issues.length, 1);
});

test("invalid values fall back to defaults without discarding valid fields", () => {
	const configuration = resolveWebToolsConfiguration(
		{ search: { endpoint: "https://user:password@example.com", timeoutSeconds: 0, defaultDepth: "unsupported", defaultMaxResults: 4 } },
		{},
	);

	const defaults = getWebToolsSettings().search;
	assert.equal(configuration.settings.search.endpoint, defaults.endpoint);
	assert.equal(configuration.settings.search.timeoutSeconds, defaults.timeoutSeconds);
	assert.equal(configuration.settings.search.defaultDepth, defaults.defaultDepth);
	assert.equal(configuration.settings.search.defaultMaxResults, 4);
	assert.equal(configuration.issues.length, 3);
	assert.ok(!JSON.stringify(configuration.issues).includes("password"));
});

test("missing API key environment variable is reported without a secret", () => {
	const configuration = resolveWebToolsConfiguration({ search: { apiKey: "$EXA_API_KEY" } }, {});

	assert.equal(configuration.searchApiKey, undefined);
	assert.equal(configuration.searchConfigurationError, "Exa API key environment variable EXA_API_KEY is not set");
	assert.equal(JSON.stringify(configuration).includes("$EXA_API_KEY"), false);
});
