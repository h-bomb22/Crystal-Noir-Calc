/*
 * Fight plans: for each trainer, the order you want your Pokemon in, and your
 * notes for that fight.
 *
 * A plan is one list, with no boxes and no size limit. You put any Pokemon in
 * any position; the game's own order only seeds a fight's list the first time
 * you open it, and never moves anything after. Pokemon the list has not seen
 * (new catches) join at the end. Each fight of a back-to-back or gauntlet has a
 * plan of its own.
 *
 * The live link rewrites HC.state.party and HC.state.box in ROM order on every
 * sync. A plan stores only uids, so a sync updates each mon's level, moves, HP
 * and item in place and moves nothing.
 *
 * A fight can also have a team: up to six Pokemon drawn above the rest, in
 * slot order. Team members stay at the front of `order` too, so clearing the
 * team leaves them where they were. Pokemon in the dead boxes, or marked
 * dead, never join a team.
 *
 * Stored as "fight-plans": {trainerKey: {order: [uid], team: [uid], notes: "", at: time}}.
 * Records from before teams have no `team` and read as an empty one.
 */
(function (HC) {
	"use strict";

	var STORE = "fight-plans";
	var TEAM_MAX = 6;

	// ------------------------------------------------------------ identity

	/**
	 * A key that follows one Pokemon through evolution, nicknaming, depositing
	 * and withdrawing: the original trainer's ID, its DVs and where and at what
	 * level it was caught. None of those change after it is caught. Hand-added
	 * Pokemon carry their own id. Older scripts send no ot_id, which leaves a
	 * weaker key; mons that still collide get "#2", "#3" in game order.
	 */
	function baseUid(m) {
		if (m.handId) {
			return "h:" + m.handId;
		}
		return [m.otId == null ? "?" : m.otId, (m.dvs || []).join("."),
			m.caughtLevel == null ? "?" : m.caughtLevel, m.caughtId == null ? (m.caught || "?") : m.caughtId].join("|");
	}

	// Every Pokemon you have, in game order, each as {uid, m, where}.
	function gameMons() {
		var out = [];
		var seen = {};
		function add(m, where) {
			var u = baseUid(m);
			seen[u] = (seen[u] || 0) + 1;
			out.push({ uid: seen[u] > 1 ? u + "#" + seen[u] : u, m: m, where: where });
		}
		(HC.state.party || []).forEach(function (m) { add(m, "party"); });
		(HC.state.box || []).forEach(function (m) { add(m, "box:" + m.box); });
		(HC.box ? HC.box.mine() : []).forEach(function (m) { add(m, "hand"); });
		return out;
	}

	// ------------------------------------------------------------ storage

	// Copies: the store hands back its cached object.
	function all() {
		var plans = HC.store.get(STORE, {});
		return plans && typeof plans === "object" ? plans : {};
	}

	function get(key) {
		var p = key && all()[key];
		return p ? {
			order: (p.order || []).slice(),
			team: Array.isArray(p.team) ? p.team.slice(0, TEAM_MAX) : [],
			notes: p.notes || "", at: p.at || 0
		} : null;
	}

	function blank() {
		return { order: [], team: [], notes: "" };
	}

	function put(key, p) {
		var plans = all();
		p.at = Date.now();
		plans[key] = p;
		HC.store.set(STORE, plans);
	}

	// The fight a plan belongs to: the trainer loaded in the calc. Both halves
	// of a tag battle share its lead's plan and notes.
	function fightKey() {
		var key = HC.state.trainer || "";
		return HC.run && HC.run.fightKey ? HC.run.fightKey(key) : key;
	}

	// ------------------------------------------------------------ the plan

	// Can fight: not in a dead box and not marked dead.
	function alive(x) {
		var deadFirst = HC.box ? HC.box.DEAD_FIRST : 13;
		return !(Number(x.m.box) >= deadFirst) && x.m.status !== "dead";
	}

	function uidOf(x) {
		return x.uid;
	}

	/**
	 * A fight's team and the rest, with today's Pokemon. The team is its saved
	 * slots the game still has and that can fight. The rest is the saved order
	 * without the team, then any Pokemon it has not seen, in game order. A uid
	 * the game no longer has (released, or the PC not read yet) is kept in the
	 * saved order but not drawn, so a half-finished sync loses nothing.
	 *
	 * @return {object} {team: [{uid, m, where}], rest: [{uid, m, where}]}
	 */
	function layout(key) {
		var mons = gameMons();
		var by = new Map(mons.map(function (x) { return [x.uid, x]; }));
		var p = get(key) || blank();
		var team = p.team.map(function (u) { return by.get(u); }).filter(function (x) { return x && alive(x); });
		var taken = new Set(team.map(uidOf));
		var listed = new Set(p.order);
		var rest = p.order.map(function (u) { return by.get(u); }).filter(function (x) { return x && !taken.has(x.uid); })
			.concat(mons.filter(function (x) { return !listed.has(x.uid) && !taken.has(x.uid); }));
		return { team: team, rest: rest };
	}

	/**
	 * A fight's whole list: the team, then the rest.
	 *
	 * @return {Array} [{uid, m, where}]
	 */
	function resolve(key) {
		var l = layout(key);
		return l.team.concat(l.rest);
	}

	// Save a new team and rest. Uids the game does not have right now are
	// kept at the end of each, so they are not lost.
	function save(key, p, team, rest) {
		var have = new Set(gameMons().map(uidOf));
		var away = function (u) { return !have.has(u); };
		p.team = team.concat(p.team.filter(away)).slice(0, TEAM_MAX);
		p.order = team.concat(rest, p.order.filter(away));
		put(key, p);
	}

	/**
	 * Put a Pokemon in one zone of a fight's plan, "team" or "box" (the rest):
	 * before the Pokemon now at `index` in that zone, or at its end when index
	 * is left out. Onto a full team it swaps with the Pokemon in slot `index`,
	 * which takes its old place in the rest.
	 */
	function place(key, uid, zone, index) {
		if (!key) {
			return false;
		}
		var l = layout(key);
		var team = l.team.map(uidOf);
		var rest = l.rest.map(uidOf);
		var inTeam = team.indexOf(uid);
		var inRest = rest.indexOf(uid);
		if (inTeam < 0 && inRest < 0) {
			return false;
		}
		var p = get(key) || blank();
		var toTeam = zone === "team";
		if (toTeam && inTeam < 0) {
			if (!alive(l.rest[inRest])) {
				return false;
			}
			if (team.length >= TEAM_MAX) {
				if (index == null || index < 0 || index >= TEAM_MAX) {
					return false;
				}
				rest[inRest] = team[index];
				team[index] = uid;
				save(key, p, team, rest);
				return true;
			}
		}
		var into = toTeam ? team : rest;
		var from = into.indexOf(uid);
		if (inTeam >= 0) {
			team.splice(inTeam, 1);
		} else {
			rest.splice(inRest, 1);
		}
		var at = index == null || index < 0 || index > into.length ? into.length : (from >= 0 && index > from ? index - 1 : index);
		into.splice(at, 0, uid);
		save(key, p, team, rest);
		return true;
	}

	/**
	 * Put a Pokemon at a position in a fight's whole list (the team, then the
	 * rest): before the Pokemon now at `index`, or at the end when index is
	 * left out. A position inside the team puts it in the team.
	 */
	function move(key, uid, index) {
		if (!key) {
			return false;
		}
		var n = layout(key).team.length;
		if (index != null && index >= 0 && index < n) {
			return place(key, uid, "team", index);
		}
		return place(key, uid, "box", index == null || index < 0 ? null : index - n);
	}

	/**
	 * Make a fight's team these Pokemon, in this order, up to six. Ones the
	 * game does not have, or that cannot fight, are left out. The old team
	 * stays at the front of the rest.
	 */
	function setTeam(key, uids) {
		if (!key) {
			return false;
		}
		var list = resolve(key);
		var by = new Map(list.map(function (x) { return [x.uid, x]; }));
		var team = [];
		(uids || []).forEach(function (u) {
			var x = by.get(u);
			if (x && alive(x) && team.indexOf(u) < 0 && team.length < TEAM_MAX) {
				team.push(u);
			}
		});
		var p = get(key) || blank();
		p.team = [];
		save(key, p, team, list.map(uidOf).filter(function (u) { return team.indexOf(u) < 0; }));
		return true;
	}

	// The party as the game has it, as a team.
	function partyUids() {
		return gameMons().filter(function (x) { return x.where === "party"; }).map(uidOf);
	}

	/**
	 * The team to copy into a fight: the nearest fight before it in run order
	 * whose team still has someone who can fight, else the newest such plan.
	 * Those uids, or [] when there is none.
	 */
	function lastTeam(key) {
		var by = new Map(gameMons().map(function (x) { return [x.uid, x]; }));
		var plans = all();
		var usable = function (k) {
			var p = k !== key ? get(k) : null;
			return p ? p.team.filter(function (u) { return by.has(u) && alive(by.get(u)); }) : [];
		};
		// A tag battle's second enemy is the same battle as its lead: skip it.
		var list = HC.run ? HC.db.trainers.filter(function (t) {
			return HC.run.shown(t) && !(HC.run.tagE2 && HC.run.tagE2(t));
		}) : [];
		var at = list.findIndex(function (t) { return t.key === key; });
		for (var i = at - 1; i >= 0; i--) {
			var got = usable(list[i].key);
			if (got.length) {
				return got;
			}
		}
		var newest = Object.keys(plans).sort(function (a, b) { return ((plans[b] || {}).at || 0) - ((plans[a] || {}).at || 0); });
		for (var j = 0; j < newest.length; j++) {
			var t = usable(newest[j]);
			if (t.length) {
				return t;
			}
		}
		return [];
	}

	function notes(key, text) {
		if (text === undefined) {
			var p = get(key);
			return p ? p.notes : "";
		}
		if (!key) {
			return "";
		}
		var q = get(key) || blank();
		q.notes = String(text);
		put(key, q);
		return q.notes;
	}

	// Forget one fight's plan and notes. Every other fight keeps its own.
	function erase(key) {
		var plans = all();
		delete plans[key];
		HC.store.set(STORE, plans);
	}

	function has(key) {
		var p = get(key);
		return !!(p && (p.order.length || p.team.length || p.notes));
	}

	// Game Order is the default; My Plan only when picked.
	function view() {
		return HC.store.setting("boxView") === "plan" ? "plan" : "game";
	}

	// The old single plan (team and boxes, before plans were per fight).
	if (HC.store.get("plan", undefined) !== undefined) {
		HC.store.set("plan", undefined);
	}

	HC.plan = {
		uid: baseUid, gameMons: gameMons, fightKey: fightKey, resolve: resolve, move: move,
		layout: layout, place: place, setTeam: setTeam, partyUids: partyUids, lastTeam: lastTeam,
		alive: alive, TEAM_MAX: TEAM_MAX, notes: notes, erase: erase, has: has, view: view
	};
})(window.HC);
