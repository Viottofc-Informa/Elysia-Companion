# Changelog

All notable changes to the "Elysia Companion" extension will be documented in this file.

## [0.3.3] - 2026-12-10

### Added
- **Live per-model metadata from `elysia-code --models-json`** (requires CLI 0.3.13+).
  Context window, auto-compact threshold and input/output pricing now come from the
  CLI instead of a hand-maintained table, so they cannot drift from the gateway
- **`default` badge** in the model selector, next to the existing `active` badge —
  the gateway default and the model this session runs are different facts
- `amazon.ergo-1.0` now appears with full metadata. It was present on the gateway
  but missing from the curated catalog, so it previously rendered name-only — the
  drift the catalog was always going to suffer
- `tests/model_data.js` — a third test harness covering the CLI data path, and
  `tests/fixtures/` with frozen real CLI 0.3.13 output

### Changed
- **Breaking: requires CLI 0.3.13 or newer.** The model list is read from
  `--models-json`; older CLIs have no such flag and the dropdown shows its
  "Failed to load models" state
- `src/modelCatalog.ts` now holds **prose only** (`label`, `bestFor`). The numeric
  catalog was deleted rather than kept as a fallback — two sources for the same
  number always drift, and the CLI's is the one that is right
- A model absent from the catalog now still shows its **live context and pricing**;
  only the description is missing (previously it lost all metadata)
- Tiered pricing (haiku) shows `(short prompt)` / `(long prompt)` instead of an
  `up to 100K` note: the threshold is not in the CLI's JSON, and curating a copy
  would let it go stale silently
- Test count 58 → 87

### Fixed
- **The model dropdown listed parser garbage.** CLI 0.3.13 changed `--models` from
  one bare id per line to five lines per model and replaced the `← active` marker
  with a `[default, active]` tag. The line-based parser returned **72 "models"** —
  including the literal ids `Context`, `Auto`, `Input`, `Output`, `Price` and
  `Pricing:` — and reported the active model as `unknown`. Parsing is now JSON, and
  `tests/model_data.js` pins the correct result (14 models) so a shape change fails
  the suite instead of reaching the user
- **Configuration card showed `Status: enabled`** instead of `Active`. The parser
  matched `Status` with a last-match-wins prefix test, and the CLI prints a `Status`
  line under both Usage (`Active`) and Compression (`enabled`). The parser is now
  section-aware and reads the Usage block only

### Security
- Removed the `Object.prototype` lookup that the old design needed. Rows are now
  resolved objects built in the extension, so a gateway model named `toString` or
  `__proto__` can no longer reach the prototype chain and render a literal
  `undefined`. The bug class is closed structurally, not just guarded
- Every interpolated display string is escaped, now including the pre-rendered
  ones — `line2` and `bestFor` carry gateway-supplied text at runtime

## [0.3.2] - 2026-11-23

### Added
- **Model metadata in the selector**: every row in the Usage tab's model dropdown now
  shows a second line with context window and pricing (e.g. `262K ctx · $0.95 in / $4.00 out`)
- **`ⓘ` detail tooltip** per model: "best for" description, exact context window,
  auto-compact threshold, and full input/output pricing. Opens on hover and on keyboard
  focus, flips above the row when there is not enough room below, and closes on scroll
- **`src/modelCatalog.ts`**: typed catalog of the 13 gateway models (label, description,
  context, auto-compact, pricing), with formatting helpers
- Provenance footer in the dropdown stating the metadata source and verification date
  (`pilots.ai.informa.com/elysia-code/`, verified 2026-11-23)

### Changed
- Model dropdown `max-height` raised from `300px` to `min(60vh, 520px)` to fit the
  taller two-line rows
- Dropdown footer is now `position: sticky`, so the provenance line stays visible
  in a scrolled list

### Fixed
- **Clicking a model did nothing** (regression found in testing): the row `onclick`
  called `selectModel(availableModels[n])`, but inline attribute handlers are
  compiled in **global** scope and `availableModels` is IIFE-scoped — every click
  threw `ReferenceError` and died silently, leaving no way to change models.
  Handlers now call a `window`-level `selectModelByIndex(n)`. Hover was unaffected
  because it passes literals only.
