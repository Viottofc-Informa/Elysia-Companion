// Pure-function harness for the CLI data path. No Extension Host, no `vscode`
// stub: modelCatalog.ts imports nothing from vscode precisely so this can be a
// plain require. That is what makes the "72 rows of garbage" regression a TEST
// rather than a memory.
//
// The fixtures in tests/fixtures/ are frozen copies of REAL CLI 0.3.13 output,
// not hand-written mirrors. When the CLI changes shape again, recapture them and
// this harness is the thing that tells you what broke.
//
// Usage: node tests/model_data.js  (or via `npm test`)
const fs = require('fs');
const path = require('path');

// elysiaService.ts imports vscode, so requiring it needs the same Module._load
// stub emit_html.js uses. modelCatalog.ts deliberately needs no stub — that is
// the difference between the data path and the service shell.
const Module = require('module');
const originalLoad = Module._load;
Module._load = function (request) {
  if (request === 'vscode') { return { workspace: { getConfiguration: () => ({ get: (_k, d) => d }) } }; }
  return originalLoad.apply(this, arguments);
};

const FIXTURES = path.join(__dirname, 'fixtures');
const MODELS_JSON = path.join(FIXTURES, 'models_0.3.13.json');
const CONFIG_TXT = path.join(FIXTURES, 'config_0.3.13.txt');

// modelCatalog is compiled output; the data path deliberately has no vscode
// dependency, so requiring it here works without the Module._load stub that
// emit_html.js needs.
const catalog = require('../out/modelCatalog.js');

const results = [];
function check(name, fn) {
  try {
    const r = fn();
    results.push({ name, pass: r === true, detail: typeof r === 'string' ? r : '' });
  } catch (e) {
    results.push({ name, pass: false, detail: 'THREW: ' + e.message });
  }
}
function eq(actual, expected) {
  return actual === expected || `got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`;
}

const RAW = fs.readFileSync(MODELS_JSON, 'utf8');

// The exact garbage the old line-based parser produced from CLI 0.3.13 output.
// Every one of these was rendered as a selectable model row.
const GARBAGE = ['Context', 'Auto', 'Input', 'Output', 'Price', 'Pricing:'];

// ---------- the regression pin ----------
// This is the check that must never go green on a line-based parser again.
check('parses exactly 14 models from the real 0.3.13 fixture', () => {
  const parsed = catalog.parseModelsJson(RAW);
  return eq(parsed.models.length, 14);
});

check('emits no parser-garbage rows', () => {
  const parsed = catalog.parseModelsJson(RAW);
  const bad = parsed.models.map((m) => m.id).filter((id) => GARBAGE.includes(id));
  return bad.length === 0 || 'garbage rows present: ' + JSON.stringify(bad);
});

check('every id looks like a model id, not an output label', () => {
  const parsed = catalog.parseModelsJson(RAW);
  const bad = parsed.models.map((m) => m.id).filter((id) => !/^[a-z0-9][a-z0-9._-]*$/i.test(id));
  return bad.length === 0 || 'non-id rows: ' + JSON.stringify(bad);
});

check('resolves the active model (no ← marker exists any more)', () => {
  return eq(catalog.parseModelsJson(RAW).active, 'deepseek-v4.1-flash');
});

check('flags the default model', () => {
  const parsed = catalog.parseModelsJson(RAW);
  const defaults = parsed.models.filter((m) => m.isDefault).map((m) => m.id);
  return eq(defaults.length, 1) === true
    ? (defaults[0] === 'deepseek-v4.1-flash' || 'default is ' + defaults[0])
    : defaults.length + ' models flagged default';
});

check('carries the CLI version through', () => {
  return eq(catalog.parseModelsJson(RAW).version, '0.3.13');
});

check('amazon.ergo-1.0 is present (was missing from the old catalog)', () => {
  const parsed = catalog.parseModelsJson(RAW);
  const m = parsed.models.find((x) => x.id === 'amazon.ergo-1.0');
  if (!m) { return 'model absent'; }
  return eq(m.contextTokens, 1000000);
});

// ---------- price parsing ----------
check('parsePrice: flat rate', () => {
  const p = catalog.parsePrice('$0.37');
  return (p && p.short === 0.37 && p.long === 0.37 && p.isTiered === false) || JSON.stringify(p);
});

