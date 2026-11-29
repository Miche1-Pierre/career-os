#!/usr/bin/env node
/**
 * App logo for the Microsoft Store listing (Partner Center → Store listings), from the site's logo:
 *   docs/store/images/logo-300.png         300 × 300, the same for every language
 *
 * The 10 screenshots (French and English) are made by `node scripts/screens.mjs`, the listing art by
 * `node scripts/store-art.mjs`.
 *
 *   node scripts/store-assets.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "docs", "store", "images");
fs.mkdirSync(dir, { recursive: true });

const logo = fs.readFileSync(path.join(root, "site", "favicon.svg"));
await sharp(logo, { density: 1200 })
  .resize(240, 240)
  .extend({ top: 30, bottom: 30, left: 30, right: 30, background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toFile(path.join(dir, "logo-300.png"));
console.log("[store] logo-300.png dans docs/store/images");
