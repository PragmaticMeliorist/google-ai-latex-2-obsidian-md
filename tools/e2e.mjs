/**
 * Isolated E2E: Google Search math preprocess -> DOM markdown extract -> file write -> artifact scan.
 * Never uses default Chrome User Data or port 9222.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.GAIPREP_CDP_PORT || "9340");
const PROFILE = process.env.GAIPREP_CDP_PROFILE || join(__dirname, "..", "out", "e2e-profile");
const EXT = process.env.GAIPREP_CLIPPER_EXT || join(__dirname, "..", "out", "clipper-ext");
const SEARCH_URL =
  process.env.GAIPREP_SEARCH_URL ||
  "https://www.google.com/search?q=Mathematical+notation+for+coupling&udm=50";
const OUT_FILE =
  process.env.GAIPREP_OUT_FILE || join(__dirname, "..", "out", "e2e-test.md");

const PREPROCESS = join(__dirname, "..", "google-ai-latex-2-obsidian-md.console.js");
const EXTRACT = join(__dirname, "markdown-extract.js");

const CHROME =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const BAD_PATTERNS = [
  { id: "speech-bold-cap", re: /\$bold cap /i },
  { id: "speech-generic", re: /\$[a-z]+ cap /i },
  { id: "gif-carrier", re: /data:image\/gif;base64,R0lGODlhAQABAIAA/i },
  { id: "xits-svg", re: /XITSMath-Regular/i },
  { id: "raw-svg-block", re: /^<svg[\s>]/m },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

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

function launchChrome() {
  const args = [
    `--user-data-dir=${PROFILE}`,
    "--remote-debugging-address=127.0.0.1",
    `--remote-debugging-port=${PORT}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-mode",
    `--disable-extensions-except=${EXT}`,
    `--load-extension=${EXT}`,
    SEARCH_URL,
  ];
  spawn(CHROME, args, { detached: true, stdio: "ignore" }).unref();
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

  async open() {
    await new Promise((resolve, reject) => {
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
      throw new Error(
        `runtime-exception: ${JSON.stringify(result.result.exceptionDetails)}`
      );
    }
    return result.result?.result?.value;
  }

  close() {
    this.ws.close();
  }
}

async function findSearchTarget() {
  const targets = await cdpJson("/json/list");
  return targets.find(
    (t) => t.type === "page" && String(t.url || "").startsWith("https://www.google.com/search")
  );
}

async function findExtensionTarget() {
  const targets = await cdpJson("/json/list");
  return targets.find(
    (t) =>
      t.type === "service_worker" &&
      String(t.url || "").includes("cnjifjpddelmedmihgijeibhnjfabmlf")
  );
}

async function main() {
  const report = {
    port: PORT,
    profile: PROFILE,
    extensionPath: EXT,
    searchUrl: SEARCH_URL,
    outFile: OUT_FILE,
    steps: [],
  };

  let launched = false;
  try {
    await waitForCdp(1500);
  } catch {
    launched = true;
    launchChrome();
    await waitForCdp(45000);
    report.steps.push("launched-isolated-chrome");
  }

  const extTarget = await findExtensionTarget();
  report.extensionLoaded = Boolean(extTarget);
  report.steps.push(`extension-service-worker=${Boolean(extTarget)}`);

  let target = await findSearchTarget();
  if (!target) {
    const version = await cdpJson("/json/version");
    const browser = new Cdp(version.webSocketDebuggerUrl);
    await browser.open();
    await browser.send("Target.createTarget", { url: SEARCH_URL });
    browser.close();
    await sleep(6000);
    target = await findSearchTarget();
  }

  if (!target) throw new Error("google-search-target-not-found");
  report.targetUrl = target.url;

  const page = new Cdp(target.webSocketDebuggerUrl);
  await page.open();
  await page.send("Runtime.enable");
  await page.send("Page.enable");

  await sleep(8000);
  const title = await page.evaluate("document.title");
  report.pageTitle = title;

  const preprocessJs = await readFile(PREPROCESS, "utf8");
  const preprocessReportRaw = await page.evaluate(preprocessJs.trim());
  report.preprocess = JSON.parse(preprocessReportRaw);
  report.steps.push("preprocess-complete");

  await sleep(1000);
  const domAuditRaw = await page.evaluate(`(() => JSON.stringify({
    gifCarriers: document.querySelectorAll('img[src^="data:image/gif;base64,R0lGODlhAQABAIAA"]').length,
    xitsSvgs: Array.from(document.querySelectorAll('svg')).filter(s => s.innerHTML.includes('XITSMath-Regular')).length,
    xpmRoots: document.querySelectorAll('[data-xpm-copy-root]').length,
    mathTags: document.querySelectorAll('math').length,
    preprocessed: document.querySelectorAll('[data-gaiprep-math-preprocessed]').length,
    sample: Array.from(document.querySelectorAll('[data-gaiprep-math-preprocessed]')).slice(0,3).map(n => n.textContent.trim())
  }))()`);
  report.domAudit = JSON.parse(domAuditRaw);
  report.steps.push("dom-audit-complete");

  const extractJs = await readFile(EXTRACT, "utf8");
  const markdown = await page.evaluate(extractJs.trim());
  if (!markdown || typeof markdown !== "string") {
    throw new Error("markdown-extract-failed");
  }
  report.markdownBytes = markdown.length;
  report.steps.push("markdown-extracted");

  await mkdir(dirname(OUT_FILE), { recursive: true });
  const frontmatter = [
    "---",
    "source: google-search-e2e",
    `url: ${SEARCH_URL}`,
    `preprocess_xpm_replaced: ${report.preprocess?.xpmReplaced ?? "?"}`,
    `dom_gif_carriers_after: ${report.domAudit?.gifCarriers ?? "?"}`,
    `dom_xits_svgs_after: ${report.domAudit?.xitsSvgs ?? "?"}`,
    "---",
    "",
  ].join("\n");
  const body = frontmatter + markdown.trim() + "\n";
  await writeFile(OUT_FILE, body, "utf8");
  report.steps.push("wrote-output-file");

  report.artifactScan = BAD_PATTERNS.map(({ id, re }) => ({
    id,
    matches: (body.match(re) || []).length,
  }));
  report.pass =
    report.artifactScan.every((x) => x.matches === 0) &&
    (report.preprocess?.xpmReplaced || 0) > 0 &&
    report.domAudit?.gifCarriers === 0 &&
    report.domAudit?.xitsSvgs === 0 &&
    /\$\\[a-zA-Z]/.test(body) &&
    !/\$[a-z]+ cap /.test(body);

  page.close();

  if (launched) {
    try {
      const version = await cdpJson("/json/version");
      const browser = new Cdp(version.webSocketDebuggerUrl);
      await browser.open();
      await browser.send("Browser.close");
      browser.close();
      report.steps.push("closed-isolated-chrome");
    } catch {
      report.steps.push("close-isolated-chrome-skipped");
    }
  }

  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}

main().catch((error) => {
  console.error(JSON.stringify({ error: String(error?.message || error) }, null, 2));
  process.exit(2);
});
