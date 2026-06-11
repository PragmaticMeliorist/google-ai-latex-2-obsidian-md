(() => {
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

  const localName = (node) => String(node?.localName || node?.nodeName || "").toLowerCase().split(":").pop();
  const children = (node) => Array.from(node?.childNodes || []).filter((child) => child.nodeType === 1);
  const text = (node) => String(node?.textContent || "").replace(/\s+/g, " ").trim();
  const braces = (value) => `{${value || ""}}`;
  const wrapBase = (value) => (/^[A-Za-z0-9]$/.test(value) || /^\\[A-Za-z]+$/.test(value) || /^\{.*\}$/.test(value)) ? value : braces(value);
  const normalize = (value) => String(value || "").replace(/[ \t\r\n]+/g, " ").replace(/\s+([,.;:])/g, "$1").trim();

  function convert(node) {
    if (!node) return "";
    switch (localName(node)) {
      case "math":
      case "mrow":
        return children(node).map(convert).join("");
      case "semantics": {
        const presentation = children(node).find((child) => localName(child) !== "annotation" && localName(child) !== "annotation-xml");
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
          .map((row) => children(row).filter((cell) => localName(cell) === "mtd").map(convert).join(" & "));
        return `\\begin{bmatrix}${rows.join(" \\\\ ")}\\end{bmatrix}`;
      }
      case "mtd":
        return children(node).map(convert).join("");
      case "mtr":
      case "mlabeledtr":
        return children(node).filter((cell) => localName(cell) === "mtd").map(convert).join(" & ");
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

  // Synced with google-ai-latex-2-obsidian-md.user.js (texToPlainText).
  // Annotation text must read like the rendered formula, not escaped TeX:
  // contexts that flatten to plain text (headings via Defuddle) leak it.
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
      s = s.replace(/\\(?:mathbf|boldsymbol|bold|mathrm|mathit|mathcal|mathbb|text|operatorname)\s*\{([^{}]*)\}/g, "$1");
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
    wrapper.setAttribute("data-gaiprep-math-preprocessed", "1");
    wrapper.setAttribute("data-gaiprep-source", "xpm-latex");
    wrapper.classList.add(isBlock ? "gaiprep-math-block" : "gaiprep-math-inline");

    // data-latex carries the TeX (markdown rule reads only this attribute);
    // annotation text keeps the node from being pruned as empty.
    const math = document.createElementNS(NS, "math");
    math.setAttribute("display", isBlock ? "block" : "inline");
    math.setAttribute("data-latex", tex);
    math.setAttribute("alttext", tex);

    const semantics = document.createElementNS(NS, "semantics");
    semantics.appendChild(document.createElementNS(NS, "mrow"));
    const annotation = document.createElementNS(NS, "annotation");
    annotation.setAttribute("encoding", "application/x-tex");
    annotation.textContent = texToPlainText(tex) || tex;
    semantics.appendChild(annotation);
    math.appendChild(semantics);
    wrapper.appendChild(math);
    return wrapper;
  }

  // Synced with google-ai-latex-2-obsidian-md.user.js (promoteAriaHeadings).
  // Google AI mode titles are <div role="heading" aria-level="N">; Turndown
  // only converts real h1-h6, so move the title's inline content into an <hN>
  // nested inside the div.
  function promoteAriaHeadings() {
    let promoted = 0;
    for (const el of Array.from(document.querySelectorAll('[role="heading"][aria-level]'))) {
      if (/^H[1-6]$/.test(el.tagName)) continue;
      // Google marks user chat bubbles as <span role="heading"> — DIV-only,
      // and real titles are short.
      if (el.tagName !== "DIV") continue;
      const textLen = (el.textContent || "").trim().length;
      if (!textLen || textLen > 120) continue;
      if (el.closest("h1, h2, h3, h4, h5, h6, [data-gaiprep-math-preprocessed]")) continue;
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

  // Synced with google-ai-latex-2-obsidian-md.user.js (labelEmptyExternalLinks).
  // Citation chips / source-card overlays are <a href> with aria-label but no
  // content; clippers drop empty anchors, so inject a text label.
  function labelEmptyExternalLinks() {
    let labeled = 0;
    const cleanLabel = (raw) =>
      String(raw || "")
        .replace(/\s*-\s*View related links\s*$/i, "")
        .replace(/\.?\s*Opens in new tab\.?\s*$/i, "")
        .trim();
    for (const anchor of Array.from(document.querySelectorAll('a[href^="http"]'))) {
      if (anchor.closest("[data-gaiprep-math-preprocessed]")) continue;
      if (anchor.textContent.trim()) continue;
      if (anchor.querySelector(".gaiprep-link-label")) continue;
      let hostname = "";
      try {
        hostname = new URL(anchor.href).hostname;
      } catch {
        continue;
      }
      if (/(^|\.)google\.[a-z.]+$/.test(hostname)) continue;
      const label = cleanLabel(anchor.getAttribute("aria-label")) || hostname.replace(/^www\./, "");
      if (!label) continue;
      const span = document.createElement("span");
      span.className = "gaiprep-link-label";
      span.textContent = label;
      anchor.appendChild(span);
      labeled += 1;
    }
    return labeled;
  }

  const report = {
    xpmConsidered: 0,
    xpmReplaced: 0,
    mathmlConsidered: 0,
    mathmlReplaced: 0,
    cleanupRemoved: 0,
    headingsPromoted: 0,
    linksLabeled: 0,
    skipped: 0,
    samples: []
  };

  for (const root of Array.from(document.querySelectorAll("[data-xpm-copy-root]"))) {
    if (root.closest("[data-gaiprep-math-preprocessed]")) continue;
    report.xpmConsidered += 1;

    const ownTex = root.getAttribute("data-xpm-latex") || "";
    const nestedFullTexRoot = Array.from(root.querySelectorAll("[data-xpm-copy-root][data-xpm-latex]"))
      .find((nestedRoot) => nestedRoot !== root && String(nestedRoot.getAttribute("data-xpm-latex") || "").trim());

    if (!ownTex.trim() && nestedFullTexRoot) {
      report.skipped += 1;
      continue;
    }

    const tex = normalize(ownTex || root.querySelector("[data-xpm-latex]")?.getAttribute("data-xpm-latex") || "");
    if (!tex) {
      report.skipped += 1;
      continue;
    }

    const widget = root.closest(".dteT0b") || root.closest(".mTEjhd") || root;
    const displayStyle = String(root.style?.display || "").toLowerCase();
    // Standalone = the widget is its block container's only content; Google
    // renders those centered on their own line, so export as $$ block math.
    const standaloneBlock = (() => {
      const container = widget.closest("div, p, li, td, th");
      return !!container && container.textContent.trim() === widget.textContent.trim();
    })();
    const isBlock =
      root.classList?.contains("JblsU") || displayStyle.includes("inline-flex") || standaloneBlock;
    const replacement = createClipperMathReplacement(tex, isBlock);

    // Maintenance / debugging note:
    // Google's math widget can expose the TeX carrier as a nested copy root while
    // the visible SVG/glyph layer sits on an ancestor wrapper. Replace the
    // smallest formula wrapper that contains both, otherwise clippers keep the
    // SVG after the cleaned LaTeX.
    //
    // If a future Google/Chrome update breaks this, inspect one formula in DevTools
    // before clipping:
    // 1. Find an element with data-xpm-latex or data-xpm-copy-root.
    // 2. Walk upward until the ancestor contains both the data-xpm-* carrier and
    //    the visible SVG/glyph layer that Web Clipper is preserving.
    // 3. Add that ancestor's stable selector to this widget chain.
    // The script should prefer failing visibly by leaving SVG/math artifacts behind
    // over deleting unrelated page content.
    widget.replaceWith(replacement);
    report.xpmReplaced += 1;
    if (report.samples.length < 20) report.samples.push(tex);
  }

  function cleanupGoogleMathArtifacts() {
    let removed = 0;

    for (const img of Array.from(document.querySelectorAll("img"))) {
      const src = String(img.getAttribute("src") || "");
      const isGoogleMathCarrier = src.startsWith("data:image/gif;base64,R0lGODlhAQABAIAA");
      if (isGoogleMathCarrier) {
        img.remove();
        removed += 1;
      }
    }

    for (const svg of Array.from(document.querySelectorAll("svg"))) {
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
      if (!emptyMathWrapper.textContent.trim() && emptyMathWrapper.querySelectorAll("img, svg, math, [data-xpm-copy-root]").length === 0) {
        emptyMathWrapper.remove();
        removed += 1;
      }
    }

    report.cleanupRemoved += removed;
    return removed;
  }

  cleanupGoogleMathArtifacts();
  if (!window.__gaiprepObserver) {
    window.__gaiprepObserver = new MutationObserver(() => cleanupGoogleMathArtifacts());
    window.__gaiprepObserver.observe(document.documentElement, { childList: true, subtree: true });
    report.observerInstalled = true;
  } else {
    report.observerInstalled = false;
  }

  for (const math of Array.from(document.querySelectorAll("math"))) {
    if (math.closest("[data-gaiprep-math-preprocessed]")) continue;
    report.mathmlConsidered += 1;
    const tex = normalize(convert(math));
    if (!tex) {
      report.skipped += 1;
      continue;
    }
    const isBlock = math.getAttribute("display") === "block" || !!math.querySelector("mtable");
    const replacement = createClipperMathReplacement(tex, isBlock);
    replacement.setAttribute("data-gaiprep-source", "mathml-to-tex");
    math.replaceWith(replacement);
    report.mathmlReplaced += 1;
    if (report.samples.length < 20) report.samples.push(tex);
  }

  // Synced with google-ai-latex-2-obsidian-md.user.js (protectDiagramIndent).
  // The clipper's code-block standardizer dedents by COMMON indent then hard-
  // trims leading whitespace, misaligning ASCII diagrams whose first line is
  // indented more than the minimum. U+2800 (braille blank) is non-whitespace
  // at monospace cell width, so it survives the trim. Diagrams only.
  function protectDiagramIndent() {
    let fixed = 0;
    for (const pre of Array.from(document.querySelectorAll("pre"))) {
      if (pre.closest("[data-gaiprep-math-preprocessed]")) continue;
      if (pre.getAttribute("data-gaiprep-diagram") === "1") continue;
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
      pre.setAttribute("data-gaiprep-diagram", "1");
      target.textContent = lines.join("\n");
      fixed += 1;
    }
    return fixed;
  }

  report.headingsPromoted = promoteAriaHeadings();
  report.linksLabeled = labelEmptyExternalLinks();
  report.diagramsProtected = protectDiagramIndent();

  window.__gaiprepReport = report;
  return JSON.stringify(report);
})()
