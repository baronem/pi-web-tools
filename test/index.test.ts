import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import webToolsExtension, { WEBSEARCH_STATUS_KEY, setWebSearchActive, updateWebSearchStatus } from "../index.ts";

test("setWebSearchActive preserves unrelated active tools", () => {
	let active = ["read", "webfetch", "other-extension-tool", "websearch"];
	const pi = {
		getActiveTools: () => [...active],
		setActiveTools: (names: string[]) => {
			active = [...names];
		},
	} as Pick<ExtensionAPI, "getActiveTools" | "setActiveTools">;

	setWebSearchActive(pi, false);
	assert.deepEqual(active, ["read", "webfetch", "other-extension-tool"]);

	setWebSearchActive(pi, true);
	assert.deepEqual(active, ["read", "webfetch", "other-extension-tool", "websearch"]);

	setWebSearchActive(pi, true);
	assert.deepEqual(active, ["read", "webfetch", "other-extension-tool", "websearch"]);
});

test("updateWebSearchStatus always displays the current state", () => {
	const statuses = new Map<string, string | undefined>();
	const ctx = {
		ui: {
			theme: { fg: (_color: string, text: string) => text },
			setStatus: (key: string, value: string | undefined) => statuses.set(key, value),
		},
	} as unknown as Pick<ExtensionContext, "ui">;

	updateWebSearchStatus(ctx, false);
	assert.equal(statuses.get(WEBSEARCH_STATUS_KEY), "websearch: off");

	updateWebSearchStatus(ctx, true);
	assert.equal(statuses.get(WEBSEARCH_STATUS_KEY), "websearch: on");
});

test("extension starts websearch hidden and toggles it without changing other tools", async () => {
	const root = mkdtempSync(join(tmpdir(), "web-tools-extension-"));
	const agentDir = join(root, "agent");
	const cwd = join(root, "project");
	mkdirSync(agentDir, { recursive: true });
	mkdirSync(cwd, { recursive: true });
	writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ webTools: { search: { activeByDefault: false } } }));

	const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agentDir;
	let active = ["read", "other-extension-tool"];
	const statuses = new Map<string, string | undefined>();
	const notifications: string[] = [];
	const handlers = new Map<string, (event: unknown, ctx: ExtensionContext) => void>();
	let command: ((args: string, ctx: ExtensionContext) => Promise<void>) | undefined;
	const fakePi = {
		registerTool: (tool: { name: string }) => {
			active.push(tool.name);
		},
		registerCommand: (_name: string, options: { handler: (args: string, ctx: ExtensionContext) => Promise<void> }) => {
			command = options.handler;
		},
		on: (event: string, handler: (event: unknown, ctx: ExtensionContext) => void) => handlers.set(event, handler),
		getActiveTools: () => [...active],
		setActiveTools: (names: string[]) => {
			active = [...names];
		},
	} as unknown as ExtensionAPI;
	const ctx = {
		cwd,
		hasUI: true,
		isProjectTrusted: () => true,
		ui: {
			theme: { fg: (_color: string, text: string) => text },
			setStatus: (key: string, value: string | undefined) => statuses.set(key, value),
			notify: (message: string) => notifications.push(message),
		},
	} as unknown as ExtensionContext;

	try {
		webToolsExtension(fakePi);
		handlers.get("session_start")?.({}, ctx);
		assert.deepEqual(active, ["read", "other-extension-tool", "webfetch"]);
		assert.equal(statuses.get(WEBSEARCH_STATUS_KEY), "websearch: off");

		assert.ok(command);
		await command("", ctx);
		assert.deepEqual(active, ["read", "other-extension-tool", "webfetch", "websearch"]);
		assert.equal(statuses.get(WEBSEARCH_STATUS_KEY), "websearch: on");
		assert.deepEqual(notifications, ["Web search enabled"]);

		handlers.get("session_shutdown")?.({}, ctx);
		assert.equal(statuses.get(WEBSEARCH_STATUS_KEY), undefined);
	} finally {
		if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
		rmSync(root, { recursive: true, force: true });
	}
});
