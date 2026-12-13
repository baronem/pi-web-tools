import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import webToolsExtension from "../index.ts";

test("extension registers both tools without managing Pi's active tool set", (t) => {
	const agentDir = mkdtempSync(join(tmpdir(), "web-tools-extension-"));
	t.after(() => rmSync(agentDir, { recursive: true, force: true }));
	const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agentDir;

	const tools: string[] = [];
	const handlers = new Map<string, (event: unknown, ctx: ExtensionContext) => void>();
	const fakePi = {
		registerTool: (tool: { name: string; defaultActive?: boolean }) => {
			assert.notEqual(tool.defaultActive, false);
			tools.push(tool.name);
		},
		on: (event: string, handler: (event: unknown, ctx: ExtensionContext) => void) => handlers.set(event, handler),
	} as unknown as ExtensionAPI;

	try {
		webToolsExtension(fakePi);
		assert.deepEqual(tools, ["webfetch", "websearch"]);
		const start = handlers.get("session_start");
		assert.ok(start);
		start({}, { hasUI: false } as ExtensionContext);
		assert.ok(existsSync(join(agentDir, "pi-web-tools", "settings.json")));
	} finally {
		if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
	}
});
