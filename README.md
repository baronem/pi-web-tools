# web-tools

Pi extension that registers two public-web tools:

- `webfetch` — fetch one public URL as markdown, text, html, or an inline raster image
- `websearch` — search the public web for current information and candidate URLs

`webfetch` is always available. `websearch` is registered but hidden from the model by default and can be toggled with `/websearch`.

## Tools

### `webfetch`

Parameters:

- `url` — required
- `format` — optional: `markdown`, `text`, `html`
- `timeout` — optional timeout in seconds, clamped to `1..120`

Current defaults:

- `defaultFormat`: `markdown`
- `timeoutSeconds`: `30`
- `maxResponseBytes`: `5 MB`
- `blockPrivateHosts`: `true`
- `maxRedirects`: `5`
- `fallbackUserAgent`: `opencode`

Behavior notes:

- only `http://` and `https://` URLs are supported
- URL userinfo credentials (`https://user:pass@example.com`) are rejected and redacted in diagnostics
- private/local hosts and IPs are blocked by default
- raster images (`png`, `jpeg`, `gif`, `webp`) are returned inline as images
- HTML is converted to markdown or text when requested
- binary content is rejected
- if a site returns `403` with `cf-mitigated: challenge`, the tool retries with the fallback user agent

### `websearch`

Parameters:

- `query` — required
- `maxResults` — optional, clamped to `1..20`
- `depth` — optional: `auto`, `fast`, `deep` (`deep` is accepted as a compatibility alias and mapped to `fast`)

Current defaults:

- `activeByDefault`: `false`
- `provider`: `exa`
- `endpoint`: `https://mcp.exa.ai/mcp`
- `timeoutSeconds`: `25`
- `defaultMaxResults`: `8`
- `defaultDepth`: `auto`

Behavior notes:

- uses Exa's official hosted MCP endpoint
- an optional API key is sent in Exa's documented `x-api-key` header
- without an API key, Exa's unauthenticated free MCP service is used
- Exa currently supports provider depths `auto` and `fast`; tool input `deep` is downgraded to `fast`
- search responses are limited to `1 MB`
- provider requests currently send `livecrawl: "fallback"` and `contextMaxCharacters: 2000`

## Websearch toggle

Run:

```text
/websearch
```

The command toggles websearch for the current runtime. The footer always displays either `websearch: off` or `websearch: on`.

When off, websearch is absent from the model's active tool schema, available-tools prompt, and active tool guidelines. Toggling preserves every unrelated Pi or extension tool. It does not rewrite settings, so a new runtime starts from `activeByDefault` again.

## Configuration

Add a `webTools.search` block to global Pi settings at `~/.pi/agent/settings.json`. The following is a complete minimal example containing only fields relevant to this extension; it is also available as [`settings.example.json`](settings.example.json):

```json
{
  "webTools": {
    "search": {
      "activeByDefault": false,
      "endpoint": "https://mcp.exa.ai/mcp",
      "apiKey": "$EXA_API_KEY",
      "timeoutSeconds": 25,
      "defaultMaxResults": 8,
      "defaultDepth": "auto"
    }
  }
}
```

The API key can be a literal value:

```json
"apiKey": "your-exa-api-key"
```

or an environment-variable reference:

```json
"apiKey": "$EXA_API_KEY"
```

`${EXA_API_KEY}` syntax is also accepted. Prefer an environment reference; if using a literal, keep it in global settings rather than a project file that might be committed. API keys are wrapped as redacted values internally and are never included in tool output or provider errors.

A trusted project can override global values in `.pi/settings.json` using the same block. Project settings are ignored when the project is not trusted. Resolution order is:

1. built-in defaults
2. global Pi settings
3. trusted project Pi settings

Pi does not currently register extension-owned fields in its `/settings` interface, so this block is read and validated by the extension itself.

The underlying `webfetch` defaults remain internal and can be overridden per call with `format` and `timeout`.

## Development

```bash
npm install
npm run typecheck
npm run test
npm run check
```

## Source map

- extension entry: `index.ts`
- Pi configuration example: `settings.example.json`
- Pi configuration loading: `pi-settings.ts`
- settings/defaults: `settings.ts`
- fetch Pi adapter: `webfetch.ts`
- fetch service: `fetch-page.ts`
- public web adapter: `network.ts`
- search Pi adapter: `websearch.ts`
- search service: `search-web.ts`
- Exa provider adapter: `providers/exa.ts`
- Exa protocol parser: `providers/exa-protocol.ts`
- Exa result parser: `providers/exa-results.ts`
- tool output projection: `tool-output.ts`
