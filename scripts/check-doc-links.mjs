#!/usr/bin/env node
/**
 * Checks the links of the documentation: every relative link and image of README.md, README.fr.md, CONTRIBUTING.md
 * and docs/**\/*.md points to a file that exists, and every #anchor to a heading of that file (GitHub's rule for
 * heading ids). Links to websites are not fetched. Code blocks and inline code are skipped.
 *
 *   node scripts/check-doc-links.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function markdownFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return markdownFiles(full);
    return entry.name.endsWith(".md") ? [full] : [];
  });
}

const files = [
  ...["README.md", "README.fr.md", "CONTRIBUTING.md"].map((f) => path.join(root, f)).filter((f) => fs.existsSync(f)),
  ...markdownFiles(path.join(root, "docs")),
];

/** Text without fenced code blocks and inline code, line numbers kept. */
function prose(text) {
  let fenced = false;
  return text
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fenced = !fenced;
        return "";
      }
      return fenced ? "" : line.replace(/`[^`]*`/g, "");
    })
    .join("\n");
}

/** GitHub's heading id: lower case, punctuation removed, spaces to hyphens, numbered when repeated. */
function anchorsOf(file) {
  const seen = new Map();
  const anchors = new Set();
  for (const line of prose(fs.readFileSync(file, "utf8")).split("\n")) {
    const heading = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!heading) continue;
    const text = heading[1].replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]+>/g, "");
    const base = text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/\s/g, "-");
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count ? `${base}-${count}` : base);
  }
  return anchors;
}

function targetsOf(text) {
  const found = [];
  const lines = prose(text).split("\n");
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) found.push({ target: m[1], line: i + 1 });
    for (const m of line.matchAll(/\b(?:href|src|srcset)="([^"]+)"/g)) found.push({ target: m[1].split(/\s+/)[0], line: i + 1 });
  });
  return found;
}

const anchorCache = new Map();
const problems = [];
let checked = 0;
for (const file of files) {
  for (const { target, line } of targetsOf(fs.readFileSync(file, "utf8"))) {
    if (/^(https?:|mailto:)/i.test(target)) continue;
    checked++;
    const [rawPath, anchor] = target.split("#");
    const resolved = rawPath ? path.resolve(path.dirname(file), decodeURIComponent(rawPath)) : file;
    const where = `${path.relative(root, file)}:${line}`;
    if (!fs.existsSync(resolved)) {
      problems.push(`${where}  missing file: ${target}`);
      continue;
    }
    if (anchor && resolved.endsWith(".md")) {
      if (!anchorCache.has(resolved)) anchorCache.set(resolved, anchorsOf(resolved));
      if (!anchorCache.get(resolved).has(anchor)) problems.push(`${where}  missing heading: ${target}`);
    }
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} broken link(s) out of ${checked} checked in ${files.length} files.`);
  process.exit(1);
}
console.log(`${checked} links checked in ${files.length} files: all good.`);
