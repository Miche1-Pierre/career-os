#!/usr/bin/env node
/**
 * Screenshots of Career OS for the Microsoft Store listings and the website, in English (the same images for every
 * listing), made the same way every time (what they show: scripts/screens-data.mjs).
 *
 * On a throwaway copy of the app that never touches your own data:
 *   1. a fresh local database in a temporary folder, created in English (statuses, tags, templates…);
 *   2. the built app (`next build` first, unless --no-build) started on a free port;
 *   3. the app's examples (« Explore with examples ») plus a move with housing, a master's abroad with its paperwork,
 *      a CV, saved searches and an offer, all through the app's own API;
 *   4. Microsoft Edge (or Google Chrome) already installed on the computer, headless, light theme, 1440 × 900 at 2×:
 *        docs/store/images/NN-<name>.png    1920 × 1200, the 10 Store screenshots
 *        site/screens/<name>.webp          2880 × 1800, used by the website (both languages)
 *      and the zoom areas of the site's feature menu (data-focus) are written into site/index.html and
 *      site/en/index.html.
 *
 *   node scripts/screens.mjs
 *   node scripts/screens.mjs --only home,today --no-build
 *   node scripts/screens.mjs --serve                prepare the sample app and leave it open (Ctrl+C to stop)
 *   node scripts/screens.mjs --url http://localhost:3051 --no-seed --only board
 *                                                   capture an app you started yourself (on a throwaway database)
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { startLocalDb } from "./local-db.mjs";
import { BROWSER_LOCALE, DATE_LOCALE, LANG, SHOTS, SITE_PAGES, applyFocus, focusValue, isoDay, outputPaths, sampleData, storeFile } from "./screens-data.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const log = (m) => console.log(`[screens] ${m}`);

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const option = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const only = option("only")?.split(",").filter(Boolean) ?? null;
const externalUrl = option("url")?.replace(/\/$/, "") ?? null;
const shots = SHOTS.filter((s) => !only || only.includes(s.name));
if (only && shots.length !== only.length) throw new Error(`écran inconnu dans --only (connus : ${SHOTS.map((s) => s.name).join(", ")})`);

// ---------------------------------------------------------------------------
// The throwaway app
// ---------------------------------------------------------------------------

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForApp(url, child) {
  for (let i = 0; i < 240; i++) {
    if (child && child.exitCode !== null) throw new Error("l'app s'est arrêtée au démarrage");
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await wait(500);
  }
  throw new Error(`${url} ne répond pas`);
}

/** Fresh database + built app for one language. Returns its URL and a stop(). */
async function startApp() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "career-os-screens-"));
  for (const dir of ["db", "documents", "data", "backups"]) fs.mkdirSync(path.join(home, dir), { recursive: true });
  const dbPort = await freePort();
  const appPort = await freePort();
  const db = await startLocalDb({ dir: path.join(home, "db"), port: dbPort });
  const url = `http://localhost:${appPort}`;
  const env = {
    ...process.env,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`,
    DATABASE_POOL_SIZE: "1",
    APP_URL: url,
    APP_PORT: String(appPort),
    APP_ACCESS_TOKEN: "",
    TZ: "Europe/Paris",
    CAREER_OS_LOCALE: LANG,
    AI_OUTPUT_LANGUAGE: LANG,
    DOCUMENTS_ROOT: path.join(home, "documents"),
    // Shown in the app as the documents folder: the one a Store user has.
    DOCUMENTS_DIR: "C:/Users/Camille/CareerOS/documents",
    APP_DATA_DIR: path.join(home, "data"),
    BACKUPS_DIR: path.join(home, "backups"),
    AUTO_BACKUP_HOURS: "0",
  };
  delete env.NEXT_OUTPUT;
  // Asynchronous: the database is served by this very process.
  const migrated = spawn(process.execPath, [path.join(root, "node_modules", "tsx", "dist", "cli.mjs"), "src/server/db/migrate.ts"], { cwd: root, env, stdio: "inherit", windowsHide: true });
  const code = await new Promise((resolve) => migrated.once("exit", resolve));
  if (code !== 0) {
    await db.stop();
    throw new Error("migrations impossibles");
  }
  const logFile = path.join(home, "app.log");
  const out = fs.openSync(logFile, "a");
  const child = spawn(process.execPath, [path.join(root, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(appPort), "-H", "127.0.0.1"], { cwd: root, env, stdio: ["ignore", out, out], windowsHide: true });
  try {
    await waitForApp(url, child);
  } catch (error) {
    child.kill();
    await db.stop();
    throw new Error(`${error.message} (journal : ${logFile})`);
  }
  log(`app sur ${url}, données dans ${home}`);
  const stop = async () => {
    child.kill();
    await new Promise((r) => (child.exitCode !== null ? r() : child.once("exit", r)));
    await db.stop();
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  };
  return { url, stop };
}

// ---------------------------------------------------------------------------
// Sample data, through the app's API (REST) and its assistant tools (MCP)
// ---------------------------------------------------------------------------

function client(url) {
  const call = async (method, route, body) => {
    const res = await fetch(`${url}/api/v1${route}`, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${route} : ${res.status} ${text.slice(0, 300)}`);
    return text ? (JSON.parse(text).data ?? null) : null;
  };
  let id = 0;
  const tool = async (name, args) => {
    const res = await fetch(`${url}/api/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }),
    });
    const json = await res.json();
    const result = json.result;
    if (json.error || !result || result.isError) throw new Error(`${name} : ${JSON.stringify(json.error ?? result).slice(0, 400)}`);
    const text = result.content?.find((c) => c.type === "text")?.text;
    return result.structuredContent ?? (text ? JSON.parse(text) : null);
  };
  return { get: (r) => call("GET", r), post: (r, b) => call("POST", r, b ?? {}), patch: (r, b) => call("PATCH", r, b), tool };
}

/** Loads the sample data in a fresh app and returns the ids the screens need. */
async function seed(url) {
  const api = client(url);
  const settings = await api.get("/settings");
  if (settings.onboarding?.completedAt) throw new Error("cette app a déjà des données : il faut une base neuve (ou --no-seed)");
  const today = isoDay(new Date(), settings.general.timezone || "Europe/Paris");
  const data = sampleData(today);

  await api.patch("/settings/general", { language: LANG, dateLocale: DATE_LOCALE, userName: data.userName });
  // No assistant call during the captures (the examples' e-mail stays « not analyzed »).
  await api.patch("/settings/ai", { outputLanguage: LANG, autoAnalyzeCaptures: false });
  await api.patch("/settings/profile", data.profile);
  await api.post("/demo");
  await api.patch("/settings/onboarding", { completedAt: new Date().toISOString(), step: null, demoLoaded: true });

  const opportunities = await api.get("/opportunities?limit=100");
  const list = Array.isArray(opportunities) ? opportunities : (opportunities.items ?? opportunities.rows ?? []);
  const byOrg = (name) => list.find((o) => (o.organization?.name ?? o.organizationName) === name)?.id;
  const ids = { zefir: byOrg("Zefir"), owkin: byOrg("Owkin"), epfl: byOrg("EPFL"), roche: byOrg("Roche") };
  for (const [k, v] of Object.entries(ids)) if (!v) throw new Error(`candidature d'exemple introuvable : ${k}`);
  const inbox = await api.get("/inbox");
  ids.posting = (Array.isArray(inbox) ? inbox : inbox.items).find((i) => i.kind === "JOB_POSTING")?.id;

  await api.tool("update_offer", { opportunityId: ids.owkin, offer: data.offer });

  // The examples bring the move of the Owkin offer (budget, places, homes, a booking under way, paperwork).
  ids.paris = (await api.get("/moves")).find((m) => m.opportunityId === ids.owkin)?.id;
  if (!ids.paris) throw new Error("installation d'exemple introuvable : Paris");

  const lausanne = await api.tool("create_move", { ...data.lausanne.move, opportunityId: ids.epfl });
  ids.lausanne = lausanne.id;
  await api.tool("add_procedures", { moveId: ids.lausanne });
  await progressProcedures(api, ids.lausanne);

  for (const search of data.searches) await api.tool("save_search", search);
  await api.tool("save_search", { ...data.paris.search, moveId: ids.paris });

  await api.post("/cv/import", data.cv);
  const variants = await api.get("/cv/variants");
  ids.cv = variants[0].id;
  await api.post(`/cv/variants/${ids.cv}/export`, {});
  log("données d'exemple prêtes");
  return ids;
}

/** The first procedures of the master's move under way, as someone a few weeks in: steps done, one waiting for an answer. */
async function progressProcedures(api, moveId) {
  const { procedures } = await api.tool("procedures_list", { moveId });
  const withSteps = procedures.filter((p) => p.steps?.length >= 3);
  const [first, second] = withSteps;
  if (first) await api.tool("procedure_update", { procedureId: first.id, steps: first.steps.map((s, i) => ({ stepId: s.id, status: i < first.steps.length - 1 ? "DONE" : "WAITING" })) });
  if (second) await api.tool("procedure_update", { procedureId: second.id, steps: [{ stepId: second.steps[0].id, status: "DONE" }] });
}

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------

function messages() {
  const dir = path.join(root, "messages", LANG);
  const all = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) all[file.replace(/\.json$/, "")] = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
  return (key) => {
    const value = key.split(".").reduce((o, k) => o?.[k], all);
    if (typeof value !== "string") throw new Error(`texte introuvable : ${key}`);
    return value;
  };
}

