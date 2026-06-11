# Google AI LaTeX → Obsidian MD

A Tampermonkey userscript that gets **lossless LaTeX** from Google Search **AI Mode** (`udm=50`) into Obsidian Markdown via the [Obsidian Web Clipper](https://obsidian.md/clipper). Toggle **clip mode ON** to rewrite Google's proprietary DOM into standard HTML the clipper understands — formulas as `data-latex` math, real headings, labeled source links, and aligned ASCII diagrams. Toggle **OFF** to fully restore the original page.

![Side-by-side: Google AI answer clipped with clip mode ON — lossless LaTeX rendered in Obsidian](docs/screenshots/side-by-side-clip-on.png)

## Why this exists

Google AI Mode renders math as proprietary widgets: SVG glyph layers, hidden MathML, speech-text carriers, and `data-xpm-latex` attributes buried in obfuscated markup. Clipping those answers with the Obsidian Web Clipper produced broken output — duplicated TeX with double backslashes, GIF/SVG junk, speech strings like `$bold cap P$`, empty `$$` blocks, and formulas that vanished entirely.

This script was built iteratively against the clipper's actual sanitization pipeline: Defuddle content extraction, Readability empty-node pruning, Turndown HTML→Markdown rules, and the clipper's `data-latex` / MathML handling. Each version targeted a specific failure mode until LaTeX survived losslessly into Obsidian's MathJax engine.

Later releases extended the same reversible shim to non-math clip defects Google introduces:

- **Heading hierarchy** — section titles are `<div role="heading" aria-level="N">`, not real `h1`–`h6`; Turndown ignores ARIA and clips them as plain paragraphs.
- **Source links** — citation chips are empty `<a href>` anchors with only `aria-label`; the clipper drops empty links.
- **Standalone block math** — centered equations on their own line need `display="block"` to export as `$$…$$`, not inline `$…$`.
- **Unicode math in headings** — Defuddle flattens heading content to plain text, so body TeX rules never fire there; annotations use Unicode glyphs instead of leaking raw `\\Lambda`.
- **ASCII diagram indent** — the clipper's code-block standardizer hard-trims leading whitespace, destroying box-drawing alignment in `<pre>` blocks.

**Target output:** Obsidian Markdown + MathJax via the Obsidian Web Clipper. Other clippers or math engines may need different DOM contracts or tweaks.

## Requirements

- **Chrome** or another Chromium browser
- **[Tampermonkey](https://www.tampermonkey.net/)** extension
- **[Obsidian Web Clipper](https://obsidian.md/clipper)** extension

## Installation (Tampermonkey)

1. Install [Tampermonkey](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo) from the Chrome Web Store.

   ![Tampermonkey browser extension popup](docs/screenshots/tampermonkey-popup.png)

2. Open Tampermonkey → **Dashboard** → **Utilities** → **Import from file**, or create a new script.

   ![Tampermonkey Utilities tab — Import from file](docs/screenshots/tampermonkey-import-from-file.png)

3. Paste or import [`google-ai-latex-2-obsidian-md.user.js`](google-ai-latex-2-obsidian-md.user.js) from this repo (or the raw GitHub URL once published).
4. Save and ensure the script is **Enabled**.

   ![Tampermonkey dashboard with Google AI LaTeX → Obsidian MD installed and enabled](docs/screenshots/tampermonkey-installed.png)

5. Confirm the `@match` rules include `https://www.google.com/search*` and `https://google.com/search*`.

## Usage

1. Open Google Search in **AI Mode** (URL contains `udm=50`, or use the AI overview UI).
2. Wait for the answer to finish loading (math widgets appear).
3. Click **Clip mode: OFF → ON** on the floating **AI LaTeX → Obsidian** panel (bottom-left), or press **Alt+Shift+M**.
4. Read the toast (bottom-right): it reports how many formulas, headings, and links were prepared, e.g. `Clip mode ON (42 math, 3 headings, 5 links). Clip now, then toggle OFF.`
5. Run **Obsidian Web Clipper** (`Alt+Shift+O` quick clip or `Ctrl+Shift+O`).
6. Click **Clip mode: ON → OFF** to restore Google's normal rendering.

**Important:** Clip only while toggle is **ON**. Clipping after turning OFF sends raw Google math to the clipper again.

**Optional auto mode:** Tampermonkey menu → **Auto preprocess** prepares on every search load. Default is **OFF** (recommended) so Google looks normal while you read.

### Manual fallback (one tab)

Paste [`google-ai-latex-2-obsidian-md.console.js`](google-ai-latex-2-obsidian-md.console.js) into DevTools Console on the search tab, then clip immediately. No toggle/restore UI — changes are not automatically reversible.

## What it transforms

The clipper stack (Defuddle, Turndown, `mathml-to-latex`) only handles standard constructs. Clip mode translates Google's proprietary DOM into what the clipper already expects.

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

### Before and after

Clipping Google AI Mode **without** clip-mode prep breaks LaTeX — duplicated backslashes, speech-text garbage, and empty math blocks:

![Side-by-side with clip mode OFF — broken clip output in Obsidian](docs/screenshots/side-by-side-clip-off.png)

With **clip mode ON**, the same answer clips into clean `$…$` and `$$…$$` that MathJax renders correctly:

![Side-by-side with clip mode ON — lossless LaTeX in Obsidian](docs/screenshots/side-by-side-clip-on.png)

### Source page

Google AI Mode renders math as proprietary widgets. This is a typical answer before clipping:

![Google AI Mode answer with LaTeX formulas in the default view](docs/screenshots/google-ai-mode-latex.png)

### Clip mode toggle

**OFF** — the floating **AI LaTeX → Obsidian** panel leaves Google's native rendering intact:

![Clip mode OFF — full answer page with toggle panel](docs/screenshots/clip-mode-off-1.png)

![Clip mode OFF — close-up of toggle button state](docs/screenshots/clip-mode-off-2.png)

**ON** — the DOM is rewritten for the clipper; the toast reports formula, heading, and link counts:

![Clip mode ON — full answer page after preprocessing](docs/screenshots/clip-mode-on-1.png)

![Clip mode ON — close-up of toggle and toast](docs/screenshots/clip-mode-on-2.png)

### Obsidian Web Clipper

Run the clipper while clip mode stays **ON**:

![Obsidian Web Clipper popup over a prepped Google AI answer](docs/screenshots/obsidian-clipper-popup.png)

See [`docs/screenshots/CAPTURE-LIST.md`](docs/screenshots/CAPTURE-LIST.md) to regenerate these images if the UI drifts.

## Dev tools (`tools/`)

Maintenance and regression helpers. **Always use an isolated Chrome profile** — never your daily profile or CDP port `9222`.

| File | Purpose |
|------|---------|
| [`tools/e2e.mjs`](tools/e2e.mjs) | CDP E2E: run console preprocessor → markdown extract → write `out/e2e-test.md` → scan for artifacts |
| [`tools/dom-probe.mjs`](tools/dom-probe.mjs) | Dump heading, citation, GIF-carrier, and `<pre>` structures from a live AI Mode page |
| [`tools/markdown-extract.js`](tools/markdown-extract.js) | E2E-only DOM→markdown helper mirroring clipper behavior (not used in daily workflow) |

### Running E2E (PowerShell)

```powershell
cd path\to\google-ai-latex-2-obsidian-md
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
