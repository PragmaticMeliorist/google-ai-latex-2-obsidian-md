/**
 * DOM probe for Google AI mode (udm=50): dump citation chip anchors and
 * heading-styled title elements so the preprocessor can handle them precisely.
 * Isolated profile/port only — never the user's main Chrome.
 */
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.GAIPREP_CDP_PORT || "9340");
const PROFILE =
  process.env.GAIPREP_CDP_PROFILE || join(__dirname, "..", "out", "e2e-profile");
const SEARCH_URL =
  process.env.GAIPREP_SEARCH_URL ||
  "https://www.google.com/search?q=Mathematical+notation+for+coupling&udm=50";
const CHROME =
  process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdpJson(path) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`);
  if (!res.ok) throw new Error(`cdp-http-${res.status}-${path}`);
  return res.json();
}

async function waitForCdp(maxMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    try {
      const v = await cdpJson("/json/version");
      if (v.webSocketDebuggerUrl) return v;
    } catch {
      /* retry */
    }
    await sleep(500);
  }
  throw new Error("cdp-not-ready");
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.pending = new Map();
    this.nextId = 0;
    this.ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        this.pending.get(message.id)(message);
        this.pending.delete(message.id);
      }
    };
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
  }
  send(method, params = {}) {
    return new Promise((resolve) => {
      const id = ++this.nextId;
      this.pending.set(id, resolve);
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.result?.exceptionDetails) {
      throw new Error(`runtime-exception: ${JSON.stringify(result.result.exceptionDetails)}`);
    }
    return result.result?.result?.value;
  }
  close() {
    this.ws.close();
  }
}

const PROBE = `(() => {
  const trunc = (s, n) => (s.length > n ? s.slice(0, n) + "..." : s);
  const clean = (html) => html.replace(/data:image\\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, "data:TRUNC");

  const realHeadings = Array.from(document.querySelectorAll("h1,h2,h3,h4,h5,h6")).map((el) => ({
    tag: el.tagName,
    text: trunc((el.textContent || "").trim(), 70),
    cls: trunc(String(el.className || ""), 100),
  }));

  const bodySize = parseFloat(getComputedStyle(document.body).fontSize) || 16;
  const headings = [];
  for (const el of document.querySelectorAll("div, span")) {
    if (el.children.length > 2) continue;
    const text = (el.textContent || "").trim();
    if (!text || text.length > 90 || text.length < 4) continue;
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize);
    const weight = parseInt(cs.fontWeight, 10) || 400;
    const blockish = cs.display === "block" || cs.display === "flex" || cs.display === "list-item";
    if (!blockish) continue;
    if (!(size > bodySize + 1 || (weight >= 500 && size >= bodySize))) continue;
    if (headings.some((h) => h.text === trunc(text, 70))) continue;
    headings.push({
      text: trunc(text, 70),
      tag: el.tagName,
      cls: trunc(String(el.className || ""), 120),
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      display: cs.display,
      parentTag: el.parentElement?.tagName,
      parentCls: trunc(String(el.parentElement?.className || ""), 120),
      outer: trunc(clean(el.outerHTML), 350),
    });
    if (headings.length >= 25) break;
  }

  const anchors = [];
  for (const a of document.querySelectorAll("a[href^='http']")) {
    const href = a.getAttribute("href") || "";
    if (href.includes("google.com")) continue;
    anchors.push({
      href: trunc(href, 100),
      text: trunc((a.textContent || "").trim(), 80),
      hasGifCarrier: !!a.querySelector("img[src^='data:image/gif;base64,R0lGODlhAQABAIAA']"),
      imgCount: a.querySelectorAll("img").length,
      cls: trunc(String(a.className || ""), 120),
      parentCls: trunc(String(a.parentElement?.className || ""), 120),
      outer: trunc(clean(a.outerHTML), 500),
    });
    if (anchors.length >= 15) break;
  }

  const gifs = [];
  for (const img of document.querySelectorAll("img[src^='data:image/gif;base64,R0lGODlhAQABAIAA']")) {
    gifs.push({
      insideAnchor: !!img.closest("a"),
      anchorHref: trunc(img.closest("a")?.getAttribute("href") || "", 90),
      parentChain: (() => {
        const chain = [];
        let n = img.parentElement;
        for (let i = 0; i < 4 && n; i++) {
          chain.push(n.tagName + "." + trunc(String(n.className || ""), 40));
          n = n.parentElement;
        }
        return chain;
      })(),
    });
    if (gifs.length >= 10) break;
  }

  const ariaHeadings = [];
  for (const el of document.querySelectorAll('[role="heading"]')) {
    const chain = [];
    let n = el.parentElement;
    for (let i = 0; i < 5 && n; i++) {
      chain.push(n.tagName + "." + trunc(String(n.className || ""), 50));
      n = n.parentElement;
    }
    ariaHeadings.push({
      tag: el.tagName,
      level: el.getAttribute("aria-level"),
      cls: trunc(String(el.className || ""), 100),
      textLen: (el.textContent || "").trim().length,
      text: trunc((el.textContent || "").trim(), 90),
      parentChain: chain,
    });
  }

  const preBlocks = [];
  for (const pre of document.querySelectorAll("pre, code")) {
    const t = pre.textContent || "";
    if (t.length < 20) continue;
    preBlocks.push({
      tag: pre.tagName,
      cls: trunc(String(pre.className || ""), 80),
      parentCls: trunc(String(pre.parentElement?.className || ""), 80),
      firstLines: t.split("\\n").slice(0, 3).map((l) => JSON.stringify(trunc(l, 60))),
    });
    if (preBlocks.length >= 4) break;
  }

  return JSON.stringify({ realHeadings, ariaHeadings, preBlocks, headings, anchors, gifCarriers: gifs }, null, 1);
})()`;

async function main() {
  let launched = false;
  try {
    await waitForCdp(1500);
  } catch {
    launched = true;
    spawn(
      CHROME,
      [
        `--user-data-dir=${PROFILE}`,
        "--remote-debugging-address=127.0.0.1",
        `--remote-debugging-port=${PORT}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-mode",
        SEARCH_URL,
      ],
      { detached: true, stdio: "ignore" }
    ).unref();
    await waitForCdp(45000);
  }

  let target = null;
  for (let i = 0; i < 20 && !target; i++) {
    const targets = await cdpJson("/json/list");
    target = targets.find(
      (t) => t.type === "page" && String(t.url || "").startsWith("https://www.google.com/search")
    );
    if (!target) await sleep(1000);
  }
  if (!target) throw new Error("google-search-target-not-found");

  const page = new Cdp(target.webSocketDebuggerUrl);
  await page.open();
  await page.send("Runtime.enable");
  await sleep(10000);

  const result = await page.evaluate(PROBE);
  console.log(result);
  page.close();

  if (launched) {
    try {
      const version = await cdpJson("/json/version");
      const browser = new Cdp(version.webSocketDebuggerUrl);
      await browser.open();
      await browser.send("Browser.close");
      browser.close();
    } catch {
      /* best effort */
    }
  }
}

main().catch((error) => {
  console.error(String(error?.message || error));
  process.exit(2);
});
