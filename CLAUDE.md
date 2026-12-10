# Elysia Companion — Project Map

> **Project Type:** VS Code Extension  
> **Status:** ✅ Production Ready (v0.3.3)  
> **Last Updated:** 2026-12-10  
> **BLAST Phase:** 5 (Trigger - Deployed)  
> **Repository:** https://github.com/Viottofc-Informa/Elysia-Companion

---

## 1. North Star

### 1.1 Outcome
Enable Elysia users to monitor usage, manage models, control services, and analyze compression savings directly from VS Code without leaving their editor.

### 1.2 Integrations
- **Elysia CLI**: `elysia-code` command-line tool
- **VS Code API**: Status bar, Webview panels, Commands
- **Local System**: Windows/macOS/Linux process execution

### 1.3 Source of Truth
- **Primary**: `elysia-code --config` (live data)
- **Models**: `elysia-code --models-json` (available models, with context + pricing)
- **Compression**: `elysia-code --compression-stats --json` (detailed metrics)
- **Settings**: VS Code `settings.json`

### 1.4 Delivery
- **Package**: `.vsix` file — versioned in `releases/` and downloadable from GitHub
- **Marketplace**: VS Code Extension Marketplace (future)
- **Dashboard**: Webview panel embedded in VS Code (3 tabs)

### 1.5 Behavioral Rules
- Never block the editor (async operations)
- Graceful degradation (show error states, not crashes)
- Respect user settings (configurable paths)
- Auto-recovery (try default paths if configured fails)

---

## 2. Data Schema

### 2.1 Extension Configuration (Input)

```json
{
  "elysiaUsage": {
    "enableTracking": true,
    "refreshInterval": 300000,
    "warningThreshold": 45,
    "criticalThreshold": 85,
    "showDollarAmount": true,
    "showPercentage": true,
    "elysiaCodePath": "elysia-code"
  }
}
```

### 2.2 Elysia Config (Output)

```typescript
interface ElysiaConfig {
  version: string;           // "0.3.10"
  model: string;             // "kimi-k3"
  isPrivate: boolean;        // false
  workspace: string;         // "ws-inform-1a0500"
  configId: string;          // "pc-defaul-0c6289"
  langSmithEnabled: boolean; // true
  status: string;            // "Active"
  usedAmount: number;        // 64.1131
  totalAmount: number;         // 200.00
  percentage: number;          // 32.1
  isResetState: boolean;       // false
  // v0.3.10+ fields
  context?: string;          // "1048576 tokens"
  autoCompact?: string;      // "900000 tokens"
  inputPrice?: string;       // "$3.30 USD"
  outputPrice?: string;      // "$16.50 USD"
  resets?: string;           // "Monthly"
  expires?: string;          // "2026-12-31"
  compressionLog?: string;   // "C:\Users\...\compression.log"
}
```

### 2.3 Models Response (v0.3.3)

Source: `elysia-code --models-json` — the single source of truth for per-model numbers.

```typescript
interface ModelsResponse {
  version: string;         // "0.3.13"
  models: ModelInfo[];
  active: string | null;   // flagged active model; null when none is — not 'unknown'
}

interface ModelInfo {
  id: string;                     // "deepseek-v4.1-flash"
  isDefault: boolean;             // gateway default (what new sessions get)
  isActive: boolean;              // what this session runs
  contextTokens: number | null;   // 1048576
  autoCompactTokens: number | null;
  input: ModelPrice | null;       // prices are STRINGS in the CLI; parsed here
  output: ModelPrice | null;
}

interface ModelPrice {
  short: number;      // USD per 1M tokens, short prompt
  long: number;       // USD per 1M tokens, long prompt (=== short when untiered)
  isTiered: boolean;  // true only for claude-haiku-5-5 today
}
```

**Invariants:**
- **stdout only.** The CLI routes warnings to stderr so this output stays parseable.
- **Never line-parse this.** `--models` (the text form) gained four extra lines per
  model in 0.3.13; the old line parser returned 72 "models" including literal
  `Context`/`Input`/`Output` rows. `tests/model_data.js` pins the correct result
  (14 models) against a frozen real fixture.