/** Hides what is not the app itself: toasts, the « Demo data » badge (real users never see it), the dev overlay. */
async function tidy(page, t) {
  await page.addStyleTag({ content: "nextjs-portal, [data-sonner-toaster] { display: none !important; } *, *::before, *::after { caret-color: transparent !important; }" });
  const demo = t("app.header.demoData");
  await page.evaluate((label) => {
    for (const el of document.querySelectorAll("header span")) if (el.textContent?.trim() === label) el.style.display = "none";
  }, demo);
}

async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
}

const box = async (locator) => ((await locator.count()) ? locator.first().boundingBox() : null);

/**
 * Area of the element that shows `text` (or matches `selector`), widened to the card around it: the nearest ancestor
 * at least `minWidth` wide that has rounded corners and a border or a background (`closest` picks an ancestor by CSS
 * selector instead; `within` limits the search to a part of the page). Clipped to the window. Used for the zoom areas
 * of the site.
 */
function area(page, { text, selector, exact = false, minWidth = 160, closest = null, nth = 0, within = "main" }) {
  return page.evaluate(
    ({ text, selector, exact, minWidth, closest, nth, within }) => {
      const visible = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
      };
      const scope = document.querySelector(within) ?? document.body;
      let found;
      if (selector) found = [...scope.querySelectorAll(selector)].filter(visible);
      else {
        const has = (el) => {
          const s = (el.textContent ?? "").replace(/\s+/g, " ").trim();
          return exact ? s === text : s.includes(text);
        };
        found = [...scope.querySelectorAll("*")].filter((el) => has(el) && ![...el.children].some(has) && visible(el));
      }
      let el = found[nth];
      if (!el) return null;
      if (closest) el = el.closest(closest) ?? el;
      else {
        for (let cur = el; cur && cur !== document.body; cur = cur.parentElement) {
          const cs = getComputedStyle(cur);
          const r = cur.getBoundingClientRect();
          const framed = parseFloat(cs.borderTopLeftRadius) >= 8 && (parseFloat(cs.borderTopWidth) > 0 || cs.backgroundColor !== "rgba(0, 0, 0, 0)");
          if (r.width >= minWidth && framed) {
            el = cur;
            break;
          }
        }
      }
      const r = el.getBoundingClientRect();
      const top = Math.max(0, r.top);
      const bottom = Math.min(innerHeight, r.bottom);
      return { x: r.left, y: top, width: r.width, height: bottom - top };
    },
    { text: text ?? null, selector: selector ?? null, exact, minWidth, closest, nth, within },
  );
}

