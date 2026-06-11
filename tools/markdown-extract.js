// Runs inside the Google Search page after google-ai-latex-2-obsidian-md.console.js.
// Produces Obsidian-friendly markdown from the visible AI / answer region.
(() => {

function textOf(node) {
  return String(node?.textContent || "").replace(/\s+/g, " ").trim();
}

function escapeMd(text) {
  return String(text || "")
    .replace(/\\/g, "\\\\")
    .replace(/([*_`#[\]])/g, "\\$1");
}

function nodeToMarkdown(node, depth = 0) {
  if (!node) return "";
  if (node.nodeType === Node.TEXT_NODE) {
    const t = node.textContent;
    if (!t || !t.trim()) return t?.includes("\n") ? "\n" : "";
    return t;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";

  const tag = node.tagName.toLowerCase();
  if (tag === "script" || tag === "style" || tag === "noscript") return "";

  if (node.hasAttribute?.("data-gaiprep-math-preprocessed")) {
    // Mirror the real clipper's math rule: TeX comes from data-latex (alttext
    // fallback); annotation textContent is only a plain-text degradation.
    const math = node.querySelector?.("math") || node;
    const tex =
      math.getAttribute?.("data-latex") || math.getAttribute?.("alttext") || node.textContent || "";
    const isBlock = math.getAttribute?.("display") === "block";
    return isBlock ? `\n\n$$\n${tex.trim()}\n$$\n\n` : `$${tex.trim()}$`;
  }

  if (tag === "br") return "\n";
  if (tag === "hr") return "\n\n---\n\n";

  const children = () =>
    Array.from(node.childNodes)
      .map((child) => nodeToMarkdown(child, depth + 1))
      .join("");

  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const inner = textOf(node);
    if (!inner) return "";
    return `\n\n${"#".repeat(level)} ${inner}\n\n`;
  }

  if (tag === "p" || tag === "div" || tag === "section" || tag === "article" || tag === "li") {
    const inner = children().trim();
    if (!inner) return "";
    if (tag === "li") return `\n- ${inner.trim()}\n`;
    return `\n\n${inner}\n\n`;
  }

  if (tag === "strong" || tag === "b") return `**${textOf(node)}**`;
  if (tag === "em" || tag === "i") return `*${textOf(node)}*`;
  if (tag === "code") return `\`${textOf(node)}\``;
  if (tag === "a") {
    const href = node.getAttribute("href") || "";
    const label = textOf(node) || href;
    return href ? `[${escapeMd(label)}](${href})` : label;
  }
  if (tag === "ul" || tag === "ol") return `\n${children()}\n`;
  if (tag === "blockquote") return `\n\n> ${textOf(node)}\n\n`;

  return children();
}

function pickRoot() {
  const candidates = [];
  const push = (el, score) => {
    if (!el) return;
    const pre = el.querySelectorAll("[data-gaiprep-math-preprocessed]").length;
    const len = textOf(el).length;
    if (len < 120) return;
    candidates.push({ el, score: score + pre * 50 + Math.min(len, 4000) / 10 });
  };

  for (const el of document.querySelectorAll("[data-container-id], [data-subtree], [data-attrid]")) {
    const id = `${el.getAttribute("data-container-id") || ""} ${el.getAttribute("data-subtree") || ""} ${el.getAttribute("data-attrid") || ""}`;
    if (/aim|ai|overview|kp|answer|result/i.test(id)) push(el, 200);
  }

  for (const selector of [
    "[data-container-id='aimc']",
    "[data-container-id='aimfl']",
    ".WaaZC",
    ".LGOjhe",
    ".kp-wholepage",
    "#m-x-content",
    "main",
  ]) {
    push(document.querySelector(selector), 100);
  }

  candidates.sort((a, b) => b.score - a.score);
  if (candidates[0]) return candidates[0].el;

  const bestPre = Array.from(document.querySelectorAll("[data-gaiprep-math-preprocessed]"))
    .map((node) => node.closest("section, article, div, main") || node.parentElement)
  if (bestPre.length) {
  const freq = new Map();
  for (const el of bestPre) freq.set(el, (freq.get(el) || 0) + 1);
  return [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }

  return document.querySelector("#search") || document.body;
}

const root = pickRoot();
let md = nodeToMarkdown(root);
md = md
  .replace(/\n{3,}/g, "\n\n")
  .replace(/[ \t]+\n/g, "\n")
  .trim();

const title = document.title || "Google Search clip";
return `# ${title}\n\nSource: ${location.href}\n\n${md}\n`;

})()