- **Degrade, never throw.** Malformed JSON yields an empty response.
- **Never `NaN`.** An unparseable price is `null`, which renders as absent — not `$NaN`.
- The tier threshold (100K for haiku) is **not** in the JSON; the UI uses generic
  `(short prompt)` / `(long prompt)` wording rather than curating a stale number.

### 2.4 Compression Stats (Output) — v0.2.0

Source: `elysia-code --compression-stats --json`

```typescript
interface CompressionStats {
  enabled: boolean;                          // true
  port: number;                              // 8787
  mode: string;                              // "cache"
  session: CompressionSession;               // current session metrics
  lifetime: CompressionLifetime;             // all-time metrics
  projects: Record<string, ProjectStats>;    // per-project breakdown
  byModel: Record<string, ModelStats>;       // per-model breakdown
  recentRequests: RecentRequest[];           // last 5 requests
}

interface CompressionSession {
  requests: number;              // 15
  tokensSaved: number;           // 12194
  compressionSavingsUsd: number; // 0.0366
  cacheSavingsUsd: number;       // 0
  totalInputTokens: number;      // 588015
  totalInputCostUsd: number;     // 1.7638
  savingsPercent: number;        // 2.03
  startedAt: string;             // ISO 8601
  lastActivityAt: string;        // ISO 8601
}

interface CompressionLifetime {
  requests: number;              // 10912
  tokensSaved: number;           // 32186314
  compressionSavingsUsd: number; // 37.4466
  cacheSavingsUsd: number;       // 0.0064
  totalInputTokens: number;      // 772528980
  totalInputCostUsd: number;     // 1629.6187
}

interface ProjectStats {
  requests: number;              // 10394
  tokensSaved: number;           // 30992088
  compressionSavingsUsd: number; // 37.4466
  totalInputTokens: number;      // 760044643
  totalInputCostUsd: number;     // 1618.9861
  lastActivityAt: string;
  savingsPercent: number;        // 3.92
}

interface ModelStats {
  requests: number;
  tokensSaved: number;
  compressionSavingsUsd: number;
  totalInputTokens: number;
  totalInputCostUsd: number;
  savingsPercent: number;
}

interface RecentRequest {
  requestId: string;              // "hr_1791556159_000015"
  timestamp: string;              // ISO 8601
  model: string;                  // "kimi-k2.5"
  inputTokensOriginal: number;    // 66396
  inputTokensOptimized: number;   // 65594
  outputTokens: number;           // 906
  tokensSaved: number;            // 802
  savingsPercent: number;         // 1.208
  transformsApplied: string[];    // ["anthropic:tool_schema_compaction"]
}
```

**Parsing notes:**
- Source JSON is deeply nested (`stats.display_session`, `stats.persistent_savings.lifetime`, etc.)
- `parseCompressionStats()` flattens it into the typed structure above
- Raw JSON contains ~40 additional keys (telemetry, otel, rollout, throughput) that are **intentionally discarded** — not relevant to end users
- `recentRequests` is sliced to the first 5 entries

### 2.5 Registered Commands (v0.2.0)

All commands must be declared in `package.json` under `contributes.commands` **and** registered in `extension.ts`. Missing the manifest entry means the command does not appear in the Command Palette (see ADR-003).

```typescript
interface Commands {
  'elysiaUsage.refresh': () => Promise<void>;
  'elysiaUsage.showDetails': () => Promise<void>;                // opens Usage tab
  'elysiaUsage.showCompressionDetails': () => Promise<void>;     // opens Compression tab
  'elysiaUsage.openSettings': () => void;
  'elysiaUsage.restartCompression': () => Promise<void>;
  'elysiaUsage.togglePrivateMode': () => Promise<void>;
  'elysiaUsage.getModels': () => Promise<ModelsResponse>;
  'elysiaUsage.changeModel': (modelName: string) => Promise<void>;
  'elysiaUsage.managePlugins': () => Promise<void>;                 // opens Plugins tab
}
```

### 2.6 Status Bar Items

