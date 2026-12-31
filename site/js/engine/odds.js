/*
 * Damage distributions and knockout odds.
 *
 * A distribution is a Map from damage to probability. One turn of a move is
 * the mix of its normal and crit rolls (each of the 39 random bytes is
 * equally likely), summed over however many hits it lands.
 */
(function (HC) {
	"use strict";

	function uniform(rolls, weight, into) {
		var p = weight / rolls.length;
		rolls.forEach(function (x) {
			into.set(x, (into.get(x) || 0) + p);
		});
		return into;
	}

	function add(a, b) {
		var out = new Map();
		a.forEach(function (pa, xa) {
			b.forEach(function (pb, xb) {
				var x = xa + xb;
				out.set(x, (out.get(x) || 0) + pa * pb);
			});
		});
		return out;
	}

	function mix(parts) {
		var out = new Map();
		parts.forEach(function (part) {
			part.dist.forEach(function (p, x) {
				out.set(x, (out.get(x) || 0) + p * part.p);
			});
		});
		return out;
	}

	function oneHit(rolls, critRolls, critChance) {
		var d = new Map();
		if (!rolls.length) {
			return d;
		}
		uniform(rolls, 1 - critChance, d);
		if (critChance > 0 && critRolls.length) {
			uniform(critRolls, critChance, d);
		}
		return d;
	}

	function repeat(dist, n) {
		var out = new Map([[0, 1]]);
		for (var i = 0; i < n; i++) {
			out = add(out, dist);
		}
		return out;
	}

	// One turn of a move result from HC.damage().
	function turn(res) {
		if (res.magnitude) {
			return mix(res.magnitude.map(function (m) {
				return { p: m.p, dist: oneHit(m.rolls, m.critRolls, res.critChance) };
			}));
		}
		if (res.kicks) {
			var kick = res.kicks.map(function (k) { return oneHit(k.rolls, k.critRolls, res.critChance); });
			return mix(res.hits.map(function (h) {
				var d = new Map([[0, 1]]);
				for (var i = 0; i < h[0]; i++) {
					d = add(d, kick[i]);
				}
				return { p: h[1], dist: d };
			}));
		}
		var one = oneHit(res.rolls, res.critRolls, res.critChance);
		return mix(res.hits.map(function (h) {
			return { p: h[1], dist: repeat(one, h[0]) };
		}));
	}

	// Rounding in the sums can leave a sure thing at 0.9999999999; call it 1.
	function atLeast(dist, hp) {
		var p = 0;
		dist.forEach(function (q, x) {
			if (x >= hp) {
				p += q;
			}
		});
		return p > 1 - 1e-9 ? 1 : p;
	}

	// Every total at or past `top` counts as `top`. Damage is never negative,
	// so a running total that reaches the KO line stays past it: folding the
	// overkill together changes no answer, and keeps the maps small. Without
	// it a big multi-hit move (Triple Kick into a low-HP target) built tens of
	// millions of totals and froze the calc for seconds.
	function cap(dist, top) {
		var out = new Map();
		dist.forEach(function (p, x) {
			var k = x > top ? top : x;
			out.set(k, (out.get(k) || 0) + p);
		});
		return out;
	}

	// Chance to knock out from hp within each of 1..maxTurns uses.
	// chip: HP the target loses (+) or gains (-) at the end of each turn.
	function ko(res, hp, maxTurns, chip) {
		maxTurns = maxTurns || 4;
		chip = chip || 0;
		// The highest KO line asked about: hp, raised by healing chip.
		var top = Math.max(hp, hp - chip * (maxTurns - 1));
		var t = cap(turn(res), top);
		var out = [];
		var total = new Map([[0, 1]]);
		for (var n = 1; n <= maxTurns; n++) {
			total = cap(add(total, t), top);
			// End-of-turn chip comes after each of the first n - 1 hits.
			out.push(atLeast(total, hp - chip * (n - 1)));
		}
		return out;
	}

	// The first turn count with any chance to KO, and that chance.
	function summary(res, hp, chip) {
		if (!res.rolls.length || res.immune) {
			return null;
		}
		var odds = ko(res, hp, 4, chip);
		for (var i = 0; i < odds.length; i++) {
			if (odds[i] > 0) {
				return { hits: i + 1, chance: odds[i] };
			}
		}
		return { hits: 5, chance: 0 };
	}

	function range(res) {
		var all = res.rolls;
		if (!all.length) {
			return null;
		}
		var crits = res.critRolls;
		// Magnitude's rolls are its base power; the real ones are per magnitude.
		if (res.magnitude) {
			all = [].concat.apply([], res.magnitude.map(function (m) { return m.rolls; }));
			crits = [].concat.apply([], res.magnitude.map(function (m) { return m.critRolls; }));
		}
		var lo = Math.min.apply(null, all);
		var hi = Math.max.apply(null, all);
		var n = res.hits[res.hits.length - 1][0];
		var m = res.hits[0][0];
		return { min: lo * m, max: hi * n, critMax: crits.length ? Math.max.apply(null, crits) * n : hi * n };
	}

	// The same result as if every hit crits. Null when the move cannot crit
	// (fixed damage, Flail, Reversal).
	function critOnly(res) {
		if (!res.critRolls || !res.critRolls.length) {
			return null;
		}
		var out = Object.assign({}, res, { rolls: res.critRolls, critChance: 0 });
		if (res.magnitude) {
			out.magnitude = res.magnitude.map(function (m) { return Object.assign({}, m, { rolls: m.critRolls }); });
		}
		if (res.kicks) {
			out.kicks = res.kicks.map(function (k) { return Object.assign({}, k, { rolls: k.critRolls }); });
		}
		return out;
	}

	HC.odds = { turn: turn, ko: ko, summary: summary, range: range, add: add, atLeast: atLeast, critOnly: critOnly };
})(window.HC);
