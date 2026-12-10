# Release Notes v0.3.3 — Live Model Metadata

**Release Date:** 2026-12-10 · **Requires:** Elysia CLI 0.3.13 or newer
**Download:** [elysia-companion-0.3.3.vsix](releases/elysia-companion-0.3.3.vsix)

---

## 🎯 What's New

### 🤖 Model metadata now comes from the CLI

The model dropdown's context windows and prices are read live from
`elysia-code --models-json` instead of a hand-maintained table in the extension.
When the gateway changes a price, the dropdown is right without an extension update.

Each row still shows two lines, and the `ⓘ` tooltip still carries the full detail:

```
deepseek-v4.1-flash   [active] [default]
1M ctx · $0.37 in / $1.50 out  ⓘ
```

The **`default`** badge is new — it marks the model new sessions get, which is not
always the model the current session is running.

### 🐛 Fixed: the model dropdown was full of junk

The Elysia CLI changed the shape of `--models` in 0.3.13 (five lines per model
instead of one, and a new `[default, active]` tag). The extension's parser still
expected the old format, so it returned **72 "models"** — including `Context`,
`Auto`, `Input`, `Output` and `Price` rendered as if they were selectable models —
and reported the active model as `unknown`.

The list is now parsed as JSON, which the CLI provides for exactly this purpose.

### 🐛 Fixed: "Status: enabled" on the Configuration card

The CLI prints a `Status` line in two different sections: `Active` under Usage and
`enabled` under Compression. The parser took whichever came last, so the card and
the status-bar tooltip showed the compression state instead of your quota status.

---

## 📦 Assets

| File | Description | Size |
|------|-------------|------|
| [elysia-companion-0.3.3.vsix](releases/elysia-companion-0.3.3.vsix) | VS Code Extension Package | ~57 KB |

---

## 🔧 Installation

```powershell
code --install-extension elysia-companion-0.3.3.vsix
```

---

## 🔄 Upgrade Notes

**Requires Elysia CLI 0.3.13 or newer.** On an older CLI the model dropdown will
show "Failed to load models" — everything else keeps working. Update the CLI first
with `elysia-code --update`.

**From v0.3.2:** seamless. Reload the VS Code window after installing.

---

## 📝 Changelog

See [CHANGELOG.md](CHANGELOG.md) for complete version history.
