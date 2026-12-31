/*
 * Chip: the HP a Pokemon loses to anything but a hit from its opponent.
 *
 *   HC.chip.side(me, foe, {field, moves, substitute}) -> {turn, entry, own, total}
 *
 * me and foe come from HC.mon(), field from HC.state.fieldFor(), moves is me's
 * four move keys. Every row is {key, label, hp, active, ...}:
 *   heal    HP gained, not lost
 *   ladder  HP per turn, for a chip that grows
 *   min/max a range, for a chip that follows a damage roll
 *   immune  why it does nothing here, in words
 *   note    a line for the row's title
 *
 * turn is the end of the turn (ResidualDamage, HandleWeather, HandleWrap,
 * HandleLeftovers in engine/battle/core.asm), entry is the switch-in (Spikes)
 * and own is what its own moves cost it. total is the end-of-turn HP lost
 * under the field as it stands, with heals taken off.
 *
 *   HC.chip.drain(me, foe, rolls) -> {min, max, full}   what a drain move gives back
 *   HC.chip.heal(me, moveKey)     -> {hp, full}         what Recover and the like do
 *   HC.chip.recoil(me, foe, rolls) -> {min, max}        what a recoil move costs its user
 *
 * Both stop at max HP. At full HP the move gives nothing, so they hand back what
 * it would give from lower down, with full set.
 */
