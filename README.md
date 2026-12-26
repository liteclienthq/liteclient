# LiteClient — REST API Client

<div align="center">

[![Open VSX Downloads](https://img.shields.io/open-vsx/dt/liteclienthq/liteclient?style=flat-square&label=Open%20VSX%20Downloads&color=E11D48)](https://open-vsx.org/extension/liteclienthq/liteclient)
[![Open VSX Rating](https://img.shields.io/open-vsx/rating/liteclienthq/liteclient?style=flat-square&label=Open%20VSX%20Rating&color=059669)](https://open-vsx.org/extension/liteclienthq/liteclient)
[![VS Marketplace Installs](https://img.shields.io/visual-studio-marketplace/i/liteclienthq.liteclient?style=flat-square&label=VS%20Marketplace&color=2563EB)](https://marketplace.visualstudio.com/items?itemName=liteclienthq.liteclient)
[![Documentation](https://img.shields.io/badge/Docs-docs.liteclient.com-475569?style=flat-square)](https://docs.liteclient.com)
[![License](https://img.shields.io/github/license/liteclienthq/liteclient?style=flat-square&color=16A34A)](https://github.com/liteclienthq/liteclient)

**Fast, local-first, MIT open-source REST API client for VS Code, Cursor, Antigravity, Kiro, Devin Desktop & VSCodium.**
A lightweight **Postman & Thunder Client alternative** with **zero telemetry, no forced accounts, and no request limits**.

</div>

![LiteClient Screenshot](media/screenshot.png)

## Why LiteClient?

| Feature | LiteClient | Postman | Thunder Client |
| --- | --- | --- | --- |
| Runs inside VS Code & Cursor | **Native** | Separate desktop app | Native |
| License | **MIT Open Source** | Proprietary | Closed source |
| Account required | **No** | Yes | Optional / tiered |
| Telemetry | **Zero** | Yes | Limited |
| Free collections & scripting | **Unlimited** | Tier-limited | Capped |
| OIDC trusted publishing | **Yes (Open VSX)** | N/A | Binary release |

## Core Features

- **Collections & Runner** — Folders, drag-and-drop reordering, and sequential execution with variable chaining and live pass/fail results
- **cURL Copy & Paste** — Copy any request as shell-safe POSIX `curl` (preserving `{{var}}` placeholders), or paste a `curl` command directly into the URL bar to import it
- **Large Response Safety** — Pretty/Raw view toggle, automatic formatting guard for `>1 MB` responses so tabs stay responsive, and zero-shift copy feedback
- **Variables & Environments** — Layered globals, collection variables, environments, masked secrets, and `{{variable}}` autocomplete
- **Authentication & Cookies** — OAuth 2.0 (with PKCE), Bearer Token, Basic Auth, API Key, and automatic per-domain cookie jar
- **Scripting & Tests** — Pre-request and post-response scripts with `pm.test`, `pm.expect`, and `pm.sendRequest()` with clean timeout and cancellation handling
- **Postman v2.1 Compatibility** — Import and export collections including requests, auth, variables, and scripts
- **Local-First Storage** — Global storage or repo-friendly `.liteclient/` workspace storage, with atomic writes and corruption backups
- **Multi-Tab Editing** — Open requests alongside your code, including `.lcreq` files

## CLI & AI Agent Support (`liteclient` CLI)

LiteClient includes a zero-dependency Node CLI (`dist/cli.js`) and an agent skill ([`skills/liteclient/SKILL.md`](skills/liteclient/SKILL.md)) for **Claude Code, Codex, Cursor, Windsurf, and CI**:

```bash
# List collections, requests, and env variable names (never prints secret values)
liteclient list --dir .liteclient --format json

# Run a collection safely against local/staging in read-only mode
liteclient run "API" --env local --env-allowlist local,staging --read-only --format json

# Export a request as cURL (keeps {{variables}} unexpanded)
liteclient curl "API" "Get Profile" --dir .liteclient

# Emit JUnit XML for CI pipelines
liteclient run "API" --env staging --format junit
```

Built-in safety rails: `--read-only` (GET/HEAD/OPTIONS only), `--env-allowlist`, and automatic `[REDACTED]` masking for secret variables and sensitive headers.

## Install

### VS Code Marketplace

1. Open the Extensions view (`Cmd/Ctrl+Shift+X`) in VS Code.
2. Search for **`LiteClient`** (or `liteclienthq.liteclient`).
3. Click **Install**.

Marketplace page: [liteclienthq.liteclient](https://marketplace.visualstudio.com/items?itemName=liteclienthq.liteclient)

### Open VSX (Cursor, Antigravity, Kiro, Devin Desktop, VSCodium)

Search for **`liteclienthq.liteclient`** inside your editor's Extensions panel, or install from [Open VSX](https://open-vsx.org/extension/liteclienthq/liteclient). *(Also works in legacy Windsurf installs.)*

## Quick Start

1. Open **LiteClient** from the activity bar.
2. Create a new request (or paste any `curl` command directly into the URL bar).
3. Enter a URL such as `https://liteclient.com/hello`, pick a method, and click **Send**.
4. Inspect the response with Pretty/Raw, headers, cookies, and timing.

## Documentation

Guides and references at [docs.liteclient.com](https://docs.liteclient.com):

- [Introduction](https://docs.liteclient.com/introduction) · [Quickstart](https://docs.liteclient.com/quickstart)
- [Variables](https://docs.liteclient.com/guides/variables) · [OAuth 2.0](https://docs.liteclient.com/guides/oauth) · [Scripting](https://docs.liteclient.com/guides/scripting)
- [Troubleshooting](https://docs.liteclient.com/guides/troubleshooting)

## Privacy & Security

- Collections, environments, history, and cookies stay on your machine
- OAuth tokens are stored in VS Code's secret storage
- Workspace mode stores data inside `.liteclient/` for optional Git sharing
- No accounts and zero telemetry
- Published to Open VSX from public GitHub Actions using **OIDC trusted publishing** (no long-lived publish tokens)

## Development & Support

- Contributor & release workflow: [CONTRIBUTING.md](CONTRIBUTING.md) · AI agent guide: [AGENTS.md](AGENTS.md)
- Website & comparisons: [liteclient.com](https://liteclient.com)
- Bugs: [GitHub Issues](https://github.com/liteclienthq/liteclient/issues) · Ideas & CLI updates: [GitHub Discussions](https://github.com/liteclienthq/liteclient/discussions)

If LiteClient saves you time, a quick review on [Open VSX](https://open-vsx.org/extension/liteclienthq/liteclient) or [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=liteclienthq.liteclient) helps other developers discover it.

## License

MIT License. See [LICENSE](LICENSE).
