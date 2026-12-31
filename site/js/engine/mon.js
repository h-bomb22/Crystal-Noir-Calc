/*
 * A Pokemon in battle: species, level, DVs, item, status, stages and the
 * flags that change damage (Focus Energy, Foresight, Dig, Fly, Minimize).
 *
 *   HC.mon({species: "pikachu", level: 20, side: "player", badges: 3})
 *
 * DVs are [atk, def, spe, spc], 15 each unless given. A trainer's mon uses its
 * party DVs, or 15s (data/trainers/dvs.asm gives every class 15s).
 */
(function (HC) {
	"use strict";

	var NO_STAGES = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 };

	// The game's status immunities (engine/battle/effect_commands.asm): a Poison
	// type can't be poisoned, and every poisoning move is Poison-type, which a
	// Steel type takes no damage from, so it can't be poisoned either. A Fire
	// type and an Ice type are left open: Tri Attack can burn and freeze them.
	var STATUS_IMMUNE = { psn: ["poison", "steel"], tox: ["poison", "steel"] };

	// Can a Pokemon of these types have this status? ("par" is the live link's
	// name for paralysis; it has no type immunity in Gen 2.)
	function statusAllowed(types, status) {
		var no = STATUS_IMMUNE[status];
		return !no || !(types || []).some(function (t) { return no.indexOf(t) >= 0; });
	}

	function mon(o) {
		var species = typeof o.species === "string" ? HC.db.speciesBy.get(o.species) : o.species;
		if (!species) {
			throw new Error("unknown species " + o.species);
		}
		var m = {
			species: species,
			key: species.key,
			level: o.level || 50,
			dvs: o.dvs || [15, 15, 15, 15],
			item: o.item || null,
			status: o.status || "none",
			stages: Object.assign({}, NO_STAGES, o.stages || {}),
			types: o.types || species.types,
			side: o.side || "enemy",
			badges: o.badges || 0,
			flags: Object.assign({}, o.flags || {}),
			moves: o.moves || []
		};
		if (!statusAllowed(m.types, m.status)) {
			m.status = "none";
		}
		m.party = HC.stats.party(species, m.level, m.dvs);
		m.maxHp = m.party.hp;
		m.hp = o.hp == null ? m.maxHp : Math.max(0, Math.min(o.hp, m.maxHp));
		m.battle = HC.stats.battle(m);
		return m;
	}

	// The item's held effect, or null. Effects are the ROM's HELD_* names.
	function held(m) {
		var it = m.item && HC.db.itemsBy.get(m.item);
		return (it && it.held) || null;
	}

	// The low byte of the species index, which is all the ROM's item checks
	// (Thick Club, Light Ball, Lucky Punch, Stick, Metal Powder) compare.
	function idxLow(m) {
		return (m.species.idx || 0) & 0xFF;
	}

	// The exp one Pokemon gets for knocking m out (GiveExperiencePoints). A shared
	// KO comes off the base exp first; each boost is then x + x / 2 (BoostExp).
	// o: {share: Pokemon that fought it, traded, trainer, luckyEgg}
	function expYield(m, o) {
		o = o || {};
		var x = Math.floor(Math.floor((m.baseSpecies || m.species).exp / (o.share || 1)) * m.level / 7);
		[o.traded, o.trainer, o.luckyEgg].forEach(function (on) {
			if (on) {
				x += x >> 1;
			}
		});
		return x;
	}

	HC.mon = mon;
	HC.mon.held = held;
	HC.mon.idxLow = idxLow;
	HC.mon.expYield = expYield;
	HC.mon.statusAllowed = statusAllowed;
})(window.HC);