| Item | Priority | Command on click |
|------|----------|------------------|
| `🟢 $X.XX / XX.X%` | 100 | `elysiaUsage.showDetails` |
| `🟢 Compression` | 99 | `elysiaUsage.showCompressionDetails` |
| `🔓 Standard` / `🔒 Private` | 98 | `elysiaUsage.togglePrivateMode` |

### 2.7 Model Metadata Catalog (v0.3.3)

Source: `src/modelCatalog.ts` — **prose only**. Every number now comes from the CLI
(see ADR-010; this supersedes ADR-009).

```typescript
// Curated, keyed by CLI model id. No numbers live here any more.
const MODEL_NOTES: Record<string, { label: string; bestFor: string }>;  // 14 entries

interface ModelView {
  id: string;
  label: string;              // curated label, else the raw id
  isActive: boolean;
  isDefault: boolean;
  line2: string | null;       // "262K ctx · $0.95 in / $4.00 out"
  hasTip: boolean;            // false when there is neither prose nor numbers
  bestFor: string | null;
  contextText: string | null;   // "1,048,576 tokens"
  autoCompactText: string | null;
  inputLines: string[];         // flat: 1 entry; tiered: 2 entries
  outputLines: string[];
}
```

**Invariants:**
- **`modelCatalog.ts` imports nothing from `vscode`.** That is what lets
  `tests/model_data.js` require the compiled output and test the whole data path
  without an Extension Host. Adding a `vscode` import here breaks that harness.
- **Missing entry degrades to numbers-only.** A model absent from `MODEL_NOTES`
  still shows its live context and pricing — only the prose is missing. (The old
  behaviour — an uncatalogued model showing nothing — is gone, because numbers no
  longer depend on this file.)
- **Formatting lives in TypeScript.** Views are pre-rendered by `buildModelViews()`
  and posted to the webview, which never re-implements formatting or re-derives a
  price. Views travel over `postMessage`, a structured channel, so no `</`-escaping
  is needed (the injected-catalog blob and that risk are gone).
- **Own-property lookups are no longer required.** Rows are resolved objects built
  in the extension, not ids looked up in a global map, so the prototype-key bug
  class (a model named `toString` rendering `"undefined"`) is closed structurally.
- **Inline handler scope.** Webview inline attributes (`onclick`, `onmouseenter`)
  are compiled by the browser with the **global object** as scope chain. Anything
  declared with `let`/`const` inside the webview IIFE is invisible to them. Handlers
  therefore carry only **numeric literals** and call `window`-level functions
  (`selectModelByIndex(n)`, `showModelTip(this, n)`) that close over IIFE state.
  Interpolating a model id into a handler is both an injection risk and a scoping bug.
- **Every interpolated string is escaped**, including the pre-rendered ones —
  `line2` and `bestFor` carry gateway-supplied text at runtime.

---

## 3. File Structure

