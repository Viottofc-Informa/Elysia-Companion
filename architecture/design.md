---
type: Architecture
title: Elysia Companion - Design Decisions
description: Architecture Decision Records (ADRs) and design rationale
tags:
  - architecture
  - design
  - adr
  - decisions
generated: { by: "human:viottof", at: '2026-12-10T00:00:00Z' }
status: stable
---

# Elysia Companion — Architecture Design

## Architecture Decision Records (ADRs)

---

## ADR-001: Use VS Code Extension API

### Status
✅ Accepted

### Context
Need to integrate Elysia monitoring into developer workflow.

### Decision
Build as VS Code extension using the Extension API.

### Consequences
- **Pros:**
  - Native integration with editor
  - Status bar API for persistent display
  - Webview API for custom dashboards
  - Command palette integration
- **Cons:**
  - VS Code specific (not portable to other editors)
  - Requires TypeScript/JavaScript knowledge

---

## ADR-002: Use spawn/exec for CLI Communication

### Status
✅ Accepted (with modifications)

### Context
Need to execute `elysia-code` CLI commands from the extension.

### Decision
Use `child_process.spawn()` for streaming output, `execAsync` for simple commands.

### Evolution
Initially used only `spawn()`, but discovered argument parsing issues with model names containing special characters. Added `execAsync` specifically for `changeModel()` command.

### Consequences
- **Pros:**
  - `spawn`: Real-time output capture
  - `exec`: Better shell integration for quoted arguments
- **Cons:**
  - `spawn`: Manual argument parsing error-prone
  - `exec`: Buffer size limitations (not an issue here)

### Pattern
```typescript
// Streaming/long-running → spawn
executeCommand('elysia-code --config')

// Simple/quoted arguments → exec
execAsync('elysia-code --model "zai.glm-5"')
```

---

## ADR-003: WebView for Dashboard

### Status
✅ Accepted

### Context
Need rich UI for dashboard (progress bars, buttons, model dropdown).

### Decision
Use VS Code Webview API instead of native panels.

### Consequences
- **Pros:**
  - Full HTML/CSS/JS control
  - Matches VS Code theme via CSS variables
  - Can embed interactive elements (buttons, dropdowns)
- **Cons:**
  - Requires bi-directional message passing
  - No direct access to VS Code APIs from WebView

### Implementation
See `src/detailsPanel.ts` for Webview ↔ Extension communication pattern.

---

## ADR-004: Lighthouse Color Thresholds

### Status
✅ Accepted

### Context
Original thresholds (75%/90%) didn't match actual usage patterns.

### Decision
Changed to 45% / 85% thresholds based on data.

### Rationale
- At 45%, user has consumed less than half — fits "warning" definition
- At 85%, only 15% remains — early critical warning
- Original 75% left too little reaction time before hitting limits

### Visual Design
- 🟢 Green: < 45% — Healthy, continue normal usage
- 🟡 Yellow: 45-85% — Monitor carefully, consider efficiency
- 🔴 Red: > 85% — Critical, reduce usage or request increase

---

## ADR-005: Normalized String Matching

### Status
✅ Accepted

### Context
Elysia CLI output has inconsistent formatting (two spaces, special characters, Unicode arrows).

### Decision
Normalize output before pattern matching:
```typescript
const normalized = output
  .toLowerCase()
  .replace(/\s+/g, ' ');  // Collapse multiple spaces
```

### Consequences
- **Pros:**
  - Matches despite CLI formatting quirks
  - Case-insensitive (handles "OK" and "ok")
- **Cons:**
  - Slightly more processing (negligible)
  - Must test against actual CLI output

### Usage
Applied in `restartCompression()` and `changeModel()` verification.

---

## ADR-006: Configuration via VS Code Settings

### Status
✅ Accepted

### Context
Users need to configure CLI path, thresholds, refresh intervals.

### Decision
Use VS Code `settings.json` with `contributes.configuration` in `package.json`.

### Consequences
- **Pros:**
  - Native VS Code settings UI
  - User-level and workspace-level settings
  - Type validation via JSON schema
- **Cons:**
  - Requires extension reload for some changes