/** The grids of cards that follow a heading (the analysis: its dimensions, then gaps and questions), clipped. */
function gridsAfter(page, heading, count = 2) {
  return page.evaluate(
    ({ heading, count }) => {
      const same = (el) => el.textContent?.trim() === heading;
      const title = [...document.querySelectorAll("main *")].find((el) => same(el) && ![...el.children].some(same));
      if (!title) return [];
      const after = [...document.querySelectorAll("main .grid")].filter((g) => title.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING);
      return after.slice(0, count).map((g) => {
        const r = g.getBoundingClientRect();
        const top = Math.max(0, r.top);
        return { x: r.left, y: top, width: r.width, height: Math.min(innerHeight, r.bottom) - top };
      });
    },
    { heading, count },
  );
}

/** Puts an element (or the one showing `text`) near the top of the window, whatever scrolls around it. */
async function scrollTo(page, target, offset = 96) {
  const locator = typeof target === "string" ? page.getByText(target, { exact: true }) : target;
  await locator.first().evaluate((el, offset) => {
    el.scrollIntoView({ block: "start" });
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (p.scrollHeight > p.clientHeight && /(auto|scroll)/.test(getComputedStyle(p).overflowY)) {
        p.scrollTop -= offset;
        return;
      }
    }
    window.scrollBy(0, -offset);
  }, offset);
}

