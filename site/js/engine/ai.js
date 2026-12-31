/**
 * The enemy trainer AI, as a probability distribution.
 *
 * The rules are the ones documented for Crystal Kaizo+ at
 * https://emi.dev/blog/crystal-kaizo-plus-ai/ : every trainer runs four
 * layers, Basic, Aggressive, Smart and Status, over a score that starts at 20
 * per move. Lowest score wins, ties are split evenly, and a move with no PP or
 * a disabled one is set to 80.
 *
 *   Basic       dismisses (+10) a move that would do nothing right now.
 *   Status      dismisses (+10) a move the target is immune to.
 *   Aggressive  rolls damage for every attack. A roll that KOs is encouraged
 *               (-2 at 100% accuracy, -1 at 75-99%, 0 below). Then, unless two
 *               or more moves KO, every attack that is not the strongest is
 *               discouraged (+2). That second pass has a bug, MOVE SMEARING:
 *               see discourage() below. This file reproduces it and reports it.
 *   Smart       one rule per move effect, plus Boom for Selfdestruct/Explosion.
 *
 * Damage rolls and most Smart rules are random, so "what will it use" is a
 * distribution. It is computed exactly: the joint outcome of the damage rolls
 * is reduced to (which move is strongest, which moves KO), each such outcome
 * fixes Aggressive's numbers, every other random step is an independent small
 * distribution, and the pick odds follow from the tie-splitting sum in
 * pickOdds().
 *
 * Also here: which Pokemon comes in after a KO (predictSwitchIn) and whether
 * the trainer switches instead of attacking (predictSwitch).
 *
 * NOT modelled: trainer item use, and the few rules that need battle history
 * the calc cannot see unless you tell it (the AI DETAILS panel has the
 * switches).
 */
