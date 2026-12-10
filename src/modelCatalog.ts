/**
 * Model data: CLI parsing, curated prose, and display formatting.
 *
 * WHY THIS FILE EXISTS
 * The Usage tab's model selector needs a name, a context window, a price, and a
 * sense of what each model is good for. As of CLI 0.3.13 the first three come
 * from the CLI itself via `elysia-code --models-json`; only the prose does not
 * exist there and is curated here.
 *
 * HISTORY — this file used to hold a full numeric catalog
 * Before 0.3.13, `--models` returned bare model IDs and `--config` printed
 * context and pricing for the ACTIVE model only. Per-model numbers therefore had
 * to be curated in this file, keyed by model id (see ADR-009). CLI 0.3.13 added
 * `--models-json`, which reports context, auto-compact and pricing for every
 * model — so the numeric table was deleted rather than kept as a fallback. Two
 * sources for the same number always drift; the CLI's is the one that is right.
 * ADR-010 records the reversal and supersedes ADR-009.
 *
 * WHAT REMAINS CURATED, AND WHY
 * `bestFor` and `label` are editorial and exist nowhere in the CLI. A model
 * absent from MODEL_NOTES still renders — with live numbers and its raw id —
 * because numbers no longer depend on this file at all.
 *
 * NO VSCODE IMPORT, BY DESIGN
 * Everything here is a pure function so tests/model_data.js can require the
 * compiled output and pin the parsing behaviour without an Extension Host.
 * Adding a `vscode` import to this file would break that harness.
 *
 * SOURCE of the prose: https://pilots.ai.informa.com/elysia-code/
 * Verified: 2026-12-10. The numeric fields are no longer transcribed from the
 * site at all — if a rate looks wrong, the CLI is what needs fixing.
 */

/** USD per 1M tokens. `short === long` when the model has a single rate. */
export interface ModelPrice {
  /** Rate for short prompts. */
  short: number;
  /** Rate for long prompts. Equal to `short` when the model is not tiered. */
  long: number;
  /** True when the CLI reported two rates (prompt-length conditional). */
  isTiered: boolean;
}

/** One model as reported by `elysia-code --models-json`. */
export interface ModelInfo {
  id: string;
  isDefault: boolean;
  isActive: boolean;
  /** null when the CLI has no context limit for this model (e.g. retired). */
  contextTokens: number | null;
  autoCompactTokens: number | null;
  /** null when the CLI omitted or sent an unparseable rate. */
  input: ModelPrice | null;
  output: ModelPrice | null;
}

export interface ModelsResponse {
  version: string;
  models: ModelInfo[];
  /**
   * The flagged active model, or null when none carries the flag.
   *
   * Deliberately not the string 'unknown': a sentinel that looks like a model id
   * eventually gets rendered as one. Callers must handle null.
   */
  active: string | null;
}

/** Curated prose. The only per-model data the CLI does not provide. */
interface ModelNotes {
  label: string;
  bestFor: string;
}

/**
 * Editorial descriptions, keyed by CLI model id.
 *
 * Numeric metadata is NOT here — it comes from `--models-json`. Add an entry only
 * to improve the wording; a missing entry costs the user the prose, nothing else.
 */
const MODEL_NOTES: Record<string, ModelNotes> = {
  'deepseek-v4.1-flash': {
    label: 'DeepSeek V4.1 Flash',
    bestFor: 'Fast, low-latency open-weight model for code and chat; the gateway default.'
  },
  'deepseek-v4': {
    label: 'DeepSeek V4 Pro',
    bestFor: 'Open-weight model for code generation and technical reasoning.'
  },
  'amazon.ergo-1.0': {
    label: 'Amazon Ergo 1.0',
    bestFor: 'Million-token context with up to 128K output tokens, for large-document work.'
  },
  'claude-sonnet-5-5': {
    label: 'Claude Sonnet 5.5',
    bestFor: 'Latest Claude model, top-tier intelligence and coding capability.'
  },
  'claude-haiku-5-5': {
    label: 'Claude Haiku 5.5',
    bestFor: 'Fastest and most cost-efficient Claude, good for quick edits.'
  },
  'gpt-6.1-sol': {
    label: 'GPT-6.1 Sol',
    bestFor: "OpenAI's latest flagship, top-tier reasoning and complex problem solving."
  },
  'gpt-5.6-luna': {
    label: 'GPT-5.6 Luna',
    bestFor: "OpenAI's cheapest, fastest tier; ideal for high-volume chat, classification and routing."
  },
  'gpt-5-4': {
    label: 'GPT-5.4',
    bestFor: "OpenAI's flagship model, top-tier reasoning and complex problem solving."
  },
  'gpt-5-4-mini': {
    label: 'GPT-5.4 Mini',
    bestFor: 'Fast and cost-efficient OpenAI model, good for straightforward tasks.'
  },
  'gpt-5.3-codex': {
    label: 'GPT Codex 5.3',
    bestFor: 'OpenAI coding-optimised model for agentic software engineering tasks.'
  },
  'kimi-k2.7-code': {
    label: 'Kimi K2.7 Code',
    bestFor: 'Cheap, efficient agentic coding; finishes long multi-step engineering tasks with fewer reasoning tokens.'
  },
  'kimi-k3': {
    label: 'Kimi K3',
    bestFor: 'Frontier-level reasoning for coding; sustains hours-long autonomous work across huge codebases.'
  },
  'zai.glm-5.3': {
    label: 'GLM-5.3',
    bestFor: 'Best-in-class for terminal agents and cyber defense; finds exploits and vulnerabilities at state-of-the-art rates.'
  },
  'minimax-m2.5': {
    label: 'MiniMax M2.5',
    bestFor: 'Efficient, cost-effective inference for high-throughput tasks.'
  }
};

