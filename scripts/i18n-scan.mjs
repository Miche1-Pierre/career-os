#!/usr/bin/env node
/**
 * Lists user-facing text still written in the code instead of messages/<locale>/*.json (see docs/I18N.md).
 *
 *   node scripts/i18n-scan.mjs                 every .tsx under src/
 *   node scripts/i18n-scan.mjs src/components/calendar src/app/(app)/calendar
 *   node scripts/i18n-scan.mjs --count         totals per folder only
 *
 * Heuristic, on the TypeScript syntax tree: JSX text, user-facing JSX attributes (placeholder, title, aria-label,
 * label, description, tooltip, alt, hint…), toast messages and `success`/`error` options. Technical strings (class
 * names, URLs, keys) are ignored. A line can be silenced with an `// i18n-ignore` comment on it or just above it.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const args = process.argv.slice(2);
const countOnly = args.includes("--count");
const roots = args.filter((a) => !a.startsWith("--"));
const targets = roots.length ? roots : ["src"];

const USER_ATTRS = new Set(["placeholder", "title", "aria-label", "label", "description", "tooltip", "alt", "hint", "emptyText", "confirmLabel", "cancelLabel", "eyebrow", "subtitle", "message", "text"]);
const USER_PROPS = new Set(["label", "description", "title", "placeholder", "hint", "success", "error", "tooltip", "subtitle", "emptyText", "confirmLabel", "message"]);
const looksLikeText = (s) => /[A-Za-zÀ-ÿ]{2,}/.test(s) && /[a-zà-ÿ]/.test(s) && !/^[\w-]+(\/[\w-]+)*$/.test(s.trim()) && !/^(https?:|mailto:|\/|#|\.)/.test(s.trim());

function walkDir(p, out) {
  const st = fs.statSync(p);
  if (st.isDirectory()) for (const e of fs.readdirSync(p)) walkDir(path.join(p, e), out);
  else if (p.endsWith(".tsx")) out.push(p);
  return out;
}

const files = targets.flatMap((t) => (fs.existsSync(t) ? walkDir(t, []) : []));
const findings = [];
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/);
  const ignored = (line) => /i18n-ignore/.test(lines[line] ?? "") || /i18n-ignore/.test(lines[line - 1] ?? "");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const report = (node, value) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    if (!ignored(line)) findings.push({ file, line: line + 1, value: value.replace(/\s+/g, " ").trim().slice(0, 90) });
  };
  const visit = (node) => {
    if (ts.isJsxText(node) && looksLikeText(node.text)) report(node, node.text);
    else if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(sf);
      const init = node.initializer;
      const str = ts.isStringLiteral(init) ? init.text : ts.isJsxExpression(init) && init.expression && (ts.isStringLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression)) ? init.expression.text : null;
      if (str && USER_ATTRS.has(name) && looksLikeText(str)) report(node, `${name}="${str}"`);
    } else if (ts.isPropertyAssignment(node) && (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer))) {
      const name = node.name.getText(sf).replace(/["']/g, "");
      if (USER_PROPS.has(name) && looksLikeText(node.initializer.text)) report(node, `${name}: "${node.initializer.text}"`);
    } else if (ts.isCallExpression(node) && /^toast(\.\w+)?$/.test(node.expression.getText(sf))) {
      const first = node.arguments[0];
      if (first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) && looksLikeText(first.text)) report(node, `toast("${first.text}")`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

if (countOnly) {
  const byDir = new Map();
  for (const f of findings) {
    const dir = path.dirname(f.file).split(path.sep).join("/");
    byDir.set(dir, (byDir.get(dir) ?? 0) + 1);
  }
  for (const [dir, n] of [...byDir].sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(5), dir);
} else {
  for (const f of findings) console.log(`${f.file.split(path.sep).join("/")}:${f.line}  ${f.value}`);
}
console.log(`\n${findings.length} text(s) to move into messages/ in ${new Set(findings.map((f) => f.file)).size} file(s)`);
process.exitCode = 0;