```
elysia-companion/
├── .vscode/
│   └── launch.json              # Debug configuration
├── out/
│   ├── extension.js             # Compiled entry point
│   ├── elysiaService.js         # Core service
│   ├── statusBarManager.js      # UI: Status bar
│   ├── detailsPanel.js          # UI: Webview
│   └── settingsService.js       # Plugin state I/O
├── src/
│   ├── extension.ts             # Entry point, command registration
│   ├── elysiaService.ts         # CLI communication, parsing ★
│   ├── statusBarManager.ts      # Status bar lifecycle
│   ├── detailsPanel.ts          # Webview HTML/JS/CSS with 3 tabs
│   ├── modelCatalog.ts          # Curated model metadata (v0.3.2) ★
│   └── settingsService.ts       # Plugin state: ~/.claude/settings.json (v0.3.1)
├── tests/                       # Test harnesses (run: npm test)
│   ├── run_all.js               # Runner — all three harnesses, fails on FAIL
│   ├── model_data.js            # Data path: parsing + formatting over CLI fixtures
│   ├── fixtures/                # Frozen REAL CLI 0.3.13 output (the regression pin)
│   ├── emit_html.js             # Static checks on the real emitted HTML
│   ├── dom_sim.js               # Behavioural checks against a DOM stub
│   └── make_preview.js          # Builds mockups/model_selector_preview.html
├── architecture/
│   ├── index.md                 # Progressive-disclosure nav
│   ├── design.md                # ADR history (9 records)
│   ├── spec.md                  # Data contracts
│   └── plans/                   # BLAST plans per feature
├── handoffs/
│   ├── handoff_change_model_test.md      # Model change debugging
│   └── handoff_change_model_test_v2.md   # Results & fixes
├── releases/
│   └── elysia-companion-0.3.2.vsix       # Packaged extension
├── tools/
│   └── build_vscode_extension.py         # Build + package (Python)
├── build-release.ps1            # Build + package (PowerShell)
├── build-release.sh             # Build + package (Bash)
├── build-and-package.ps1        # Build + package + install
├── build-and-package.cmd        # Build + package + install
├── .vscodeignore                # Package exclusions
├── CHANGELOG.md                 # Version history
├── CLAUDE.md                    # ← This file
├── LICENSE                      # MIT
├── package.json                 # Extension manifest
├── README.md                    # User documentation
├── RELEASE_NOTES.md             # Latest release notes
├── SETUP_GUIDE.md               # Installation guide
├── log.md                       # Development log
└── tsconfig.json                # TypeScript config
```

---

## 4. Key Conventions

### 4.1 CLI Communication Pattern

**Problem**: `cp.spawn()` breaks argument parsing with spaces in Windows paths.

**Solution**: Use `execAsync` for commands with user-provided arguments:

```typescript
// ❌ BAD: spawn with manual split
const args = command.split(' ').slice(1); // Breaks "zai.glm-5"

// ✅ GOOD: exec with shell handling
const { stdout } = await execAsync(`"${path}" --model "${model}"`);
```

### 4.2 Output Normalization Pattern

Handle encoding issues (two spaces, Unicode arrows):

```typescript
const normalized = output
  .toLowerCase()
  .replace(/\s+/g, ' ');    // Collapse multiple spaces

const hasOk = normalized.includes('ok');
const hasUpdated = normalized.includes('model updated');
```

### 4.3 WebView Communication

Post messages from Webview → Extension:

```typescript
// Webview (JS)
vscode.postMessage({ command: 'changeModel', model: 'zai.glm-5' });

// Extension (TS)
webview.onDidReceiveMessage(async (msg) => {
  if (msg.command === 'changeModel') {
    await elysiaService.changeModel(msg.model);
  }
});
```

---

## 5. Status

### 5.1 Completed Features ✅

| Feature | Status | Notes |
|---------|--------|-------|
| Usage Tracking | ✅ | Status bar with lighthouse indicators |
| Dashboard | ✅ | Webview with 3 tabs: **Usage**, **Compression**, **Plugins** |
| Restart Service | ✅ | Fixed compression restart with execAsync |
| Change Model | ✅ | Working after fixing exec pattern |
| Model Selector | ✅ | Dropdown with active badge in **Usage tab** |
| Model Metadata | ✅ | v0.3.3 — Live context + pricing from `--models-json`, per row, `ⓘ` tooltip, active/default badges |
| Private Mode Toggle | ✅ | Status bar icon + dashboard button |
| Compression Stats | ✅ | v0.2.0 — Detailed metrics from `--compression-stats --json` |
| Session/Lifetime Savings | ✅ | v0.2.0 — Tokens and USD saved display |
| Top Projects/Models | ✅ | v0.2.0 — Collapsible tables with top 5 each |
| Recent Requests | ✅ | v0.2.0 — Last 5 requests with detailed metrics |
| Compression Icon → Compression Tab | ✅ | v0.2.0 — Click opens dashboard directly on Compression tab |
| Plugin Manager | ✅ | v0.3.1 — Plugins tab: toggle Caveman/Ponytail (mode+level); Tracing/Shunt read-only |
| Settings | ✅ | Configurable thresholds |
| Auto-refresh | ✅ | Every 5 minutes |
| Build/Package Scripts | ✅ | v0.2.0 — PS1, CMD, and Bash variants |

