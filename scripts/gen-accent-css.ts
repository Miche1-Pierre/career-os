/** Regenerates src/app/accents.css from the accent palette in src/lib/appearance.ts: `npx tsx scripts/gen-accent-css.ts`. */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { accentStylesheet } from "../src/lib/appearance";

const target = path.join(import.meta.dirname, "..", "src", "app", "accents.css");
writeFileSync(target, accentStylesheet());
console.log(`Wrote ${path.relative(process.cwd(), target)}`);
