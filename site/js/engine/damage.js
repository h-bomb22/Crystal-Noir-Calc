/*
 * Damage, step for step as engine/battle/effect_commands.asm does it.
 *
 *   HC.damage(attacker, defender, moveKey, field, opts) -> result
 *
 * attacker / defender come from HC.mon(). field is
 *   {weather: "none"|"rain"|"sun"|"sand",
 *    sides: {player: {reflect, lightScreen}, enemy: {...}}}
 * opts (all optional): {kick: 1-3, magnitude: power, switching: true,
 *   lastDamage: n (Counter / Mirror Coat)}
 *
 * The order below is the move script's: critical, damagestats, damagecalc,
 * (triplekick), stab (weather, badge type boost, STAB, type chart),
 * damagevariation, then the doublers. One hit() call is one pass through it
 * with a fixed crit flag and a fixed random byte, so a test against
 * the ROM can compare every roll.
 */
(function (HC) {
	"use strict";

	var ROLL_MIN = 217;   // 85 percent + 1
	var ROLL_MAX = 255;
	var CAP = 997;        // MAX_DAMAGE - MIN_DAMAGE
	var WORD = 0xFFFF;

	var FIXED = {
		EFFECT_LEVEL_DAMAGE: true,
		EFFECT_STATIC_DAMAGE: true,
		EFFECT_SUPER_FANG: true,
		EFFECT_COUNTER: true,
		EFFECT_MIRROR_COAT: true,
		EFFECT_BIDE: true,
		EFFECT_PAIN_SPLIT: true
	};

	var HP_TYPES = ["fighting", "flying", "poison", "ground", "rock", "bug", "ghost", "steel",
		"fire", "water", "grass", "electric", "psychic", "ice", "dragon", "dark"];

	// Does this Pokemon's held item name its species? (Thick Club, Light Ball,
	// Metal Powder, Stick, Lucky Punch: data.json says which species each is for.)
	function itemFor(m, effect) {
		var h = HC.mon.held(m);
		return h && h.effect === effect && (h.species || []).indexOf(m.key) >= 0 ? h : null;
	}

	function hasType(m, t) {
		return m.types[0] === t || m.types[1] === t;
	}

	// HiddenPowerDamage (engine/battle/hidden_power.asm).
	function hiddenPower(dvs) {
		var x = ((dvs[0] & 8) | ((dvs[1] & 8) >> 1) | ((dvs[2] & 8) >> 2) | ((dvs[3] & 8) >> 3));
		var power = ((x * 5 + (dvs[3] & 3)) >> 1) + 31;
		var type = HP_TYPES[((dvs[0] & 3) << 2) | (dvs[1] & 3)];
		return { power: power, type: type };
	}

	// BattleCommand_ConstantDamage .reversal: HP bar pixels, then the table.
	function flailPower(hp, maxHp) {
		var px;
		if (maxHp > 255) {
			var div = (maxHp >> 2) & 0xFF;
			px = Math.floor(((hp * 48) >> 2) / Math.max(div, 1));
		} else {
			px = Math.floor(hp * 48 / Math.max(maxHp, 1));
		}
		var t = HC.db.rules.flail;
		for (var i = 0; i < t.length; i++) {
			if (t[i][0] >= px) {
				return t[i][1];
			}
		}
		return t[t.length - 1][1];
	}

	// Magnitude: a random byte picks the first row whose threshold is >= it.
	function magnitudeOdds() {
		var t = HC.db.rules.magnitude;
		var prev = -1;
		return t.map(function (r) {
			var n = r[0] - prev;
			prev = r[0];
			return { power: r[1], magnitude: r[2], p: n / 256 };
		});
	}

	// BattleCommand_Critical: the stage, then the threshold out of 256.
	function critChance(att, def, move, field) {
		if (!move.power && move.effect !== "EFFECT_HIDDEN_POWER") {
			return 0;
		}
		var c = 0;
		if (itemFor(att, "HELD_SPECIES_CRIT")) {
			c = 2;
		} else {
			if (att.flags.focusEnergy) {
				c += 1;
			}
			if (move.highCrit) {
				c += 2;
			}
			var h = HC.mon.held(att);
			if (h && h.effect === "HELD_CRITICAL_UP") {
				c += 1;
			}
		}
		var t = HC.db.rules.crit;
		return t[Math.min(c, t.length - 1)] / 256;
	}

	// TruncateHL_BC
	function truncate(a, d) {
		while (a > 255 || d > 255) {
			d >>= 2;
			if (d === 0) {
				d = 1;
			}
			a >>= 2;
			if (a === 0) {
				a = 1;
			}
		}
		return { a: a, d: d };
	}

	// PlayerAttackDamage / EnemyAttackDamage: the attack and defense the
	// formula divides, after screens, the crit's choice of stat, sandstorm,
	// Thick Club / Light Ball, truncation to 8 bits and Metal Powder.
	function damageStats(att, def, type, effect, field, crit) {
		var special = HC.db.special.has(type);
		var sides = (field && field.sides) || {};
		var screens = sides[def.side] || {};
		var a, d;
		if (!special) {
			d = def.battle.def;
			if (screens.reflect) {
				d *= 2;
			}
			a = att.battle.atk;
			if (crit && def.stages.def >= att.stages.atk) {
				d = def.party.def;
				a = att.party.atk;
			}
		} else {
			d = def.battle.spd;
			if (screens.lightScreen) {
				d *= 2;
			}
			a = att.battle.spa;
			if (crit && def.stages.spd >= att.stages.spa) {
				d = def.party.spd;
				a = att.party.spa;
			}
		}
		// SpeciesItemBoost: doubles the attack stat, capped at 999.
		var boost = itemFor(att, "HELD_SPECIES_ATTACK");
		if (boost && (boost.category === "special") === special) {
			a = Math.min(a * 2, HC.stats.MAX);
		}
		var t = truncate(a, d);
		a = t.a;
		d = t.d;
		// DittoMetalPowder: the defender's item, after truncation. When the
		// boosted defense overflows a byte, attack is halved instead (ROM bug).
		if (itemFor(def, "HELD_METAL_POWDER")) {
			var s = d + (d >> 1);
			if (s > 255) {
				a = Math.max(1, a >> 1);
				d = s >> 1;
			} else {
				d = s;
			}
		}
		return { a: a, d: d, special: special };
	}

	// BattleCommand_DamageCalc, ending with min(x, 997) + 2.
	function damageCalc(level, power, a, d, att, type, effect, crit) {
		if (effect === "EFFECT_SELFDESTRUCT") {
			d >>= 1;
			if (d === 0) {
				d = 1;
			}
		}
		if (!power) {
			return 0;
		}
		if (d === 0) {
			d = 1;
		}
		var x = Math.floor(level * 2 / 5) + 2;
		x = Math.floor(x * power * a / d);
		x = Math.floor(x / 50);
		var h = HC.mon.held(att);
		if (h && h.boosts === type) {
			x = Math.floor(x * (100 + h.param) / 100);
		}
		if (crit) {
			x = x * 2;
		}
		return Math.min(x, CAP) + 2;
	}

	// HitSelfInConfusion: 40 power, its own Attack on its own Defense, Reflect
	// counted, no crit and no damage roll, so one number.
	function confusion(m, field) {
		var screens = ((field && field.sides) || {})[m.side] || {};
		var t = truncate(m.battle.atk, screens.reflect ? m.battle.def * 2 : m.battle.def);
		return damageCalc(m.level, 40, t.a, t.d, m, null, null, false);
	}

	// BattleCommand_Stab: weather, badge type boost (player only), STAB, then
	// every type chart row in table order. Returns {x, immune}.
	function stab(x, att, def, type, effect, field) {
		var weather = (field && field.weather) || "none";
		var rules = HC.db.rules.weather;
		var applied = false;
		for (var i = 0; i < rules.length && !applied; i++) {
			if (rules[i][0] === weather && rules[i][1] === type) {
				x = tenths(x, rules[i][2]);
				applied = true;
			}
		}
		for (var j = 0; j < rules.length && !applied; j++) {
			if (rules[j][0] === weather && rules[j][1] === effect) {
				x = tenths(x, rules[j][2]);
				applied = true;
			}
		}
		if (att.side === "player") {
			var pos = HC.db.badges.types[type];
			if (pos && att.badges >= pos) {
				x = Math.min(x + Math.max(1, x >> 3), WORD);
			}
		}
		if (hasType(att, type)) {
			x = (x + (x >> 1)) & WORD;
		}
		var immune = false;
		var chart = HC.db.chart;
		var end = def.flags.identified ? HC.db.foresight : chart.length;
		for (var k = 0; k < end; k++) {
			var r = chart[k];
			if (r[0] !== type || (r[1] !== def.types[0] && r[1] !== def.types[1])) {
				continue;
			}
			if (r[2] === 0) {
				immune = true;
			}
			var p = x * r[2];
			if (p === 0) {
				x = 0;
			} else {
				x = Math.floor(p / 10) & WORD;
				if (x === 0) {
					x = 1;
				}
			}
		}
		return { x: x, immune: immune };
	}

	// A weather table row: x * tenths / 10, at least 1, capped at $ffff.
	function tenths(x, m) {
		var v = Math.floor(x * m / 10);
		if (v > WORD) {
			return WORD;
		}
		return v === 0 ? 1 : v;
	}

	function variation(x, r) {
		if (x < 2) {
			return x;
		}
		return Math.floor(x * r / 255) & WORD;
	}

	function double(x) {
		return Math.min(x * 2, WORD);
	}

	// One pass through the move script. r is the random byte (217..255) or
	// null for the moves that skip damagevariation.
	function hit(att, def, move, field, crit, r, opts) {
		opts = opts || {};
		var effect = move.effect;
		var type = move.type;
		var power = move.power;
		if (effect === "EFFECT_HIDDEN_POWER") {
			var hp = hiddenPower(att.dvs);
			type = hp.type;
			power = hp.power;
		}
		if (effect === "EFFECT_MAGNITUDE") {
			power = opts.magnitude || power;
		}
		if (effect === "EFFECT_REVERSAL") {
			power = flailPower(att.hp, att.maxHp);
			crit = false;
			r = null;
		}
		if (effect === "EFFECT_TRIPLE_KICK") {
			// BattleCommand_TripleKick: each kick adds 10 power to the last.
			power += 10 * ((opts.kick || 1) - 1);
		}
		var st = damageStats(att, def, type, effect, field, crit);
		var x = damageCalc(att.level, power, st.a, st.d, att, type, effect, crit);
		if (move.key !== "struggle") {
			var s = stab(x, att, def, type, effect, field);
			x = s.x;
			if (s.immune) {
				return 0;
			}
		}
		if (r != null) {
			x = variation(x, r);
		}
		if ((effect === "EFFECT_EARTHQUAKE" || effect === "EFFECT_MAGNITUDE") && def.flags.underground) {
			x = double(x);
		}
		if (effect === "EFFECT_GUST" && def.flags.flying) {
			x = double(x);
		}
		if (effect === "EFFECT_STOMP" && def.flags.minimized) {
			x = double(x);
		}
		if (effect === "EFFECT_PURSUIT" && opts.switching) {
			x = double(x);
		}
		if (effect === "EFFECT_FALSE_SWIPE" && x >= def.hp) {
			x = Math.max(def.hp - 1, 0);
		}
		return x;
	}

	// The fixed-damage moves. Type matters only as immunity.
	function fixed(att, def, move, opts) {
		var immune = false;
		HC.db.chart.forEach(function (r, i) {
			if (i < (def.flags.identified ? HC.db.foresight : HC.db.chart.length) &&
				r[0] === move.type && (r[1] === def.types[0] || r[1] === def.types[1]) && r[2] === 0) {
				immune = true;
			}
		});
		var x = null;
		switch (move.effect) {
		case "EFFECT_LEVEL_DAMAGE": x = att.level; break;
		case "EFFECT_STATIC_DAMAGE": x = move.power; break;
		case "EFFECT_SUPER_FANG": x = Math.max(1, def.hp >> 1); break;
		case "EFFECT_COUNTER":
		case "EFFECT_MIRROR_COAT":
			x = opts && opts.lastDamage != null ? Math.min(opts.lastDamage * 2, WORD) : null;
			break;
		default: x = null;
		}
		if (immune && (move.effect === "EFFECT_LEVEL_DAMAGE" || move.effect === "EFFECT_STATIC_DAMAGE" ||
			move.effect === "EFFECT_SUPER_FANG")) {
			return { immune: true, value: 0 };
		}
		return { immune: false, value: x };
	}

	function rolls(att, def, move, field, crit, opts) {
		var out = [];
		for (var r = ROLL_MIN; r <= ROLL_MAX; r++) {
			out.push(hit(att, def, move, field, crit, r, opts));
		}
		return out;
	}

	// How many times a multi-hit move hits (BattleCommand_EndLoop).
	function hitCounts(effect) {
		switch (effect) {
		case "EFFECT_MULTI_HIT": return [[2, 3 / 8], [3, 3 / 8], [4, 1 / 8], [5, 1 / 8]];
		case "EFFECT_DOUBLE_HIT":
		case "EFFECT_POISON_MULTI_HIT": return [[2, 1]];
		case "EFFECT_TRIPLE_KICK": return [[3, 1]];
		default: return [[1, 1]];
		}
	}

	function calc(att, def, moveKey, field, opts) {
		opts = opts || {};
		var move = typeof moveKey === "string" ? HC.db.movesBy.get(moveKey) : moveKey;
		if (!move) {
			throw new Error("unknown move " + moveKey);
		}
		var res = {
			move: move.key,
			name: move.name,
			type: move.type,
			power: move.power,
			effect: move.effect,
			category: "status",
			rolls: [],
			critRolls: [],
			critChance: 0,
			hits: hitCounts(move.effect),
			immune: false
		};
		if (move.effect === "EFFECT_HIDDEN_POWER") {
			var hp = hiddenPower(att.dvs);
			res.type = hp.type;
			res.power = hp.power;
		}
		if (FIXED[move.effect] || move.fixed) {
			var f = fixed(att, def, move, opts);
			res.category = "fixed";
			res.immune = f.immune;
			if (f.value != null) {
				res.rolls = [f.value];
			} else {
				res.varies = true;
			}
			return res;
		}
		if (!move.power && move.effect !== "EFFECT_HIDDEN_POWER") {
			return res;
		}
		res.category = HC.db.special.has(res.type) ? "special" : "physical";
		if (move.effect === "EFFECT_REVERSAL") {
			res.power = flailPower(att.hp, att.maxHp);
			res.rolls = [hit(att, def, move, field, false, null, opts)];
			res.immune = res.rolls[0] === 0;
			return res;
		}
		if (move.effect === "EFFECT_MAGNITUDE" && !opts.magnitude) {
			res.magnitude = magnitudeOdds().map(function (m) {
				var o = Object.assign({}, opts, { magnitude: m.power });
				return {
					power: m.power, magnitude: m.magnitude, p: m.p,
					rolls: rolls(att, def, move, field, false, o),
					critRolls: rolls(att, def, move, field, true, o)
				};
			});
		}
		if (move.effect === "EFFECT_TRIPLE_KICK") {
			res.kicks = [1, 2, 3].map(function (n) {
				var o = Object.assign({}, opts, { kick: n });
				return {
					rolls: rolls(att, def, move, field, false, o),
					critRolls: rolls(att, def, move, field, true, o)
				};
			});
		}
		res.critChance = critChance(att, def, move, field);
		res.rolls = rolls(att, def, move, field, false, opts);
		res.critRolls = rolls(att, def, move, field, true, opts);
		res.immune = res.rolls.every(function (x) { return x === 0; }) && res.power > 0;
		return res;
	}

	HC.damage = calc;
	HC.damage.hit = hit;
	HC.damage.rolls = rolls;
	HC.damage.critChance = critChance;
	HC.damage.hiddenPower = hiddenPower;
	HC.damage.flailPower = flailPower;
	HC.damage.magnitudeOdds = magnitudeOdds;
	HC.damage.damageStats = damageStats;
	HC.damage.confusion = confusion;
	HC.damage.ROLL_MIN = ROLL_MIN;
	HC.damage.ROLL_MAX = ROLL_MAX;
})(window.HC);