---

## ADR-007: Commands must be declared in package.json

### Status
✅ Accepted

### Context
A new command, `elysiaUsage.showCompressionDetails`, was registered in `extension.ts` via
`vscode.commands.registerCommand()` and assigned to the Compression status bar item through
`compressionStatusItem.command`. The item rendered correctly but was **not selectable** — no
hover highlight and no click handler — while the Usage item behaved normally.

### Root Cause
The command was never declared in `package.json` under `contributes.commands`. VS Code resolves a
status bar item's `command` against the extension manifest; an undeclared command leaves the item
inert. It also never appears in the Command Palette.

The same defect affected `elysiaUsage.togglePrivateMode`, which had been registered in code since
the private-mode feature shipped.

### Decision
Every command must be declared in **both** places:

1. `package.json` → `contributes.commands` — declaration (title, category, icon)
2. `extension.ts` → `vscode.commands.registerCommand()` — implementation

### Consequences
- **Pros:**
  - Status bar items become clickable with proper hover feedback
  - Commands appear in the Command Palette with icon and category
  - Contributions can be surfaced in `menus`, `keybindings`, and UI without extra wiring
- **Cons:**
  - Two places to keep in sync for every new command
  - Failures are silent — no error is raised for an undeclared command

### Checklist
When adding a command:

- [ ] Add an entry to `contributes.commands` in `package.json` (command ID, title, category, icon)
- [ ] Register the handler in `extension.ts`
- [ ] If assigned to a status bar item, verify it becomes clickable after reload
- [ ] Verify it appears in the Command Palette (`Ctrl+Shift+P`)

---

## ADR-008: Plugin state lives in `~/.claude/settings.json`, edited directly

### Status
✅ Accepted

### Context
elysia-code installs four plugins (`tracing`, `shunt`, `caveman`, `ponytail`) whose
on/off state is driven by the `env` block of `~/.claude/settings.json`, not by the
Elysia CLI. Users had to hand-edit that JSON and restart Claude Code to toggle
Caveman (`CAVEMAN_DEFAULT_MODE`) or Ponytail (`PONYTAIL_DEFAULT_MODE`).

### Decision
A new **Plugins** tab in the dashboard edits the `env` block directly via a new
`SettingsService` (`src/settingsService.ts`), resolving the path with `os.homedir()`.

- **Controllable:** Caveman (`caveman`/`manual`/`off`), Ponytail (`lite`/`full`/`ultra`/`off`).
- **Read-only:** Tracing and Shunt. Shunt has no off switch (the CLI re-installs it
  and re-populates `SHUNT_*` vars on update). Tracing is governance telemetry; the
  user opted to display both as managed badges rather than expose a toggle.
- **Writes are atomic** (temp file + rename); a corrupt/unparseable settings.json is
  never overwritten.
- Only the two `*_DEFAULT_MODE` keys are written; all other keys (tokens, certs,
  LangSmith) are preserved.

### Consequences
- **Pros:**
  - No CLI dependency for plugin state — works even when the CLI is mid-update
  - Atomic write avoids corrupting a file that holds credentials
- **Cons:**
  - The extension and `elysia-code --update` both write the same file; the CLI may
    overwrite the env block on update (documented; UI shows a restart banner)
  - Changes require a Claude Code restart, which the extension (a VS Code process)
    cannot perform — it surfaces a "Restart Claude Code" banner instead

### Restart semantics
Plugin changes only apply after the local Elysia / Claude Code session restarts.
In the Informa environment that restart is performed by restarting the compression
proxy (`elysia-code --compression-restart`, which runs disable+enable internally;
the legacy `--compression-disable` flag is being removed) and re-entering Claude Code. The Plugins tab therefore reuses the existing
`elysiaUsage.restartCompression` command (the same one behind the Usage tab's
Restart button) via a **Restart** button on the post-save banner. The extension
does not — and need not — kill the Claude Code process directly.

---

## ADR-009: Model metadata is a curated catalog in the extension, not read from the CLI