### 5.2 Known Limitations

| Issue | Workaround | Priority |
|-------|------------|----------|
| Requires reload after model change | ✓ Auto-suggest "Reload Window" | Low |
| Does not detect model changes from CLI | ✓ Manual refresh | Low |
| Compression restart disconnects briefly | ✓ Expected behavior | Info |
| Compression stats loaded on tab switch, not auto-refreshed | ✓ Click "Refresh Stats" | Low |

---

## 6. Development Guide

### 6.1 Quick Start

```bash
# Install dependencies
npm install

# Compile TypeScript
npm run compile

# Run in Extension Development Host
code . &
# Then press F5
```

### 6.2 Debug Output Channel

View detailed logs:
1. `View → Output` (or `Ctrl+Shift+U`)
2. Select "Elysia Companion" from dropdown
3. Logs format: `[ElysiaService] Message`

### 6.3 Tests

```bash
npm test          # 87 checks — 27 data + 14 static + 46 behavioural
```

No Extension Host required. The harnesses work by extracting the **real** webview
HTML from the compiled extension (`out/detailsPanel.js`) with a stubbed `vscode`
module, then asserting on it two ways:

| Harness | What it proves |
|---------|----------------|
| `tests/emit_html.js` | The emitted markup is correct — catalog injected, tooltip on `<body>`, footer text, CSS rules, and that the row template builds handlers from the row index rather than interpolating a model ID |
| `tests/dom_sim.js` | The emitted **script** behaves correctly against a DOM stub with parameterised geometry — rendering, tooltip open/close/flip, unknown-model fallback, hostile IDs, and the model-change flow |

**The critical detail:** `dom_sim.js` extracts the rendered `onclick` attribute text
and evaluates it in **global scope**, the way a browser does. Calling
`window.selectModel()` directly bypasses that and will not catch IIFE-scope reference
bugs — which is exactly how the "clicking a model does nothing" regression shipped.
Do not replace those checks with direct function calls.

Both harnesses are mutation-tested: reintroducing the click bug produces 12 failures
and `npm test` exits non-zero.

`make_preview.js` builds `mockups/model_selector_preview.html`, a browser-openable
preview generated from the same emitted HTML, so it cannot drift from what ships.

### 6.4 Test Commands

Test CLI manually before implementing:
```powershell
# Get config
elysia-code --config

# Get models (JSON — the extension's source)
elysia-code --models-json

# Change model
elysia-code --model "zai.glm-5"

# Disable compression
elysia-code --compression-disable

# Enable compression
elysia-code --compression-enable
```

---

## 7. Architecture Decisions

### ADR-001: Why execAsync instead of spawn?

**Context**: Commands like `--model "zai.glm-5"` require proper quoting.

**Decision**: Use `execAsync` for commands with user-provided arguments.

**Consequences**:
- ✅ Shell handles quoting automatically
- ✅ Simpler code (no manual argument parsing)
- ⚠️ Shell injection possible if model name not validated (mitigated: model from trusted list)

### ADR-002: Lighthouse Thresholds

**Context**: Original thresholds were 75% (yellow) and 90% (red).

**Decision**: Changed to 45% and 85% based on actual Informa usage patterns.

**Consequences**:
- Users see warning earlier (at 45% vs 75%)
- More time to react before hitting 85% critical

### ADR-007: Commands must be declared in package.json

**Context**: A new command `elysiaUsage.showCompressionDetails` was registered in `extension.ts` and assigned to the Compression status bar item via `.command`, but the status bar item did not become clickable.

**Root Cause**: The command was registered at runtime (`vscode.commands.registerCommand`) but **not declared** in `package.json` under `contributes.commands`. VS Code validates status bar item commands against the manifest; an undeclared command leaves the item non-interactive (no hover highlight, no click handler). The same defect affected `elysiaUsage.togglePrivateMode`.

**Decision**: Every command must appear in **both** places:
1. `package.json` → `contributes.commands` (declaration — makes it resolvable and palette-visible)
2. `extension.ts` → `vscode.commands.registerCommand` (implementation)