/** Own-property lookup. A gateway id like "toString" must not reach Object.prototype. */
function notesFor(id: string): ModelNotes | undefined {
  return Object.prototype.hasOwnProperty.call(MODEL_NOTES, id)
    ? MODEL_NOTES[id]
    : undefined;
}

/**
 * Parse a CLI price string into a ModelPrice.
 *
 *   "$0.37"          → { short: 0.37, long: 0.37, isTiered: false }
 *   "$0.11 / $0.55"  → { short: 0.11, long: 0.55, isTiered: true }
 *   ""/"n/a"/null    → null
 *
 * The CLI sends these as STRINGS because the tiered form would not fit a number.
 * Anything unparseable returns null: absent data renders as absent, and a NaN
 * rate would print as "$NaN" in the dropdown.
 */
export function parsePrice(raw: unknown): ModelPrice | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const numbers = raw.match(/\d+(?:\.\d+)?/g);
  if (!numbers || numbers.length === 0) {
    return null;
  }
  const short = Number.parseFloat(numbers[0]);
  if (Number.isNaN(short)) {
    return null;
  }
  if (numbers.length >= 2) {
    const long = Number.parseFloat(numbers[1]);
    if (!Number.isNaN(long)) {
      return { short, long, isTiered: true };
    }
  }
  return { short, long: short, isTiered: false };
}

/** Coerce a CLI token count to a number, or null when absent/invalid. */
function toTokenCount(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

/**
 * Parse `elysia-code --models-json` output.
 *
 * Never throws: a CLI that is mid-update, truncated, or emitting a warning on
 * stdout must degrade to an empty list rather than take down the dashboard.
 * The caller passes STDOUT ONLY — the CLI routes warnings to stderr precisely so
 * this output stays parseable.
 */
export function parseModelsJson(raw: string): ModelsResponse {
  const empty: ModelsResponse = { version: '', models: [], active: null };
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return empty;
  }
  if (!parsed || !Array.isArray(parsed.models)) {
    return empty;
  }

  let active: string | null = null;
  const models: ModelInfo[] = [];

  for (const entry of parsed.models) {
    if (!entry || typeof entry.id !== 'string' || entry.id.length === 0) {
      continue;
    }
    const isActive = entry.active === true;
    if (isActive) {
      active = entry.id;
    }
    models.push({
      id: entry.id,
      isDefault: entry.default === true,
      isActive,
      contextTokens: toTokenCount(entry.context_tokens),
      autoCompactTokens: toTokenCount(entry.auto_compact_tokens),
      input: parsePrice(entry.input_usd_per_1m),
      output: parsePrice(entry.output_usd_per_1m)
    });
  }

  return {
    version: typeof parsed.version === 'string' ? parsed.version : '',
    models,
    active
  };
}

/**
 * Compact context-window label for the list's second line.
 *
 * Normalises a source inconsistency: the gateway reports 1,048,576 / 1,050,000 /
 * 1,000,000 for what users think of as "1M". Those would render as three
 * different values, so anything at or above 1M collapses to a single "M" form.
 *
 *   262_144   → "262K"
 *   196_608   → "196K"  (floored — never overstated)
 *   1_048_576 → "1M"
 */
