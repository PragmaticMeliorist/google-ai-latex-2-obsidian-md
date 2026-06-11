// ==UserScript==
// @name         Google AI LaTeX → Obsidian MD
// @namespace    https://github.com/google-ai-latex-2-obsidian-md
// @version      1.10.0
// @description  Lossless LaTeX from Google AI Mode for Obsidian Web Clipper. Swap-in MathML (selection-safe); real headings from aria-level; labels for empty citation links; diagram indent + standalone block math fixes.
// @author       google-ai-latex-2-obsidian-md contributors
// @match        https://www.google.com/search*
// @match        https://google.com/search*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @license      MIT
// ==/UserScript==

(function () {
  "use strict";

  const LOG_PREFIX = "[AI LaTeX → Obsidian]";
  const STORAGE_AUTO = "gaiprep_auto";
  const HOTKEY_TOGGLE = { alt: true, shift: true, code: "KeyM" };
  const DEBOUNCE_MS = 400;
  const POLL_MS = 500;
  const POLL_MAX = 60;

  let debounceTimer = null;
  let pollTimer = null;
  /** @type {Map<Element, { widget: Element, parent: Node, next: Node | null }>} */
  const clipRestore = new Map();
  /** @type {Map<Element, { target: Element, html: string }>} */
  const preRestore = new Map();

  function isAutoEnabled() {
    return GM_getValue(STORAGE_AUTO, false) === true;
  }

  function setAutoEnabled(enabled) {
    GM_setValue(STORAGE_AUTO, !!enabled);
    registerMenus();
    updatePanel();
    if (!enabled && isClipModeActive()) {
      disableClipMode();
      showToast("Auto OFF — clip mode turned off (page restored).");
    } else {
      showToast(
        enabled
          ? "Auto ON — clip mode on load. Toggle OFF to restore readable view."
          : "Auto OFF — toggle clip mode when clipping (Alt+Shift+M)."
      );
    }
  }

  function showToast(message) {
    const id = "gaiprep-toast";
    document.getElementById(id)?.remove();
    const el = document.createElement("div");
    el.id = id;
    el.textContent = message;
    Object.assign(el.style, {
      position: "fixed",
      bottom: "20px",
      right: "20px",
      zIndex: "2147483647",
      maxWidth: "360px",
      padding: "12px 14px",
      borderRadius: "8px",
      background: "#1e1e1e",
      color: "#f5f5f5",
      font: "13px/1.4 system-ui, sans-serif",
      boxShadow: "0 4px 24px rgba(0,0,0,.35)",
      border: "1px solid #444",
    });
    document.documentElement.appendChild(el);
    setTimeout(() => el.remove(), 4500);
  }

  function isClipModeActive() {
    return document.documentElement.classList.contains("gaiprep-clip-ready");
  }

  function isInsidePreservedGoogleMath(node) {
    return !!node.closest(".gaiprep-clip-target");
  }

  function setClipReadyMode(on) {
    document.documentElement.classList.toggle("gaiprep-clip-ready", !!on);
  }

  function swapToClipTarget(widget, clipTarget) {
    if (!widget?.parentNode || widget.classList?.contains("gaiprep-clip-target")) return false;
    const parent = widget.parentNode;
    clipRestore.set(clipTarget, { widget, parent, next: widget.nextSibling });
    parent.insertBefore(clipTarget, widget);
    widget.remove();
    return true;
  }

  function restoreAllClipTargets() {
    let restored = 0;
    unwrapLegacyPairs();
    for (const clip of Array.from(document.querySelectorAll(".gaiprep-clip-target"))) {
      const ref = clipRestore.get(clip);
      // Insert at the clip's CURRENT position: heading promotion may have moved
      // it under a different parent than the one recorded at swap time.
      if (ref?.widget && clip.parentNode) {
        clip.parentNode.insertBefore(ref.widget, clip);
      }
      clip.remove();
      if (ref) clipRestore.delete(clip);
      restored += 1;
    }
    return restored;
  }

  /**
   * Google AI mode renders section titles as <div role="heading" aria-level="N">,
   * which Turndown ignores (only real h1-h6 become "#" markdown). Move each
   * title's inline content into a real <hN> nested INSIDE the div (the div
   * keeps its position/styling; nesting the div inside hN instead would put
   * block content in a heading, which Turndown renders as a broken "## \n\n").
   * Restorable: hN children are moved back out and the hN removed on toggle OFF.
   */
  function promoteAriaHeadings() {
    let promoted = 0;
    for (const el of Array.from(document.querySelectorAll('[role="heading"][aria-level]'))) {
      if (/^H[1-6]$/.test(el.tagName)) continue;
      // Google marks user chat bubbles as <span role="heading" aria-level="2">
      // for screen readers — only DIV titles with short text are real headings.
      if (el.tagName !== "DIV") continue;
      const textLen = (el.textContent || "").trim().length;
      if (!textLen || textLen > 120) continue;
      if (el.closest("h1, h2, h3, h4, h5, h6, .gaiprep-clip-target, #gaiprep-panel")) continue;
      if (el.querySelector(":scope > .gaiprep-heading-promo")) continue;
      const level = Math.min(6, Math.max(1, parseInt(el.getAttribute("aria-level"), 10) || 3));
      const heading = document.createElement(`h${level}`);
      heading.classList.add("gaiprep-heading-promo");
      while (el.firstChild) heading.appendChild(el.firstChild);
      el.appendChild(heading);
      promoted += 1;
    }
    return promoted;
  }

  function restorePromotedHeadings() {
    let restored = 0;
    for (const heading of Array.from(document.querySelectorAll(".gaiprep-heading-promo"))) {
      const parent = heading.parentNode;
      while (heading.firstChild) parent.insertBefore(heading.firstChild, heading);
      heading.remove();
      restored += 1;
    }
    return restored;
  }

  /**
   * Google citation chips / source-card overlays are <a href> elements with an
   * aria-label but NO content at all — the clipper drops empty anchors, so the
   * source URLs vanish from clips. Inject a small text label (from aria-label,
   * falling back to hostname) so the clipper emits [label](url). Restorable.
   */
  function cleanAnchorLabel(raw) {
    return String(raw || "")
      .replace(/\s*-\s*View related links\s*$/i, "")
      .replace(/\.?\s*Opens in new tab\.?\s*$/i, "")
      .trim();
  }

  function labelEmptyExternalLinks() {
    let labeled = 0;
    for (const anchor of Array.from(document.querySelectorAll('a[href^="http"]'))) {
      if (anchor.closest(".gaiprep-clip-target, #gaiprep-panel")) continue;
      if (anchor.textContent.trim()) continue;
      if (anchor.querySelector(".gaiprep-link-label")) continue;
      let hostname = "";
      try {
        hostname = new URL(anchor.href).hostname;
      } catch {
        continue;
      }
      if (/(^|\.)google\.[a-z.]+$/.test(hostname)) continue;
      const label =
        cleanAnchorLabel(anchor.getAttribute("aria-label")) || hostname.replace(/^www\./, "");
      if (!label) continue;
      const span = document.createElement("span");
      span.className = "gaiprep-link-label";
      span.textContent = label;
      anchor.appendChild(span);
      labeled += 1;
    }
    return labeled;
  }

  function removeLinkLabels() {
    let removed = 0;
    for (const span of Array.from(document.querySelectorAll(".gaiprep-link-label"))) {
      span.remove();
      removed += 1;
    }
    return removed;
  }

  /**
   * The clipper's code-block standardizer dedents by the COMMON indent and then
   * hard-trims leading whitespace (`.replace(/^\s+|\s+$/g,"")`). In ASCII
   * diagrams whose first line is indented more than the minimum (e.g. a box
   * top border above flush-left labels), only that first line loses its
   * spaces — misaligning the art. Replace the first line's leading whitespace
   * with U+2800 (braille blank: non-whitespace, monospace cell width) so the
   * trim can't touch it. Only applied to blocks containing box-drawing chars,
   * never to real code. Restorable.
   */
  function protectDiagramIndent() {
    let fixed = 0;
    for (const pre of Array.from(document.querySelectorAll("pre"))) {
      if (pre.closest(".gaiprep-clip-target, #gaiprep-panel")) continue;
      if (preRestore.has(pre)) continue;
      const target = pre.querySelector("code") || pre;
      const text = target.textContent || "";
      if (!text.includes("\n")) continue;
      if (!/[\u2500-\u257F\u2580-\u259F]/.test(text)) continue;
      const lines = text.split("\n");
      const idx = lines.findIndex((line) => line.trim());
      if (idx < 0) continue;
      const indent = lines[idx].match(/^[ \t]+/);
      if (!indent) continue;
      lines[idx] = "\u2800".repeat(indent[0].length) + lines[idx].slice(indent[0].length);
      preRestore.set(pre, { target, html: target.innerHTML });
      target.textContent = lines.join("\n");
      fixed += 1;
    }
    return fixed;
  }

  function restoreDiagramIndent() {
    let restored = 0;
    for (const [pre, ref] of Array.from(preRestore)) {
      if (ref.target?.isConnected) ref.target.innerHTML = ref.html;
      preRestore.delete(pre);
      restored += 1;
    }
    return restored;
  }

  function unwrapLegacyPairs() {
    for (const pair of Array.from(document.querySelectorAll(".gaiprep-math-pair"))) {
      const parent = pair.parentNode;
      if (!parent) continue;
      const clip = pair.querySelector(":scope > .gaiprep-clip-target");
      const widget = [...pair.children].find((c) => !c.classList.contains("gaiprep-clip-target"));
      if (widget) parent.insertBefore(widget, pair);
      if (clip) parent.insertBefore(clip, pair);
      pair.remove();
    }
  }

  function shouldIncludeClipInSelection(range, clip) {
    if (range.intersectsNode(clip)) return true;
    const root = range.commonAncestorContainer;
    const rootEl = root.nodeType === 1 ? root : root.parentElement;
    if (!rootEl?.contains(clip)) return false;
    const clipRow = clip.closest("li, p, [role='listitem']");
    if (!clipRow) return false;
    const startEl =
      range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
    const endEl = range.endContainer.nodeType === 3 ? range.endContainer.parentElement : range.endContainer;
    if (!startEl || !endEl) return false;
    return clipRow === startEl.closest("li, p, [role='listitem']") || clipRow === endEl.closest("li, p, [role='listitem']");
  }

  function expandSelectionForClipMath() {
    const sel = window.getSelection();
    if (!sel?.rangeCount || sel.isCollapsed || !isClipModeActive()) return;
    const range = sel.getRangeAt(0);
    const root = range.commonAncestorContainer;
    const rootEl = root.nodeType === 1 ? root : root.parentElement;
    if (!rootEl) return;

    const clips = [];
    rootEl.querySelectorAll(".gaiprep-clip-target").forEach((clip) => {
      if (shouldIncludeClipInSelection(range, clip)) clips.push(clip);
    });
    if (!clips.length) return;

    const merged = range.cloneRange();
    for (const clip of clips) {
      const clipRange = document.createRange();
      clipRange.selectNode(clip);
      if (merged.compareBoundaryPoints(Range.START_TO_START, clipRange) > 0) {
        merged.setStartBefore(clip);
      }
      if (merged.compareBoundaryPoints(Range.END_TO_END, clipRange) < 0) {
        merged.setEndAfter(clip);
      }
    }
    sel.removeAllRanges();
    sel.addRange(merged);
  }

  function hookSelectionForClip() {
    if (window.__gaiprepSelectionHook) return;
    window.__gaiprepSelectionHook = true;
    const run = () => {
      if (!isClipModeActive()) return;
      requestAnimationFrame(() => expandSelectionForClipMath());
    };
    document.addEventListener("mouseup", run, true);
    document.addEventListener("keyup", run, true);
  }

  function stopCleanupObserver() {
    window.__gaiprepObserver?.disconnect();
    window.__gaiprepObserver = null;
  }

  function injectStyles() {
    if (document.getElementById("gaiprep-styles")) return;
    const style = document.createElement("style");
    style.id = "gaiprep-styles";
    style.textContent = `
      #gaiprep-panel {
        position: fixed;
        bottom: 20px;
        left: 20px;
        z-index: 2147483647;
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px;
        border-radius: 10px;
        background: #1e1e1e;
        border: 1px solid #555;
        box-shadow: 0 4px 24px rgba(0,0,0,.35);
        font: 12px/1.3 system-ui, sans-serif;
      }
      #gaiprep-panel .gaiprep-panel-title {
        color: #aaa;
        font-size: 11px;
        margin-bottom: 2px;
      }
      #gaiprep-panel button {
        cursor: pointer;
        border: 1px solid #666;
        border-radius: 6px;
        padding: 7px 10px;
        background: #2a2a2a;
        color: #f5f5f5;
        text-align: left;
      }
      #gaiprep-panel button:hover { background: #363636; }
      #gaiprep-panel button:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      #gaiprep-panel button.gaiprep-active {
        border-color: #6b9fff;
        background: #1a2a44;
      }
      .gaiprep-clip-target.gaiprep-math-inline {
        display: inline;
      }
      .gaiprep-clip-target.gaiprep-math-block {
        display: block;
        margin: 0.35em 0;
      }
      .gaiprep-clip-target math {
        position: absolute !important;
        width: 1px !important;
        height: 1px !important;
        padding: 0 !important;
        margin: -1px !important;
        overflow: hidden !important;
        clip: rect(0, 0, 0, 0) !important;
        white-space: nowrap !important;
        border: 0 !important;
      }
      html:not(.gaiprep-clip-ready) .gaiprep-clip-target {
        display: none !important;
      }
      /* hN wrapper must not alter the page look; the inner Google div keeps its styling */
      .gaiprep-heading-promo {
        margin: 0;
        padding: 0;
        font: inherit;
        display: block;
      }
      /* keep injected link labels from cluttering the live page; clipper still reads them */
      .gaiprep-link-label {
        font-size: 10px;
        opacity: 0.55;
      }
    `;
    document.documentElement.appendChild(style);
  }

  function updatePanel() {
    const panel = document.getElementById("gaiprep-panel");
    if (!panel) return;
    const clipReady = isClipModeActive();
    const toggleBtn = panel.querySelector("#gaiprep-btn-toggle");
    const autoBtn = panel.querySelector("#gaiprep-btn-auto");
    if (toggleBtn) {
      toggleBtn.textContent = clipReady ? "Clip mode: ON (click to restore)" : "Clip mode: OFF (click to prepare)";
      toggleBtn.classList.toggle("gaiprep-active", clipReady);
    }
    if (autoBtn) {
      autoBtn.textContent = isAutoEnabled()
        ? "Auto: ON (prepares on load)"
        : "Auto: OFF (recommended)";
      autoBtn.classList.toggle("gaiprep-active", isAutoEnabled());
    }
  }

  function ensurePanel() {
    injectStyles();
    if (document.getElementById("gaiprep-panel")) {
      updatePanel();
      return;
    }
    const panel = document.createElement("div");
    panel.id = "gaiprep-panel";
    panel.innerHTML = `
      <div class="gaiprep-panel-title">AI LaTeX → Obsidian</div>
      <button type="button" id="gaiprep-btn-toggle">Clip mode: OFF (click to prepare)</button>
      <button type="button" id="gaiprep-btn-auto">Auto: OFF (recommended)</button>
    `;
    panel.querySelector("#gaiprep-btn-toggle").addEventListener("click", () => toggleClipMode());
    panel.querySelector("#gaiprep-btn-auto").addEventListener("click", () => setAutoEnabled(!isAutoEnabled()));
    document.documentElement.appendChild(panel);
    updatePanel();
  }

  function removeLegacyPreprocessNodes() {
    let removed = 0;
    for (const node of Array.from(
      document.querySelectorAll("[data-gaiprep-snapshot-id], [data-gaiprep-math-preprocessed]")
    )) {
      if (node.classList.contains("gaiprep-clip-target")) continue;
      node.remove();
      removed += 1;
    }
    return removed;
  }

  function disableClipMode() {
    setClipReadyMode(false);
    stopCleanupObserver();
    restorePromotedHeadings();
    removeLinkLabels();
    restoreDiagramIndent();
    const restored = restoreAllClipTargets();
    const legacyRemoved = removeLegacyPreprocessNodes();
    updatePanel();
    if (restored > 0) {
      showToast(`Readable view restored (${restored} formula region(s)).`);
    } else if (legacyRemoved > 0) {
      showToast("Removed old preprocess markup. Refresh if anything still looks wrong.");
    } else {
      showToast("Clip mode OFF — page unchanged.");
    }
    return restored;
  }

  function enableClipMode() {
    const report = gaiPrepPreprocess();
    report.headingsPromoted = promoteAriaHeadings();
    report.linksLabeled = labelEmptyExternalLinks();
    report.diagramsProtected = protectDiagramIndent();
    setClipReadyMode(true);
    const count = report.xpmReplaced + report.mathmlReplaced;
    updatePanel();
    if (count > 0) {
      console.info(LOG_PREFIX, "clip mode ON", report);
      showToast(
        `Clip mode ON (${count} math, ${report.headingsPromoted} headings, ${report.linksLabeled} links). Clip now, then toggle OFF.`
      );
    } else if (document.querySelector(".gaiprep-clip-target")) {
      showToast("Clip mode ON. Use Obsidian Web Clipper, then toggle OFF to restore.");
    } else if (hasMathWidgets()) {
      showToast("Math found but not converted yet — wait for load, then toggle ON again.");
    } else if (report.headingsPromoted > 0 || report.linksLabeled > 0) {
      showToast(
        `Clip mode ON (no math; ${report.headingsPromoted} headings, ${report.linksLabeled} links prepared).`
      );
    } else {
      setClipReadyMode(false);
      restorePromotedHeadings();
      removeLinkLabels();
      restoreDiagramIndent();
      showToast("No Google math widgets here (AI mode / udm=50 helps).");
    }
    return report;
  }

  function toggleClipMode() {
    try {
      if (isClipModeActive()) {
        disableClipMode();
        return false;
      }
      enableClipMode();
      return true;
    } catch (error) {
      console.error(LOG_PREFIX, "toggle failed", error);
      showToast(`Clip mode error: ${error.message} — see console (F12).`);
      return isClipModeActive();
    }
  }

  function isBlockFormula(tex, mathEl) {
    if (/\\begin\{(matrix|pmatrix|bmatrix|vmatrix|Vmatrix|array|cases)\}/.test(tex)) return true;
    if (mathEl) {
      return mathEl.getAttribute("display") === "block" || !!mathEl.querySelector("mtable");
    }
    return false;
  }

  // Google centers an equation on its own line when its block container holds
  // nothing else; export those as $$ blocks instead of inline $...$.
  function isStandaloneFormula(widget) {
    const block = widget.closest("div, p, li, td, th");
    if (!block) return false;
    return block.textContent.trim() === widget.textContent.trim();
  }

  /**
   * Best-effort TeX -> readable Unicode. Used for the <annotation> text inside
   * our <math> nodes: contexts where the clipper's data-latex rule fires never
   * show it, but contexts that flatten to plain text (headings via Defuddle)
   * leak the annotation — so it must read like the rendered formula
   * ("Λ"), not like escaped TeX ("\\Lambda").
   */
  function texToPlainText(tex) {
    const sym = {
      Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
      Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
      alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε",
      zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ",
      mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ",
      upsilon: "υ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
      pm: "±", mp: "∓", times: "×", cdot: "·", div: "÷", ne: "≠", le: "≤",
      ge: "≥", approx: "≈", infty: "∞", partial: "∂", nabla: "∇",
      in: "∈", notin: "∉", sum: "∑", prod: "∏", int: "∫",
      to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒",
      Leftrightarrow: "⇔", land: "∧", lor: "∨", neg: "¬", cap: "∩", cup: "∪",
      subset: "⊂", subseteq: "⊆", oplus: "⊕", otimes: "⊗", odot: "⊙",
      propto: "∝", forall: "∀", exists: "∃", emptyset: "∅",
      langle: "⟨", rangle: "⟩", vdots: "⋮", ldots: "…", cdots: "⋯",
    };
    let s = String(tex || "");
    for (let i = 0; i < 3; i += 1) {
      s = s.replace(
        /\\(?:mathbf|boldsymbol|bold|mathrm|mathit|mathcal|mathbb|text|operatorname)\s*\{([^{}]*)\}/g,
        "$1"
      );
    }
    s = s.replace(/\\left|\\right|\\Big|\\big|\\Bigg|\\bigg/g, "");
    s = s.replace(/\\[,;:!]/g, " ");
    s = s.replace(/\\([A-Za-z]+)/g, (match, name) => sym[name] ?? name);
    s = s.replace(/[{}]/g, "");
    return s.replace(/\s+/g, " ").trim();
  }

  function createClipperMathReplacement(tex, isBlock) {
    const NS = "http://www.w3.org/1998/Math/MathML";
    const wrapper = document.createElement("span");
    wrapper.classList.add("gaiprep-clip-target");
    wrapper.setAttribute("data-gaiprep-math-preprocessed", "1");
    wrapper.setAttribute("data-gaiprep-source", "xpm-latex");
    wrapper.classList.add(isBlock ? "gaiprep-math-block" : "gaiprep-math-inline");

    // Clipper findings (verified against exports):
    // - markdown math rule emits ONLY data-latex; text inside <math> is ignored
    //   (v1.8.0: annotation text + no data-latex => empty "$$")
    // - elements with no text content get pruned before math handling
    //   (v1.8.2: data-latex + empty <math> => formula deleted entirely)
    // So: data-latex carries the TeX, annotation text keeps the node alive.
    const math = document.createElementNS(NS, "math");
    math.setAttribute("display", isBlock ? "block" : "inline");
    math.setAttribute("data-latex", tex);
    math.setAttribute("alttext", tex);

    const semantics = document.createElementNS(NS, "semantics");
    semantics.appendChild(document.createElementNS(NS, "mrow"));
    const annotation = document.createElementNS(NS, "annotation");
    annotation.setAttribute("encoding", "application/x-tex");
    // Unicode-ish text, NOT raw TeX: where the markdown math rule fires this is
    // never emitted; where content is flattened to text (headings) it leaks,
    // and escaped TeX there reads as "\\Lambda" garbage.
    annotation.textContent = texToPlainText(tex) || tex;
    semantics.appendChild(annotation);
    math.appendChild(semantics);
    wrapper.appendChild(math);
    return wrapper;
  }

  /**
   * Core preprocessor (synced with google-ai-latex-2-obsidian-md.console.js).
   * Maintenance: if Google changes DOM, inspect data-xpm-latex / data-xpm-copy-root
   * and extend the .dteT0b / .mTEjhd widget chain in this function.
   */
  function gaiPrepPreprocess() {
    const greek = new Map([
      ["Α", "A"], ["Β", "B"], ["Γ", "\\Gamma"], ["Δ", "\\Delta"], ["Ε", "E"],
      ["Ζ", "Z"], ["Η", "H"], ["Θ", "\\Theta"], ["Ι", "I"], ["Κ", "K"],
      ["Λ", "\\Lambda"], ["Μ", "M"], ["Ν", "N"], ["Ξ", "\\Xi"], ["Ο", "O"],
      ["Π", "\\Pi"], ["Ρ", "P"], ["Σ", "\\Sigma"], ["Τ", "T"], ["Υ", "\\Upsilon"],
      ["Φ", "\\Phi"], ["Χ", "X"], ["Ψ", "\\Psi"], ["Ω", "\\Omega"],
      ["α", "\\alpha"], ["β", "\\beta"], ["γ", "\\gamma"], ["δ", "\\delta"],
      ["ε", "\\epsilon"], ["ζ", "\\zeta"], ["η", "\\eta"], ["θ", "\\theta"],
      ["ι", "\\iota"], ["κ", "\\kappa"], ["λ", "\\lambda"], ["μ", "\\mu"],
      ["ν", "\\nu"], ["ξ", "\\xi"], ["π", "\\pi"], ["ρ", "\\rho"],
      ["σ", "\\sigma"], ["τ", "\\tau"], ["υ", "\\upsilon"], ["φ", "\\phi"],
      ["χ", "\\chi"], ["ψ", "\\psi"], ["ω", "\\omega"],
    ]);

    const operators = new Map([
      ["−", "-"], ["±", "\\pm"], ["∓", "\\mp"], ["×", "\\times"], ["⋅", "\\cdot"],
      ["÷", "\\div"], ["≠", "\\ne"], ["≤", "\\le"], ["≥", "\\ge"], ["≈", "\\approx"],
      ["∞", "\\infty"], ["∂", "\\partial"], ["∇", "\\nabla"], ["∈", "\\in"],
      ["∉", "\\notin"], ["∑", "\\sum"], ["∏", "\\prod"], ["∫", "\\int"],
      ["→", "\\to"], ["←", "\\leftarrow"], ["↔", "\\leftrightarrow"],
      ["⇒", "\\Rightarrow"], ["⇔", "\\Leftrightarrow"], ["∧", "\\land"],
      ["∨", "\\lor"], ["¬", "\\neg"], ["∩", "\\cap"], ["∪", "\\cup"],
      ["⊂", "\\subset"], ["⊆", "\\subseteq"], ["⊕", "\\oplus"], ["⊗", "\\otimes"],
      ["⊙", "\\odot"], ["∝", "\\propto"], ["∀", "\\forall"], ["∃", "\\exists"],
      ["∅", "\\emptyset"], ["⁢", ""], ["⁡", ""], ["°", "^\\circ"],
    ]);

    const localName = (node) =>
      String(node?.localName || node?.nodeName || "")
        .toLowerCase()
        .split(":")
        .pop();
    const children = (node) =>
      Array.from(node?.childNodes || []).filter((child) => child.nodeType === 1);
    const text = (node) => String(node?.textContent || "").replace(/\s+/g, " ").trim();
    const braces = (value) => `{${value || ""}}`;
    const wrapBase = (value) =>
      /^[A-Za-z0-9]$/.test(value) || /^\\[A-Za-z]+$/.test(value) || /^\{.*\}$/.test(value)
        ? value
        : braces(value);
    const normalize = (value) =>
      String(value || "")
        .replace(/[ \t\r\n]+/g, " ")
        .replace(/\s+([,.;:])/g, "$1")
        .trim();

    function convert(node) {
      if (!node) return "";
      switch (localName(node)) {
        case "math":
        case "mrow":
          return children(node).map(convert).join("");
        case "semantics": {
          const presentation = children(node).find(
            (child) => localName(child) !== "annotation" && localName(child) !== "annotation-xml"
          );
          return convert(presentation);
        }
        case "mi": {
          const value = text(node);
          if (!value) return "";
          if (greek.has(value)) return greek.get(value);
          return value.length === 1 ? value : `\\mathrm{${value.replace(/[{}#$%&_]/g, "\\$&")}}`;
        }
        case "mn":
          return text(node);
        case "mo": {
          const value = text(node);
          if (operators.has(value)) return operators.get(value);
          if (value === "{") return "\\{";
          if (value === "}") return "\\}";
          return value;
        }
        case "mtext":
          return `\\text{${text(node).replace(/[{}#$%&_]/g, "\\$&")}}`;
        case "mspace":
          return "\\,";
        case "msub": {
          const c = children(node);
          return `${wrapBase(convert(c[0]))}_${braces(convert(c[1]))}`;
        }
        case "msup": {
          const c = children(node);
          return `${wrapBase(convert(c[0]))}^${braces(convert(c[1]))}`;
        }
        case "msubsup": {
          const c = children(node);
          return `${wrapBase(convert(c[0]))}_${braces(convert(c[1]))}^${braces(convert(c[2]))}`;
        }
        case "mfrac": {
          const c = children(node);
          return `\\frac{${convert(c[0])}}{${convert(c[1])}}`;
        }
        case "msqrt":
          return `\\sqrt{${children(node).map(convert).join("")}}`;
        case "mroot": {
          const c = children(node);
          return `\\sqrt[${convert(c[1])}]{${convert(c[0])}}`;
        }
        case "mtable": {
          const rows = children(node)
            .filter((row) => ["mtr", "mlabeledtr"].includes(localName(row)))
            .map((row) =>
              children(row)
                .filter((cell) => localName(cell) === "mtd")
                .map(convert)
                .join(" & ")
            );
          return `\\begin{bmatrix}${rows.join(" \\\\ ")}\\end{bmatrix}`;
        }
        case "mtd":
          return children(node).map(convert).join("");
        case "mtr":
        case "mlabeledtr":
          return children(node)
            .filter((cell) => localName(cell) === "mtd")
            .map(convert)
            .join(" & ");
        case "mfenced": {
          const open = node.getAttribute("open") || "(";
          const close = node.getAttribute("close") || ")";
          const separator = (node.getAttribute("separators") || ",").charAt(0) || ",";
          return `\\left${open}${children(node).map(convert).join(separator)}\\right${close}`;
        }
        case "mover": {
          const c = children(node);
          const base = convert(c[0]);
          const over = text(c[1]);
          if (over === "→") return `\\vec{${base}}`;
          if (over === "¯" || over === "‾") return `\\bar{${base}}`;
          if (over === "^") return `\\hat{${base}}`;
          return `\\overset{${convert(c[1])}}{${base}}`;
        }
        default:
          return children(node).map(convert).join("") || text(node);
      }
    }

    const report = {
      xpmConsidered: 0,
      xpmReplaced: 0,
      mathmlConsidered: 0,
      mathmlReplaced: 0,
      cleanupRemoved: 0,
      skipped: 0,
      samples: [],
      observerInstalled: false,
    };

    for (const root of Array.from(document.querySelectorAll("[data-xpm-copy-root]"))) {
      if (root.closest(".gaiprep-clip-target")) continue;
      report.xpmConsidered += 1;

      const ownTex = root.getAttribute("data-xpm-latex") || "";
      const nestedFullTexRoot = Array.from(
        root.querySelectorAll("[data-xpm-copy-root][data-xpm-latex]")
      ).find(
        (nestedRoot) =>
          nestedRoot !== root && String(nestedRoot.getAttribute("data-xpm-latex") || "").trim()
      );

      if (!ownTex.trim() && nestedFullTexRoot) {
        report.skipped += 1;
        continue;
      }

      const tex = normalize(
        ownTex || root.querySelector("[data-xpm-latex]")?.getAttribute("data-xpm-latex") || ""
      );
      if (!tex) {
        report.skipped += 1;
        continue;
      }

      const widget = root.closest(".dteT0b") || root.closest(".mTEjhd") || root;
      const isBlock = isBlockFormula(tex, null) || isStandaloneFormula(widget);
      const replacement = createClipperMathReplacement(tex, isBlock);

      if (swapToClipTarget(widget, replacement)) report.xpmReplaced += 1;
      if (report.samples.length < 20) report.samples.push(tex);
    }

    function cleanupGoogleMathArtifacts() {
      let removed = 0;

      for (const img of Array.from(document.querySelectorAll("img"))) {
        if (isInsidePreservedGoogleMath(img)) continue;
        const src = String(img.getAttribute("src") || "");
        if (src.startsWith("data:image/gif;base64,R0lGODlhAQABAIAA")) {
          img.remove();
          removed += 1;
        }
      }

      for (const svg of Array.from(document.querySelectorAll("svg"))) {
        if (isInsidePreservedGoogleMath(svg)) continue;
        const isGoogleXitsMathSvg =
          svg.getAttribute("aria-hidden") === "true" &&
          svg.getAttribute("direction") === "ltr" &&
          svg.innerHTML.includes("XITSMath-Regular");
        if (isGoogleXitsMathSvg) {
          svg.remove();
          removed += 1;
        }
      }

      for (const emptyMathWrapper of Array.from(document.querySelectorAll(".dteT0b, .mTEjhd"))) {
        if (isInsidePreservedGoogleMath(emptyMathWrapper)) continue;
        if (
          !emptyMathWrapper.textContent.trim() &&
          emptyMathWrapper.querySelectorAll("img, svg, math, [data-xpm-copy-root]").length === 0
        ) {
          emptyMathWrapper.remove();
          removed += 1;
        }
      }

      report.cleanupRemoved += removed;
      return removed;
    }

    cleanupGoogleMathArtifacts();

    if (!window.__gaiprepObserver) {
      window.__gaiprepObserver = new MutationObserver(() => {
        cleanupGoogleMathArtifacts();
        // Lazily revealed content (e.g. "Show all" cards) needs the same
        // structure prep; both calls are idempotent so the observer settles.
        if (isClipModeActive()) {
          promoteAriaHeadings();
          labelEmptyExternalLinks();
          protectDiagramIndent();
        }
      });
      window.__gaiprepObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
      report.observerInstalled = true;
    }

    for (const math of Array.from(document.querySelectorAll("math"))) {
      if (math.closest(".gaiprep-clip-target")) continue;
      report.mathmlConsidered += 1;
      const tex = normalize(convert(math));
      if (!tex) {
        report.skipped += 1;
        continue;
      }
      const isBlock = isBlockFormula(tex, math);
      const replacement = createClipperMathReplacement(tex, isBlock);
      replacement.setAttribute("data-gaiprep-source", "mathml-to-tex");
      if (swapToClipTarget(math, replacement)) report.mathmlReplaced += 1;
      if (report.samples.length < 20) report.samples.push(tex);
    }

    window.__gaiprepReport = report;
    return report;
  }

  function hasMathWidgets() {
    return (
      document.querySelector("[data-xpm-copy-root]") ||
      document.querySelector("math") ||
      document.querySelector("[data-gaiprep-math-preprocessed]")
    );
  }

  function runForClip() {
    if (!isClipModeActive()) return enableClipMode();
    return window.__gaiprepReport;
  }

  function scheduleRun() {
    if (!isAutoEnabled()) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (hasMathWidgets()) runForClip();
    }, DEBOUNCE_MS);
  }

  function waitThenRun() {
    if (!isAutoEnabled()) return;
    clearInterval(pollTimer);
    let attempts = 0;
    pollTimer = setInterval(() => {
      attempts += 1;
      if (hasMathWidgets()) {
        clearInterval(pollTimer);
        runForClip();
        return;
      }
      if (attempts >= POLL_MAX) {
        clearInterval(pollTimer);
      }
    }, POLL_MS);
  }

  function hookNavigation() {
    const fire = () => {
      if (!isAutoEnabled()) return;
      waitThenRun();
      scheduleRun();
    };
    window.addEventListener("popstate", fire);
    const wrap = (fn) =>
      function (...args) {
        const result = fn.apply(this, args);
        fire();
        return result;
      };
    history.pushState = wrap(history.pushState);
    history.replaceState = wrap(history.replaceState);
  }

  function hookDom() {
    if (window.__gaiprepDomHook) return;
    window.__gaiprepDomHook = true;
    const domObserver = new MutationObserver((records) => {
      if (!isAutoEnabled()) return;
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (
            node.matches?.("[data-xpm-copy-root], math") ||
            node.querySelector?.("[data-xpm-copy-root], math")
          ) {
            scheduleRun();
            return;
          }
        }
      }
    });
    domObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  function hookHotkey() {
    window.addEventListener(
      "keydown",
      (event) => {
        if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
        if (event.code === HOTKEY_TOGGLE.code) {
          event.preventDefault();
          toggleClipMode();
        }
      },
      true
    );
  }

  function registerMenus() {
    GM_registerMenuCommand(
      isAutoEnabled() ? "✓ Auto preprocess ON" : "Auto preprocess OFF (recommended)",
      () => setAutoEnabled(!isAutoEnabled())
    );
    GM_registerMenuCommand("Toggle clip mode (Alt+Shift+M)", () => toggleClipMode());
  }

  ensurePanel();
  registerMenus();
  hookHotkey();
  hookSelectionForClip();
  hookNavigation();
  hookDom();
  waitThenRun();
})();