**Consequences**:
- ✅ Status bar items become properly clickable and show hover feedback
- ✅ Commands appear in the Command Palette with their icon and category
- ⚠️ Two places to keep in sync — a checklist item for every new command
- 📌 Also applies to `keybindings`, `menus`, and any UI that references a command ID

### ADR-009 → ADR-010: Model metadata moved from a curated catalog to the CLI

| | ADR-009 (superseded) | ADR-010 (current) |
|---|---|---|
| Model list | `--models`, line-parsed | `--models-json`, `JSON.parse` |
| Numbers | curated in `modelCatalog.ts` | **live** from `--models-json` |
| Catalog holds | label, bestFor, context, prices | **label, bestFor only** |
| Uncatalogued model | name-only, no metadata | live numbers, prose missing |
| Prototype-key guard | `hasOwnProperty` lookup needed | **not needed** — rows are resolved objects |

**Why it changed:** CLI 0.3.13 reshaped `--models` (five lines per model, `[default,
active]` tag) and added `--models-json`. The line parser returned **72 "models"**,
including literal `Context`/`Input`/`Output` rows. ADR-009 had named `--models-json`
as the durable fix and predicted a one-function swap; that is what happened.

**Also fixed in the same change:** `parseConfigOutput` matched `Status` last-match-wins
across sections, so the Configuration card showed the Compression block's `enabled`
instead of Usage's `Active`. The parser is now section-aware.

See `architecture/design.md` for the full ADR-010 record and the reasoning trail.

---

## 8. References

### Internal
- [README.md](README.md) — User documentation
- [SETUP_GUIDE.md](SETUP_GUIDE.md) — Installation instructions
- [CHANGELOG.md](CHANGELOG.md) — Version history
- [architecture/design.md](architecture/design.md) — Architecture decisions
- [architecture/spec.md](architecture/spec.md) — Data contracts

### External
- [VS Code Extension API](https://code.visualstudio.com/api)
- [Elysia Platform](https://elysia.informa.com/)
- [OKF Spec](https://github.com/GoogleCloudPlatform/knowledge-catalog)

---

## 9. Next Actions (Backlog)

- [ ] Submit to VS Code Marketplace
- [ ] Restore `npm run lint` — no ESLint config file exists, so `eslint src --ext ts` errors out
      ("couldn't find a configuration file"). All three devDependencies are already
      installed (`eslint ^8.56.0`, `@typescript-eslint/eslint-plugin` and `.../parser`
      `^6.15.0`) — only `.eslintrc.json` is missing. Removed from `pretest` in v0.3.2 so it
      does not block `npm test`; add the config, then re-add `&& npm run lint` to `pretest`.
- [ ] Extend the test harnesses to `elysiaService.ts` parsing (currently webview-only)
- [ ] Implement diagnostic health check
- [ ] Add usage history chart (trend over time)
- [ ] Add compression savings trend chart (`savings_history` from JSON is currently unused)
- [ ] Support multiple Elysia workspaces
- [ ] Export compression stats to CSV
- [ ] Auto-refresh compression stats alongside usage refresh

---

## 10. Release Process

```bash
# 1. Bump version in package.json
# 2. Compile and package
npm run compile
npx vsce package --no-dependencies

# 3. Move artifact to releases/
mv elysia-companion-<version>.vsix releases/

# 4. Commit, tag, push
git add -A
git commit -m "Release v<version>: <summary>"
git tag v<version>
git push origin main --tags
```

**Note:** `gh` CLI is not available on the workstation — GitHub Releases must be created via the web UI at
`https://github.com/Viottofc-Informa/Elysia-Companion/releases/new?tag=v<version>`.

**Note:** The VSIX is versioned inside the repo (`releases/`), which keeps it directly downloadable via the raw URL.
Each build adds ~63 KB to git history — if this becomes a concern, migrate to GitHub Releases attachments only.

---

**Maintained by:** Informa AI Team  
**Publisher:** fernando.viotto@informa.com  
**License:** MIT
