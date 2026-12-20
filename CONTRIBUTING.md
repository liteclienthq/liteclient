# Contributing to LiteClient

## Before You Start

- Node.js 22+
- VS Code
- Git

## Local Setup

1. Fork the repository if you are contributing from your own account.
2. Clone the repo: `git clone https://github.com/liteclienthq/liteclient.git`
3. Install dependencies: `npm install`
4. Open the project in VS Code.
5. Press `F5` to launch an Extension Development Host.

## Project Areas

- `src/extension/`: extension host code, services, providers, commands, storage
- `src/webview/`: Lit-based webviews
- `src/shared/`: shared models and message types
- `src/test/`: automated tests
- `docs/`: Mintlify documentation site

## Development Workflow

1. Start from an up-to-date `main`.
2. Create a focused branch.
3. Make the change.
4. Test manually in the Extension Development Host when the change affects UI, persistence, or request execution.
5. Run the relevant checks.
6. Merge back to `main` when the change is ready.

Suggested branch prefixes:

| Prefix | Purpose |
|---|---|
| `feature/` | New features |
| `fix/` | Bug fixes |
| `docs/` | Documentation changes |
| `refactor/` | Internal restructuring |
| `chore/` | Maintenance work |

## Checks

Run relevant checks before merging or releasing:

```bash
npm run check
npm run lint
npm test
```

`npm test` runs through the extension test workflow and may take longer than the static checks.

## Code Expectations

- Follow existing patterns in nearby files before introducing new structure.
- Keep TypeScript strict and avoid `any` unless existing boundaries make it unavoidable.
- Prefer shared types in `src/shared/` when data crosses the extension/webview boundary.
- Keep comments rare and only use them when the logic is genuinely non-obvious.
- Prefer VS Code native UX patterns over custom UI where possible.

## Documentation Changes

- Update `README.md` for repository-level product overview and onboarding.
- Update `docs/` for end-user documentation published on the docs site.
- Update `CONTRIBUTING.md` for development and release workflow changes.
- Update `AGENTS.md` only for AI assistant guidance and repo-specific implementation constraints.

If you change user-facing behavior, update the user-facing docs in the same branch when practical.

## Commit Messages

Conventional commit style is preferred:

```text
feat: add request scripting support
fix: preserve response scroll position
docs: tighten contributing guide
refactor: extract storage scope helpers
chore: update dependencies
test: add variable resolver coverage
```

## Release Workflow

Releases are automated via GitHub Actions using Conventional Commits and `release-please`.

- Local development and testing (`F5`, `npm run watch`, `npm run check`, `npm run lint`, `npm test`) are unchanged.
- Every pull request and push to `main` runs CI (`.github/workflows/ci.yml`): type checks, lint, production build, extension tests, and a test `.vsix` artifact upload.
- Every push to `main` runs `release-please` (`.github/workflows/release-please.yml`), which opens or updates a single Release PR with the bumped `package.json` version and updated `CHANGELOG.md`.
- Merging the Release PR creates the `vX.Y.Z` tag and GitHub Release, then triggers `.github/workflows/release.yml` to verify, package **one** VSIX, publish it to both VS Code Marketplace and Open VSX, and attach the VSIX to the GitHub Release.

| Change type | Commit prefix | Version bump |
|---|---|---|
| Breaking change | `feat!:` / `fix!:` / `BREAKING CHANGE:` | Major |
| Backward-compatible feature | `feat:` | Minor |
| Backward-compatible fix | `fix:` | Patch |

### One-Time Repository Secrets & Publishing Trust

- **VS Code Marketplace:** add `VSCE_PAT` under **Settings → Secrets and variables → Actions** in `liteclienthq/liteclient`.
- **Open VSX:** uses OIDC **Trusted Publishing** (`id-token: write`, no `OVSX_PAT` secret needed in CI).
- **GitHub Releases and tags:** use the built-in `GITHUB_TOKEN`.

### Manual / Local Fallback

You can still trigger `.github/workflows/release.yml` manually via **Actions → Release → Run workflow** (with the tag name), or use the local fallback script:

```bash
npm run release:check   # Read-only pre-flight checks
npm run release:dry     # Pre-flight + verify + package/validate VSIX (no publish/tag)
npm run release         # Full local release (requires VSCE_PAT, OVSX_PAT, gh auth)
```

## AI Assistants

AI coding agents should also follow `AGENTS.md`.

## License

By contributing, you agree that your contributions are licensed under the MIT License.
