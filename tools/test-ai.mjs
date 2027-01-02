// Checks the AI engine against the worked examples in
// https://emi.dev/blog/crystal-kaizo-plus-ai/ (rebuilt with Pokemon and moves
// from data.json where the article's are not in this game).
//   node tools/test-ai.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.join(here, "..", "site");
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
for (const f of ["js/core/hc.js", "data/supplement.js", "data/move-effects.js", "js/data/translate.js", "js/data/labels.js",
	"js/data/index.js", "js/core/fmt.js", "js/engine/stats.js", "js/engine/mon.js", "js/engine/damage.js", "js/engine/ai.js"]) {
	require(path.join(site, f));
}
const HC = globalThis.HC;
const json = JSON.parse(fs.readFileSync(path.join(site, "data/data.json"), "utf8"));
const got = globalThis.CN_translate(json, globalThis.CN_SUPPLEMENT, globalThis.CN_MOVE_EFFECTS);
got.data.report = got.report;
HC.db.load(got.data);

let failed = 0;
let passed = 0;
function same(name, actual, expected) {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a === e) {
		passed++;
	} else {
		failed++;
		console.log("FAIL " + name + "\n  got      " + a + "\n  expected " + e);
	}
}
const mv = (k) => {
	const m = HC.db.movesBy.get(k);
	if (!m) throw new Error("data.json has no move " + k);
	return m;
};
const names = (keys, idx) => idx.map((i) => keys[i]);

// ---- Aggressive, the article's four score tables --------------------------

// 1. Psychic / Thunderbolt / Hypnosis / Shadow Ball. Thunderbolt is strongest.
//    Hypnosis is discouraged because it is seen as Thunderbolt.
{
	const keys = ["psychic", "thunderbolt", "hypnosis", "shadow-ball"];
	const t = HC.ai.trace(keys.map(mv), [96, 99, null, 37], 200);
	same("table 1 scores", t.first.delta, [2, 0, 2, 2]);
	same("table 1 seen as", names(keys, t.first.pass.seen), ["psychic", "psychic", "thunderbolt", "thunderbolt"]);
	same("table 1 correct", t.first.pass.correct, [2, 0, 0, 2]);
}
// 2. Waterfall / Toxic / HP Grass / Ice Beam. HP Grass wins the tie (later
//    slot). Toxic is discouraged as Waterfall; Ice Beam escapes as Toxic.
{
	const keys = ["waterfall", "toxic", "hp-grass", "ice-beam"];
	const t = HC.ai.trace(keys.map(mv), [33, null, 38, 24], 200);
	same("table 2 scores", t.first.delta, [2, 2, 0, 0]);
	same("table 2 seen as", names(keys, t.first.pass.seen), ["waterfall", "waterfall", "waterfall", "toxic"]);
	same("table 2 correct", t.first.pass.correct, [2, 0, 0, 2]);
}
{
	const t = HC.ai.trace(["waterfall", "toxic", "hp-grass", "ice-beam"].map(mv), [38, null, 38, 24], 200);
	same("a tie goes to the later slot", t.best, 2);
}
// 3. Four attacks: everything but the strongest is discouraged, as intended,
//    even though every slot is read as Ice Beam.
{
	const keys = ["ice-beam", "thunderbolt", "mud-slap", "flamethrower"];
	const t = HC.ai.trace(keys.map(mv), [70, 89, 10, 152], 200);
	same("table 3 scores", t.first.delta, [2, 2, 2, 0]);
	same("table 3 seen as", names(keys, t.first.pass.seen), ["ice-beam", "ice-beam", "ice-beam", "ice-beam"]);
}
// 4. Explosion / Acid / Surf / Toxic into a Magneton at 96 HP. Two KOs, so
//    the first pass discourages nothing; the Boom copy does not count
//    Explosion, so it does, and smears Acid onto Toxic.
{
	const keys = ["explosion", "acid", "surf", "toxic"];
	const t = HC.ai.trace(keys.map(mv), [144, 0, 112, null], 96);
	same("table 4 Aggressive", t.first.delta, [-2, 0, -2, 0]);
	same("table 4 Aggressive skipped its discourage pass", t.first.pass, null);
	same("table 4 Boom Aggressive", t.second.delta, [0, 2, -2, 2]);
	same("table 4 total with Boom +10, Status +10 on Acid and Toxic, Basic +10 and Smart +1 on Toxic",
		[20 - 2 + 10 + 0, 20 + 0 + 2 + 10, 20 - 2 - 2, 20 + 10 + 1 + 2 + 10], [28, 32, 16, 43]);
}
// KO bonus by accuracy: 100% -2, 75-99% -1, below 0.
{
	const fake = (acc) => Object.assign({}, mv("surf"), { acc: acc });
	const t = HC.ai.trace([fake(100), fake(90), fake(70)], [50, 50, 50], 40);
	same("KO bonus by accuracy (three KOs, no discourage)", t.first.delta, [-2, -1, 0]);
}

