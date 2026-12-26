---
name: liteclient
description: Run and inspect local-first LiteClient API collections safely from the CLI without exposing secret values or hitting production endpoints. Use after editing backend routes, API schemas, or auth flows to verify real endpoints end-to-end.
---

# LiteClient CLI Skill

Use the `liteclient` CLI instead of ad-hoc `curl` scripts whenever a repository has a `.liteclient/` folder. It reuses saved collections, chained `pm.environment` / `pm.collectionVariables` state, `pm.test` assertions, and built-in secret redaction.

## Safe Defaults (Always Follow)

1. **Discover first** (never prints secret values):
   ```bash
   liteclient list --format json
   ```
2. **Default to read-only & non-prod allowlist** when verifying endpoints:
   ```bash
   liteclient run "<collection>" --env local --env-allowlist local,staging --read-only --format json
   ```
3. **Run mutations (`POST`, `PUT`, `PATCH`, `DELETE`) only against local/staging** and only when needed to verify the user's requested change.
4. **Never pass production environments** unless the user explicitly asks you to.
5. **Inspect compact JSON first** — add `--include-body` only when debugging a failing assertion (bodies are truncated and secrets are automatically redacted as `[REDACTED]`).

## Commands

| Goal | Command |
| --- | --- |
| List collections, requests, and env names | `liteclient list --dir .liteclient --format json` |
| Run a full collection | `liteclient run "API" --env local --format json` |
| Run a single folder or request | `liteclient run "API" --folder "Auth" --request "Get Profile" --env local --format json` |
| Export a request as copy-pasteable cURL | `liteclient curl "API" "Get Profile" --dir .liteclient` |
| Generate CI JUnit XML | `liteclient run "API" --env staging --format junit` |

## Exit Codes

- `0` — all executed requests and `pm.test` assertions passed
- `1` — one or more requests, assertions, or guardrails failed
- `2` — invalid arguments, missing collection/environment, or blocked by `--env-allowlist`