### Status
⛔ **Superseded by [ADR-010](#adr-010-models-json-is-the-source-of-truth-for-per-model-numbers) (2026-12-10)** — the CLI has since shipped the flag this ADR named as the durable fix. Kept for the reasoning trail.

### Context

The Usage tab's model dropdown listed bare model IDs — `kimi-k3`, `gpt-5-4` — giving
a user no way to judge cost or capability without leaving VS Code for
`pilots.ai.informa.com/elysia-code/`.

Surfacing that information required knowing where it could come from. Investigation
of `elysia-code.py` 0.3.12 showed:

| Data | In CLI model? | Exposed for all models? |
|------|---------------|-------------------------|
| Model IDs (`ALLOWED_MODELS`) | ✅ | ✅ via `--models` |
| Context / auto-compact (`MODEL_CONTEXT_LIMITS`) | ✅ | ❌ active model only, via `--config` |
| Pricing (`MODEL_COSTS`) | ✅ | ❌ active model only, via `--config` |
| "Best for" description | ❌ | ❌ not in the CLI at all |

No CLI flag returns the full table. The descriptions exist only as site curation.

### Decision

Curate per-model metadata in a new `src/modelCatalog.ts`, and keep `--models` as the
source of the model *list*. The catalog is pre-rendered into the webview as a
serialisable view model.

Three alternatives were considered and rejected (see below): reading the CLI's Python
constants at runtime, adding a `--models --json` flag upstream, and adding that flag
now with a catalog as an interim measure.

### Consequences

- ✅ Metadata available offline; no coupling to the CLI's internal file layout
- ✅ Model list stays live — a model added to the gateway still appears and is selectable
- ✅ Formatting lives in one place (TypeScript), not duplicated in webview JS
- ⚠️ Catalog can drift from the gateway; requires manual review when models change
- ⚠️ Pricing shown is the site's table, not a live billing rate
- 📌 Mitigations: models absent from the catalog degrade to name-only rather than
  breaking; the dropdown footer states the source URL and verification date so the
  data is not mistaken for live output; `spec.md` records the transcription

### Rejected alternatives

**Read `elysia-code.py` constants at runtime** — would stay in sync automatically, but
couples the extension to another tool's private internals. A rename of
`MODEL_COSTS` would break the selector, and the "Best for" text would still need
curation, so the sync would be partial at best.

**Add `--models --json` to the CLI first** — the durable fix, and the CLI already has a
precedent (`--compression-stats --json`). Rejected as the *immediate* path because it
blocks this redesign on an upstream release. The catalog view model is shaped so the
source can be swapped for CLI JSON later without touching the UI or the types.
**This is what eventually happened — see ADR-010.**

**Add the flag now, catalog as interim** — rejected as speculative architecture. Adds
an indirection layer today for a CLI change that may or may not be prioritised; the
swap is a one-function change whenever it does land.

### Outcome

The predicted "one-function change" held: the swap in ADR-010 replaced the numeric
table without touching the webview's rendering, the tooltip geometry, or the
global-scope handler contract. The catalog survived as the source of the prose it
had always been uniquely responsible for.

---

## ADR-010: `--models-json` is the source of truth for per-model numbers

### Status
✅ Accepted (2026-12-10) — supersedes ADR-009

### Context

CLI 0.3.13 changed `--models` from one bare id per line to **five lines per model**
and replaced the `← active` marker with a `[default, active]` tag. The extension's
line-based parser did not know that, and returned **72 "models"** — including the
literal ids `Context`, `Auto`, `Input`, `Output` and `Price` — with
`activeModel: 'unknown'`. A user saw parser output rendered as selectable models.

The same release added `--models-json`, reporting `context_tokens`,
`auto_compact_tokens`, `input_usd_per_1m`, `output_usd_per_1m` and the
`default`/`active` flags **for every model** — everything ADR-009 had to curate.

### Decision

1. Read `--models-json` and `JSON.parse` it. Delete the line parser entirely rather
   than teaching it the new text format: the JSON keys are a contract, whereas the
   text layout is presentation and had just broken us once.
2. **Delete the numeric catalog.** Context and pricing are no longer transcribed
   into `modelCatalog.ts`. The catalog keeps only `label` and `bestFor`, which the
   CLI genuinely does not provide.
3. Keep parsing and formatting in `modelCatalog.ts`, which imports nothing from
   `vscode`, so the whole data path is testable without an Extension Host.
4. Fix `parseConfigOutput`'s `Status` handling in the same change — see below.

### Consequences

- ✅ Model numbers are live and cannot drift from the gateway
- ✅ A shape change fails the test suite instead of silently producing garbage rows
- ✅ The `hasOwnProperty` lookup and its prototype-key bug class are gone: rows are
  resolved objects built in the extension, not ids looked up in a global map
- ✅ `amazon.ergo-1.0`, present on the gateway but missing from the curated catalog,
  now appears with correct metadata — the drift ADR-009 warned about had already happened
- ⚠️ **Requires CLI 0.3.13+.** Older CLIs have no `--models-json`; the command fails
  and the dropdown shows its "Failed to load models" state. Accepted: the gateway and
  the CLI are updated together in this environment
- ⚠️ Tiered pricing (haiku) loses its explicit `100K` threshold, which the JSON does
  not carry; the tooltip uses generic `(short prompt)` / `(long prompt)` wording
  rather than curating a number that could silently go stale

### The `Status` defect, fixed alongside

`parseConfigOutput` matched `Status` with a last-match-wins prefix test. CLI 0.3.13
prints `Status : Active` in the Usage block and `Status : enabled` in the Compression
block, so the Configuration card and the status-bar tooltip showed `enabled`. The
parser is now section-aware and accepts `Status` only inside `Usage`. This was a
pre-existing latent bug — the second `Status` line only had to appear for it to bite
— and it was in the same function being touched for an unrelated reason.

---

## Rejected Alternatives

### ❌ TreeView for Model Selector
Initially planned to use VS Code TreeView API for model selection. Rejected because Webview offers more flexible styling and easier interaction patterns.

### ❌ WebSocket for Live Updates
Considered WebSocket connection to Elysia service for real-time updates. Rejected because `elysia-code` doesn't expose WebSocket API; polling every 5 minutes sufficient.

### ❌ Separate Backend Service
Considered building Node.js backend to wrap CLI. Rejected as unnecessary overhead; direct CLI execution sufficient.

---

## Technical Standards

### Language
- **TypeScript** — Primary language
- **ES2022** — Target for compiled output

### Libraries
- `child_process` — CLI communication
- `vscode` — Extension API

### Patterns
- **Service Pattern**: `ElysiaService` encapsulates all CLI logic
- **Manager Pattern**: `StatusBarManager` handles UI lifecycle
- **Panel Pattern**: `DetailsPanel` for Webview management
- **Declared Command Pattern**: every command ID exists in both `package.json` and `extension.ts` (ADR-007)

### CLI Output Parsing

| Command | Format | Parser |
|---------|--------|--------|
| `--config` | Line-based key/value, sectioned | `parseConfigOutput()` — regex per line, section-aware for repeated labels |
| `--models-json` | JSON | `parseModelsJson()` — `JSON.parse`, typed, never throws |
| `--compression-stats --json` | JSON | `parseCompressionStats()` — `JSON.parse`, flatten nested, discard unused keys |

`parseModelsJson` and the model formatters live in `modelCatalog.ts` (no `vscode`
import) so `tests/model_data.js` can test the data path with a plain `require`.
`parseConfigOutput` remains a private method; its test reaches it through the
prototype with a stubbed output channel.

---

## Future Considerations

### Potential ADRs

#### ADR-TBD: Support Multiple Workspaces
Consider supporting multiple Elysia workspaces simultaneously.

#### ADR-TBD: Usage History Graph
Consider adding trend charts for usage over time. The CLI's `savings_history` array
(timestamp + cumulative tokens saved) is already returned by `--compression-stats --json`
but currently unused — it would feed a compression savings trend chart directly.

#### ADR-TBD: Marketplace Distribution
Consider publishing to VS Code Marketplace vs. manual `.vsix` distribution.

---

**Last Updated:** 2026-12-10  
**Maintained by:** Informa AI Team
