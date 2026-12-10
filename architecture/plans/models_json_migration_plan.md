---
type: Plan
title: Models JSON Migration — CLI 0.3.13 live model metadata
description: BLAST plan to consume `elysia-code --models-json`, shrink the curated catalog to prose, and fix the Status parser
tags:
  - elysia
  - model-selector
  - cli-parsing
  - plan
  - blast
generated: { by: "human:viottof", at: '2026-12-10T00:00:00Z' }
status: draft
---

# Models JSON Migration — BLAST Plan

> **Target release:** v0.3.3 · **CLI version:** 0.3.13 · **Supersedes:** ADR-009

## 1. Blueprint (North Star)

### 1.1 Outcome

The model dropdown lists the **actual gateway models** with live context and pricing,
instead of 72 rows of parser garbage. Per-model numbers come from the CLI instead of
a hand-maintained table, so they cannot drift from the gateway.

### 1.2 Problem statement (measured, not assumed)

`elysia-code --models` changed shape in 0.3.13: from one bare id per line to **five
lines per model**, tagging `[default, active]` instead of appending `← active`.
`parseModelsOutput()` still assumes the old shape. Run against real CLI output:

| Metric | Value |
|--------|-------|
| Rows returned | **72** (expected 14) |
| Garbage rows | **58** — `Context`, `Auto`, `Input`, `Output`, `Price`, `Pricing:` |
| `activeModel` | `"unknown"` — no `← active` marker exists any more |

Separately, `parseConfigOutput()` captures `Status` last-match-wins across the whole
output. CLI 0.3.13 prints `Status : Active` (Usage block) then `Status : enabled`
(Compression block), so the Configuration card and status-bar tooltip show
`enabled` instead of `Active`.

### 1.3 New capability — `--models-json`

CLI 0.3.13 adds `--models-json`, machine-readable output of the same table:

```json
{ "version": "0.3.13",
  "models": [
    { "id": "deepseek-v4.1-flash", "default": true, "active": true,
      "context_tokens": 1048576, "auto_compact_tokens": 900000,
      "input_usd_per_1m": "$0.37", "output_usd_per_1m": "$1.50" }
  ] }
```

Verified against the live CLI (14 models, no BOM, stdout is pure JSON — warnings go
to stderr). **Prices are strings**, not numbers, because `claude-haiku-5-5` is tiered:
`"$0.11 / $0.55"` is short/long-prompt. The **tier threshold (100K) is not in the
JSON** — the CLI hardcodes it only in human-readable text.

This is exactly the swap ADR-009 anticipated and deferred: *"the swap is a
one-function change whenever it does land."*

### 1.4 Decisions (locked with user)

| # | Decision | Rationale |
|---|----------|-----------|
| D1 | `--models-json` is the **single source of truth for per-model numbers** | Zero divergence; the catalog's numeric table is deleted, not kept as fallback |
| D2 | Catalog shrinks to **prose only** (`label`, `bestFor`) — the two things the CLI genuinely does not have | Own-property keyed lookup disappears; a model absent from the catalog still shows live numbers |
| D3 | The `Status` parser bug is **fixed in this change** | Same parser, same PR, one line of intent |
| D4 | **Tier threshold is dropped** from the UI | Wording becomes `(short prompt)` / `(long prompt)`. A future tiered model works with no code change; no curated threshold map |
| D5 | "Model Information" card keeps reading `--config` | It describes the *active* model, and `--config` is already fetched |
| D6 | `default` badge added beside `active` | The CLI surfaces it; one model has it |

---

## 2. Architecture

### 2.1 Data flow (after)

```
CLI: elysia-code --models-json
  ↓  (stdout only — never stdout || stderr)
parseModelsJson()            [modelCatalog.ts — pure, no vscode]
  ↓  ModelsResponse { models: ModelInfo[], active: string | null }
buildModelViews()            [modelCatalog.ts — pure]
  ↓  ModelView[]  (pre-rendered display strings)
extension postMessage { type: 'modelsLoaded', models: ModelView[], activeModel }
  ↓
Webview displayModels()      — renders rows, never formats
```

The formatting invariant is preserved: **all formatting stays in TypeScript**, and the
webview receives finished strings. Because the numbers now arrive at runtime rather
than build time, the old build-time `MODEL_CATALOG` blob injection is removed.

### 2.2 Why parsing moves into `modelCatalog.ts`

`modelCatalog.ts` imports nothing from `vscode`. Putting the price parser, the JSON
parser, and the view builder there makes the **entire data path unit-testable with a
plain `require`** — no Extension Host, no `vscode` module stub. That is what lets the
"72 rows of garbage" regression be pinned as a test instead of a memory.

