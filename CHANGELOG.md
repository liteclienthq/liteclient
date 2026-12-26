# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.20.0](https://github.com/liteclienthq/liteclient/compare/v0.19.7...v0.20.0) (2026-12-26)


### Features

* add Copy as cURL button to request URL bar ([#23](https://github.com/liteclienthq/liteclient/issues/23)) ([9b702e7](https://github.com/liteclienthq/liteclient/commit/9b702e7ed529620b3aeeb9df8888733a6a571189))
* add liteclient CLI runner with guardrails, secret redaction, and agent SKILL.md ([#26](https://github.com/liteclienthq/liteclient/issues/26)) ([9577eb4](https://github.com/liteclienthq/liteclient/commit/9577eb463fc42016f0dac7bfb0419f228be0ce46))
* add Pretty/Raw toggle, large-response guard, and frosted response toolbar ([#22](https://github.com/liteclienthq/liteclient/issues/22)) ([592105b](https://github.com/liteclienthq/liteclient/commit/592105bde5d0ee4935ed9053f3c6b31122ea1ddf))
* add thin liteclient-mcp stdio adapter wrapping CLI runner ([#29](https://github.com/liteclienthq/liteclient/issues/29)) ([2a0bfd1](https://github.com/liteclienthq/liteclient/commit/2a0bfd1b9a69dda16a1ec21810cc241d933f451a))
* paste cURL commands into URL bar to import requests ([#24](https://github.com/liteclienthq/liteclient/issues/24)) ([8300609](https://github.com/liteclienthq/liteclient/commit/83006090a7c756e9757111af430f62e2213f2e8e))


### Bug Fixes

* harden script runner timeouts, cancellation, and sendRequest callback handling ([#20](https://github.com/liteclienthq/liteclient/issues/20)) ([3ef0e65](https://github.com/liteclienthq/liteclient/commit/3ef0e655b8c8207ecd3a61f5614d78684c17b2d2))

## [0.19.7](https://github.com/liteclienthq/liteclient/compare/v0.19.6...v0.19.7) (2026-12-25)


### Bug Fixes

* **ci:** skip already-published versions during release retries ([#18](https://github.com/liteclienthq/liteclient/issues/18)) ([ac82697](https://github.com/liteclienthq/liteclient/commit/ac8269798a0baa752aac7b8d03e9360044c4246f))

## [0.19.6](https://github.com/liteclienthq/liteclient/compare/v0.19.5...v0.19.6) (2026-12-20)


### Bug Fixes

* harden HTTP transport, redirects, timeouts, and VS Code proxy hang ([#16](https://github.com/liteclienthq/liteclient/issues/16)) ([c2218c2](https://github.com/liteclienthq/liteclient/commit/c2218c2464cc2e2a74e095da2af34175759796a2))

## [Unreleased]

## [0.19.5] - 2026-10-08

### Fixed
- **Dollar-Prefixed Query Parameters**: Preserve literal `$` characters in query parameter keys, supporting OData system options such as `$filter` and `$expand`.
- **OAuth 2.0 Variables**: Resolve variables in OAuth endpoints, client credentials, scopes, and audience when generating tokens and sending authenticated requests.
- **OAuth 2.0 Authorization Code Callback**: Use the correct LiteClient extension identifier in the redirect URI and accept VS Code's window ID suffix so the authorization callback completes successfully.

## [0.19.4] - 2026-04-06

### Added
- **Shared State Primitives**: Introduced `lc-empty-state`, `lc-loading-state`, and `lc-error-state` reusable Lit components that provide consistent, production-grade treatment of idle, loading, and error states across all webviews.

### Changed
- **Response Panel Idle State**: Replaced the plain italic placeholder text with a structured empty state showing a send icon, title, and guidance text — the first thing users see on every new request tab.
- **Status Bar Semantic Coloring**: Response status codes are now color-coded by class — green for 2xx, yellow for 3xx, orange for 4xx, red for 5xx — instead of a binary success/error treatment. The status bar hides when idle and fades in with a brief success flash on 2xx responses.
- **Empty States Across All Views**: Replaced 7 bare-text empty states (history list, collection tree, environment list, response headers, response cookies, test results, and runner errors) with the shared `lc-empty-state` component providing icons, titles, and descriptive guidance text.
- **Loading States in Manager Panels**: Environment Manager and Collection Manager now show a proper spinner with label instead of plain "Loading..." text.
- **Error Display Standardization**: Test results script errors and collection runner errors now use the shared `lc-error-state` component with consistent icon, background, and border styling instead of ad-hoc error banner CSS.

## [0.19.3] - 2026-04-05

### Fixed
- **Collection Runner Variable Persistence**: Script variable updates (`pm.environment.set()`, `pm.globals.set()`, `pm.collectionVariables.set()`) made during a collection run are now persisted to disk. Previously, these updates carried forward between requests in-memory during the run but were silently lost when the run completed.

### Changed
- **Unified Request Execution Pipeline**: Extracted a shared `RequestExecutor` service that both single-request sends and collection runner use. This eliminates ~230 lines of duplicated execution logic and ensures both paths behave identically for variable resolution, script execution, cookie handling, OAuth2, and variable persistence.
- **Automated Release Script**: Added `npm run release` command that automates verification, publishing, and tagging with pre-flight safety checks. Use `npm run release:dry` to preview.

## [0.19.2] - 2026-04-02

### Fixed
- **Request Lifecycle Safety**: The entire request execution path (`_handleSendRequest`) is now wrapped in a top-level error boundary. Previously, any unexpected error during environment resolution, script execution, OAuth2 token retrieval, or other subsystem calls could leave the request panel stuck in a permanent loading state with the spinner frozen and no user feedback. The panel now always recovers to a terminal state.
- **Active Request Cleanup**: The `activeRequests` tracking map is now cleaned up in a `finally` block, guaranteeing it is always cleared regardless of how the request completes (success, cancellation, or error). Previously, a thrown exception could leak the entry, preventing future cancel operations from working correctly.
- **Non-Critical Failures Isolated**: History recording and script variable persistence failures no longer throw away a successful HTTP response. These downstream operations are individually guarded so the user always sees the response they were waiting for, even if a secondary write fails (e.g., disk full, storage corruption).

## [0.19.1] - 2026-04-01

### Fixed
- **Data Integrity: Atomic Read-Modify-Write**: All service-layer mutations (collections, environments, history) now serialize the entire read → mutate → write cycle per file, preventing concurrent operations from silently overwriting each other's changes. Previously, rapid actions (e.g., sending a request while a collection runner is recording history, or script variable persistence racing with a sidebar edit) could cause one change to be silently lost.
- **StorageService `updateJson()` API**: New `updateJson()` method ensures the read and write happen inside a single file-scoped lock, eliminating stale-snapshot overwrites.
- **Narrower Service Mutations**: `EnvironmentService.applyVariableUpdates()` and `CollectionService.applyVariableUpdates()` replace the previous pattern where callers read a full object, mutated it externally, and wrote it back — the most common source of race conditions.

### Added
- **Concurrency Tests**: Three focused tests verify that concurrent history adds, concurrent environment variable updates, and concurrent collection mutations all preserve every change.

## [0.19.0] - 2026-03-25

### Added
- **`pm.sendRequest()` in Scripts**: Make HTTP requests from pre-request and post-response scripts using the Postman-compatible `pm.sendRequest(url, callback)` API. Supports string URLs or request objects with `url`, `method`, `header`, and `body` fields. Enables token chaining, dynamic lookups, and multi-step API workflows directly in scripts.
- **Async Script Execution**: Scripts now run in an async sandbox, supporting `pm.sendRequest()` callbacks and `setTimeout`. Existing synchronous scripts continue to work without changes.

### Changed
- **Script Timeout**: Increased from 2 seconds to 10 seconds to accommodate `pm.sendRequest()` network round-trips.
- **`pm.sendRequest()` Safety Limits**: Maximum 5 `pm.sendRequest()` calls per script execution to prevent runaway scripts.

## [0.18.0] - 2026-03-23

### Added
- **Collection Runner**: Run all requests in a collection or folder sequentially via context menu ("Run Collection" / "Run Folder") or command palette (`LiteClient: Run Collection`).
- **Runner Results Panel**: Real-time progress bar, streaming results table with pass/fail status, colored method badges, and duration per request. Expandable rows show full response body (auto-formatted JSON), response headers, test results, console output, and script errors.
- **Variable Chaining**: Variables set via `pm.environment.set()`, `pm.globals.set()`, or `pm.collectionVariables.set()` in one request's scripts carry forward to subsequent requests in the run.
- **Cookie Persistence**: Cookies set during the run carry forward across requests, matching Postman runner behavior.
- **Run History**: Each request executed by the runner is saved to history with its collection source, appearing in the sidebar history panel.

## [0.17.0] - 2026-03-21

### Added
- **Collection Variables**: Collections now support first-class variables with a dedicated manager, request autocomplete support, and request-meta visibility.
- **Script Collection Variable API**: Request scripts now support `pm.collectionVariables` and include collection variables in `pm.variables` resolution.

### Changed
- **Variable Resolution Runtime**: Collection-backed requests now resolve variables with the documented precedence `Globals → Collection → Environment`.
- **Postman Interop**: Postman collection-level variables are now preserved on import and export.

## [0.16.0] - 2026-03-03

### Added
- **Pre-request & Post-response Scripts**: Write JavaScript scripts that run before a request is sent or after a response is received. Access a Postman-compatible `pm` API including `pm.environment`, `pm.globals`, `pm.variables`, `pm.test()`, `pm.expect()`, `pm.request`, `pm.response`, and `console` logging.
- **Test Results Panel**: New "Tests" tab in the response section displays test pass/fail results, console output, and script errors with line numbers.
- **Scripts Tab**: New "Scripts" tab in the request section with a CodeMirror editor for writing pre-request and test scripts.
- **Script Variable Persistence**: Variables set via `pm.environment.set()` and `pm.globals.set()` are persisted back to storage and broadcast to all open panels. New variables are created automatically if they don't exist.
- **Sandboxed Execution**: Scripts run in a Node.js `vm` sandbox with a 2-second timeout, capped console output (200 entries), capped test results (200), and 100KB script size limit.
- **Postman Script Import/Export**: Pre-request and test scripts are preserved when importing/exporting Postman Collection v2.1 files. Warnings are shown when collection-level or folder-level scripts are detected (not supported).

## [0.15.0] - 2026-02-21

### Added
- **Response Body Formatting**: JSON and HTML/XML responses are now automatically pretty-printed for readability
- **Format Button**: Manual "Format" button in the response toolbar to re-trigger formatting on demand
- **js-beautify Integration**: HTML/XML formatting powered by `js-beautify` for reliable, industry-standard output

## [0.14.0] - 2026-02-19

### Added
- **Environment Manager**: Full webview panel for managing environments and variables in a table UI (similar to Postman). Open via command palette (`LiteClient: Manage Environments`) or the "Manage" action on any environment in the sidebar. Supports inline editing of variable name, initial value, current value, type (default/secret), and enabled state.
- **Current Value Overrides**: Set workspace-local "current values" for environment variables that override initial values during request execution. Current values are stored in VS Code's `workspaceState` and never committed to Git.
- **Secret Variable Masking**: Variables with type `secret` display masked values (`••••••••`) in the sidebar, URL bar autocomplete, and request metadata views. Secret fields use password inputs in the Environment Manager.
- **Current Value Actions**: Context menu on variables includes "Set Current Value" and "Clear Current Value" options. Secret variables use a password input when setting current values.

### Changed
- **Environment Variables Data Model**: Variables now use structured `EnvironmentVariable` objects with `id`, `name`, `initialValue`, `type` (default/secret), and `enabled` fields instead of plain key-value pairs
- **Variable Resolution**: New centralized `variableResolver` with layered resolution order: Globals → Collection → Environment. Resolution precedence: overrides → currentValue → initialValue.
- **Auto-Migration**: Existing environments using the legacy format are automatically migrated on load
- **Type Consolidation**: Single `Environment` interface in `models.ts`, removing duplicates from `messages.ts` and `variableSubstitution.ts`
- **Documentation**: Reorganized CONTRIBUTING.md, MAINTAINING.md, and AGENTS.md with clear separation of concerns

## [0.13.0] - 2026-02-09

### Added
- **Workspace-Scoped Storage**: Store collections, environments, and history in a `.liteclient/` folder in your workspace root for team sharing via Git. Configurable via `liteclient.storageScope` setting.
- **Storage Scope Switcher**: Status bar indicator shows current storage scope (Global/Workspace). Click to switch.
- **Migrate to Workspace Command**: `LiteClient: Migrate Data to Workspace` copies existing global data into the workspace `.liteclient/` folder.
- **File System Watcher**: Automatically refreshes sidebar when `.liteclient/*.json` files change externally (e.g., after `git pull`).

## [0.12.1] - 2026-02-07

### Documentation
- Updated AGENTS.md with complete architecture and feature documentation
- Updated README.md with comprehensive user guide and feature descriptions

## [0.12.0] - 2026-02-04

### Added
- **Variable Autocomplete**: Type `{{` in URL, params, headers, or body fields to trigger autocomplete dropdown showing available environment and global variables. Navigate with arrow keys, select with Enter/Tab.
- **Tab Indicators**: Visual indicators on tabs show item counts (Params, Headers, Response Headers, Cookies) or a dot (Body) when content is present.

### Changed
- **Draggable Separator**: Updated request/response separator to match VS Code's native sash styling—subtle border by default, blue highlight on hover.

### Fixed
- **Dropdown Backgrounds on Windows**: Fixed dropdown elements in auth panel showing white backgrounds in dark mode on Windows. Dropdowns now use consistent neutral background matching the extension's styling.

## [0.11.0] - 2026-02-02

### Added
- **OAuth 2.0 Authentication**: Full OAuth 2.0 support with three grant type options:
  - **Authorization Code**: For user authentication via browser with traditional flow.
  - **Authorization Code with PKCE**: Enhanced security for public clients using Proof Key for Code Exchange.
  - **Client Credentials**: For machine-to-machine authentication (e.g., Auth0 M2M apps).
  - Configurable client authentication method: "Send as Basic Auth Header" (default) or "Send credentials in body".
  - Support for Audience and Scope parameters for providers like Auth0.
  - Automatic token caching in VS Code's secure secret storage.
  - Automatic token refresh when tokens expire.
  - Token status display showing expiration time.
  - Authorization header automatically injected when sending requests.

## [0.10.0] - 2025-01-29

### Added
- **Drag-and-Drop Reordering**: Requests and folders can now be reordered within collections via drag-and-drop. Drag items before/after siblings to reorder, or drop onto folders to nest them inside.
- **Cross-Collection Moves**: Items can be dragged between different collections, not just within the same collection.

## [0.9.1] - 2025-01-29

### Fixed
- **Variable Substitution in Form Bodies**: Variables (`{{varName}}`) are now correctly substituted in `form-data` and `x-www-form-urlencoded` request body fields. Previously, variable substitution only worked for raw body content.

## [0.9.0] - 2025-01-26

### Added
- **Request Timeout & Cancel**: Requests now have a 30-second default timeout. Cancel button appears in the response area while a request is in flight, allowing users to abort long-running requests.
- **Cookie Jar**: Per-domain cookie persistence using `tough-cookie`. Cookies are automatically sent on subsequent requests to the same domain.
- **Cookie Manager**: New webview panel for managing stored cookies. Access via "LiteClient: Manage Cookies" command. View all cookies grouped by domain in collapsible accordions. Delete individual cookies, all cookies for a domain, or clear all cookies.
- **Cookies Tab**: New "Cookies" tab in response area displays parsed Set-Cookie headers with Name, Value, Domain, Path, Expires, and flags (Secure, HttpOnly, SameSite) in a table format. Cookie count shown in tab label.

### Fixed
- **Cookie Capture on Redirects**: Cookies set during HTTP redirects (e.g., 302 responses) are now properly captured and displayed. Previously, only cookies from the final response were visible.

### Changed
- **Basic Auth Encoding**: Replaced deprecated `btoa` with `Buffer.from().toString('base64')` for proper Base64 encoding.
- **ID Generation**: Unified all ID generators to use `crypto.randomUUID()` via `idUtils.ts`.
- **History Metadata**: Added `durationMs` to history execution records for response time tracking.

## [0.8.0] - 2025-01-25

### Added
- **File Upload Support**: Form-data requests now support file uploads with a Postman-style UI
  - Text/File type dropdown inside the key field
  - File picker with name and size display
  - 25MB file size limit with VS Code notification warning
- **YAML Language Support**: Added YAML syntax highlighting using @codemirror/lang-yaml

### Fixed
- **JSON Auto-Formatting**: Removed aggressive automatic JSON formatting to match VS Code's behavior - now preserves user input exactly as typed

## [0.7.3] - 2025-01-19

### Fixed
- **Critical: Collections Not Loading**: Fixed JSON parse error that prevented collections, history, and environments from loading when data files were corrupted. The extension now gracefully handles corrupted files by backing them up and starting fresh.
- **Data Corruption Prevention**: Implemented atomic file writes with write locking to prevent race conditions that could corrupt JSON data files during rapid operations.

## [0.7.2] - 2025-01-19

### Added
- **Unsaved Changes Indicator**: Request editor tabs now show a "●" suffix when there are unsaved changes, following VS Code's file indicator pattern. Cleared only on explicit save.
- **Tab Icon**: LiteClient request tabs now display the LC icon for instant recognition among other editor tabs.

### Changed
- **Sidebar Tabs**: Improved tab navigation UX with bold text, proper active state styling, and a separator below tabs. Tabs gracefully truncate at narrow widths without overlapping.
- **Filter Bar**: Transparent background to match sidebar styling.

## [0.7.1] - 2025-01-17

### Changed
- **History Panel UI**: Grouped history items by local calendar day with collapsible accordions (Today, Yesterday, January 18, etc.)
- **History Item Display**: Simplified to show only METHOD + URL with tooltip for full URL on hover
- **Tab Order**: Changed sidebar tabs to Collections → Env → History

### Added
- **Day-Level Delete**: Trash icon on day headers to bulk-delete all requests from that day
- **Item-Level Delete**: Trash icon appears on hover for individual history items

### Fixed
- **Sidebar Scrolling**: Fixed scrolling issue in History, Collections, and Env panels

## [0.7.0] - 2025-01-15

### Changed
- **History Architecture**: Migrated from Thunder Client-style deduplication to Postman-style execution ledger. Every Send creates a new immutable history entry.
- **History Limit**: Increased from 50 to 100 entries.

### Added
- **Source Tracking**: History entries now track their origin (scratch, collection, or history replay).
- **Automatic Migration**: Existing history entries are automatically converted to the new format.

### Removed
- **History Rename**: Removed ability to rename history entries (immutability by design).

## [0.6.0] - 2025-01-13

### Changed
- **Codebase Refactor**: Extracted command handlers to dedicated files in `src/extension/commands/` for better maintainability.
- **Message Protocol**: Added typed message definitions in `src/shared/messages.ts` for type-safe extension ↔ webview communication.
- **Handler Pattern**: Replaced switch statements with handler maps in `SidebarProvider` and `RequestPanelManager`.
- **Extension Entry Point**: Simplified `extension.ts` from ~440 lines to ~50 lines.

### Added
- **Save Button**: Added save button to the request panel URL bar for saving requests to collections.
- **Keyboard Shortcut**: Added Ctrl+S / Cmd+S shortcut to save requests.

### Fixed
- **Collection Save**: Ensured `type: 'request'` is set when saving requests to collections.

## [0.5.3] - 2026-01-11

### Changed
- **Accessibility:** Body panel — keyboard activation (Space/Enter) and visible focus styles for body-type options.

### Fixed
- **UI:** Corrected raw-type dropdown border CSS variable to use `--vscode-dropdown-border`.

## [0.5.2] - 2026-01-09

### Changed
- **URL Bar UI Improvements**: Enhanced the visual design of the URL bar with improved spacing, sizing, and alignment.
- **Method Selector Styling**: Added custom SVG arrow to the method selector dropdown with proper spacing.
- **Environment Selector Fixed Width**: Set a fixed width for the environment selector to prevent resizing with long environment names.
- **Input Box Readability**: Improved text readability in the URL input box with adjusted padding, font size, and line height.
- **Toggle Icon Update**: Changed the layout toggle icon to a three-box design representing two-pane/single-pane layouts with transparent borders.

## [0.5.1] - 2026-01-07

### Changed
- **Body Panel Improvements**: Enhanced layout and usability of the request body panel.
- **Default Raw Type**: JSON is now the default selection for raw body types.
- **Dropdown Positioning**: Moved raw type dropdown to the top right of the editor area for better UX.
- **UI Polish**: Removed unnecessary borders, improved centering, and fixed layout shifts.

### Fixed
- **Layout Stability**: Eliminated subtle movements and overlaps in the body panel when switching modes or resizing.
- **Responsive Design**: Radio buttons now scroll horizontally without text wrapping on narrow panels.

## [0.5.0] - 2026-01-06

### Added
- **Request Body Support**: Full support for `none`, `raw` (text, JSON, HTML, etc.), `form-data`, and `x-www-form-urlencoded` body types.
- **Tabular Body Editor**: Postman-consistent tabular editor for `form-data` and `url-encoded` bodies.
- **Improved Request Engine**: Native encoding for multipart and url-encoded bodies.

### Fixed
- **Backward Compatibility**: Automatically handle and migrate collections/history from older versions that do not have body definitions.

## [0.4.0] - 2026-01-06

### Added
- **Postman Support**: Full support for importing and exporting Postman Collection v2.1 format.
- **Authentication Persistence**: Added mapping for Basic, Bearer, and API Key authentication during Postman import/export.
- **Improved URL Parsing**: Better handling of ports and query parameters during collection portability.

### Fixed
- Fixed a bug where custom ports were lost during collection export.
- Resolved "Missing name" errors when importing standard Postman collections.


## [0.3.0] - 2026-01-04

### Changed
- **Architectural Overhaul**: Complete refactor of the core request engine for better performance and stability.
- **Public Repository**: Project is now open source! Issues have been moved to the main repository.

### Added
- **New Logo**: Updated branding.
- **Enhanced Type Safety**: Strict null checks and better type definitions across the extension and webview.
- **Improved UI/UX**: Polished sidebar interactions and response view layout.

## [0.2.0] - 2025-12-24

### Added
- **Enhanced Response View**: Introduced a tabbed interface with "Response" and "Headers" tabs.
- **Auto-Formatting**: JSON responses are now automatically formatted and syntax-highlighted.
- **Editor Experience**: Response area features line numbers and is selectable for easy copying.
- **Response Headers**: Dedicated tab to view all response headers in a structured table.
- **Professional Status Bar**: Status, Size, and Time are always visible with placeholders.

### Removed
- Removed the manual "Format" button as formatting is now automatic.

## [0.1.0] - 2025-12-19

### Added
- **Core HTTP Features**: GET, POST, PUT, PATCH, DELETE, HEAD, and OPTIONS support.
- **Authentication**: Native support for Bearer Token, Basic Auth, and API Key.
- **Collections**: Sidebar treeview for organizing requests into folders.
- **Environments**: Variable substitution (e.g., `{{baseUrl}}`) and quick switcher.
- **History**: Automatic history tracking for all sent requests.
- **Layouts**: Choice between Single-Pane and Two-Pane views.
- **Privacy**: Local-first storage with no telemetry or external tracking.

### Fixed
- Fixed real-time environment sync in open request panels.
- Resolved vertical scrolling issues in the response pane.
- Aligned treeview indentation by standardizing on VS Code Product Icons.
- Improved "New User" flow with proactive collection creation prompts.
- Fixed button visibility across all VS Code themes (light/dark mode).