/**
 * The home page with its chat bar in the middle. On the first load of a page of the built app the bar sometimes stays
 * docked at the bottom (reported in the pull request); coming back to the home page from another one puts it back.
 */
async function openHome(page, t) {
  const hero = () => page.locator("[data-chat-dock]").evaluate((el) => el.classList.contains("absolute"));
  await page.goto("/");
  await page.waitForTimeout(800);
  for (let i = 0; i < 3 && !(await hero()); i++) {
    await page.locator('a[href="/today"]').first().click();
    await page.waitForURL("**/today");
    await page.locator('a[href="/"]').first().click();
    await page.waitForURL((u) => new URL(u).pathname === "/");
    await page.waitForTimeout(1200);
  }
  // « Par où commencer ? » is for a newcomer's very first visit: closed, like after a day of use.
  const close = page.locator("section[aria-labelledby='start-hint-title']").getByRole("button", { name: t("home.start.hide"), exact: true });
  if (await close.count()) {
    await close.click();
    await page.waitForTimeout(500);
  }
}

/**
 * What each screen shows: where to go and what to click. Returns the areas the site zooms on (measured once the page
 * has settled), in the order the site shows them.
 */
function screens(ids, t, data) {
  return {
    home: async (page) => {
      await openHome(page, t);
    },
    "home-form": async (page) => {
      await openHome(page, t);
      await page.getByRole("button", { name: t("home.actions.jobs"), exact: true }).first().click();
      await page.waitForTimeout(1200);
      return async () => [await box(page.locator("[data-chat-dock] > div").first())];
    },
    today: async (page) => {
      await page.goto("/today");
      return async () => [await area(page, { text: t("today.stats.overdue"), exact: true, closest: ".grid" }), await area(page, { text: "Roche", minWidth: 500 })];
    },
    board: async (page) => {
      await page.goto("/applications?layout=board");
      return async () => [await area(page, { text: "Roche", minWidth: 200 })];
    },
    "inbox-item": async (page) => {
      await page.goto(`/inbox/${ids.posting}`);
      return async () => [await area(page, { text: t("inbox.summary.detected").split("{")[0], minWidth: 500 }), await area(page, { text: t("inbox.destinations.title"), exact: true, closest: "div:has(> button), section, div.space-y-2, div.space-y-3" })];
    },
    application: async (page) => {
      await page.goto(`/applications/${ids.zefir}`);
      return async () => [await area(page, { text: t("applications.followUp.title"), exact: true })];
    },
    analysis: async (page) => {
      await page.goto(`/applications/${ids.zefir}?tab=analysis`);
      await page.waitForTimeout(500);
      await scrollTo(page, t("applications.analysis.detailed"));
      return async () => gridsAfter(page, t("applications.analysis.detailed"));
    },
    interviews: async (page) => {
      await page.goto(`/applications/${ids.zefir}?tab=interviews`);
      return async () => [await area(page, { text: t("applications.interviews.kindTitle.TECHNICAL"), exact: true, minWidth: 500, within: "[role='tabpanel'][data-state='active']" })];
    },
    offer: async (page) => {
      await page.goto(`/applications/${ids.owkin}?tab=offer`);
      return async () => [await area(page, { text: t("applications.offer.fields.contractType"), exact: true, minWidth: 500, within: "[role='tabpanel'][data-state='active']" })];
    },
    documents: async (page) => {
      await page.goto("/documents");
      return async () => [await area(page, { selector: "main section", closest: "section" })];
    },
    "cv-editor": async (page) => {
      await page.goto(`/documents/cv/${ids.cv}`);
      await page.locator("div.bg-white.shadow-lg").first().waitFor();
      return async () => [await box(page.locator("div.bg-white.shadow-lg").first()), await area(page, { selector: "textarea", minWidth: 400 })];
    },
    searches: async (page) => {
      await page.goto("/searches");
      return async () => [await area(page, { text: data.paris.search.name, minWidth: 800 }), await area(page, { text: data.searches[1].name, minWidth: 800 })];
    },
    sources: async (page) => {
      await page.goto("/sources");
      // The countries, then the first sites of the country shown.
      return async () => [await area(page, { selector: ".grid", minWidth: 800 }), await area(page, { text: "France Travail", minWidth: 800 })];
    },
    calendar: async (page) => {
      await page.goto("/calendar");
      await page.getByRole("radio", { name: t("calendar.view.agendaView") }).click();
      await page.waitForTimeout(800);
      // The day with the technical interview and the flat viewing.
      return async () => [await area(page, { text: "Zefir", minWidth: 800 })];
    },
    "move-map": async (page) => {
      await page.goto(`/moves/${ids.paris}?tab=housing`);
      await page.getByRole("radio", { name: t("moves.housing.viewMap") }).click();
      await page.locator(".leaflet-container").waitFor();
      await scrollTo(page, page.locator(".leaflet-container"), 72);
      // Map tiles from OpenStreetMap.
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(2500);
      return async () => [await box(page.locator(".leaflet-container").first())];
    },
    "move-housing": async (page) => {
      await page.goto(`/moves/${ids.paris}?tab=housing`);
      return async () => [await area(page, { selector: "main table", minWidth: 800 }), await area(page, { text: t("moves.issues.overBudget").split("(")[0].trim(), minWidth: 10 })];
    },
    "move-budget": async (page) => {
      await page.goto(`/moves/${ids.paris}?tab=budget`);
      return async () => [await area(page, { text: t("moves.budget.savings"), exact: true, minWidth: 250 })];
    },
    "move-trips": async (page) => {
      await page.goto(`/moves/${ids.paris}?tab=travel`);
      await page.locator(".leaflet-container").first().waitFor();
      // Map tiles from OpenStreetMap and the routes along the railway lines.
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(2500);
      // Every way to get there side by side, and the map.
      return async () => [await area(page, { selector: ".surface-list", minWidth: 400 }), await box(page.locator(".leaflet-container").first())];
    },
    "move-procedures": async (page) => {
      await page.goto(`/moves/${ids.lausanne}?tab=procedures`);
      return async () => [await area(page, { text: t("moves.procedures.overview.title"), exact: true, minWidth: 600 }), await area(page, { text: t("labels.procedureStatus.WAITING"), minWidth: 600 })];
    },
    contacts: async (page) => {
      await page.goto("/contacts");
      return async () => [await area(page, { text: "Jean Dupont", closest: "table, ul, [role='table'], [role='grid'], [role='list']" })];
    },
    analytics: async (page) => {
      await page.goto("/analytics");
      return async () => [await area(page, { text: t("analytics.funnelTitle"), exact: true, minWidth: 250 })];
    },
  };
}