The file's role widens from "curated catalog" to "model data + formatting"; its header
comment is rewritten to say so.

### 2.3 Type shapes

```typescript
/** USD per 1M tokens. `short === long` when the model has a single rate. */
interface ModelPrice {
  short: number;
  long: number;
  /** True when the CLI reported two rates (prompt-length conditional). */
  isTiered: boolean;
}

/** One model as reported by `--models-json`. */
interface ModelInfo {
  id: string;
  isDefault: boolean;
  isActive: boolean;
  contextTokens: number | null;      // null when the CLI omits or nulls the limit
  autoCompactTokens: number | null;
  input: ModelPrice | null;          // null when unparseable — degrades, never fabricates
  output: ModelPrice | null;
}

interface ModelsResponse {
  version: string;
  models: ModelInfo[];
  /** null when no model carries the `active` flag. Not the string 'unknown'. */
  active: string | null;
}

/** Fully-rendered, serialisable row. Safe to postMessage. */
interface ModelView {
  id: string;
  label: string;          // catalog prose, else the raw id
  isActive: boolean;
  isDefault: boolean;
  line2: string | null;   // null when no numbers are available
  hasTip: boolean;        // false when nothing to show in the tooltip
  bestFor: string | null;
  contextText: string | null;
  autoCompactText: string | null;
  inputLines: string[];
  outputLines: string[];
}
```

### 2.4 Parsing rules

**Price string → `ModelPrice`:**
- `"$0.37"` → `{ short: 0.37, long: 0.37, isTiered: false }`
- `"$0.11 / $0.55"` → `{ short: 0.11, long: 0.55, isTiered: true }`
- `""` / `null` / anything unparseable → `null` (absent data renders as absent)

**`Status` — section-aware.** Track the current section header (`Elysia Config`,
`Usage`, `Compression`) and accept `Status` **only inside `Usage`**. Also make
`status` optional: when the usage fetch fails the CLI prints no `Status` line at all,
so the UI falls back to `Unknown` rather than the literal string `undefined`.

**Fixture pinning:** a frozen copy of real CLI 0.3.13 output is committed as a test
fixture, so the parser is verified against the real shape, not a hand-written mirror.

---

## 3. Files

| File | Change |
|------|--------|
| `src/modelCatalog.ts` | **Rewrite.** Drop the numeric table, `PriceTier`, `getModelMeta`, `buildCatalogView`. Add `parsePrice`, `parseModelsJson`, `buildModelViews`, `ModelView`. Keep + adapt formatters. Now tier-agnostic (no threshold). |
| `src/elysiaService.ts` | `getModels()` runs `--models-json`, parses stdout via `parseModelsJson`. Fix `Status` section parsing. `status?: string`. Delete `parseModelsOutput`. |
| `src/detailsPanel.ts` | Remove `catalogJson` injection and `MODEL_CATALOG`/`lookupMeta`. `modelsLoaded` carries `ModelView[]`. Rows render from views; add `default` badge. `availableModels: ModelView[]`. |
| `src/extension.ts` | `elysiaUsage.getModels` return type. |
| `src/statusBarManager.ts` | `Status` fallback. |
| `tests/fixtures/models_0.3.13.json` | **New.** Frozen real CLI output — the regression pin. |
| `tests/model_data.js` | **New harness.** Pure-function tests over the fixture. |
| `tests/run_all.js` | Register the new harness. |
| `tests/emit_html.js` | Replace the 2 catalog checks with view-payload checks. |
| `tests/dom_sim.js` | `MODELS` becomes `ModelView[]`; prototype-key checks replaced. |
| `tests/make_preview.js` | Feed `ModelView[]`. |
| docs | `spec.md`, `design.md` (ADR-009 superseded + ADR-010), `CLAUDE.md`, `index.md`, `README.md`, `CHANGELOG.md`, `RELEASE_NOTES.md`, `SETUP_GUIDE.md`, `log.md` |
| `package.json` | 0.3.2 → 0.3.3 |

### 3.1 Webview invariants — what survives

| Invariant | Status |
|-----------|--------|
| Fetch-time own-property lookup (`hasOwnProperty`) | **Obsolete** — structured out. Rows index an array we built; an id named `toString` is inert data. The prototype-key bug class cannot recur. |
| Inline handlers receive the row **index**, never the id | **Keep.** Ids still come from the gateway and can still contain quotes. |
| `escapeHtml` on every interpolated string | **Keep, and widen** — `line2`/`bestFor` now arrive at runtime. |
| Formatting lives in TypeScript | **Keep.** Views arrive pre-rendered. |
| Build-time `</` escaping | **Obsolete** for the catalog blob. `postMessage` is a structured channel, not HTML — no `</script>` risk. Tooltip `innerHTML` escaping still applies. |
| IIFE-scope trap for inline handlers | **Keep.** Unchanged. |

