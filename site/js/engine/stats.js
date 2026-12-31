/*
 * Stats, as the ROM computes them.
 *
 * party()   CalcMonStatC (engine/pokemon/move_mon.asm). The calc leaves out
 *           stat experience: stat = (base + DV) * 2 * level / 100 + 5, and HP
 *           adds level + 10 instead of 5. Capped at 999.
 * stage()   CalcBattleStats (effect_commands.asm) with the stat_multipliers
 *           table: floor, at least 1, at most 999.
 * battle()  CalcPlayerStats / CalcEnemyStats: stages, then the player's badge
 *           boosts (BadgeStatBoosts, +1/8, cap 999), then paralysis (speed / 4)
 *           and burn (attack / 2), each at least 1.
 */
(function (HC) {
	"use strict";

	var MAX = 999;
	var ORDER = ["hp", "atk", "def", "spe", "spa", "spd"];
	var BATTLE = ["atk", "def", "spe", "spa", "spd"];

	// DVs are [atk, def, spe, spc]; Special Attack and Defense share spc.
	function dvFor(dvs, stat) {
		switch (stat) {
		case "hp": return hpDv(dvs);
		case "atk": return dvs[0];
		case "def": return dvs[1];
		case "spe": return dvs[2];
		default: return dvs[3];
		}
	}

	function hpDv(dvs) {
		return ((dvs[0] & 1) << 3) | ((dvs[1] & 1) << 2) | ((dvs[2] & 1) << 1) | (dvs[3] & 1);
	}

	function one(base, dv, level, isHp) {
		var v = Math.floor((base + dv) * 2 * level / 100);
		v += isHp ? level + 10 : 5;
		return Math.min(v, MAX);
	}

	// base is [hp, atk, def, spa, spd, spe] as the data file stores it.
	function party(species, level, dvs) {
		var b = species.base;
		var base = { hp: b[0], atk: b[1], def: b[2], spa: b[3], spd: b[4], spe: b[5] };
		var out = {};
		ORDER.forEach(function (s) {
			out[s] = one(base[s], dvFor(dvs, s), level, s === "hp");
		});
		return out;
	}

	function stage(value, level) {
		var t = HC.db.rules.stages[Math.max(-6, Math.min(6, level | 0)) + 6];
		var v = Math.floor(value * t[0] / t[1]);
		if (v === 0) {
			return 1;
		}
		return Math.min(v, MAX);
	}

	function badgeBoost(value) {
		return Math.min(value + (value >> 3), MAX);
	}

	// mon: {party, stages, status, side, badges}
	function battle(mon) {
		var out = {};
		var stat = HC.db.badges.stat;
		BATTLE.forEach(function (s) {
			var v = stage(mon.party[s], mon.stages[s] || 0);
			if (mon.side === "player" && mon.badges >= (stat[s] || 99)) {
				v = badgeBoost(v);
			}
			out[s] = v;
		});
		if (mon.status === "prz") {
			out.spe = Math.max(1, out.spe >> 2);
		}
		if (mon.status === "brn") {
			out.atk = Math.max(1, out.atk >> 1);
		}
		return out;
	}

	HC.stats = {
		MAX: MAX,
		ORDER: ORDER,
		BATTLE: BATTLE,
		hpDv: hpDv,
		one: one,
		party: party,
		stage: stage,
		battle: battle
	};
})(window.HC);
