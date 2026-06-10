# Google AI Search → Obsidian Clip Prep

A Tampermonkey userscript that adds a **Clip Prep** toggle to Google Search **AI Mode** (`udm=50`). Turn it **ON** before clipping with the [Obsidian Web Clipper](https://obsidian.md/clipper) to translate Google's proprietary DOM into standard HTML — lossless LaTeX, real headings, labeled source links, and aligned ASCII diagrams. Turn it **OFF** to fully restore the original page.

## The problem / the fix

Google AI Mode renders answers with non-semantic DOM: formulas as SVG glyphs and speech-text carriers, section titles as `<div role="heading">` (not real `h1`–`h6`), citation chips as empty `<a href>` anchors, and ASCII art in `<pre>` blocks that lose alignment when clipped. The Obsidian Web Clipper (Defuddle + Turndown + MathML handling) only understands **standard HTML**.

**Clip Prep** is a reversible shim: a floating toggle rewrites the page in place, you clip, then toggle OFF to put Google back exactly as it was.

## Requirements

- **Chrome** or another Chromium browser
- **[Tampermonkey](https://www.tampermonkey.net/)** extension
- **[Obsidian Web Clipper](https://obsidian.md/clipper)** extension

## Installation (Tampermonkey)

1. Install [Tampermonkey](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo) from the Chrome Web Store.
2. Open Tampermonkey → **Dashboard** → **Utilities** → **Import from file**, or create a new script.
3. Paste or import [`google-ai-obsidian-prep.user.js`](google-ai-obsidian-prep.user.js) from this repo (or the raw GitHub URL once published).
4. Save and ensure the script is **Enabled**.
5. Confirm the `@match` rules include `https://www.google.com/search*` and `https://google.com/search*`.

## Usage

1. Open Google Search in **AI Mode** (URL contains `udm=50`, or use the AI overview UI).
2. Wait for the answer to finish loading (math widgets appear).
3. Click **Clip mode: OFF → ON** on the floating **Clip Prep** panel (bottom-left), or press **Alt+Shift+M**.
4. Read the toast (bottom-right): it reports how many formulas, headings, and links were prepared, e.g. `Clip mode ON (42 math, 3 headings, 5 links). Clip now, then toggle OFF.`
5. Run **Obsidian Web Clipper** (`Alt+Shift+O` quick clip or `Ctrl+Shift+O`).
6. Click **Clip mode: ON → OFF** to restore Google's normal rendering.

**Important:** Clip only while toggle is **ON**. Clipping after turning OFF sends raw Google math to the clipper again.

**Optional auto mode:** Tampermonkey menu → **Auto preprocess** prepares on every search load. Default is **OFF** (recommended) so Google looks normal while you read.

### Manual fallback (one tab)

Paste [`google-ai-obsidian-prep.console.js`](google-ai-obsidian-prep.console.js) into DevTools Console on the search tab, then clip immediately. No toggle/restore UI — changes are not automatically reversible.

## What it transforms

The clipper stack (Defuddle, Turndown, `mathml-to-latex`) only handles standard constructs. Clip Prep translates Google's proprietary DOM into what the clipper already expects.

| Google AI mode construct | What the clipper does with it raw | Clip-mode translation | Markdown result |
|---|---|---|---|
| Math: SVG glyphs + `data-xpm-latex` + speech text | GIF/SVG junk, `$bold cap P$` speech | `<math data-latex="…" alttext="…">` + Unicode annotation | `$\mathbf{P}$` / `$$…$$` |
| Titles: `<div role="heading" aria-level="3">` | Plain paragraph (ARIA ignored) | Real `<h3>` nested in the div | `### Title` |
| User bubbles: `<span role="heading" aria-level="2">` | Must **not** become headings | Skipped (DIV-only, ≤120 chars) | Plain paragraph |
| Citation chips: `<a href aria-label="arXiv …">` **empty** | Dropped (empty anchor) | Text label from `aria-label` | `[arXiv](https://…)` |
| Standalone centered equations | Inline `$…$` mid-line | `display="block"` when widget is block's only content | Centered `$$…$$` |
| ASCII diagrams in `<pre>` (first line indented) | First-line indent hard-trimmed | Leading spaces → U+2800 braille blanks (diagrams only) | Aligned fenced block |
| Greek/operator Unicode in MathML | Lost or speech-text garbage | Converted to TeX via internal maps | Proper LaTeX |

Layout differences in Obsidian (loose list spacing, etc.) are rendering choices, not clip defects.

## Screenshots

> Placeholder paths — add images per [`docs/screenshots/CAPTURE-LIST.md`](docs/screenshots/CAPTURE-LIST.md).

![Google AI Mode with Clip Prep panel visible, toggle OFF](docs/screenshots/clip-prep-button-off.png)

![Clip Prep toggled ON with toast showing math/heading/link counts](docs/screenshots/clip-prep-button-on.png)

![Obsidian Web Clipper popup over a prepped Google AI answer](docs/screenshots/obsidian-clipper-popup.png)

![Clipped Obsidian note with rendered LaTeX beside the Google original](docs/screenshots/obsidian-note-latex.png)

![Tampermonkey dashboard showing the script installed and enabled](docs/screenshots/tampermonkey-installed.png)

## Dev tools (`tools/`)

Maintenance and regression helpers. **Always use an isolated Chrome profile** — never your daily profile or CDP port `9222`.

| File | Purpose |
|------|---------|
| [`tools/e2e.mjs`](tools/e2e.mjs) | CDP E2E: run console preprocessor → markdown extract → write `out/e2e-test.md` → scan for artifacts |
| [`tools/dom-probe.mjs`](tools/dom-probe.mjs) | Dump heading, citation, GIF-carrier, and `<pre>` structures from a live AI Mode page |
| [`tools/markdown-extract.js`](tools/markdown-extract.js) | E2E-only DOM→markdown helper mirroring clipper behavior (not used in daily workflow) |

### Running E2E (PowerShell)

```powershell
cd path\to\google-ai-obsidian-prep
node tools/e2e.mjs
```

Defaults (override with env vars):

| Variable | Default |
|----------|---------|
| `GAIPREP_CDP_PORT` | `9340` |
| `GAIPREP_CDP_PROFILE` | `./out/e2e-profile` |
| `GAIPREP_OUT_FILE` | `./out/e2e-test.md` |
| `GAIPREP_CLIPPER_EXT` | `./out/clipper-ext` (path to unpacked Obsidian Web Clipper, optional) |
| `GAIPREP_SEARCH_URL` | Math coupling query with `udm=50` |
| `CHROME_PATH` | `C:\Program Files\Google\Chrome\Application\chrome.exe` |

### DOM probe

```powershell
node tools/dom-probe.mjs
```

Prints JSON to stdout: ARIA headings, citation anchors, GIF carriers, diagram `<pre>` blocks. Use when Google changes DOM and you need new selectors.

## Maintenance caveat

This script depends on **Google's obfuscated class names** (e.g. `.dteT0b`, `.mTEjhd`, `data-xpm-latex`) and **Obsidian Web Clipper's sanitization rules** (`data-latex`, empty-node pruning, code-block dedent). It works today and is maintained against drift — when Google updates break clipping, inspect a formula in DevTools, walk up to the wrapper that still contains the SVG layer, and extend the widget chain in `gaiPrepPreprocess()`.

Prefer leaving visible artifacts over deleting unrelated page content.

## License

MIT — see [LICENSE](LICENSE).