(function (HC) {
	"use strict";

	// GetQuarterMaxHP and friends: the quarter first, then shifts, each at
	// least 1, so 1/8 of 3 HP is 1 and 1/16 of 80 HP is 5.
	function quarter(maxHp) {
		return Math.max(1, maxHp >> 2);
	}

	function eighth(maxHp) {
		return Math.max(1, quarter(maxHp) >> 1);
	}

	function sixteenth(maxHp) {
		return Math.max(1, quarter(maxHp) >> 2);
	}

	function half(maxHp) {
		return Math.max(1, maxHp >> 1);
	}

	function isType(m, types) {
		return m.types.some(function (t) { return types.indexOf(t) >= 0; });
	}

	function row(key, label, hp, active, more) {
		return Object.assign({ key: key, label: label, hp: hp, active: !!active }, more || {});
	}

	function endOfTurn(me, foe, o) {
		var max = me.maxHp;
		var mine = o.field.sides[me.side] || {};
		var theirs = o.field.sides[foe.side] || {};
		var seedable = !isType(me, ["grass"]);
		var sandproof = isType(me, ["rock", "ground", "steel"]);
		var toxic = [1, 2, 3, 4, 5].map(function (n) { return sixteenth(max) * n; });
		var theySeeded = !!theirs.leechSeed && !isType(foe, ["grass"]);
		var held = HC.mon.held(me);
		return [
			row("poison", "Poison", eighth(max), me.status === "psn"),
			row("toxic", "Toxic", sixteenth(max), me.status === "tox",
				{ ladder: toxic, note: "1/16 more each turn, turn 1 to 5 shown" }),
			row("burn", "Burn", eighth(max), me.status === "brn"),
			row("leech-seed", "Leech Seed", eighth(max), seedable && mine.leechSeed,
				{ immune: seedable ? null : "Grass", note: "Its opponent gets this HP back" }),
			row("sandstorm", "Sandstorm", eighth(max), o.field.weather === "sand" && !sandproof && !me.flags.underground, {
				immune: sandproof ? "Rock, Ground, Steel" : me.flags.underground ? "Underground" : null
			}),
			row("trapped", "Trapped", sixteenth(max), false, {
				immune: o.substitute ? "Substitute" : null,
				note: "Wrap, Fire Spin, Clamp, Whirlpool or Twister, 2 to 5 turns"
			}),
			row("nightmare", "Nightmare", quarter(max), false, { note: "Only while asleep" }),
			row("curse", "Curse", quarter(max), false, { note: "Put on it by a Ghost type's Curse or Bind" }),
			row("leftovers", "Leftovers", sixteenth(max), held && held.effect === "HELD_LEFTOVERS", { heal: true }),
			row("seed-heal", "Seeded foe", eighth(foe.maxHp), theySeeded,
				{ heal: true, note: "What Leech Seed takes from its opponent, before the HP cap" })
		];
	}

	// The HP a move's rolls cost its user. Damage dealt stops at the target's HP,
	// because the game cuts wCurDamage down when the hit takes the last of it.
	function rollRange(res, cost) {
		var all = res.rolls.map(cost);
		return { min: Math.min.apply(null, all), max: Math.max.apply(null, all) };
	}

	// BattleCommand_Recoil: 1/4 of the damage dealt, at least 1, and it stops at
	// the user's own HP.
	function recoilCost(me, foe, hit) {
		return Math.min(Math.max(1, Math.min(hit, foe.hp) >> 2), me.hp);
	}

	function recoil(me, foe, rolls) {
		return rollRange({ rolls: rolls }, function (hit) {
			return recoilCost(me, foe, hit);
		});
	}

	function recoilRow(me, foe, o, key, always) {
		var mv = HC.db.movesBy.get(key);
		var res = mv && HC.damage(me, foe, key, o.field);
		if (!res || !res.rolls.length) {
			return null;
		}
		if (res.immune) {
			return always ? row("recoil-" + key, mv.name, 0, false, { immune: "No damage" }) : null;
		}
		return row("recoil-" + key, mv.name + " recoil", 0, false, recoil(me, foe, res.rolls));
	}

	// A miss costs 1/8 of the damage it would have done, and the type chart is
	// the one thing that spares it (BattleCommand_FailureText).
	function crashRow(me, foe, o, key) {
		var mv = HC.db.movesBy.get(key);
		var res = HC.damage(me, foe, key, o.field);
		if (res.immune) {
			return row("crash-" + key, mv.name + " crash", 0, false, { immune: "No damage" });
		}
		return row("crash-" + key, mv.name + " crash", 0, false, rollRange(res, function (hit) {
			return Math.max(1, hit >> 3);
		}));
	}

	function ownMoves(me, foe, o) {
		var max = me.maxHp;
		var out = [row("confusion", "Confusion", HC.damage.confusion(me, o.field), false,
			{ note: "Its own Attack on its own Defense at 40 power. A type-boost item matching the move it picked adds to this" })];
		(o.moves || []).forEach(function (key) {
			var mv = HC.db.movesBy.get(key);
			if (mv && mv.effect === "EFFECT_RECOIL_HIT" && key !== "struggle") {
				out.push(recoilRow(me, foe, o, key));
			}
			if (mv && mv.effect === "EFFECT_JUMP_KICK") {
				out.push(crashRow(me, foe, o, key));
			}
		});
		out.push(recoilRow(me, foe, o, "struggle", true));
		// The ROM raises Attack before it checks HP, so a failed Belly Drum still gives +2.
		out.push(row("belly-drum", "Belly Drum", half(max), false,
			{ note: "Needs more HP than this. With less it fails, but Attack still rises two stages" }));
		out.push(row("substitute", "Substitute", max >> 2, false, { note: "Needs more HP than this" }));
		out.push(row("ghost-curse", "Ghost Curse", half(max), false, { note: "Curse or Bind from a Ghost type" }));
		return out.filter(Boolean);
	}

	// SapHealth: half the damage dealt, at least 1. Damage dealt stops at the
	// target's HP.
	function drain(me, foe, rolls) {
		var room = me.maxHp - me.hp;
		var all = rolls.map(function (hit) {
			var back = Math.max(1, Math.min(hit, foe.hp) >> 1);
			return room > 0 ? Math.min(back, room) : back;
		});
		return { min: Math.min.apply(null, all), max: Math.max.apply(null, all), full: room <= 0 };
	}

	// BattleCommand_Heal: all of max HP for Rest, half of it for the rest.
	function heal(me, moveKey) {
		var room = me.maxHp - me.hp;
		var back = moveKey === "rest" ? me.maxHp : half(me.maxHp);
		return { hp: room > 0 ? Math.min(back, room) : back, full: room <= 0 };
	}

	function side(me, foe, o) {
		var turn = endOfTurn(me, foe, o);
		var mine = o.field.sides[me.side] || {};
		var flying = isType(me, ["flying"]);
		return {
			turn: turn,
			entry: [row("spikes", "Spikes", eighth(me.maxHp), mine.spikes && !flying, { immune: flying ? "Flying" : null })],
			own: ownMoves(me, foe, o),
			total: turn.reduce(function (n, r) {
				return r.active ? n + (r.heal ? -r.hp : r.hp) : n;
			}, 0)
		};
	}

	HC.chip = { quarter: quarter, eighth: eighth, sixteenth: sixteenth, half: half, side: side, drain: drain, heal: heal, recoil: recoil };
})(window.HC);
