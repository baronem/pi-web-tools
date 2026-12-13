import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { loadWebToolsConfiguration, resolveWebToolsConfiguration } from "./pi-settings.ts";
import { createWebFetchTool } from "./webfetch.ts";
import { createConfiguredWebSearchTool } from "./websearch.ts";

export default function webToolsExtension(pi: ExtensionAPI) {
	let configuration = resolveWebToolsConfiguration(undefined);

	pi.registerTool(createWebFetchTool());
	pi.registerTool(
		createConfiguredWebSearchTool(() => ({
			settings: configuration.settings,
			...(configuration.searchApiKey ? { apiKey: configuration.searchApiKey } : {}),
			...(configuration.searchConfigurationError
				? { configurationError: configuration.searchConfigurationError }
				: {}),
		})),
	);

	pi.on("session_start", (_event, ctx) => {
		configuration = loadWebToolsConfiguration();
		if (!ctx.hasUI) return;
		for (const issue of configuration.issues) {
			ctx.ui.notify(`web-tools: ${issue}`, "warning");
		}
	});
}
