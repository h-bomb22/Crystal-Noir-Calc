// Translates site/data/data.json exactly as the site does on load and prints
// what it found. Run after replacing data.json:
//   node tools/check-data.mjs [path-to-data.json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.join(here, "..", "site");
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require(path.join(site, "data/supplement.js"));
require(path.join(site, "data/move-effects.js"));
require(path.join(site, "js/data/translate.js"));

const file = process.argv[2] || path.join(site, "data/data.json");
let json;
try {
	json = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (e) {
	console.error("Could not read " + file + ": " + e.message);
	process.exit(1);
}
const { data, report } = globalThis.CN_translate(json, globalThis.CN_SUPPLEMENT, globalThis.CN_MOVE_EFFECTS);
console.log(Object.entries(report.counts).map(([k, v]) => v + " " + k).join(", "));
const sprites = path.join(site, "images/pokemon");
const missing = data.species.filter((s) => !fs.existsSync(path.join(sprites, s.key + ".png"))).map((s) => s.key);
if (missing.length) {
	console.log("\nNo sprite for " + missing.length + " Pokemon (run: node tools/fetch-sprites.mjs):\n  " + missing.join(", "));
}
if (!report.warnings.length) {
	console.log("\nNo warnings.");
} else {
	console.log("\n" + report.warnings.length + " warning(s):");
	for (const w of report.warnings) console.log("  [" + w.kind + "] " + w.text);
}
if (process.argv.includes("--dump")) {
	fs.writeFileSync(path.join(here, "translated.json"), JSON.stringify(data));
}