- **Prototype-key model IDs**: `MODEL_CATALOG[model]` reached `Object.prototype`, so
  a gateway model named `toString`/`constructor`/`__proto__` rendered a literal
  `"undefined"` metadata line and threw in the tooltip instead of degrading to
  name-only. Now guarded with `hasOwnProperty`.
- **Tooltip off-screen in narrow panels**: the left-edge clamp used `Math.min` over
  `innerWidth - tipWidth - 8`, which goes negative below ~300px width and pushed the
  tooltip off-screen. Now clamped low-to-high, with
  `max-width: min(320px, calc(100vw - 16px))`.
- **Packaging leaks**: `.vscodeignore` was letting build scripts (`*.sh`), source maps
  (`out/**/*.map` — the `!out/**` negation re-included files that `**/*.map` had
  excluded), and legacy root-level `mockup-*.html` files into the VSIX. ~11 files /
  ~125 KB removed from the package.

### Security
- Model IDs are no longer interpolated into inline handler string literals. HTML
  entities are decoded before an attribute compiles as JS, so an ID containing `'`
  could previously break out of the string. Handlers now carry only a numeric row
  index and resolve the ID at call time.

### Technical
- `PriceTier` models prompt-length-conditional pricing explicitly; `claude-haiku-5-5` is
  the only tiered model (short rate in the list, both ranges in the tooltip)
- The catalog is pre-rendered to a serialisable view model and embedded in the webview,
  keeping all formatting in TypeScript rather than duplicated in browser JS
- A model returned by `--models` but absent from the catalog still renders and stays
  selectable, with no second line and no `ⓘ` — metadata is never fabricated
- ADR-009: model metadata is a curated catalog rather than read from the CLI
  (see `architecture/design.md`)
- Verified by executing the emitted webview JS against a simulated DOM with
  configurable geometry: 44 behavioural checks (rendering, tooltip open/close/flip
  across six viewport sizes and four anchor positions, global-scope handler
  evaluation, unknown-model fallback, hostile model IDs, model-change flow) plus
  14 static checks on the emitted HTML. The suite is mutation-tested.

## [0.3.1] - 2026-11-23

### Added
- **Plugins Tab**: New dashboard tab to manage elysia-code plugins
  - Toggle + level selector for **Caveman** (`caveman`/`manual`/`off`) and **Ponytail** (`lite`/`full`/`ultra`/`off`)
  - **Tracing** and **Shunt** shown as read-only "Managed" badges
  - Post-save banner with a **Restart** button that restarts the Elysia session
- **`SettingsService`** (`src/settingsService.ts`): atomic read/write of `~/.claude/settings.json`; writes only the two `*_DEFAULT_MODE` keys and preserves all others
- New command `elysiaUsage.managePlugins` (opens dashboard on Plugins tab)

### Changed
- **`restartCompression()`** now uses `elysia-code --compression-restart` (atomic disable+enable) with fallback to `--compression-enable`; the legacy `--compression-disable` sequence was removed

### Technical
- ADR-008: plugin state lives in `~/.claude/settings.json`, edited directly (see `architecture/design.md`)

## [0.2.1] - 2026-10-20

### Added
- **CLI v0.3.10 Compatibility**: Full support for new `--config` output fields
- **Model Information Card**: New section in Usage tab displaying:
  - Context Window (e.g., "1048576 tokens")
  - Auto-Compact threshold (e.g., "900000 tokens")
  - Input/Output pricing per 1M tokens (e.g., "$3.30 USD / $16.50 USD")
- **Quota Information**: Reset frequency and expiry date in Configuration section
- **Compression Log Path**: New card displaying log file location when available

### Changed
- **Model Information position**: Moved below Usage Summary for better logical flow
- **Interface updates**: `ElysiaConfig` now includes 7 optional new fields (backwards compatible)

### Technical
- Extended `ElysiaConfig` interface with optional fields: `context`, `autoCompact`, `inputPrice`, `outputPrice`, `resets`, `expires`, `compressionLog`
- Added parsing logic in `parseConfigOutput()` for all new CLI fields
- Updated `detailsPanel.ts` with conditional display of new Model Information section

---

## [0.2.0] - 2026-10-09

