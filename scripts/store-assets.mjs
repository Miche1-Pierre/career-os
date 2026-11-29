#!/usr/bin/env node
/**
 * App logo for the Microsoft Store listing (Partner Center → Store listings) and the site's phone icon, from the
 * site's logo:
 *   docs/store/images/logo-300.png         300 × 300, the same for every language
 *   site/apple-touch-icon.png              180 × 180, on white
 *
 * The 10 screenshots (in English, for both listings) are made by `node scripts/screens.mjs`, the listing art by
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

// The site's icon for phones' home screens (iOS, Android), on white: 180 × 180.
await sharp(logo, { density: 1200 })
  .resize(140, 140)
  .extend({ top: 20, bottom: 20, left: 20, right: 20, background: { r: 255, g: 255, b: 255, alpha: 1 } })
  .flatten({ background: "#ffffff" })
  .png()
  .toFile(path.join(root, "site", "apple-touch-icon.png"));
console.log("[store] apple-touch-icon.png dans site");