/** A rectangle cut to the 1440 × 900 window the site's zoom works in. */
function clipToWindow({ x, y, width, height }) {
  const left = Math.max(0, x);
  const top = Math.max(0, y);
  return { x: left, y: top, width: Math.min(1440, x + width) - left, height: Math.min(900, y + height) - top };
}

function launchBrowser() {
  return chromium.launch({ channel: "msedge", headless: true }).catch(() => chromium.launch({ channel: "chrome", headless: true }));
}

async function capture(url, ids, data) {
  const t = messages();
  const browser = await launchBrowser();
  const context = await browser.newContext({
    baseURL: url,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    locale: BROWSER_LOCALE,
    timezoneId: "Europe/Paris",
    colorScheme: "light",
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  const steps = screens(ids, t, data);
  const focus = {};
  for (const shot of shots) {
    const started = Date.now();
    const measure = await steps[shot.name](page);
    await settle(page);
    await tidy(page, t);
    await page.waitForTimeout(200);
    const rects = (measure ? await measure() : []).map((r) => r && clipToWindow(r));
    if (measure && (!rects.length || rects.some((r) => !r))) log(`${shot.name} : une zone du site n'a pas été trouvée`);
    const png = await page.screenshot({ type: "png" });
    const out = outputPaths(shot);
    fs.mkdirSync(path.dirname(path.join(root, out.site)), { recursive: true });
    await sharp(png).webp({ quality: 82, effort: 5 }).toFile(path.join(root, out.site));
    if (out.store) {
      fs.mkdirSync(path.dirname(path.join(root, out.store)), { recursive: true });
      await sharp(png).resize(1920, 1200).png({ compressionLevel: 9 }).toFile(path.join(root, out.store));
    }
    if (out.crop) await cropCvPage(page, png, path.join(root, out.crop));
    if (rects.some(Boolean)) focus[shot.name] = focusValue(rects);
    log(`${shot.name} (${Date.now() - started} ms)`);
  }
  await browser.close();
  return focus;
}

/** Top of the CV page of the editor, for the site's « bento » (1400 × 728). */
async function cropCvPage(page, png, file) {
  const sheet = await box(page.locator("div.bg-white.shadow-lg").first());
  if (!sheet) throw new Error("page du CV introuvable dans l'éditeur");
  const scale = 2;
  const left = Math.round(sheet.x * scale);
  const top = Math.round(sheet.y * scale);
  const width = Math.round(sheet.width * scale);
  const height = Math.round(width * (728 / 1400));
  await sharp(png).extract({ left, top, width, height }).resize(1400, 728).webp({ quality: 82 }).toFile(file);
}

function writeFocus(focus) {
  if (!Object.keys(focus).length) return;
  for (const page of SITE_PAGES) {
    const file = path.join(root, page);
    if (!fs.existsSync(file)) continue;
    const { html, changed } = applyFocus(fs.readFileSync(file, "utf8"), focus);
    fs.writeFileSync(file, html);
    if (changed.length) log(`zones mises à jour dans ${page} (${changed.join(", ")})`);
  }
}

/** Store screenshots that are no longer in the list (renamed or replaced). */
function removeStaleStoreFiles() {
  if (only) return;
  const dir = path.join(root, "docs", "store", "images");
  if (!fs.existsSync(dir)) return;
  const keep = new Set(SHOTS.map(storeFile).filter(Boolean));
  for (const file of fs.readdirSync(dir)) if (/^\d\d-.+\.png$/.test(file) && !keep.has(file)) fs.rmSync(path.join(dir, file));
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

if (!externalUrl && !flag("no-build")) {
  log("fabrication de l'app (next build)…");
  const env = { ...process.env };
  delete env.NEXT_OUTPUT;
  const built = spawnSync(process.execPath, [path.join(root, "node_modules", "next", "dist", "bin", "next"), "build"], { cwd: root, env, stdio: "inherit" });
  if (built.status !== 0) throw new Error("next build a échoué");
}

const app = externalUrl ? { url: externalUrl, stop: async () => {} } : await startApp();
try {
  const ids = flag("no-seed") ? await findIds(app.url) : await seed(app.url);
  if (flag("serve")) {
    log(`${app.url} ouvert, Ctrl+C pour arrêter`);
    await new Promise((resolve) => process.once("SIGINT", resolve));
  } else {
    removeStaleStoreFiles();
    writeFocus(await capture(app.url, ids, sampleData(isoDay(new Date()))));
  }
} finally {
  await app.stop();
}

/** Ids of the screens' records in an app that already has the sample data (--no-seed). */
async function findIds(url) {
  const api = client(url);
  const opportunities = await api.get("/opportunities?limit=100");
  const list = Array.isArray(opportunities) ? opportunities : (opportunities.items ?? []);
  const byOrg = (name) => list.find((o) => (o.organization?.name ?? o.organizationName) === name)?.id;
  const moves = await api.get("/moves");
  const inbox = await api.get("/inbox");
  const variants = await api.get("/cv/variants");
  return {
    zefir: byOrg("Zefir"),
    owkin: byOrg("Owkin"),
    epfl: byOrg("EPFL"),
    roche: byOrg("Roche"),
    posting: (Array.isArray(inbox) ? inbox : inbox.items).find((i) => i.kind === "JOB_POSTING")?.id,
    paris: moves.find((m) => m.city === "Paris")?.id,
    lausanne: moves.find((m) => m.city === "Lausanne")?.id,
    cv: variants[0]?.id,
  };
}
