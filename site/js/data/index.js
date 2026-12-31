/*
 * HC.db: lookups over the game data.
 *
 * The data is site/data/data.json, the game's own file, turned into the
 * calc's shape by CN_translate (js/data/translate.js) on every load. Built
 * once by HC.db.load(). Everything else reads game data through here.
 */
(function (HC) {
	"use strict";

	function byKey(list) {
		var m = new Map();
		list.forEach(function (x) { m.set(x.key, x); });
		return m;
	}

	function load(raw) {
		if (!raw) {
			throw new Error("The game data is missing: data/data.json did not load.");
		}
		var db = {
			raw: raw,
			game: raw.game,
			credit: raw.credit,
			starters: raw.starters || [],
			report: raw.report || { counts: {}, warnings: [] },
			release: raw.release,
			beta: raw.beta,
			rules: raw.rules,
			weather: raw.weather || [],
			legs: raw.legs,
			species: raw.species,
			moves: raw.moves,
			items: raw.items,
			trainers: raw.trainers,
			// partners / partnersBy / tagOf: see below.
			// Fights as they were before a release changed them. Only the
			// Trainers page's Extra tab lists them; they are in trainersBy, so
			// they open and load, and in nothing that walks the run.
			extraTrainers: raw.extraTrainers || [],
			areas: raw.areas,
			places: raw.places,
			sources: raw.sources,
			eggs: raw.eggs || [],
			trainerAi: window.CN_AI_DOC || null,
			types: raw.types.map(function (t) { return t.key; }),
			chart: raw.chart,
			foresight: raw.foresight,
			badges: raw.badges,
			growth: raw.growth
		};
		db.speciesBy = byKey(raw.species);
		db.movesBy = byKey(raw.moves);
		db.itemsBy = byKey(raw.items);
		db.trainersBy = byKey(raw.trainers.concat(raw.extraTrainers || []));
		// Tag (2v2) partners: the trainer who fights beside you in a tag battle.
		// Never a fight, so never in trainers; only ever shown as your ally.
		db.partners = raw.partners || [];
		db.partnersBy = byKey(db.partners);
		/**
		 * The tag battle a fight is half of, or null. Both enemies of a tag
		 * battle carry the same `tag`; e1 (the lead, the loadtrainer one) is the
		 * battle's identity, e2 is fought beside it. Null too when either half
		 * is missing, so a half-filtered data set reads as plain fights.
		 *
		 * @param {string|object} key a trainer key or a trainer
		 * @return {object|null} {lead, e1, e2, partner, role, map, script}
		 */
		db.tagOf = function (key) {
			var t = typeof key === "string" ? db.trainersBy.get(key) : key;
			var g = t && t.tag;
			if (!g || !Array.isArray(g.enemies) || g.enemies.length !== 2) {
				return null;
			}
			var e1 = db.trainersBy.get(g.enemies[0]);
			var e2 = db.trainersBy.get(g.enemies[1]);
			if (!e1 || !e2) {
				return null;
			}
			return {
				lead: db.trainersBy.get(g.lead) || e1, e1: e1, e2: e2,
				partner: db.partnersBy.get(g.partner) || null,
				role: g.role, map: g.map || "", script: g.script || ""
			};
		};
		db.areasBy = byKey(raw.areas);
		db.placesBy = byKey(raw.places);
		db.legsBy = byKey(raw.legs);
		db.special = new Set(raw.types.filter(function (t) { return t.special; })
			.map(function (t) { return t.key; }));

		db.speciesByDex = new Map();
		db.speciesByIdx = new Map();
		raw.species.forEach(function (s) {
			if (!db.speciesByDex.has(s.dex)) {
				db.speciesByDex.set(s.dex, s);
			}
			db.speciesByIdx.set(s.idx, s);
		});
		db.movesById = new Map();
		raw.moves.forEach(function (m) {
			if (m.id) {
				db.movesById.set(m.id, m);
			}
		});
		db.placesById = new Map();
		db.placeOfArea = new Map();
		raw.places.forEach(function (p) {
			if (p.id != null && !db.placesById.has(p.id)) {
				db.placesById.set(p.id, p);
			}
			(p.locations || []).forEach(function (a) { db.placeOfArea.set(a, p); });
		});
		db.legOrder = new Map();
		raw.legs.forEach(function (l, i) { db.legOrder.set(l.key, i); });
		db.legBySplit = new Map();
		raw.legs.forEach(function (l) {
			if (l.id != null) {
				db.legBySplit.set(l.id, l);
			}
		});

		// Which species learn each move, for the move pages.
		db.learners = new Map();
		raw.species.forEach(function (s) {
			var add = function (move, how) {
				if (!db.learners.has(move)) {
					db.learners.set(move, []);
				}
				db.learners.get(move).push({ species: s.key, how: how });
			};
			s.learn.forEach(function (r) { add(r[1], "Lv " + r[0]); });
			(s.tm || []).forEach(function (m) { add(m, "TM/HM"); });
			(s.tutor || []).forEach(function (m) { add(m, "Tutor"); });
		});

		// Where each species can be met in the wild. foundAt is the areas; foundIn
		// is every table, {area, table, type, time, times}. A table that differs by
		// time of day and has it only at some of them names them: time is the first,
		// to open on, and times is all of them. An area can hold two tables of one
		// type (Lavender Town), so pool.table is what tells them apart: the type,
		// then type-2.
		db.foundAt = new Map();
		db.foundIn = new Map();
		function has(rows, key) {
			return rows.some(function (r) { return (r.pokemon || r.species) === key; });
		}
		raw.areas.forEach(function (a) {
			var counts = {};
			a.pools.forEach(function (pool) {
				counts[pool.type] = (counts[pool.type] || 0) + 1;
				pool.table = pool.type + (counts[pool.type] > 1 ? "-" + counts[pool.type] : "");
				var timed = Array.isArray(pool.pool) ? [] : Object.keys(pool.pool);
				var seen = new Set();
				var rows = Array.isArray(pool.pool) ? pool.pool :
					[].concat.apply([], Object.keys(pool.pool).map(function (k) { return pool.pool[k]; }));
				rows.forEach(function (r) {
					var key = r.pokemon || r.species;
					if (!key) {
						return;
					}
					if (!db.foundAt.has(key)) {
						db.foundAt.set(key, new Set());
					}
					db.foundAt.get(key).add(a.key);
					if (seen.has(key)) {
						return;
					}
					seen.add(key);
					var at = timed.filter(function (k) { return has(pool.pool[k], key); });
					var some = at.length < timed.length;
					if (!db.foundIn.has(key)) {
						db.foundIn.set(key, []);
					}
					db.foundIn.get(key).push({ area: a.key, table: pool.table, type: pool.type, time: some ? at[0] : null, times: some ? at : null });
				});
			});
		});

		HC.db = db;
		HC.db.load = load;
		HC.db.fetch = fetchData;
		return db;
	}

	// The ROM's type chart, one attacker against one defender type, in tenths.
	// Several rows can match a dual-typed target; matchup() multiplies them.
	function matchup(attack, defend, identified) {
		var db = HC.db;
		var m = 10;
		var end = identified ? db.foresight : db.chart.length;
		for (var i = 0; i < end; i++) {
			var r = db.chart[i];
			if (r[0] === attack && r[1] === defend) {
				m = m * r[2] / 10;
			}
		}
		return m / 10;
	}

	/**
	 * Read data.json and build HC.db from it.
	 *
	 * @param {function} done called with null, or with an Error whose message
	 *   says what is wrong with the file in plain words
	 */
	function fetchData(done) {
		var url = "data/data.json";
		var fail = function (why) { done(new Error(why)); };
		var xhr = new XMLHttpRequest();
		xhr.open("GET", url + "?t=" + Date.now(), true);
		xhr.onerror = function () {
			fail("Could not read " + url + ". Start the calc with the Start Calc file in its folder, not by opening index.html.");
		};
		xhr.onload = function () {
			if (xhr.status && (xhr.status < 200 || xhr.status >= 300)) {
				fail("Could not read " + url + " (the server answered " + xhr.status + "). Is the file in site/data?");
				return;
			}
			var json;
			try {
				json = JSON.parse(xhr.responseText);
			} catch (e) {
				fail(url + " is not valid JSON: " + e.message);
				return;
			}
			try {
				var got = window.CN_translate(json, window.CN_SUPPLEMENT, window.CN_MOVE_EFFECTS);
				if (!got.data.species.length || !got.data.moves.length) {
					fail(url + " has no Pokemon or no moves in it. Is it the right file?");
					return;
				}
				got.data.report = got.report;
				itemIds(got.data);
				load(got.data);
			} catch (e2) {
				fail("The calc could not use " + url + ": " + e2.message);
				return;
			}
			done(null);
		};
		xhr.send();
	}

	// The game's item numbers (Crystal's own), which the live link reads.
	function itemIds(data) {
		var ids = window.CN_ITEM_IDS || {};
		var by = {};
		Object.keys(ids).forEach(function (id) { by[ids[id]] = Number(id); });
		data.items.forEach(function (it) {
			if (by[it.key] != null) {
				it.id = by[it.key];
			}
		});
	}

	HC.db = { load: load, fetch: fetchData };
	HC.matchup = matchup;
})(window.HC);