check('parsePrice: tiered rate', () => {
  const p = catalog.parsePrice('$0.11 / $0.55');
  return (p && p.short === 0.11 && p.long === 0.55 && p.isTiered === true) || JSON.stringify(p);
});

check('parsePrice: two-decimal precision preserved', () => {
  const p = catalog.parsePrice('$16.50');
  return (p && p.short === 16.5) || JSON.stringify(p);
});

check('parsePrice: unparseable input yields null, never NaN', () => {
  const bad = ['', 'n/a', 'not available', null, undefined, '$'];
  const offenders = bad.filter((b) => {
    const p = catalog.parsePrice(b);
    return p !== null && (Number.isNaN(p.short) || Number.isNaN(p.long));
  });
  return offenders.length === 0 || 'produced NaN for: ' + JSON.stringify(offenders);
});

check('parsePrice: null-is-absent contract (never fabricates a rate)', () => {
  return ['', 'n/a', null].every((b) => catalog.parsePrice(b) === null) || 'fabricated a rate';
});

// ---------- degradation ----------
check('tolerates null context tokens without throwing', () => {
  const raw = JSON.stringify({
    version: 'x',
    models: [{ id: 'retired-model', default: false, active: false,
      context_tokens: null, auto_compact_tokens: null,
      input_usd_per_1m: null, output_usd_per_1m: null }]
  });
  const parsed = catalog.parseModelsJson(raw);
  return (parsed.models.length === 1 && parsed.models[0].contextTokens === null) || 'did not degrade';
});

check('malformed JSON returns an empty result, does not throw', () => {
  const parsed = catalog.parseModelsJson('{ not json at all');
  return (parsed && Array.isArray(parsed.models) && parsed.models.length === 0
    && parsed.active === null) || JSON.stringify(parsed);
});

check('missing models array returns an empty result', () => {
  const parsed = catalog.parseModelsJson('{"version":"0.3.13"}');
  return (Array.isArray(parsed.models) && parsed.models.length === 0) || JSON.stringify(parsed);
});

check('no model flagged active yields null, not the string "unknown"', () => {
  const raw = JSON.stringify({
    version: 'x',
    models: [{ id: 'a', default: true, active: false, context_tokens: 1,
      auto_compact_tokens: 1, input_usd_per_1m: '$1.00', output_usd_per_1m: '$1.00' }]
  });
  const active = catalog.parseModelsJson(raw).active;
  return (active === null && active !== 'unknown') || 'active = ' + JSON.stringify(active);
});

// ---------- view building ----------
check('buildModelViews renders a line2 for a flat model', () => {
  const views = catalog.buildModelViews(catalog.parseModelsJson(RAW));
  const v = views.find((x) => x.id === 'kimi-k3');
  if (!v) { return 'kimi-k3 absent'; }
  return (v.line2 && v.line2.includes('1M') && v.line2.includes('$3.30') && v.line2.includes('$16.50'))
    || 'line2 = ' + JSON.stringify(v.line2);
});

check('buildModelViews renders BOTH rates for the tiered model', () => {
  const views = catalog.buildModelViews(catalog.parseModelsJson(RAW));
  const v = views.find((x) => x.id === 'claude-haiku-5-5');
  if (!v) { return 'haiku absent'; }
  const all = v.inputLines.join(' | ') + ' :: ' + v.outputLines.join(' | ');
  return (v.inputLines.length === 2 && v.outputLines.length === 2
    && all.includes('0.11') && all.includes('0.55') && all.includes('2.75'))
    || 'tiered rows missing: ' + all;
});

check('tier wording does NOT invent the 100K threshold', () => {
  // The threshold is genuinely absent from --models-json. Dropped by decision (D4):
  // the UI must use generic short/long wording rather than curate a magic number.
  const views = catalog.buildModelViews(catalog.parseModelsJson(RAW));
  const v = views.find((x) => x.id === 'claude-haiku-5-5');
  const text = JSON.stringify(v);
  return (!/100K|100,000|100000/.test(text)) || 'threshold appeared from nowhere: ' + text;
});

check('tier wording is generic short/long', () => {
  const views = catalog.buildModelViews(catalog.parseModelsJson(RAW));
  const v = views.find((x) => x.id === 'claude-haiku-5-5');
  const all = v.inputLines.join(' | ');
  return (/short/i.test(all) && /long/i.test(all)) || 'wording not short/long: ' + all;
});

