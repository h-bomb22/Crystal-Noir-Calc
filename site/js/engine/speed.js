/*
 * Who moves first: priority, then Quick Claw, then speed, then a coin flip.
 *
 * Priority is the move's own (data: prio, normal is 0). Quick Claw's chance
 * is its held param out of 256. Speed is the battle stat, so stages, the
 * player's Plain Badge boost and paralysis are already in it.
 *
 * FACADE's priority depends on its user (GetMovePriorityForStatus in
 * engine/battle/core.asm): +1 while the user's status is exactly burn.
 */
(function (HC) {
	"use strict";

	function quickClaw(m) {
		var h = HC.mon.held(m);
		return h && h.effect === "HELD_QUICK_CLAW" ? h.param / 256 : 0;
	}

	// The priority a move has when mon uses it.
	function priority(move, mon) {
		if (move && move.effect === "EFFECT_FACADE") {
			return mon && mon.status === "brn" ? 1 : 0;
		}
		return (move && move.prio) || 0;
	}

	// Chance that a moves before b when a uses moveA and b uses moveB.
	function firstChance(a, b, moveA, moveB) {
		var pa = priority(moveA, a);
		var pb = priority(moveB, b);
		if (pa !== pb) {
			return pa > pb ? 1 : 0;
		}
		var qa = quickClaw(a);
		var qb = quickClaw(b);
		var bySpeed = a.battle.spe > b.battle.spe ? 1 : a.battle.spe < b.battle.spe ? 0 : 0.5;
		// Each side's claw is checked; if both trigger, speed decides.
		var aOnly = qa * (1 - qb);
		var bOnly = qb * (1 - qa);
		var rest = 1 - aOnly - bOnly;
		return aOnly + rest * bySpeed;
	}

	HC.speed = { firstChance: firstChance, quickClaw: quickClaw, priority: priority };
})(window.HC);