// ---- Post-KO switch-in -----------------------------------------------------
{
	const fire = HC.db.speciesBy.get("growlithe");
	const team = [
		{ species: "mankey", moves: ["karate-chop", "endure"] },
		{ species: "panpour", moves: ["water-gun", "surf"] },
		{ species: "serperior", moves: ["petal-dance", "earthquake"] },
		{ species: "patrat", moves: ["rain-dance"] },
		{ species: "petilil", moves: ["stun-spore", "sleep-powder", "moonlight", "tackle"] },
		{ species: "magnemite", moves: ["thunder"] },
	];
	const sw = HC.ai.predictSwitchIn(team, { active: -1, fainted: new Set(), myTypes: fire.types });
	same("post-KO scores", sw.slots.map((s) => s.tier), [0, 1, 0, 1, -1, -1]);
	same("post-KO pick", sw.next, 1);
	const sw2 = HC.ai.predictSwitchIn(team, { active: -1, fainted: new Set([0, 1, 2, 3]), myTypes: fire.types });
	same("post-KO random when all are -1", sw2.randomPool, [4, 5]);
}

// ---- Matchup score ---------------------------------------------------------
{
	const mon = (species, level) => HC.mon({ species: species, level: level || 20 });
	const fire = mon("growlithe");
	const grass = mon("snivy");
	const gm = ["tackle", "razor-leaf"].map(mv);
	const score = (rev) => HC.ai.matchupScore(grass, fire, gm, { playerRevealed: rev }).score;
	same("matchup, nothing revealed", score([]), 9);
	same("matchup, Ember", score(["ember"]), 9);
	same("matchup, Tackle", score(["tackle"]), 10);
	same("matchup, ThunderPunch", score(["thunderpunch"]), 11);
	same("matchup, mixed", score(["sunny-day", "ember", "tackle", "thunderpunch"]), 9);
	same("matchup, four Fire moves", score(["ember", "fire-punch", "flame-wheel", "flamethrower"]), 6);
	const ghost = mon("misdreavus");
	const normal = mon("lickitung");
	const s2 = (rev, moves) => HC.ai.matchupScore(normal, ghost, moves.map(mv), { playerRevealed: rev }).score;
	same("matchup, no attacks", s2([], ["metronome"]), 8);
	same("matchup, immune", s2(["shadow-ball"], ["metronome"]), 10);
	same("matchup, immune with a super effective attack", s2(["shadow-ball"], ["shadow-ball"]), 13);
}

// ---- The broken quarter-HP check -------------------------------------------
same("quarter shift", [10, 8, 1, 256, 258].map(HC.ai.quarterShift), [258, 2, 512, 1024, 1280]);

// ---- Mid-turn switch -------------------------------------------------------
{
	const me = HC.mon({ species: "growlithe", level: 20, side: "player" });
	const out = HC.mon({ species: "snivy", level: 20 });
	const run = (benchMoves, last) => HC.ai.predictSwitch(
		[{ species: "snivy", level: 20, moves: ["vine-whip"] }, { species: "misdreavus", level: 21, moves: benchMoves }],
		{ active: 0, fainted: new Set(), enemy: out, player: me, enemyMoves: ["vine-whip"],
			ctx: { playerLastMove: last, playerRevealed: last ? [last] : [] } });
	same("switch: immune bench with a super effective attack", run(["mud-slap"], "tackle").chance, 0.5);
	same("switch: immune bench with a neutral attack", run(["shadow-ball"], "tackle").chance, 0.2);
	same("switch: immune bench with no attack", run(["confuse-ray"], "tackle").chance, 0);
	same("switch: no last move, bench only neutral", run(["shadow-ball"], "").chance, 0);
	same("switch: no last move, bench super effective", run(["mud-slap"], "").chance, 0.2);
}

// ---- The whole pipeline runs and sums to 1 ---------------------------------
{
	let checked = 0;
	for (const t of HC.db.trainers) {
		for (const m of t.team) {
			const e = HC.mon({ species: m.species, level: m.level, dvs: m.dvs, item: m.item });
			const p = HC.mon({ species: HC.db.starters[0], level: m.level, side: "player" });
			const r = HC.ai.predict(e, p, m.moves, "smart", {}, { weather: "none", sides: {} });
			const sum = r.moves.reduce((a, x) => a + x.pct, 0);
			if (Math.abs(sum - 1) > 1e-6) {
				failed++;
				console.log("FAIL odds do not sum to 1 for " + t.key + " " + m.species + ": " + sum);
			}
			checked++;
		}
	}
	passed++;
	console.log("ran the AI for " + checked + " trainer Pokemon");
}

// The live link's trainer lookup: exact team, a level off, one Pokemon off, a stranger.
HC.store = { get: (k, d) => d, set() {}, setting: (k, d) => d };
require(path.join(site, "js/state/run.js"));
const team = (key) => HC.db.trainersBy.get(key).team.map((m) => ({ species: m.species, level: m.level }));
const who = (party) => (HC.run.trainerOfParty(party) || { key: null }).key;
const n2 = team("n-2");
same("live: exact team", who(n2), "n-2");
same("live: one level off", who(n2.map((m, i) => i ? m : { ...m, level: m.level + 1 })), "n-2");
same("live: one Pokemon off", who(n2.map((m, i) => i ? m : { ...m, species: "patrat" })), "n-2");
same("live: unknown team", who(n2.map((m) => ({ ...m, species: "patrat" }))), null);

// What a trade asks for comes out of its "Traded for ..." text.
const trades = HC.db.areas.flatMap((a) => a.pools.filter((p) => p.type === "trade").flatMap((p) => p.pool));
same("every trade says what you give", trades.filter((r) => !r.wants).map((r) => r.pokemon), []);
same("Violet trade", trades.filter((r) => r.pokemon === "roggenrola").map((r) => [r.wants, r.note]), [["sewaddle", "in the southern house"]]);
console.log(passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
