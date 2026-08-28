import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	loadWebToolsConfiguration,
	resolveWebToolsConfiguration,
	type ResolvedWebToolsConfiguration,
} from "./pi-settings.ts";
import { createWebFetchTool } from "./webfetch.ts";
import { createConfiguredWebSearchTool } from "./websearch.ts";

export const WEBSEARCH_TOOL_NAME = "websearch";
export const WEBSEARCH_STATUS_KEY = "web-tools:websearch";

export default function webToolsExtension(pi: ExtensionAPI) {
	let configuration = resolveWebToolsConfiguration(undefined, undefined);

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

	pi.registerCommand("websearch", {
		description: "Toggle web search availability",
		handler: async (args, ctx) => {
			if (args.trim()) {
				ctx.ui.notify("Usage: /websearch", "warning");
				return;
			}
			if (configuration.searchConfigurationError) {
				ctx.ui.notify(configuration.searchConfigurationError, "error");
				return;
			}

			const enabled = !isWebSearchActive(pi);
			setWebSearchActive(pi, enabled);
			updateWebSearchStatus(ctx, enabled);
			ctx.ui.notify(`Web search ${enabled ? "enabled" : "disabled"}`, "info");
		},
	});

	pi.on("session_start", (_event, ctx) => {
		configuration = loadWebToolsConfiguration({
			cwd: ctx.cwd,
			projectTrusted: ctx.isProjectTrusted(),
		});
		const enabled = configuration.searchActiveByDefault && !configuration.searchConfigurationError;
		setWebSearchActive(pi, enabled);
		updateWebSearchStatus(ctx, enabled);
		notifyConfigurationIssues(ctx, configuration);
	});

	pi.on("session_shutdown", (_event, ctx) => {
		ctx.ui.setStatus(WEBSEARCH_STATUS_KEY, undefined);
	});
}

export function isWebSearchActive(pi: Pick<ExtensionAPI, "getActiveTools">): boolean {
	return pi.getActiveTools().includes(WEBSEARCH_TOOL_NAME);
}

/** Change only websearch activation, preserving tools owned by Pi and other extensions. */
export function setWebSearchActive(
	pi: Pick<ExtensionAPI, "getActiveTools" | "setActiveTools">,
	enabled: boolean,
): void {
	const active = pi.getActiveTools();
	const next = enabled
		? [...new Set([...active, WEBSEARCH_TOOL_NAME])]
		: active.filter((name) => name !== WEBSEARCH_TOOL_NAME);
	pi.setActiveTools(next);
}

export function updateWebSearchStatus(
	ctx: Pick<ExtensionContext, "ui">,
	enabled: boolean,
): void {
	const color = enabled ? "success" : "dim";
	ctx.ui.setStatus(WEBSEARCH_STATUS_KEY, ctx.ui.theme.fg(color, `websearch: ${enabled ? "on" : "off"}`));
}

function notifyConfigurationIssues(ctx: ExtensionContext, configuration: ResolvedWebToolsConfiguration): void {
	if (!ctx.hasUI) return;
	for (const issue of configuration.issues) {
		ctx.ui.notify(`web-tools: ${issue}`, "warning");
	}
}
