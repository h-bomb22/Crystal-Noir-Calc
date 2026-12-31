// Downloads the Pokemon pictures the calc is missing into site/images/pokemon:
// <name>.png and <name>-shiny.png for every Pokemon in site/data/data.json.
// Pictures already there are left alone, so after a data.json update this only
// fetches the new Pokemon. Source: Black/White sprites on img.pokemondb.net.
//   node tools/fetch-sprites.mjs [--all]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.join(here, "..", "site");
const out = path.join(site, "images/pokemon");
const all = process.argv.includes("--all");
const json = JSON.parse(fs.readFileSync(path.join(site, "data/data.json"), "utf8"));
// Names the picture site spells differently. Add a line here if a download fails.
const REMOTE = { "darmanitan-zen": "darmanitan-zen", "unown": "unown-a" };
const BASE = "https://img.pokemondb.net/sprites/black-white/";
fs.mkdirSync(out, { recursive: true });

async function get(url, file) {
	const r = await fetch(url, { headers: { "User-Agent": "sprite-fetch" } });
	if (!r.ok) return r.status;
	fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
	return 0;
}

const failed = [];
let got = 0;
for (const p of json.pokemon || []) {
	const key = String(p.name).toLowerCase();
	const remote = REMOTE[key] || key;
	for (const [dir, suffix] of [["normal", ""], ["shiny", "-shiny"]]) {
		const file = path.join(out, key + suffix + ".png");
		if (!all && fs.existsSync(file)) continue;
		const err = await get(BASE + dir + "/" + remote + ".png", file);
		if (err) failed.push(key + suffix + " (" + err + ")"); else got++;
		await new Promise((r) => setTimeout(r, 40));
	}
}
console.log("downloaded " + got + " picture(s)");
if (failed.length) console.log("failed: " + failed.join(", "));
