// Builds a standalone browser preview from the REAL emitted webview HTML, so the
// preview cannot drift from what the extension ships. Injects a fixed model list
// and forces the dropdown open. Output: ../mockups/model_selector_preview.html
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, 'emitted.html');
let html = fs.readFileSync(src, 'utf8');

// Real pre-rendered rows, from the frozen CLI fixture — the preview shows exactly
// what the extension posts, so it cannot drift from what ships.
const catalog = require('../out/modelCatalog.js');
const MODELS = catalog.buildModelViews(
  catalog.parseModelsJson(fs.readFileSync(path.join(__dirname, 'fixtures', 'models_0.3.13.json'), 'utf8'))
);
const ACTIVE = 'deepseek-v4.1-flash';

// Stub the VS Code bridge, then render and open the dropdown on load.
const harness = `
<script>
  window.acquireVsCodeApi = function () {
    return { postMessage: function(){}, setState: function(){}, getState: function(){} };
  };
</script>`;

const boot = `
<script>
  (function () {
    // Give the panel real dimensions, since the preview has no editor to size it.
    document.body.style.padding = '24px';
    var box = document.querySelector('.container');
    if (box) { box.style.maxWidth = '600px'; box.style.margin = '0 auto'; }

    window.displayModels(${JSON.stringify(MODELS)}, ${JSON.stringify(ACTIVE)});
    window.toggleModelDropdown();
  })();
</script>`;

// acquireVsCodeApi must exist before the panel script runs, so inject the stub
// immediately before the original script block; append the boot script at the end.
html = html.replace('<script>\n        (function() {', harness + '\n    <script>\n        (function() {');
html = html.replace('</body>', boot + '\n</body>');

const outDir = path.join(__dirname, '..', 'mockups');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'model_selector_preview.html');
fs.writeFileSync(outFile, html, 'utf8');

console.log('wrote ' + outFile);
console.log('bytes ' + html.length);
console.log('models injected: ' + MODELS.length + ', active: ' + ACTIVE);