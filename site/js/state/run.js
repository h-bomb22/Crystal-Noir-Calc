/*
 * Where the run stands: which fights belong together, which enemy Pokemon are
 * down, which starter was taken and which split the runner is in. The calc,
 * the trainers page, the map and the frag sheet all ask here, so they agree.
 */
(function (HC) {
	"use strict";

	// The starters, from the data (supplement.js: starters).
	function starters() {
		return HC.db.starters || [];
	}

	// The last /state the game sent. It is saved, so it outlives the link; the
	// live-only readings below use liveSnap(), which is null while disconnected.
	function snapshot() {
		return HC.live && HC.live.state && HC.live.state.snapshot || null;
	}

	function liveOn() {
		return !!(HC.live && HC.live.state && HC.live.state.connected);
	}

	function liveSnap() {
		return liveOn() ? snapshot() : null;
	}

	// ------------------------------------------------------------ starter

	/**
	 * The starter rival fights follow. The setting is a starter, "all" (every
	 * rival version) or "" (read it from the game: the bridge script sends the
	 * starter it finds, and the saved snapshot keeps it while disconnected).
	 */
	function starter() {
		var pick = HC.store.setting("starter") || "";
		if (pick === "all") {
			return "";
		}
		return pick || liveStarter();
	}

	function liveStarter() {
		var s = snapshot();
		var live = s && s.starter;
		return live && starters().indexOf(live) >= 0 ? live : "";
	}

	// Rival fights come in one version per starter; with a starter picked, only
	// the matching one counts.
	function shown(t) {
		var s = starter();
		return !t.starter || !s || t.starter === s;
	}

	// ------------------------------------------------------------ fight sets

	// ------------------------------------------------------------ tag battles

	function tagOf(key) {
		return HC.db.tagOf ? HC.db.tagOf(key) : null;
	}

	// The second enemy of a tag battle: fought beside the lead, not after it.
	function tagE2(f) {
		return !!(f && f.tag && f.tag.role === "e2" && tagOf(f));
	}

	/**
	 * Whether a fight joins the one above it with no heal between: a b2b
	 * fight, or a tag battle's second enemy, which is the same battle as the
	 * lead above it.
	 */
	function joined(f) {
		return !!(f && (f.b2b || tagE2(f)));
	}

	// The key that means "this battle": a tag battle's lead for either half.
	// Plans, fight notes, history and the frag sheet's fights go by it.
	function fightKey(key) {
		var g = tagOf(key);
		return g ? g.lead.key : key || "";
	}

	// Battles in a list of fights: a tag pair is one.
	function units(fights) {
		return fights.filter(function (f, i) {
			return !(tagE2(f) && i > 0 && fights[i - 1].key === f.tag.lead);
		}).length;
	}

	// ------------------------------------------------------------ fight sets

	/**
	 * The fights played without a heal around one fight, in run order.
	 *
	 * A gauntlet is every fight carrying the same `gauntlet` name in a row. A
	 * back-to-back chain is a fight without `b2b` (the leader) and the `b2b`
	 * fights straight after it, which is how gen_calc.b2b_chains reads the flag:
	 * "continues from the one above". A fight in a gauntlet gets the whole
	 * gauntlet, b2b or not. A tag battle's two enemies are one battle: the
	 * second joins the lead the way a b2b fight joins the one above.
	 *
	 * @return {{kind: string, fights: Array, index: number, units: number}}
	 *         kind is "single", "b2b", "gauntlet" or "tag" (just one tag
	 *         battle); index is the asked fight's place in fights; units counts
	 *         battles, a tag pair as one
	 */
	function fightSet(key) {
		var list = HC.db.trainers.filter(shown);
		var at = list.findIndex(function (t) { return t.key === key; });
		if (at < 0) {
			var t0 = HC.db.trainersBy.get(key);
			return { kind: "single", fights: t0 ? [t0] : [], index: 0, units: t0 ? 1 : 0 };
		}
		var t = list[at];
		var lo = at;
		var hi = at;
		var kind = "single";
		if (t.gauntlet) {
			kind = "gauntlet";
			while (lo > 0 && list[lo - 1].gauntlet === t.gauntlet) {
				lo--;
			}
			while (hi < list.length - 1 && list[hi + 1].gauntlet === t.gauntlet) {
				hi++;
			}
		} else {
			while (lo > 0 && joined(list[lo])) {
				lo--;
			}
			while (hi < list.length - 1 && joined(list[hi + 1]) && !list[hi + 1].gauntlet) {
				hi++;
			}
		}
		var fights = list.slice(lo, hi + 1);
		var n = units(fights);
		if (kind !== "gauntlet" && hi > lo) {
			kind = n > 1 ? "b2b" : "tag";
		}
		return { kind: kind, fights: fights, index: at - lo, units: n };
	}

	/**
	 * The back-to-back chain around one fight: the leader and the b2b fights
	 * straight after it, inside one gauntlet (or none). Used to draw the chain
	 * inside a gauntlet as well as on its own. A tag pair is in it as its two
	 * fights; units() counts it as one battle.
	 *
	 * @return {Array} trainers in run order; one fight when it is not in a chain
	 */
	function b2bChain(key) {
		var list = HC.db.trainers.filter(shown);
		var at = list.findIndex(function (t) { return t.key === key; });
		if (at < 0) {
			var t0 = HC.db.trainersBy.get(key);
			return t0 ? [t0] : [];
		}
		var g = list[at].gauntlet || "";
		var lo = at;
		var hi = at;
		while (lo > 0 && joined(list[lo]) && (list[lo - 1].gauntlet || "") === g) {
			lo--;
		}
		while (hi < list.length - 1 && joined(list[hi + 1]) && (list[hi + 1].gauntlet || "") === g) {
			hi++;
		}
		return list.slice(lo, hi + 1);
	}

	// "B2B" for two battles, "B2B2B" for three, and so on. n counts battles
	// (units()): a tag pair in the chain is one.
	function chainLabel(n) {
		return n < 2 ? "" : "B" + new Array(n).join("2B");
	}

	// ------------------------------------------------------------ dead marks

	// {trainerKey: {slot: true | false}}. False means "alive", which a right
	// click can set over a stale live reading.
	function marks() {
		return HC.store.get("enemy-dead", {});
	}

	// The live battle's HP for this trainer, or null if the game is not in it.
	function liveParty(key) {
		// A live tag battle: each enemy's (and the partner's) own party.
		if (HC.live && HC.live.tagParty) {
			var lp = HC.live.tagParty(key);
			if (lp) {
				return lp;
			}
		}
		var s = liveSnap();
		var b = s && s.battle;
		if (!b || b.mode !== 2 || !Array.isArray(b.enemy_party)) {
			return null;
		}
		var t = trainerOfParty(b.enemy_party);
		return t && t.key === key ? b.enemy_party : null;
	}

	/**
	 * The trainer whose team is this party. data.json has no trainer class or
	 * id numbers, so a live battle is recognised by the team itself: the same
	 * species at the same levels, in order, or failing that the nearest team.
	 *
	 * @param {Array} party [{species, level}] as the bridge sends it
	 * @return {object|null}
	 */
	function trainerOfParty(party) {
		if (!Array.isArray(party) || !party.length) {
			return null;
		}
		// The bridge sends species as numbers; the calc's own lists use keys.
		var name = function (s) {
			var sp = typeof s === "number" ? HC.db.speciesByIdx.get(s) : null;
			return sp ? sp.key : s;
		};
		var sig = party.map(function (m) { return (m && name(m.species)) + ":" + (m && m.level); }).join(",");
		var hits = HC.db.trainers.filter(function (t) {
			return t.team.map(function (m) { return m.species + ":" + m.level; }).join(",") === sig;
		});
		if (!hits.length) {
			hits = nearestTeams(party.map(function (m) { return { species: m && name(m.species), level: m && m.level }; }));
		}
		return hits.find(shown) || hits[0] || null;
	}

	// The game and data.json can differ by a level or a Pokemon. The closest team
	// still counts when at least 3 slots, and over half, hold the same species.
	function nearestTeams(party) {
		var best = 0;
		var hits = [];
		HC.db.trainers.forEach(function (t) {
			var same = t.team.filter(function (m, i) { return party[i] && party[i].species === m.species; }).length;
			if (same < 3 || same * 2 <= Math.max(t.team.length, party.length)) {
				return;
			}
			var score = same * 10 + t.team.filter(function (m, i) {
				return party[i] && party[i].species === m.species && party[i].level === m.level;
			}).length;
			if (score > best) {
				best = score;
				hits = [];
			}
			if (score === best) {
				hits.push(t);
			}
		});
		return hits;
	}

	/**
	 * Enemy slots that are down. While the game is in this very battle its HP
	 * is the truth; otherwise it is whatever was right-clicked.
	 */
	function deadSlots(key) {
		var out = new Set();
		var live = liveParty(key);
		if (live) {
			live.forEach(function (m, i) {
				if (m && m.hp === 0) {
					out.add(m.slot == null ? i : m.slot);
				}
			});
			return out;
		}
		var m = marks()[key] || {};
		Object.keys(m).forEach(function (i) {
			if (m[i]) {
				out.add(Number(i));
			}
		});
		return out;
	}

	function toggleDead(key, slot) {
		var all = marks();
		var m = all[key] || {};
		var now = deadSlots(key).has(slot);
		if (now) {
			delete m[slot];
		} else {
			m[slot] = true;
		}
		if (Object.keys(m).length) {
			all[key] = m;
		} else {
			delete all[key];
		}
		HC.store.set("enemy-dead", all);
		return !now;
	}

	function clearDead(key) {
		var all = marks();
		delete all[key];
		HC.store.set("enemy-dead", all);
	}

	// ------------------------------------------------------------ split

	/**
	 * The split the runner is in. A split's id is the number of badges held
	 * while playing it (0 = the first gym, 1 = the second, ...).
	 *
	 * @param {number} badges
	 * @return {object|null} a legs[] entry
	 */
	function legFor(badges) {
		var n = Math.max(0, Math.min(16, Number(badges) || 0));
		while (n > 0 && !HC.db.legBySplit.has(n)) {
			n--;
		}
		return HC.db.legBySplit.get(n) || null;
	}

	// From the live game when connected, else from the badge count you set.
	function currentLeg() {
		var s = liveSnap();
		if (s && s.badges != null) {
			return legFor(s.badges);
		}
		return legFor(HC.state.badges);
	}

	// ------------------------------------------------------------ dupes

	var roots = null;
	var stages = null;

	// The first stage of a species' evolution line.
	function familyRoot(key) {
		if (!roots) {
			var from = new Map();
			HC.db.species.forEach(function (p) {
				(p.evos || []).forEach(function (e) { from.set(e.to, p.key); });
			});
			roots = new Map();
			stages = new Map();
			HC.db.species.forEach(function (p) {
				var r = p.key;
				var guard = 0;
				while (from.has(r) && guard++ < 8) {
					r = from.get(r);
				}
				roots.set(p.key, r);
				stages.set(p.key, guard);
			});
		}
		return roots.get(key) || key;
	}

	// How many evolutions a species is from the start of its line.
	function familyStage(key) {
		familyRoot(key);
		return stages.get(key) || 0;
	}

	// Evolution lines you already have: party, PC (dead boxes too) and
	// hand-added, plus everything the live link says the Pokedex has caught,
	// which is what the game's own dupes clause goes by.
	function ownedLines() {
		var out = new Set();
		[].concat(HC.state.party || [], HC.state.box || [], HC.box ? HC.box.mine() : []).forEach(function (m) {
			if (m && m.species) {
				out.add(familyRoot(m.species));
			}
		});
		if (liveOn() && Array.isArray(HC.state.dexCaught)) {
			HC.state.dexCaught.forEach(function (idx) {
				var s = HC.db.speciesByIdx.get(idx);
				if (s) {
					out.add(familyRoot(s.key));
				}
			});
		}
		return out;
	}

	/**
	 * Encounter odds under the dupes clause: a Pokemon whose line you already
	 * have does not count, so the others share its chance.
	 *
	 * @param {Array} rows [{key, chance}] (chance in percent)
	 * @param {Set} owned  family roots you have
	 * @return {Array} the same rows with dupe (bool) and actual (percent, or null).
 *   When every row is a dupe the normal odds stand, as in the game, and each
 *   row has allDupes set.
	 */
	function dupeOdds(rows, owned) {
		var dupe = 0;
		var total = 0;
		var out = rows.map(function (r) {
			var d = owned.has(familyRoot(r.key));
			total += r.chance || 0;
			if (d) {
				dupe += r.chance || 0;
			}
			return Object.assign({}, r, { dupe: d });
		});
		var left = total - dupe;
		// Every row a dupe: the game falls back to the normal table.
		var all = left <= 0 && total > 0;
		out.forEach(function (r) {
			r.allDupes = all;
			r.actual = all ? (r.chance || 0) / total * 100 : r.dupe ? null : (r.chance || 0) / left * 100;
		});
		return out;
	}

	HC.run = {
		familyRoot: familyRoot, familyStage: familyStage, ownedLines: ownedLines, dupeOdds: dupeOdds,
		starters: starters, trainerOfParty: trainerOfParty, starter: starter, liveStarter: liveStarter, shown: shown, fightSet: fightSet,
		b2bChain: b2bChain, chainLabel: chainLabel, units: units, joined: joined, tagOf: tagOf, tagE2: tagE2, fightKey: fightKey,
		deadSlots: deadSlots, toggleDead: toggleDead, clearDead: clearDead, liveParty: liveParty,
		legFor: legFor, currentLeg: currentLeg, liveOn: liveOn
	};
})(window.HC);
