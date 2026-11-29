#!/usr/bin/env node
/**
 * Microsoft Store logos (Partner Center → Store listings → Store logos), drawn in HTML and captured at their exact size
 * with the browser installed on Windows (Edge or Chrome, headless):
 *   docs/store/images/box-art-2160.png          1:1 Box art, 2160 × 2160 (the name only: the same in every language)
 *   docs/store/images/poster-art-1440x2160.png  Poster art (2:3), 1440 × 2160
 *   docs/store/images/hero-art-3840x2160.png    16:9 Super hero art, 3840 × 2160 (no product title: required for a trailer
 *                                               to play at the top of the listing)
 *   docs/store/images/poster-art-en-1440x2160.png  the poster of the English listing (its tagline in English)
 * The box and hero art have no words: the same for both listings. The screens come from site/screens/ (English, see
 * scripts/screens.mjs). Also the website's link previews (Open Graph / Twitter, 1200 × 630):
 *   site/og.png and site/en/og.png
 *
 *   node scripts/store-art.mjs          everything
 *   node scripts/store-art.mjs og       only the pages whose name starts with "og"
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const browsers = [
  path.join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Microsoft", "Edge", "Application", "msedge.exe"),
  path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
];
const browser = browsers.find((b) => fs.existsSync(b));
if (!browser) throw new Error("Edge ou Chrome introuvable");

const art = path.join(root, "docs", "store", "art");
const images = path.join(root, "docs", "store", "images");
const profile = fs.mkdtempSync(path.join(process.env.TEMP ?? process.cwd(), "career-os-art-"));

/** The English version of a page (the French one is the source). */
const english = (html) =>
  html
    .replace('<html lang="fr">', '<html lang="en">')
    .replace("Toute ta recherche<br />au même endroit", "Your whole job search<br />in one place")
    .replace("Gratuit · sur ton ordinateur · en français et en anglais", "Free · on your computer · in English and French");

const site = path.join(root, "site");
const jobs = [
  ["box.html", path.join(images, "box-art-2160.png"), 2160, 2160, null],
  ["poster.html", path.join(images, "poster-art-1440x2160.png"), 1440, 2160, null],
  ["hero.html", path.join(images, "hero-art-3840x2160.png"), 3840, 2160, null],
  ["poster.html", path.join(images, "poster-art-en-1440x2160.png"), 1440, 2160, "en"],
  ["og.html", path.join(site, "og.png"), 1200, 630, null],
  ["og.html", path.join(site, "en", "og.png"), 1200, 630, "en"],
].filter(([page]) => !process.argv[2] || page.startsWith(process.argv[2]));

for (const [page, target, width, height, lang] of jobs) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const file = path.relative(root, target).replace(/\\/g, "/");
  // A translated copy sits next to the original, so its relative links to the screens still work.
  const source = lang ? path.join(art, `.${lang}-${page}`) : path.join(art, page);
  if (lang) fs.writeFileSync(source, english(fs.readFileSync(path.join(art, page), "utf8")));
  try {
    const shot = spawnSync(
      browser,
      [
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        `--user-data-dir=${profile}`,
        "--allow-file-access-from-files",
        "--virtual-time-budget=8000",
        `--window-size=${width},${height}`,
        `--screenshot=${target}`,
        pathToFileURL(source).href,
      ],
      { stdio: "inherit", timeout: 120_000 },
    );
    if (shot.status !== 0 || !fs.existsSync(target)) throw new Error(`capture de ${page} impossible`);
  } finally {
    if (lang) fs.rmSync(source, { force: true });
  }
  const meta = await sharp(target).metadata();
  if (meta.width !== width || meta.height !== height) throw new Error(`${file} : ${meta.width} × ${meta.height} au lieu de ${width} × ${height}`);
  console.log(`[store] ${file} ${width} × ${height}`);
}
fs.rmSync(profile, { recursive: true, force: true });