(function (global, HC) {
"use strict";

// ---------------------------------------------------------------------------
// Dist: a distribution over small integers, as {value: probability}.
// ---------------------------------------------------------------------------

const Dist = {
	of(v) {
		const d = {};
		d[v] = 1;
		return d;
	},
	/** p of the time a, otherwise b. p is a probability (0..1). */
	bern(p, a, b) {
		const d = {};
		d[a] = (d[a] || 0) + p;
		d[b] = (d[b] || 0) + (1 - p);
		for (const k in d) {
			if (d[k] <= 0) delete d[k];
		}
		return d;
	},
	conv(a, b) {
		const d = {};
		for (const x in a) {
			for (const y in b) {
				const k = Number(x) + Number(y);
				d[k] = (d[k] || 0) + a[x] * b[y];
			}
		}
		return d;
	},
	mix(parts) {
		const d = {};
		for (const [w, dist] of parts) {
			if (!w) continue;
			for (const k in dist) d[k] = (d[k] || 0) + w * dist[k];
		}
		return d;
	},
	isZero(d) {
		const keys = Object.keys(d);
		return keys.length === 1 && Number(keys[0]) === 0;
	},
	mean(d) {
		let m = 0;
		for (const k in d) m += Number(k) * d[k];
		return m;
	},
};
const ZERO = Dist.of(0);
const SCORE_BASE = 20;
const SCORE_UNUSABLE = 80;
const DISMISS = 10;

// ---------------------------------------------------------------------------
// Context: what the AI reads that the calc cannot see on the board.
// Every field defaults to "turn 1, nothing has happened yet".
// ---------------------------------------------------------------------------

function defaultContext() {
	return {
		enemyFirstTurn: true,
		playerFirstTurn: true,
		playerLastMove: "",        // your last move, by key
		playerRevealed: [],        // the moves of yours the AI has seen
		playerCharging: false,
		playerFlying: false,
		playerUnderground: false,
		playerTrapped: false,      // Mean Look / Spider Web
		playerBound: false,        // Wrap, Bind, Fire Spin...
		playerSubstitute: false,
		playerSeeded: false,
		playerCursed: false,
		playerPerish: false,
		playerNightmare: false,
		playerConfused: false,
		playerAttracted: false,
		playerIdentified: false,
		playerEncored: false,
		playerMinimized: false,
		playerToxic: false,
		playerRollout: false,      // you are locked into Rollout or Fury Cutter
		playerDisabledMove: "",
		playerSafeguard: false,
		playerSpikes: false,
		enemyLockedOn: false,      // the AI has locked on to you
		enemyReflect: false,
		enemyLightScreen: false,
		enemySafeguard: false,
		enemyMist: false,
		enemyFocusEnergy: false,
		enemySubstitute: false,
		enemyTransformed: false,
		enemyProtectedLastTurn: false,
		enemyBound: false,
		enemySeeded: false,
		enemySpikes: false,
		enemyConfused: false,
		enemyLastMon: null,        // null = work it out from the team
		playerLastMon: null,
		enemyPartyStatused: false,
		enemyFutureSight: false,
		enemyDisabledMove: "",
		enemyNoPp: {},             // move key -> true
		noDamageTurns: false,      // you have not been hit for 4 turns in a row
		lockedMove: "",            // non-empty = the AI has no choice at all
		wild: false,
	};
}

// ---------------------------------------------------------------------------
// Move lists (pokecrystal data/battle/ai), by move key.
// ---------------------------------------------------------------------------

const USEFUL = new Set(["double-edge", "sing", "flamethrower", "hydro-pump", "surf", "ice-beam", "blizzard",
	"hyper-beam", "sleep-powder", "thunderbolt", "thunder", "earthquake", "toxic", "psychic", "hypnosis",
	"recover", "fire-blast", "softboiled", "super-fang"]);
const RAIN_MOVES = new Set(["water-gun", "hydro-pump", "surf", "bubblebeam", "thunder", "waterfall", "clamp",
	"bubble", "crabhammer", "octazooka", "whirlpool"]);
const SUN_MOVES = new Set(["fire-punch", "ember", "flamethrower", "fire-spin", "fire-blast", "flame-wheel",
	"sacred-fire", "morning-sun", "solarbeam"]);
const ENCORE_MOVES = new Set(["swords-dance", "whirlwind", "leer", "roar", "disable", "mist", "leech-seed",
	"growth", "poisonpowder", "string-shot", "meditate", "agility", "teleport", "screech", "haze",
	"focus-energy", "dream-eater", "poison-gas", "splash", "sharpen", "conversion", "super-fang", "substitute",
	"triple-kick", "spider-web", "mind-reader", "flame-wheel", "aeroblast", "cotton-spore", "powder-snow"]);
// Aggressive never discourages these, and never counts the first two as the
// strongest move.
const BOOM = "EFFECT_SELFDESTRUCT";
const RECKLESS = new Set([BOOM, "EFFECT_DESTINY_BOND"]);
const HEALS = new Set(["EFFECT_HEAL", "EFFECT_MORNING_SUN", "EFFECT_SYNTHESIS", "EFFECT_MOONLIGHT"]);
const STATUS_MOVES = new Set(["EFFECT_POISON", "EFFECT_TOXIC", "EFFECT_PARALYZE", "EFFECT_SLEEP"]);
const LOWERING = /^EFFECT_(ATTACK|DEFENSE|SPEED|SP_ATK|SP_DEF|ACCURACY|EVASION)_DOWN(_2)?$/;

// ---------------------------------------------------------------------------
// Board helpers. e is the AI's Pokemon, p is yours (both HC.mon battlers).
// ---------------------------------------------------------------------------

function isAttack(m) {
	return !!m && (m.power > 0 || m.effect === "EFFECT_HIDDEN_POWER");
}

function hasStatus(mon) {
	const s = mon && mon.status;
	return !!s && s !== "none";
}

function fullHp(m) { return m.hp >= m.maxHp; }
function overHalf(m) { return m.hp * 2 > m.maxHp; }
function underHalf(m) { return m.hp * 2 < m.maxHp; }
function atMostHalf(m) { return m.hp * 2 <= m.maxHp; }
function overQuarter(m) { return m.hp * 4 > m.maxHp; }
function underQuarter(m) { return m.hp * 4 < m.maxHp; }
function atMostQuarter(m) { return m.hp * 4 <= m.maxHp; }

function hasType(m, t) {
	return m.types.indexOf(t) >= 0;
}

/** A move type against a Pokemon's types: 0, 0.25, 0.5, 1, 2 or 4. */
function effect(type, types, identified) {
	let x = 1;
	const seen = [];
	types.forEach((t) => {
		if (seen.indexOf(t) < 0) {
			seen.push(t);
			x *= HC.matchup(type, t, identified);
		}
	});
	return x;
}

function moveType(m, user) {
	if (m.effect === "EFFECT_HIDDEN_POWER" && user && user.dvs) {
		return HC.damage.hiddenPower(user.dvs).type;
	}
	return m.type;
}

function dbMove(key) {
	return typeof key === "string" ? HC.db.movesBy.get(key) : key;
}

function pct(p) {
	return (100 * p).toFixed(p > 0.995 || p < 0.005 ? 0 : 1).replace(/\.0$/, "") + "%";
}

// ---------------------------------------------------------------------------
// The AI's damage estimate.
//
// The normal damage formula with a random roll and never a critical hit. A
// two-hit move is run at double power and a 2-5 hit move at triple power;
// Magnitude counts as 70 power.
// ---------------------------------------------------------------------------

function aiPower(m) {
	switch (m.effect) {
	case "EFFECT_DOUBLE_HIT":
	case "EFFECT_POISON_MULTI_HIT": return m.power * 2;
	case "EFFECT_MULTI_HIT":
	case "EFFECT_TRIPLE_KICK": return m.power * 3;
	case "EFFECT_MAGNITUDE": return 70;
	default: return m.power;
	}
}

/** The 39 values one roll can give, in roll order, or null for a status move. */
function aiDamageRolls(e, p, m, field) {
	if (!isAttack(m)) {
		return null;
	}
	let res;
	try {
		res = HC.damage(e, p, Object.assign({}, m, { power: aiPower(m) }), field, { magnitude: m.effect === "EFFECT_MAGNITUDE" ? 70 : undefined });
	} catch (err) {
		return new Array(39).fill(0);
	}
	if (!res || !res.rolls || !res.rolls.length) {
		return new Array(39).fill(0);
	}
	return res.rolls.length === 1 ? new Array(39).fill(res.rolls[0]) : res.rolls.slice();
}

/**
 * Every joint outcome of the damage rolls that Aggressive can tell apart:
 * which slot is the strongest (ties go to the LATER slot; Selfdestruct and
 * Explosion are never it) and which moves KO.
 *
 * @return {Array} [{p, best, kills: [bool per move]}]
 */
const scenarioCache = new Map();
function scenarios(rolls, hp, moves) {
	const n = rolls.length;
	const key = hp + "|" + rolls.map((r, i) => (r ? r.join(",") : "-") + (moves[i].effect === BOOM ? "b" : "")).join("|");
	if (scenarioCache.has(key)) {
		return scenarioCache.get(key);
	}
	// Each move's rolls as distinct [value, weight] pairs.
	const vals = rolls.map((r) => {
		if (!r) return null;
		const m = new Map();
		r.forEach((v) => m.set(v, (m.get(v) || 0) + 1 / r.length));
		return Array.from(m.entries());
	});
	const acc = new Float64Array((n + 1) * (1 << n));
	const cur = new Array(n).fill(0);
	(function walk(i, p) {
		if (i === n) {
			let best = -1;
			let top = -1;
			let mask = 0;
			for (let k = 0; k < n; k++) {
				if (!vals[k]) continue;
				if (hp > 0 && cur[k] >= hp) mask |= 1 << k;
				if (moves[k].effect !== BOOM && cur[k] >= top) {
					top = cur[k];
					best = k;
				}
			}
			acc[(best + 1) * (1 << n) + mask] += p;
			return;
		}
		if (!vals[i]) {
			walk(i + 1, p);
			return;
		}
		for (const [v, w] of vals[i]) {
			cur[i] = v;
			walk(i + 1, p * w);
		}
	})(0, 1);
	const out = [];
	for (let b = 0; b <= n; b++) {
		for (let mask = 0; mask < (1 << n); mask++) {
			const p = acc[b * (1 << n) + mask];
			if (p > 0) {
				out.push({ p: p, best: b - 1, kills: rolls.map((_r, k) => !!(mask & (1 << k))) });
			}
		}
	}
	if (scenarioCache.size > 200) scenarioCache.clear();
	scenarioCache.set(key, out);
	return out;
}

// ---------------------------------------------------------------------------
// Aggressive.
// ---------------------------------------------------------------------------

function koBonus(m) {
	return m.acc >= 100 ? -2 : m.acc >= 75 ? -1 : 0;
}

/**
 * The discourage pass, bug included.
 *
 * The routine walks the move slots with three counters. The slot number and
 * the score it writes to are always right. The third, the pointer to "which
 * move am I looking at", only moves on when a move is NOT discouraged. So
 * after the first discouraged move every later slot is judged as if it were an
 * earlier move: the move is SMEARED down the list. A status move sitting under
 * a weak attack gets discouraged as though it were that attack, and an attack
 * that should be discouraged can escape because the AI is looking at a status
 * move instead.
 *
 * @return {{delta: number[], seen: number[], correct: number[]}} seen[i] is
 *   the slot whose move was read while scoring slot i
 */
function discourage(moves, best) {
	const n = moves.length;
	const delta = new Array(n).fill(0);
	const seen = new Array(n).fill(0);
	const correct = moves.map((m, i) => (i !== best && isAttack(m) && !RECKLESS.has(m.effect)) ? 2 : 0);
	let ptr = 0;
	for (let i = 0; i < n; i++) {
		seen[i] = ptr;
		const m = moves[ptr];
		if (i === best || !isAttack(m) || RECKLESS.has(m.effect)) {
			ptr++;
			continue;
		}
		delta[i] = 2;
	}
	return { delta: delta, seen: seen, correct: correct };
}

/**
 * One run of Aggressive for one roll outcome.
 * boomPass is the copy Boom runs after dismissing Selfdestruct / Explosion:
 * the same, except those two moves are not counted as KOs.
 */
function aggressive(moves, sc, boomPass) {
	const n = moves.length;
	const delta = new Array(n).fill(0);
	let kos = 0;
	for (let i = 0; i < n; i++) {
		if (!sc.kills[i] || (boomPass && moves[i].effect === BOOM)) continue;
		kos++;
		delta[i] += koBonus(moves[i]);
	}
	let pass = null;
	if (kos <= 1 && sc.best >= 0) {
		pass = discourage(moves, sc.best);
		for (let i = 0; i < n; i++) delta[i] += pass.delta[i];
	}
	return { delta: delta, kos: kos, pass: pass };
}

// ---------------------------------------------------------------------------
// The matchup score: how the AI's Pokemon stands against yours. 10 is even,
// lower is worse for the AI. The switch routines and a few Smart rules use it.
// ---------------------------------------------------------------------------

function matchupScore(e, p, eMoves, ctx) {
	let score = 10;
	const notes = [];
	const revealed = (ctx.playerRevealed || []).map(dbMove).filter(Boolean);
	if (revealed.length) {
		const attacks = revealed.filter(isAttack);
		if (attacks.length) {
			const effs = attacks.map((m) => effect(moveType(m, p), e.types));
			const se = effs.filter((x) => x > 1).length;
			if (se) {
				score -= se;
				notes.push(se + " of your revealed attacks " + (se > 1 ? "are" : "is") + " super effective: -" + se);
			} else if (effs.every((x) => x === 0)) {
				score += 2;
				notes.push("immune to every attack you have revealed: +2");
			} else if (effs.every((x) => x < 1)) {
				score += 1;
				notes.push("resists every attack you have revealed: +1");
			}
		}
	} else {
		const seen = [];
		p.types.forEach((t) => {
			if (seen.indexOf(t) < 0 && effect(t, e.types) > 1) {
				seen.push(t);
				score -= 1;
				notes.push("your " + t + " type is super effective on it: -1");
			}
		});
	}
	let best = -1;
	eMoves.filter(isAttack).forEach((m) => { best = Math.max(best, effect(moveType(m, e), p.types)); });
	if (best > 1) {
		score += 1;
		notes.push("it has a super effective attack: +1");
	} else if (best === 1) {
		notes.push("its best attack is neutral: +0");
	} else if (best > 0) {
		score -= 1;
		notes.push("its best attack is not very effective: -1");
	} else {
		score -= 2;
		notes.push("it has no attack that can hurt you: -2");
	}
	return { score: score, notes: notes };
}

// ---------------------------------------------------------------------------
// Smart: one rule per effect. Each returns a Dist over the score change.
// c: {e, p, moves, ctx, field, faster, slower, last, lastMon, playerLastMon,
//     matchup, maxRoll}
// ---------------------------------------------------------------------------

function knows(c, effects) {
	return c.moves.some((m) => m && effects.indexOf(m.effect) >= 0);
}

// The long routine Double Team and the accuracy-lowering moves share.
// `mine` picks whose HP gates it: the AI's (evasion) or yours (accuracy).
function evasionRoutine(c, mine) {
	const who = mine ? c.e : c.p;
	const full = mine ? fullHp(c.e) : fullHp(c.p) && overHalf(c.e);
	// The part after "not encouraged".
	let tail;
	if (c.ctx.playerToxic) {
		tail = Dist.bern(0.69, -2, 0);
	} else if (c.ctx.playerSeeded) {
		tail = Dist.bern(0.5, -1, 0);
	} else if ((c.e.stages.eva || 0) > (c.p.stages.acc || 0)) {
		tail = Dist.of(1);
	} else if (c.ctx.playerRollout) {
		tail = Dist.of(-2);
	} else {
		tail = Dist.of(1);
	}
	if (full) {
		if (c.ctx.playerToxic) return Dist.of(-2);
		return Dist.mix([[0.7, Dist.of(-2)], [0.3, tail]]);
	}
	if (!overQuarter(who)) {
		return Dist.conv(Dist.of(2), tail);
	}
	if (overHalf(who)) {
		// 4% then 20% to be encouraged; otherwise straight to the tail.
		const enc = 0.04 + 0.96 * 0.2;
		return Dist.mix([[enc, Dist.of(-2)], [1 - enc, tail]]);
	}
	// Between a quarter and a half: 4% encouraged, else a coin flip on +2.
	return Dist.mix([[0.04, Dist.of(-2)], [0.48, tail], [0.48, Dist.conv(Dist.of(2), tail)]]);
}

function weatherRule(c, bad, good, list) {
	if (hasType(c.p, bad)) return Dist.of(3);
	if (hasType(c.p, good)) {
		if (overHalf(c.p) && (c.ctx.playerFirstTurn || c.ctx.enemyFirstTurn)) return Dist.of(-2);
		return ZERO;
	}
	if (atMostHalf(c.p)) return Dist.of(3);
	return c.moves.some((m) => m && list.has(m.key)) ? Dist.bern(0.5, -1, 0) : Dist.of(3);
}

function counterRule(c, special) {
	const mine = (m) => isAttack(m) && HC.db.special.has(moveType(m, c.p)) === special;
	const n = (c.ctx.playerRevealed || []).map(dbMove).filter(Boolean).filter(mine).length;
	if (n === 0) return Dist.of(1);
	if (n >= 3) return Dist.bern(0.6, -1, 0);
	return c.last && mine(c.last) ? Dist.bern(0.6, -1, 0) : ZERO;
}

const SMART = {
	EFFECT_SLEEP: (c) => knows(c, ["EFFECT_DREAM_EATER", "EFFECT_NIGHTMARE"]) ? Dist.bern(0.5, -2, 0) : ZERO,
	EFFECT_DREAM_EATER: () => Dist.bern(0.9, -3, 0),
	EFFECT_MIRROR_MOVE: (c) => {
		if (!c.last) return c.faster ? Dist.of(DISMISS) : ZERO;
		if (!USEFUL.has(c.last.key)) return ZERO;
		const d = Dist.bern(0.5, -1, 0);
		return c.faster ? Dist.conv(d, Dist.bern(0.9, -1, 0)) : d;
	},
	EFFECT_EVASION_UP: (c) => (c.e.stages.eva || 0) >= 6 ? Dist.of(DISMISS) : evasionRoutine(c, true),
	EFFECT_ACCURACY_DOWN: (c) => evasionRoutine(c, false),
	EFFECT_ALWAYS_HIT: (c) => ((c.e.stages.acc || 0) <= -3 || (c.p.stages.eva || 0) >= 3) ? Dist.bern(0.8, -2, 0) : ZERO,
	EFFECT_RESET_STATS: (c) => {
		const st = ["atk", "def", "spe", "spa", "spd", "acc", "eva"];
		const bad = st.some((k) => (c.e.stages[k] || 0) < -2) || st.some((k) => (c.p.stages[k] || 0) > 2);
		return bad ? Dist.bern(0.85, -1, 0) : Dist.of(1);
	},
	EFFECT_BIDE: (c) => fullHp(c.e) ? ZERO : Dist.bern(0.9, 1, 0),
	EFFECT_FORCE_SWITCH: (c) => c.matchup.score < 10 ? Dist.of(-1) : ZERO,
	EFFECT_HEAL: (c) => overHalf(c.e) ? Dist.of(1) : underQuarter(c.e) ? Dist.bern(0.9, -2, 0) : ZERO,
	EFFECT_TOXIC: (c) => underHalf(c.p) ? Dist.of(1) : ZERO,
	EFFECT_LEECH_SEED: (c) => underHalf(c.p) ? Dist.of(1) : ZERO,
	EFFECT_REFLECT: (c) => fullHp(c.e) ? ZERO : Dist.bern(0.5, 1, 0),
	EFFECT_LIGHT_SCREEN: (c) => fullHp(c.e) ? ZERO : Dist.bern(0.5, 1, 0),
	EFFECT_OHKO: (c) => c.e.level < c.p.level ? Dist.of(DISMISS) : underHalf(c.p) ? Dist.of(1) : ZERO,
	EFFECT_RAZOR_WIND: (c) => {
		let d = ZERO;
		if ((c.p.moves || []).some((k) => (dbMove(k) || {}).effect === "EFFECT_PROTECT")) d = Dist.conv(d, Dist.of(6));
		if (c.ctx.enemyConfused) d = Dist.conv(d, Dist.bern(0.2, 1, 0));
		return d;
	},
	EFFECT_SUPER_FANG: (c) => underQuarter(c.p) ? Dist.of(1) : ZERO,
	EFFECT_TRAP_TARGET: (c) => {
		const good = !c.ctx.playerBound && (c.ctx.enemyFirstTurn || c.ctx.playerToxic || c.ctx.playerAttracted ||
			c.ctx.playerNightmare || c.ctx.playerRollout || c.ctx.playerIdentified);
		return good ? Dist.bern(0.5, -2, 0) : Dist.bern(0.5, 1, 0);
	},
	EFFECT_CONFUSE: (c) => {
		if (!underHalf(c.p)) return ZERO;
		const d = Dist.bern(0.9, 1, 0);
		return underQuarter(c.p) ? Dist.conv(d, Dist.of(1)) : d;
	},
	EFFECT_SP_DEF_UP_2: (c) => {
		if (underHalf(c.e)) return Dist.of(1);
		const s = c.e.stages.spd || 0;
		if (s >= 4) return Dist.of(1);
		if (s <= 1 && c.p.types.some((t) => HC.db.special.has(t))) return Dist.bern(0.8, -2, 0);
		return ZERO;
	},
	EFFECT_PARALYZE: (c) => {
		if (atMostQuarter(c.p)) return Dist.of(1);
		return !c.faster && overQuarter(c.e) ? Dist.bern(0.8, -2, 0) : ZERO;
	},
	EFFECT_SPEED_DOWN_HIT: (c) => (c.ctx.playerFirstTurn && overQuarter(c.e) && c.slower) ? Dist.bern(0.9, -2, 0) : ZERO,
	EFFECT_SUBSTITUTE: (c) => underHalf(c.e) ? Dist.of(DISMISS) : ZERO,
	EFFECT_HYPER_BEAM: (c) => {
		if (underQuarter(c.e)) return Dist.bern(0.5, -1, 0);
		if (overHalf(c.e)) return Dist.mix([[0.425, Dist.of(1)], [0.425, Dist.of(2)], [0.15, ZERO]]);
		return ZERO;
	},
	EFFECT_RAGE: (c) => underHalf(c.e) ? Dist.of(1) : ZERO,
	EFFECT_MIMIC: (c) => {
		if (!c.last) return c.faster ? Dist.of(DISMISS) : Dist.of(1);
		const x = effect(moveType(c.last, c.p), c.e.types);
		if (x > 1) return Dist.bern(0.5, -1, 0);
		if (x === 1) return USEFUL.has(c.last.key) ? Dist.bern(0.5, -1, 0) : Dist.of(1);
		return ZERO;
	},
	EFFECT_DISABLE: (c) => {
		if (!c.faster) return Dist.bern(0.92, 1, 0);
		if (c.last && USEFUL.has(c.last.key)) return Dist.bern(0.6, -1, 0);
		if (c.last && !isAttack(c.last)) return Dist.bern(0.92, 1, 0);
		return ZERO;
	},
	EFFECT_COUNTER: (c) => counterRule(c, false),
	EFFECT_MIRROR_COAT: (c) => counterRule(c, true),
	EFFECT_ENCORE: (c) => {
		if (c.slower) return Dist.of(3);
		if (!c.last) return Dist.of(DISMISS);
		const x = isAttack(c.last) ? effect(moveType(c.last, c.p), c.e.types) : null;
		if (x === null || x > 1) {
			return ENCORE_MOVES.has(c.last.key) ? Dist.bern(0.72, -2, 0) : Dist.of(3);
		}
		return x > 0 ? Dist.bern(0.72, -2, 0) : ZERO;
	},
	EFFECT_PAIN_SPLIT: (c) => c.e.hp * 2 > c.p.hp ? Dist.of(1) : ZERO,
	EFFECT_SNORE: (c) => c.e.status === "slp" ? Dist.of(-3) : Dist.of(3),
	EFFECT_SLEEP_TALK: (c) => c.e.status === "slp" ? Dist.of(-3) : Dist.of(3),
	EFFECT_CONVERSION2: (c) => {
		if (!c.last) return Dist.bern(0.9, 1, 0);
		const x = effect(moveType(c.last, c.p), c.e.types);
		return x > 1 ? Dist.bern(0.5, -1, 0) : x < 1 ? Dist.bern(0.9, 1, 0) : ZERO;
	},
	EFFECT_LOCK_ON: (c) => {
		if (c.ctx.enemyLockedOn) return Dist.of(DISMISS);
		if (atMostQuarter(c.e) || (atMostHalf(c.e) && c.slower)) return Dist.of(1);
		const acc = c.e.stages.acc || 0;
		const eva = c.p.stages.eva || 0;
		if (acc < -2 || eva > 2) return Dist.bern(0.5, -2, 0);
		if (acc < 0 || eva > 0) return ZERO;
		const shaky = c.moves.some((m) => m && isAttack(m) && m.acc <= 70 && effect(moveType(m, c.e), c.p.types) >= 1);
		return shaky ? ZERO : Dist.of(1);
	},
	EFFECT_DESTINY_BOND: () => Dist.bern(0.33, -2, 0),
	EFFECT_REVERSAL: (c) => overQuarter(c.e) ? Dist.of(1) : ZERO,
	EFFECT_SKULL_BASH: (c) => overQuarter(c.e) ? Dist.of(1) : ZERO,
	EFFECT_SPITE: (c) => {
		if (!c.last) return c.faster ? Dist.of(DISMISS) : Dist.bern(0.5, 1, 0);
		if (c.last.pp > 15) return Dist.of(1);
		return c.last.pp >= 6 ? Dist.bern(0.4, 1, 0) : Dist.bern(0.6, -2, 0);
	},
	EFFECT_HEAL_BELL: (c) => {
		if (!c.ctx.enemyPartyStatused && !hasStatus(c.e)) return Dist.of(DISMISS);
		return (c.e.status === "frz" || c.e.status === "slp") ? Dist.bern(0.5, -2, 0) : ZERO;
	},
	EFFECT_PRIORITY_HIT: (c, m, i) => {
		if (!c.slower) return ZERO;
		if (c.ctx.playerFlying || c.ctx.playerUnderground) return Dist.of(DISMISS);
		return c.maxRoll[i] >= c.p.hp && c.p.hp > 0 ? Dist.of(-3) : ZERO;
	},
	EFFECT_THIEF: () => Dist.of(30),
	EFFECT_MEAN_LOOK: (c) => {
		if (atMostHalf(c.e)) return Dist.of(1);
		if (c.playerLastMon) return Dist.of(DISMISS);
		if (c.ctx.playerToxic || c.ctx.playerNightmare || c.ctx.playerAttracted || c.ctx.playerIdentified || c.ctx.playerRollout) {
			return Dist.bern(0.8, -3, 0);
		}
		return c.matchup.score < 11 ? Dist.of(1) : ZERO;
	},
	EFFECT_NIGHTMARE: () => Dist.bern(0.5, -1, 0),
	EFFECT_FLAME_WHEEL: (c) => c.e.status === "frz" ? Dist.of(-5) : ZERO,
	EFFECT_CURSE: (c) => {
		if (hasType(c.e, "ghost")) {
			if (c.ctx.playerCursed) return Dist.of(DISMISS);
			if (c.playerLastMon && !c.lastMon) return Dist.bern(0.5, -2, 0);
			if (!c.playerLastMon && c.lastMon) return Dist.of(4);
			if (atMostQuarter(c.e)) return Dist.of(4);
			if (atMostHalf(c.e)) return Dist.of(2);
			return fullHp(c.e) && !c.ctx.playerFirstTurn ? Dist.bern(0.5, -2, 0) : ZERO;
		}
		if (atMostHalf(c.e)) return Dist.of(1);
		const a = c.e.stages.atk || 0;
		if (a >= 4) return Dist.of(1);
		if (a >= 2) return ZERO;
		if (c.p.types[0] === "ghost") return Dist.of(2);
		return c.p.types.some((t) => HC.db.special.has(t)) ? ZERO : Dist.bern(0.8, -2, 0);
	},
	EFFECT_PROTECT: (c) => {
		if (c.ctx.enemyProtectedLastTurn || c.ctx.enemyLockedOn) return Dist.bern(0.92, 3, 1);
		if (c.ctx.playerRollout || c.ctx.playerCharging || c.ctx.playerToxic || c.ctx.playerSeeded || c.ctx.playerCursed) {
			return Dist.bern(0.8, -1, 0);
		}
		return Dist.bern(0.92, 2, 0);
	},
	EFFECT_FORESIGHT: (c) => ((c.e.stages.acc || 0) < -2 || (c.p.stages.eva || 0) > 2 || hasType(c.p, "ghost"))
		? Dist.bern(0.6, -2, 0) : Dist.bern(0.92, 1, 0),
	EFFECT_PERISH_SONG: (c) => {
		if (c.lastMon) return Dist.of(5);
		if (c.ctx.playerTrapped) return Dist.bern(0.5, -1, 0);
		return c.matchup.score >= 10 ? Dist.bern(0.5, DISMISS, 0) : ZERO;
	},
	EFFECT_SANDSTORM: (c) => {
		if (["rock", "ground", "steel"].some((t) => hasType(c.p, t))) return Dist.of(2);
		return atMostHalf(c.p) ? Dist.of(1) : Dist.bern(0.5, -1, 0);
	},
	EFFECT_RAIN_DANCE: (c) => weatherRule(c, "water", "fire", RAIN_MOVES),
	EFFECT_SUNNY_DAY: (c) => weatherRule(c, "fire", "water", SUN_MOVES),
	EFFECT_ENDURE: (c) => {
		if (c.ctx.enemyProtectedLastTurn || fullHp(c.e)) return Dist.of(2);
		if (overQuarter(c.e)) return Dist.of(1);
		if (knows(c, ["EFFECT_REVERSAL"])) return Dist.bern(0.8, -3, 0);
		return c.ctx.enemyLockedOn ? ZERO : Dist.bern(0.5, -2, 0);
	},
	EFFECT_FURY_CUTTER: (c) => rolloutRule(c),
	EFFECT_ROLLOUT: (c) => rolloutRule(c),
	EFFECT_SWAGGER: (c) => c.ctx.playerFirstTurn ? Dist.bern(0.8, -1, 0) : Dist.bern(0.8, 1, 0),
	EFFECT_ATTRACT: (c) => c.ctx.playerFirstTurn ? Dist.bern(0.8, -1, 0) : Dist.bern(0.8, 1, 0),
	EFFECT_SAFEGUARD: (c) => underHalf(c.p) ? Dist.bern(0.8, 1, 0) : ZERO,
	EFFECT_BATON_PASS: (c) => c.matchup.score >= 10 ? Dist.of(1) : ZERO,
	EFFECT_PURSUIT: (c) => atMostQuarter(c.p) ? Dist.bern(0.5, -2, 0) : Dist.bern(0.8, 1, 0),
	EFFECT_RAPID_SPIN: (c) => (c.ctx.enemyBound || c.ctx.enemySeeded || c.ctx.enemySpikes) ? Dist.bern(0.8, -2, 0) : ZERO,
	EFFECT_BELLY_DRUM: (c) => {
		if ((c.e.stages.atk || 0) >= 3) return Dist.of(5);
		if (atMostHalf(c.e)) return Dist.of(6);
		return fullHp(c.e) ? ZERO : Dist.of(1);
	},
	EFFECT_PSYCH_UP: (c) => {
		const sum = (m) => ["atk", "def", "spe", "spa", "spd", "acc", "eva"].reduce((a, k) => a + (m.stages[k] || 0), 0);
		if (sum(c.e) >= sum(c.p)) return Dist.of(2);
		return ((c.p.stages.acc || 0) >= -1 && (c.e.stages.eva || 0) <= 0) ? Dist.bern(0.8, -1, 0) : ZERO;
	},
	EFFECT_EARTHQUAKE: (c) => c.ctx.playerUnderground && c.faster ? Dist.of(-2) : ZERO,
	EFFECT_MAGNITUDE: (c) => c.ctx.playerUnderground && c.faster ? Dist.of(-2) : ZERO,
	EFFECT_FUTURE_SIGHT: (c) => (c.ctx.playerFlying || c.ctx.playerUnderground) && c.faster ? Dist.of(-2) : ZERO,
	EFFECT_GUST: (c) => c.ctx.playerFlying && c.faster ? Dist.of(-2) : ZERO,
	EFFECT_TWISTER: (c) => c.ctx.playerFlying && c.faster ? Dist.of(-2) : ZERO,
	EFFECT_STOMP: (c) => c.ctx.playerMinimized ? Dist.bern(0.8, -1, 0) : ZERO,
	EFFECT_SOLARBEAM: (c) => c.field.weather === "sun" ? Dist.bern(0.8, -2, 0) : c.field.weather === "rain" ? Dist.bern(0.9, 2, 0) : ZERO,
	EFFECT_THUNDER: (c) => c.field.weather === "sun" ? Dist.bern(0.9, 1, 0) : ZERO,
	EFFECT_FLY: (c) => (c.ctx.playerFlying || c.ctx.playerUnderground) && c.faster ? Dist.of(-3) : ZERO,
};
SMART.EFFECT_MORNING_SUN = SMART.EFFECT_SYNTHESIS = SMART.EFFECT_MOONLIGHT = SMART.EFFECT_HEAL;
SMART.EFFECT_POISON = null;

function rolloutRule(c) {
	const bad = c.e.status === "prz" || c.ctx.enemyConfused || atMostQuarter(c.e) ||
		(c.e.stages.acc || 0) < 0 || (c.p.stages.eva || 0) > 0;
	return bad ? Dist.bern(0.8, 1, 0) : Dist.bern(0.8, -2, 0);
}

/**
 * Boom: Selfdestruct and Explosion.
 * @return {{dismiss: number, bonus: number}} the chance it is dismissed, and
 *   the change when it is not
 */
function boomRule(c, anyKo) {
	if (c.lastMon && !c.playerLastMon) return { dismiss: 1, bonus: 0, why: "last Pokemon" };
	if (anyKo) return { dismiss: 1, bonus: 0, why: "a move already KOs" };
	if (fullHp(c.e)) return { dismiss: 0.9, bonus: -2, why: "full HP" };
	if (overHalf(c.e)) return { dismiss: 0.75, bonus: -2, why: "above half HP" };
	return { dismiss: 0, bonus: 0, why: "" };
}

// ---------------------------------------------------------------------------
// Basic and Status.
// ---------------------------------------------------------------------------

const REDUNDANT = {
	EFFECT_DREAM_EATER: (c) => c.p.status !== "slp",
	EFFECT_NIGHTMARE: (c) => c.p.status !== "slp" || c.ctx.playerNightmare,
	EFFECT_SNORE: (c) => c.e.status !== "slp",
	EFFECT_SLEEP_TALK: (c) => c.e.status !== "slp",
	EFFECT_HEAL: (c) => fullHp(c.e),
	EFFECT_MORNING_SUN: (c) => fullHp(c.e),
	EFFECT_SYNTHESIS: (c) => fullHp(c.e),
	EFFECT_MOONLIGHT: (c) => fullHp(c.e),
	EFFECT_SANDSTORM: (c) => c.field.weather === "sand",
	EFFECT_RAIN_DANCE: (c) => c.field.weather === "rain",
	EFFECT_SUNNY_DAY: (c) => c.field.weather === "sun",
	EFFECT_LIGHT_SCREEN: (c) => c.ctx.enemyLightScreen,
	EFFECT_REFLECT: (c) => c.ctx.enemyReflect,
	EFFECT_SAFEGUARD: (c) => c.ctx.enemySafeguard,
	EFFECT_MIST: (c) => c.ctx.enemyMist,
	EFFECT_FOCUS_ENERGY: (c) => c.ctx.enemyFocusEnergy,
	EFFECT_TRANSFORM: (c) => c.ctx.enemyTransformed,
	EFFECT_SUBSTITUTE: (c) => c.ctx.enemySubstitute,
	EFFECT_LEECH_SEED: (c) => c.ctx.playerSeeded,
	EFFECT_DISABLE: (c) => !!c.ctx.playerDisabledMove,
	EFFECT_ENCORE: (c) => c.ctx.playerEncored,
	EFFECT_MEAN_LOOK: (c) => c.ctx.playerTrapped,
	EFFECT_SPIKES: (c) => c.ctx.playerSpikes,
	EFFECT_FORESIGHT: (c) => c.ctx.playerIdentified,
	EFFECT_PERISH_SONG: (c) => c.ctx.playerPerish,
	EFFECT_ATTRACT: (c) => c.ctx.playerAttracted,
	EFFECT_TELEPORT: () => true,
	EFFECT_SWAGGER: (c) => c.ctx.playerConfused,
	EFFECT_FUTURE_SIGHT: (c) => c.ctx.enemyFutureSight,
};

function layerBasic(c, m) {
	const red = REDUNDANT[m.effect];
	if (red && red(c)) return { delta: DISMISS, why: "would do nothing right now" };
	if (STATUS_MOVES.has(m.effect) && (hasStatus(c.p) || c.ctx.playerSafeguard)) {
		return { delta: DISMISS, why: hasStatus(c.p) ? "you already have a status" : "your Safeguard is up" };
	}
	return { delta: 0, why: "" };
}

function layerStatus(c, m) {
	if ((m.effect === "EFFECT_POISON" || m.effect === "EFFECT_TOXIC") && hasType(c.p, "poison")) {
		return { delta: DISMISS, why: "Poison types cannot be poisoned" };
	}
	if (m.effect === "EFFECT_LEECH_SEED" && hasType(c.p, "grass")) {
		return { delta: DISMISS, why: "Grass types cannot be seeded" };
	}
	const typed = isAttack(m) || STATUS_MOVES.has(m.effect) || m.effect === "EFFECT_LEECH_SEED";
	if (typed && effect(moveType(m, c.e), c.p.types, c.ctx.playerIdentified) === 0) {
		// The check is on the move's type alone, so it also throws out a sleep
		// move that would in fact land (Hypnosis on a Dark type, Sing on a Ghost).
		return { delta: DISMISS, why: "your Pokemon is immune to " + moveType(m, c.e) +
			(isAttack(m) || m.effect === "EFFECT_PARALYZE" ? "" : " (the move would still work: the AI checks the type only)") };
	}
	if (c.ctx.playerSubstitute && (STATUS_MOVES.has(m.effect) || m.effect === "EFFECT_LEECH_SEED" ||
		m.effect === "EFFECT_CONFUSE" || LOWERING.test(m.effect))) {
		return { delta: DISMISS, why: "your Substitute blocks it" };
	}
	return { delta: 0, why: "" };
}

// ---------------------------------------------------------------------------
// Pick odds: lowest score wins, ties split evenly.
//
//   P(i) = SUM_v P(s_i = v) * SUM_m coef_m / (m + 1)
//
// coef is the product over every OTHER move k of (P(s_k > v) + P(s_k = v) x):
// the coefficient of x^m is the chance exactly m other moves tie with move i.
// ---------------------------------------------------------------------------

function pickOdds(scoreDists) {
	const n = scoreDists.length;
	const out = new Array(n).fill(0);
	for (let i = 0; i < n; i++) {
		const di = scoreDists[i];
		if (!di) continue;
		for (const vs in di) {
			const v = Number(vs);
			const pv = di[vs];
			if (!pv) continue;
			let poly = [1];
			for (let k = 0; k < n; k++) {
				if (k === i || !scoreDists[k]) continue;
				let gt = 0, eq = 0;
				const dk = scoreDists[k];
				for (const ws in dk) {
					const w = Number(ws);
					if (w > v) gt += dk[ws];
					else if (w === v) eq += dk[ws];
				}
				const next = new Array(poly.length + 1).fill(0);
				for (let m = 0; m < poly.length; m++) {
					next[m] += poly[m] * gt;
					next[m + 1] += poly[m] * eq;
				}
				poly = next;
			}
			let share = 0;
			for (let m = 0; m < poly.length; m++) share += poly[m] / (m + 1);
			out[i] += pv * share;
		}
	}
	return out;
}

// ---------------------------------------------------------------------------
// The whole turn.
// ---------------------------------------------------------------------------

/**
 * @param {object} e      the AI's Pokemon (HC.mon)
 * @param {object} p      yours
 * @param {Array}  keys   the AI's move keys, in slot order
 * @param {string} _cls   unused: every trainer runs the same four layers
 * @param {object} ctx    a defaultContext(), optionally edited
 * @param {object} field  {weather, sides}
 * @return {object} {mode, moves: [{index, key, name, pct, layers, score,
 *   scoreDist, kill, sureKill, damage, unusable, pBest, seenAs, smear}], smear}
 */
function predict(e, p, keys, _cls, ctx, field) {
	ctx = Object.assign(defaultContext(), ctx || {});
	field = field || { weather: "none", sides: {} };
	const moves = (keys || []).map(dbMove).filter(Boolean);
	const out = { mode: "scored", moves: [], context: ctx, smear: 0 };
	const plain = (pctOf) => moves.map((m, i) => ({ index: i, key: m.key, name: m.name, pct: pctOf(m, i), layers: [],
		scoreDist: null, kill: 0, sureKill: false, damage: null, unusable: false, pBest: 0, seenAs: [], smear: 0 }));
	if (!moves.length) {
		out.mode = "none";
		return out;
	}
	if (ctx.lockedMove) {
		out.mode = "locked";
		out.lockedMove = ctx.lockedMove;
		out.moves = plain((m) => (m.key === ctx.lockedMove ? 1 : 0));
		return out;
	}
	const unusable = moves.map((m) => m.key === ctx.enemyDisabledMove || !!(ctx.enemyNoPp && ctx.enemyNoPp[m.key]));
	if (ctx.wild) {
		const n = unusable.filter((u) => !u).length;
		out.mode = "wild";
		out.moves = plain((_m, i) => (unusable[i] || !n ? 0 : 1 / n));
		return out;
	}

	const n = moves.length;
	const rolls = moves.map((m) => aiDamageRolls(e, p, m, field));
	const c = {
		e: e, p: p, moves: moves, ctx: ctx, field: field,
		faster: e.battle.spe > p.battle.spe,
		slower: p.battle.spe > e.battle.spe,
		last: ctx.playerLastMove ? dbMove(ctx.playerLastMove) : null,
		lastMon: !!ctx.enemyLastMon,
		playerLastMon: !!ctx.playerLastMon,
		maxRoll: rolls.map((r) => (r ? r[r.length - 1] : 0)),
	};
	c.matchup = matchupScore(e, p, moves, ctx);

	// Everything that does not depend on the damage rolls.
	const fixed = moves.map((m, i) => {
		const rows = [];
		const b = layerBasic(c, m);
		if (b.delta) rows.push({ layer: "Basic", dist: Dist.of(b.delta), note: b.why });
		const st = layerStatus(c, m);
		if (st.delta) rows.push({ layer: "Status", dist: Dist.of(st.delta), note: st.why });
		const h = m.effect !== BOOM && SMART[m.effect];
		if (h) {
			let d = ZERO;
			try { d = h(c, m, i) || ZERO; } catch (err) { d = ZERO; }
			if (!Dist.isZero(d)) rows.push({ layer: "Smart", dist: d });
		}
		if (ctx.enemyLockedOn && isAttack(m) && m.acc <= 70) {
			rows.push({ layer: "Smart", dist: Dist.of(-2), note: "locked on: shaky moves are encouraged" });
		}
		return rows;
	});
	const base = fixed.map((rows) => rows.reduce((d, r) => Dist.conv(d, r.dist), Dist.of(SCORE_BASE)));
	const booms = [];
	moves.forEach((m, i) => { if (m.effect === BOOM) booms.push(i); });

	const scs = scenarios(rolls, p.hp, moves);
	const totals = new Array(n).fill(0);
	const scoreDists = moves.map(() => ({}));
	const aggr = moves.map(() => ({}));       // Aggressive's change, as a Dist
	const boomAggr = moves.map(() => ({}));   // the Boom copy's change
	const boomSmart = moves.map(() => ({}));  // Boom's own change
	const seenAs = moves.map(() => new Array(n).fill(0));
	const smear = new Array(n).fill(0);
	const pBest = new Array(n).fill(0);
	let anySmear = 0;
	let passRan = 0;
	let boomRan = 0;

	function add(d, v, w) {
		d[v] = (d[v] || 0) + w;
	}

	function world(w, a1, boomDelta, a2, times) {
		const dists = moves.map((_m, i) => {
			if (unusable[i]) return Dist.of(SCORE_UNUSABLE);
			const shift = a1.delta[i] + boomDelta[i] + (a2 ? a2.delta[i] * times : 0);
			const d = {};
			for (const k in base[i]) d[Number(k) + shift] = base[i][k];
			return d;
		});
		const odds = pickOdds(dists);
		let smeared = false;
		for (let i = 0; i < n; i++) {
			totals[i] += w * odds[i];
			for (const k in dists[i]) add(scoreDists[i], k, w * dists[i][k]);
			add(aggr[i], a1.delta[i], w);
			add(boomSmart[i], boomDelta[i], w);
			add(boomAggr[i], a2 ? a2.delta[i] * times : 0, w);
			let hit = false;
			[a1, a2].forEach((a) => {
				if (a && a.pass && a.pass.delta[i] !== a.pass.correct[i]) hit = true;
			});
			if (hit) {
				smear[i] += w;
				smeared = true;
			}
		}
		if (smeared) anySmear += w;
	}

	scs.forEach((sc) => {
		const a1 = aggressive(moves, sc, false);
		if (sc.best >= 0) pBest[sc.best] += sc.p;
		if (a1.pass) {
			passRan += sc.p;
			for (let i = 0; i < n; i++) seenAs[i][a1.pass.seen[i]] += sc.p;
		}
		if (!booms.length) {
			world(sc.p, a1, new Array(n).fill(0), null, 0);
			return;
		}
		const rules = booms.map(() => boomRule(c, a1.kos > 0));
		// Every combination of "this Boom move was dismissed / was not".
		for (let mask = 0; mask < (1 << booms.length); mask++) {
			let pw = sc.p;
			let times = 0;
			const boomDelta = new Array(n).fill(0);
			booms.forEach((slot, b) => {
				const r = rules[b];
				if (mask & (1 << b)) {
					pw *= r.dismiss;
					boomDelta[slot] = DISMISS;
					times++;
				} else {
					pw *= 1 - r.dismiss;
					boomDelta[slot] = r.bonus;
				}
			});
			if (!(pw > 0)) continue;
			if (!times) {
				world(pw, a1, boomDelta, null, 0);
				continue;
			}
			// Each dismissal runs Aggressive again, with fresh rolls.
			boomRan += pw;
			scs.forEach((sc2) => {
				world(pw * sc2.p, a1, boomDelta, aggressive(moves, sc2, true), times);
			});
		}
	});

	const boomWhy = booms.length ? boomRule(c, false) : null;
	out.moves = moves.map((m, i) => {
		const rows = fixed[i].slice();
		if (unusable[i]) rows.push({ layer: "Basic", dist: null, note: "set to 80: it cannot be used" });
		if (!Dist.isZero(aggr[i])) {
			rows.push({ layer: "Aggressive", dist: aggr[i], note: rolls[i]
				? (pBest[i] > 1e-9 ? "strongest " + pct(pBest[i]) + " of the time" : "never the strongest")
				: "a status move: only smearing touches it" });
		}
		if (booms.indexOf(i) >= 0 && !Dist.isZero(boomSmart[i])) {
			rows.push({ layer: "Boom", dist: boomSmart[i], note: boomWhy && boomWhy.why ? "dismissed by: " + boomWhy.why + ", or any KO on the board" : "" });
		}
		if (!Dist.isZero(boomAggr[i])) {
			rows.push({ layer: "Boom Aggressive", dist: boomAggr[i], note: "Aggressive runs again when a Boom move is dismissed" });
		}
		const kills = rolls[i] && p.hp > 0 ? rolls[i].filter((r) => r >= p.hp).length / rolls[i].length : 0;
		const seen = [];
		if (passRan > 0) {
			seenAs[i].forEach((w, j) => {
				if (w > 1e-9) seen.push({ index: j, key: moves[j].key, name: moves[j].name, p: w / passRan });
			});
		}
		return {
			index: i, key: m.key, name: m.name,
			pct: totals[i],
			pBest: pBest[i],
			layers: rows,
			scoreDist: scoreDists[i],
			score: Dist.mean(scoreDists[i]),
			kill: kills,
			sureKill: kills >= 1,
			damage: rolls[i],
			unusable: unusable[i],
			seenAs: seen,
			smear: smear[i],
		};
	});
	out.smear = anySmear;
	out.discouragePass = passRan;
	out.boomPass = boomRan;
	out.matchup = c.matchup;
	return out;
}

/**
 * One fixed outcome, for tests and worked examples: the scores when the given
 * rolls come up and every coin flip is told how to land.
 *
 * @param {Array} moves   db move objects, in slot order
 * @param {Array} damage  the rolled damage per move (null for a status move)
 * @param {number} hp     your Pokemon's HP
 * @return {{best, kills, first, second}} second is the Boom copy's pass
 */
function trace(moves, damage, hp) {
	let best = -1;
	let top = -1;
	damage.forEach((d, i) => {
		if (d == null || moves[i].effect === BOOM) return;
		if (d >= top) {
			top = d;
			best = i;
		}
	});
	const sc = { best: best, kills: damage.map((d) => d != null && hp > 0 && d >= hp) };
	return { best: best, kills: sc.kills, first: aggressive(moves, sc, false), second: aggressive(moves, sc, true) };
}

// ---------------------------------------------------------------------------
// After a KO: which Pokemon comes in.
//
// Each living Pokemon starts at 0. +1 if ANY of its moves, status moves too,
// is a type that is super effective on yours. -1 if either of your types is
// super effective on it. The highest score comes in, first in party order.
// If every one of them scores -1 the pick is random.
// ---------------------------------------------------------------------------

/**
 * @param {Array} team  the enemy party ({species, moves: [key, ...]})
 * @param {object} opts {active, fainted: Set, myTypes, myName}
 * @return {object} {slots: [{tier, eligible, reason}], next, randomPool, pct}
 */
function predictSwitchIn(team, opts) {
	opts = opts || {};
	const active = opts.active === undefined ? -1 : opts.active;
	const fainted = opts.fainted || new Set();
	const myTypes = opts.myTypes || [];
	const you = opts.myName ? HC.fmt.species(opts.myName) : "your Pokemon";
	const slots = (team || []).map((t, i) => {
		const mon = t && HC.db.speciesBy.get(t.species || t.name);
		if (!mon) return { tier: null, eligible: false, reason: "unknown" };
		if (i === active) return { tier: null, eligible: false, reason: "active" };
		if (fainted.has(Number(i))) return { tier: null, eligible: false, reason: "fainted" };
		let se = null;
		(t.moves || []).some((k) => {
			const mv = dbMove(k);
			if (mv && effect(mv.type, myTypes) > 1) {
				se = mv;
				return true;
			}
			return false;
		});
		const weak = myTypes.find((ty) => effect(ty, mon.types) > 1) || null;
		const tier = (se ? 1 : 0) - (weak ? 1 : 0);
		let reason;
		if (se && weak) {
			reason = "has " + se.name + " (+1), but your " + weak + " type is super effective on it (-1)";
		} else if (se) {
			reason = "has " + se.name + ", a " + se.type + " move, super effective on " + you +
				(se.power ? "" : " (a status move still counts)");
		} else if (weak) {
			reason = "your " + weak + " type is super effective on it";
		} else {
			reason = "neither side has a type advantage";
		}
		return { tier: tier, eligible: true, reason: reason };
	});
	const firstOf = (tier) => slots.findIndex((s) => s.eligible && s.tier === tier);
	let next = firstOf(1);
	let pool = null;
	if (next < 0) next = firstOf(0);
	if (next < 0) {
		pool = [];
		slots.forEach((s, i) => { if (s.eligible) pool.push(i); });
	}
	return { slots: slots, next: next, randomPool: pool, pct: pool && pool.length ? 1 / pool.length : 1 };
}

// ---------------------------------------------------------------------------
// Mid-turn: does the trainer switch instead of attacking?
// ---------------------------------------------------------------------------

/**
 * The "does it have a quarter of its HP" test. It was meant to be hp * 4
 * compared with max HP; the routine shifts the low byte the wrong way, so the
 * number it gets has little to do with hp * 4.
 */
function quarterShift(hp) {
	return Math.floor(hp / 256) * 1024 + Math.floor((hp % 256) / 4) + (hp % 2) * 512 + Math.floor((hp % 4) / 2) * 256;
}

function healthyEnough(hp, maxHp) {
	return quarterShift(hp) >= maxHp;
}

/**
 * @param {Array} team   the enemy party ({species, level, moves, dvs, item})
 * @param {object} opts  {active, fainted: Set, enemy: HC.mon of the one out,
 *                        player: HC.mon, ctx}
 * @return {object} {chance, target, routine, score, notes, slots}
 */
function predictSwitch(team, opts) {
	const ctx = Object.assign(defaultContext(), opts.ctx || {});
	const p = opts.player;
	const e = opts.enemy;
	const active = opts.active;
	const fainted = opts.fainted || new Set();
	const out = { chance: 0, target: -1, routine: "none", score: null, notes: [], slots: [] };
	if (!p || !e || !team || !team.length) {
		return out;
	}
	const last = ctx.playerLastMove ? dbMove(ctx.playerLastMove) : null;
	const lastAttack = last && isAttack(last) ? last : null;
	const lastType = lastAttack ? moveType(lastAttack, p) : null;
	const mons = team.map((t, i) => {
		const sp = t && HC.db.speciesBy.get(t.species);
		if (!sp) return null;
		const m = HC.mon({ species: sp, level: t.level, dvs: t.dvs, item: t.item, side: "enemy" });
		const hp = t.hp == null ? m.maxHp : t.hp;
		const attacks = (t.moves || []).map(dbMove).filter(isAttack);
		const bestEff = attacks.reduce((a, mv) => Math.max(a, effect(moveType(mv, m), p.types)), -1);
		return { i: i, mon: m, hp: hp, alive: !fainted.has(i) && hp > 0, attacks: attacks, bestEff: bestEff,
			immune: !!lastType && effect(lastType, sp.types) === 0 };
	});
	const bench = mons.filter((x) => x && x.alive && x.i !== active);
	if (!bench.length) {
		out.notes.push("No one to switch to.");
		return out;
	}

	// The generic switch target: first in party order that passes every check.
	function generic() {
		let preferred = -1;
		let plain = -1;
		mons.forEach((x) => {
			if (!x) return;
			const slot = { index: x.i, ok: false, why: "" };
			out.slots.push(slot);
			if (x.i === active) { slot.why = "out now"; return; }
			if (!x.alive) { slot.why = "fainted"; return; }
			if (!healthyEnough(x.hp, x.mon.maxHp)) {
				slot.why = "fails the broken quarter-HP check at " + x.hp + "/" + x.mon.maxHp + " HP";
				return;
			}
			const hitBy = lastType ? [lastType] : p.types;
			if (hitBy.some((t) => effect(t, x.mon.types) > 1)) {
				slot.why = (lastType ? "your last attack" : "your type") + " is super effective on it";
				return;
			}
			if (x.bestEff > 1) {
				slot.ok = true;
				slot.why = "has a super effective attack";
				if (preferred < 0) preferred = x.i;
			} else if (x.bestEff >= 1) {
				slot.ok = true;
				slot.why = "has a neutral attack";
				if (plain < 0) plain = x.i;
			} else {
				slot.why = "no attack that is at least neutral";
			}
		});
		return { preferred: preferred, any: preferred >= 0 ? preferred : plain };
	}

	if (ctx.noDamageTurns) {
		// Random Switch AI. Its immunity check leaves out the Pokemon BEFORE the
		// one that is out, not the one that is out.
		out.routine = "random";
		const skip = active - 1;
		const im = mons.find((x) => x && x.alive && x.immune && x.i !== skip);
		if (im) {
			out.chance = 0.5;
			out.target = im.i;
			out.notes.push("No damage dealt for 4 turns. " + HC.fmt.species(im.mon.key) + " is immune to your last attack: 50%." +
				(im.i === active ? " (It is the one already out: the game spends the turn switching into itself.)" : ""));
		} else {
			const g = generic();
			if (g.any >= 0) {
				out.chance = 0.2;
				out.target = g.any;
				out.notes.push("No damage dealt for 4 turns: 20% to the first suitable Pokemon.");
			}
		}
		return out;
	}

	out.routine = "basic";
	const moves = (opts.enemyMoves || []).map(dbMove).filter(Boolean);
	const mu = matchupScore(e, p, moves, ctx);
	out.score = mu.score;
	out.notes = mu.notes.slice();
	if (mu.score > 10) {
		out.notes.push("Matchup above 10: it stays in.");
		return out;
	}
	const immune = bench.filter((x) => x.immune);
	if (lastAttack && immune.length) {
		const se = immune.find((x) => x.bestEff > 1);
		const neutral = immune.find((x) => x.bestEff >= 1);
		if (se) {
			if (mu.score < 10) {
				out.chance = 0.5;
				out.target = se.i;
			} else {
				out.chance = 0.2;
				out.target = se.i;
			}
			out.notes.push(HC.fmt.species(se.mon.key) + " is immune to " + lastAttack.name + " and hits back super effectively.");
			return out;
		}
		if (neutral && mu.score < 10) {
			out.chance = 0.2;
			out.target = neutral.i;
			out.notes.push(HC.fmt.species(neutral.mon.key) + " is immune to " + lastAttack.name + " and has a neutral attack.");
			return out;
		}
	}
	if (mu.score < 10) {
		const g = generic();
		if (g.preferred >= 0) {
			out.chance = 0.2;
			out.target = g.preferred;
			out.notes.push("Losing matchup: 20% to " + HC.fmt.species(mons[g.preferred].mon.key) + ", the first Pokemon with a super effective attack.");
		} else {
			out.notes.push("Losing matchup, but no bench Pokemon qualifies as a switch target.");
		}
	} else {
		out.notes.push("Even matchup: it stays in.");
	}
	return out;
}

// ---------------------------------------------------------------------------

const api = {
	Dist: Dist,
	defaultContext: defaultContext,
	aiDamageRolls: aiDamageRolls,
	scenarios: scenarios,
	aggressive: aggressive,
	discourage: discourage,
	trace: trace,
	pickOdds: pickOdds,
	hasStatus: hasStatus,
	matchupScore: matchupScore,
	quarterShift: quarterShift,
	healthyEnough: healthyEnough,
	predict: predict,
	predictSwitchIn: predictSwitchIn,
	predictSwitch: predictSwitch,
	isAttack: isAttack,
	SMART: SMART,
	REDUNDANT: REDUNDANT,
	lists: { useful: USEFUL, rain: RAIN_MOVES, sun: SUN_MOVES, encore: ENCORE_MOVES },
};
HC.ai = api;
global.AIPredict = api;

})(typeof window !== "undefined" ? window : globalThis, (typeof window !== "undefined" ? window : globalThis).HC);
