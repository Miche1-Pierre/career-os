#!/usr/bin/env node
/**
 * The banner at the top of the README on GitHub, in a light and a dark version (the README shows the one that matches
 * the reader's theme):
 *
 *   docs/assets/banner-light.png   1280 × 360 drawn at 2× (2560 × 720), warm paper #F6F4EF
 *   docs/assets/banner-dark.png    the same on #141518
 *
 * Drawn in HTML: the Career OS mark (the same shapes as src/app/icon.svg), the name in Geist 600 and the tagline in
 * Geist 400. Geist is the copy shipped with Next.js (node_modules), so nothing is downloaded. Captured with Microsoft
 * Edge or Google Chrome already installed on the computer, headless, through playwright-core (like scripts/screens.mjs).
 *
 *   node scripts/docs-assets.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "docs", "assets");
const fontFile = path.join(root, "node_modules", "next", "dist", "next-devtools", "server", "font", "geist-latin.woff2");
if (!fs.existsSync(fontFile)) throw new Error(`Geist introuvable (${path.relative(root, fontFile)}) : lance d'abord « npm ci »`);
const font = `data:font/woff2;base64,${fs.readFileSync(fontFile).toString("base64")}`;

const WIDTH = 1280;
const HEIGHT = 360;
const TAGLINE = "One place for your whole job search";

/** Colours of each version: background, name, tagline. */
const THEMES = {
  light: { background: "#F6F4EF", name: "#1C1917", tagline: "#57534E" },
  dark: { background: "#141518", name: "#F5F5F4", tagline: "#A8A29E" },
};

// The mark: C (notched disc, green and yellow), O (split ring, red and pink), and the blue block cursor.
const MARK = `<svg viewBox="0 0 62 24" aria-hidden="true">
  <path d="M0 12 A12 12 0 0 1 23.314 8 L12 8 L12 12 Z" fill="#418B5C"/>
  <path d="M23.314 16 A12 12 0 0 1 0 12 L12 12 L12 16 Z" fill="#FFAA0D"/>
  <path d="M39 0 A12 12 0 0 0 39 24 L39 16.75 A4.75 4.75 0 0 1 39 7.25 Z" fill="#E14322"/>
  <path d="M39 0 A12 12 0 0 1 39 24 L39 16.75 A4.75 4.75 0 0 0 39 7.25 Z" fill="#F99BC3"/>
  <rect x="54" y="12" width="8" height="12" rx="1" fill="#2F6BF6"/>
</svg>`;

/** @param {{ background: string, name: string, tagline: string }} theme */
const page = (theme) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  @font-face { font-family: "Geist"; src: url("${font}") format("woff2"); font-weight: 100 900; font-display: block; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; }
  body {
    background: ${theme.background};
    font-family: "Geist", sans-serif;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px;
    -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision;
  }
  .lockup { display: flex; align-items: center; gap: 26px; }
  .lockup svg { height: 52px; width: auto; display: block; }
  h1 { font-weight: 600; font-size: 64px; line-height: 1; letter-spacing: -0.025em; color: ${theme.name}; }
  p { font-weight: 400; font-size: 26px; line-height: 1.2; letter-spacing: -0.005em; color: ${theme.tagline}; }
</style>
</head>
<body>
  <div class="lockup">${MARK}<h1>Career OS</h1></div>
  <p>${TAGLINE}</p>
</body>
</html>`;

function launchBrowser() {
  return chromium.launch({ channel: "msedge", headless: true }).catch(() => chromium.launch({ channel: "chrome", headless: true }));
}

const browser = await launchBrowser().catch(() => {
  throw new Error("Edge ou Chrome introuvable : installe l'un des deux pour dessiner la bannière");
});
try {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 2 });
  const tab = await context.newPage();
  fs.mkdirSync(out, { recursive: true });
  for (const [name, theme] of Object.entries(THEMES)) {
    await tab.setContent(page(theme), { waitUntil: "load" });
    const loaded = await tab.evaluate(async () => {
      await document.fonts.ready;
      return document.fonts.check('600 64px "Geist"') && document.fonts.check('400 26px "Geist"');
    });
    if (!loaded) throw new Error("la police Geist n'a pas pu être chargée");
    const file = path.join(out, `banner-${name}.png`);
    await tab.screenshot({ path: file, clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } });
    console.log(`[docs] ${path.relative(root, file)} ${WIDTH * 2} × ${HEIGHT * 2}`);
  }
} finally {
  await browser.close();
}