---

## 4. Test Plan (TDD — failing test first)

Order matters: step 1 must fail against today's code before any implementation.

### 4.1 New harness `tests/model_data.js` (pure, no `vscode`)

1. **The regression pin** — `parseModelsJson(fixture)` returns **exactly 14** models,
   zero ids in `{Context, Auto, Input, Output, Price, Pricing:}`, and
   `active === 'deepseek-v4.1-flash'`. *Fails today: 72 rows.*
2. `parsePrice('$0.37')` → flat; `parsePrice('$0.11 / $0.55')` → tiered; garbage → `null`.
3. `parseModelsJson` tolerates `context_tokens: null` without throwing.
4. `parseModelsJson` on malformed JSON returns an empty result rather than throwing.
5. `buildModelViews` renders `line2` for a flat model and a tiered model, and drops
   the threshold wording (no `100K` in output).
6. `buildModelViews` on a model with `input: null` yields `line2: null`, `hasTip: false`,
   and never the string `"undefined"`.
7. **Config `Status`** — feeding the real `--config` fixture, `status === 'Active'`
   (not `'enabled'`). *Fails today.*

### 4.2 Existing harnesses — what breaks and its replacement

| Current check | Fate |
|---------------|------|
| `emit_html.js` "catalog injected into webview" | **Delete** — no blob is injected |
| `emit_html.js` "13 catalog entries present" | **Replace** — assert no `MODEL_CATALOG` blob remains, and that the row builder reads view fields |
| `emit_html.js` "no stray unescaped catalog close-tag" | **Delete** — blob gone |
| `dom_sim.js` `MODELS` array of 13 strings | **Replace** — 14 `ModelView` objects from the fixture |
| `dom_sim.js` 6 × prototype-key id checks | **Replace** — 1 check that a hostile id (`toString`) renders inert, proving the class is closed |
| `dom_sim.js` `availableModels` usage (lines ~153, ~166) | **Update** to view objects |
| All tooltip/geometry/click-through checks | **Survive unchanged** — they assert behaviour, not the data source |

`npm test` must stay green with no net loss of coverage over the tooltip, geometry,
and global-scope handler behaviours (the class of bug that shipped in v0.3.2).

---

## 5. Execution

1. **Worktree/branch.** `.claude/worktrees/model-selector-metadata` is a stale,
   already-merged worktree on `feat/model-selector-metadata` (same commit as `main`).
   Prune it, then branch `feat/models-json-v0.3.3` in the main checkout.
2. **TDD.** Write `tests/fixtures/models_0.3.13.json` + `tests/model_data.js` first;
   watch them fail; then implement.
3. **Wire** service → panel → webview.
4. **Update docs** — `spec.md` and `design.md` are contracts, not commentary; ADR-009
   gets a `Superseded by ADR-010` note rather than being deleted, so the reasoning
   trail survives.
5. **Verify** — `npm test`, `npm run compile`, manual check in the Extension Host,
   then package the VSIX.
6. **Append to `log.md`.**

### 5.1 Verify per step

| Step | Check |
|------|-------|
| Fixture + harness | Fails for the right reason before implementation |
| Parser | `model_data.js` green; 14 models, `Active` status |
| Webview | `emit_html.js` + `dom_sim.js` green; tooltip + click behaviour intact |
| Full | `npm test` exits 0; `npm run compile` clean |
| Manual | Dropdown lists 14 models, no garbage rows; active + default badges; suggestions to `amazon.ergo-1.0` present |

---

## 6. Out of scope

- `--config` still drives the Model Information card (D5).
- Backward compatibility with CLI < 0.3.13: **not supported**. The new parser reads
  JSON only. Old CLI → `getModels()` returns empty and the dropdown shows its existing
  "Failed to load models" state. Flagged, not built, per D1.
- `out/pricingData.js` is an orphan local build artifact (no `src` counterpart). Safe
  to delete on the next clean build; no action needed.
- Pre-existing latent risk, noted not fixed: `currentModel = '${config.model}'` at
  [detailsPanel.ts:1733](src/detailsPanel.ts#L1733) interpolates a gateway-supplied id
  into a JS string literal. A model id containing `'` would break the script. Low
  severity (ids are from a controlled list) — worth a follow-up, out of this scope.