### Added
- **Compression Stats Tab**: New dedicated tab showing detailed compression metrics from `elysia-code --compression-stats --json`
- **Session Savings Display**: Real-time tokens and USD saved in current session
- **Lifetime Savings Display**: Historical cumulative tokens (32M+) and USD ($37+) saved
- **Top Projects Table**: Collapsible table showing top 5 projects by tokens saved with request counts and savings percentages
- **Top Models Table**: Collapsible table showing top 5 models with compression efficiency
- **Recent Requests Cards**: Last 5 requests with detailed metrics (original → optimized → saved tokens)
- **Compression Status Bar Item**: Clicking it opens the dashboard directly on the Compression tab
- **Build Scripts**: Added `build-and-package.ps1`, `build-and-package.cmd`, `build-release.ps1`, `build-release.sh` for easy VSIX generation
- **Versioned VSIX**: Package committed to `releases/` for direct download from GitHub

### Changed
- **Dashboard Redesign**: Split into 2 tabs: **Usage** (model, usage, config, actions) and **Compression** (stats, projects, models, requests)
- **Tab Navigation**: Added tab bar for easy switching between Usage and Compression
- **Model Selector**: Kept at top of **Usage tab** for easy access
- **Actions**: Available in both tabs (Refresh, Restart, Settings in Usage; Refresh Stats, Restart in Compression)

### Fixed
- **Compression status bar item not clickable** (ADR-007): The commands `elysiaUsage.showCompressionDetails` and `elysiaUsage.togglePrivateMode` were registered in code but missing from `package.json` → `contributes.commands`. VS Code requires the manifest declaration to make a status bar item interactive. Both are now declared.

### Technical
- New interfaces: `CompressionStats`, `CompressionSession`, `CompressionLifetime`, `ProjectStats`, `ModelStats`, `RecentRequest`
- New service method: `fetchCompressionStats()` with JSON parsing
- `DetailsPanel.show()` accepts an optional `initialTab: 'usage' | 'compression'` parameter
- New WebView messages: `switchTab` (extension → webview), `loadCompressionStats` (webview → extension)
- Helper functions: `formatNumber()` (K/M), `formatTime()` for better readability
- Version bump: 0.1.0 → 0.2.0

---

## [0.1.0] - 2026-07-30

### Added
- **Private Mode Toggle**: Click status bar lock icon or dashboard button to toggle between Standard (🔓) and Private (🔒) modes
- **Informa Design System**: Full redesign with official Informa colors, typography (Aleo + Open Sans), and spacing
- **Dual Theme Support**: Complete Light & Dark mode with proper Informa color palette
- **Enhanced Management Panel**: Renamed from "Elysia Usage Dashboard" to "Elysia-Code Management Panel"
- **Improved Status Badges**: Visual indicators with colored dots for Healthy (🟢), Warning (🟡), Critical (🔴)
- **Better Action Buttons**: Restart, Refresh, and Settings buttons with Informa brand colors
- **Auto-refresh Panel**: Dashboard updates automatically after mode changes
- **Design Mockups**: Added standalone HTML mockups for UI review (light + dark)

### Changed
- Updated thresholds: Warning 45%, Critical 85% (based on Informa usage patterns)
- Improved button contrast for better accessibility
- Enhanced model selector dropdown styling
- Unified visual language across all components

### Fixed
- Private Mode button now refreshes panel after toggle
- Text contrast on action buttons in both themes
- Consistent icon sizing and spacing

---

## [0.1.0] - 2026-07-27 (Initial)

### Added
- Initial release
- Status bar item showing Elysia usage ($X.XX / Percentage%)
- Auto-refresh every 5 minutes
- Color-coded status indicators (Green/Yellow/Red)
- Detailed usage dashboard with visual progress bar
- Configurable warning (75%) and critical (90%) thresholds
- Toggle display options for dollar amount and percentage
- Manual refresh command
- Settings integration
- Support for custom elysia-code executable path

## Features

- Real-time usage tracking from `elysia-code --config`
- Visual progress bar in dashboard view
- Remaining budget calculation
- Elysia configuration display (version, model, workspace)
- Error handling with visual indicators
- Auto-refresh with configurable interval