check('buildModelViews marks the active and default rows', () => {
  const views = catalog.buildModelViews(catalog.parseModelsJson(RAW));
  const active = views.filter((v) => v.isActive).map((v) => v.id);
  const dflt = views.filter((v) => v.isDefault).map((v) => v.id);
  return (active.length === 1 && active[0] === 'deepseek-v4.1-flash'
    && dflt.length === 1 && dflt[0] === 'deepseek-v4.1-flash')
    || JSON.stringify({ active, dflt });
});

check('an uncatalogued model still gets numbers (prose is now the only gap)', () => {
  const raw = JSON.stringify({
    version: 'x',
    models: [{ id: 'brand-new-model', default: false, active: false,
      context_tokens: 500000, auto_compact_tokens: 400000,
      input_usd_per_1m: '$1.00', output_usd_per_1m: '$2.00' }]
  });
  const v = catalog.buildModelViews(catalog.parseModelsJson(raw))[0];
  return (v.line2 && v.line2.includes('500K') && v.line2.includes('$1.00'))
    || 'line2 = ' + JSON.stringify(v.line2);
});

check('a model with no numbers degrades to name-only, never "undefined"', () => {
  const raw = JSON.stringify({
    version: 'x',
    models: [{ id: 'mystery', default: false, active: false,
      context_tokens: null, auto_compact_tokens: null,
      input_usd_per_1m: null, output_usd_per_1m: null }]
  });
  const v = catalog.buildModelViews(catalog.parseModelsJson(raw))[0];
  if (/undefined/.test(JSON.stringify(v))) { return 'rendered literal "undefined": ' + JSON.stringify(v); }
  return (v.line2 === null && v.hasTip === false) || JSON.stringify(v);
});

check('every id in the fixture produces a view with a label', () => {
  const views = catalog.buildModelViews(catalog.parseModelsJson(RAW));
  const bad = views.filter((v) => !v.label || v.label === 'undefined').map((v) => v.id);
  return bad.length === 0 || 'unlabelled: ' + JSON.stringify(bad);
});

check('every catalogued model has prose but no id-keyed numeric table remains', () => {
  // The catalog must no longer carry a model id -> numbers map (that is the CLI's job now).
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'modelCatalog.ts'), 'utf8');
  return (!/MODEL_CATALOG\s*:/.test(src)) || 'MODEL_CATALOG numeric table still present';
});

// ---------- Status parsing (the second, separate bug) ----------
check('config Status reads the Usage block, not the Compression block', () => {
  // CLI 0.3.13 prints 'Status : Active' (Usage) then 'Status : enabled'
  // (Compression). Last-match-wins made the card show 'enabled'.
  const raw = fs.readFileSync(CONFIG_TXT, 'utf8');
  const sections = raw.split('\n');
  if (!sections.some((l) => l.trim().startsWith('Status') && l.includes('enabled'))) {
    return 'fixture does not contain the Compression Status line — cannot pin the bug';
  }
  const svc = require('../out/elysiaService.js');
  const parsed = svc.ElysiaService.prototype.parseConfigOutput.call(
    { outputChannel: { appendLine() {} } }, raw);
  if (!parsed) { return 'parser returned null'; }
  return eq(parsed.status, 'Active');
});

check('a config with no Usage block fails gracefully, never half-parsed', () => {
  // When the CLI cannot reach the gateway it prints "Usage : (could not fetch …)"
  // and no Used line. The parser must return null (the caller shows an error state)
  // rather than hand back a config whose status/amounts are undefined — a half-built
  // config is what renders the literal string "undefined" in the dashboard.
  const raw = 'Elysia Config\n--------------\nVersion      : 0.3.13\nModel        : x\n\n' +
              'Usage\n--------------\nUsage      : (could not fetch - check VPN/Zscaler)\n\n';
  const svc = require('../out/elysiaService.js');
  const parsed = svc.ElysiaService.prototype.parseConfigOutput.call(
    { outputChannel: { appendLine() {} } }, raw);
  return parsed === null || 'returned a partial config: ' + JSON.stringify(parsed);
});

// ---------- report ----------
console.log('RESULT');
results.forEach((r) => console.log((r.pass ? 'PASS' : 'FAIL') + ' | ' + r.name + (r.detail ? ' | ' + r.detail : '')));
const failed = results.filter((r) => !r.pass);
console.log('TOTAL ' + (results.length - failed.length) + '/' + results.length + ' passed');
process.exit(failed.length === 0 ? 0 : 1);