export function formatContext(tokens: number): string {
  if (tokens >= 1_000_000) {
    const millions = Math.trunc((tokens / 1_000_000) * 10) / 10;
    return `${millions}M`;
  }
  // Floor, not round: context is a capacity, and rounding up would overstate what
  // the model can hold. 196_608 must read "196K", not "197K".
  return `${Math.floor(tokens / 1000)}K`;
}

/** `0.95` → "$0.95". Two decimals, matching the CLI's own table. */
export function formatUsd(rate: number): string {
  return `$${rate.toFixed(2)}`;
}

/** `1048576` → "1,048,576 tokens". Full precision for the tooltip. */
export function formatTokensExact(tokens: number): string {
  return `${tokens.toLocaleString('en-US')} tokens`;
}

/**
 * Second-line price summary.
 *
 *   flat:   "$0.95 in / $4.00 out"
 *   tiered: "$0.11 in / $0.55 out"
 *
 * Tiered models show only their short-prompt rate here. The long rate lives in
 * the tooltip: the list is a fixed-width column and must stay scannable. Note
 * there is deliberately no "up to NK" note — the CLI's JSON does not carry the
 * tier threshold, and inventing one would be worse than omitting it (see D4).
 */
export function formatInlinePrice(input: ModelPrice, output: ModelPrice): string {
  return `${formatUsd(input.short)} in / ${formatUsd(output.short)} out`;
}

/**
 * Price rows for the tooltip. One line for a flat rate, two for a tiered one —
 * this is where the long-prompt rate that cannot fit on the list is resolved.
 *
 * The wording is generic ("short prompt" / "long prompt") because the threshold
 * is not available from `--models-json`. That keeps a future tiered model working
 * with no code change.
 */
export function formatPriceLines(tier: ModelPrice): string[] {
  if (!tier.isTiered) {
    return [`${formatUsd(tier.short)} / 1M tokens`];
  }
  return [
    `${formatUsd(tier.short)} / 1M  (short prompt)`,
    `${formatUsd(tier.long)} / 1M  (long prompt)`
  ];
}

/**
 * Fully-rendered, serialisable view of one model, for the webview.
 *
 * The webview builds each row as a string in browser JS, so it cannot call the
 * formatters above. Precomputing the display strings here keeps all formatting in
 * one place instead of duplicating it in client-side JS.
 *
 * This object is sent over postMessage — a structured channel, not HTML — so it
 * needs no `</` escaping and never passes through a template literal.
 */
export interface ModelView {
  id: string;
  /** Prose label, or the raw id when this model has no curated entry. */
  label: string;
  isActive: boolean;
  isDefault: boolean;
  /** Second line of the list row, or null when no numbers are available. */
  line2: string | null;
  /** False when there is nothing worth a tooltip (no prose and no numbers). */
  hasTip: boolean;
  bestFor: string | null;
  contextText: string | null;
  autoCompactText: string | null;
  inputLines: string[];
  outputLines: string[];
}

/** Render one model to its view. Numbers come from the CLI; prose from the catalog. */
function toView(info: ModelInfo): ModelView {
  const notes = notesFor(info.id);

  // The price pair is only usable when BOTH sides parsed; a lone input rate would
  // render a half-line that misrepresents the model's cost.
  const hasPrices = info.input !== null && info.output !== null;
  const hasContext = info.contextTokens !== null;

  let line2: string | null = null;
  if (hasContext && hasPrices) {
    line2 = `${formatContext(info.contextTokens as number)} ctx · ` +
      formatInlinePrice(info.input as ModelPrice, info.output as ModelPrice);
  } else if (hasContext) {
    line2 = `${formatContext(info.contextTokens as number)} ctx`;
  } else if (hasPrices) {
    line2 = formatInlinePrice(info.input as ModelPrice, info.output as ModelPrice);
  }

  return {
    id: info.id,
    label: notes ? notes.label : info.id,
    isActive: info.isActive,
    isDefault: info.isDefault,
    line2,
    hasTip: Boolean(notes) || line2 !== null,
    bestFor: notes ? notes.bestFor : null,
    contextText: hasContext ? formatTokensExact(info.contextTokens as number) : null,
    autoCompactText: info.autoCompactTokens !== null
      ? formatTokensExact(info.autoCompactTokens)
      : null,
    inputLines: info.input ? formatPriceLines(info.input) : [],
    outputLines: info.output ? formatPriceLines(info.output) : []
  };
}

/** Views for every model in a parsed response, in the CLI's order. */
export function buildModelViews(response: ModelsResponse): ModelView[] {
  return response.models.map(toView);
}
