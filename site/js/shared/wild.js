/*
 * Wild Pokemon: the odds a place's tables really give under the dupes clause,
 * and Route Scout, which puts a whole encounter table on the Calc as the
 * opponent. The Map and the Calc read the same rows from here.
 *
 *   HC.wild.tables(areaKeys)      the tables at some areas
 *   HC.wild.poolRows(rows, fixed, type) one table's rows, merged, with the dupes clause
 *   HC.wild.rerolled(type)        does the game's dupes clause reroll this table
 *   HC.wild.pick(w)               {place, table, list, time, mons} for HC.state.wild
 *   HC.wild.danger(mons, me, f)   how much of a table can KO your Pokemon
 *   HC.wild.load(w)               open a table on the Calc, on its likeliest mon
 *   HC.wild.panel(me)             the panel beside the Calc's fight
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;

	// Tables where every row is its own sure thing (a gift, a static battle),
	// so there are no odds to share out among the rows left.
	var FIXED = { gift: true, buy: true, trade: true, "static": true };
	// You never fight these, so there is nothing to calc.
	var NO_BATTLE = { gift: true, buy: true, trade: true };
	// The dupes clause here is the player's own rule, so it covers every table.
	function rerolled() {
		return true;
	}

	function dupesOn() {
		return HC.store.setting("dupes") !== false;
	}

	// One table's rows: repeats of a species merged (chances added, every level
	// listed), then the dupes clause applied. With a type the game does not
	// reroll, a dupe is only marked (caught) and the odds stay the game's.
	// A trade offer: what it asks for, when, and the item its Pokemon holds.
	function offer(r) {
		return { wants: r.wants, time: r.time || null, item: r.item || null };
	}

	function poolRows(rows, fixed, type) {
		var merged = [];
		rows.forEach(function (r) {
			var k = r.pokemon || r.species;
			var hit = merged.find(function (m) { return m.key === k; });
			if (hit) {
				hit.chance += r.chance || 0;
				if (hit.levels.indexOf(r.level) < 0) {
					hit.levels.push(r.level);
				}
				// One Pokemon can be offered for two (Kyle's Onix: Kabutops by
				// day, Omastar at night), each its own trade.
				if (r.wants && hit.wants.indexOf(r.wants) < 0) {
					hit.wants.push(r.wants);
					hit.offers.push(offer(r));
				}
			} else {
				merged.push({ key: k, chance: r.chance || 0, levels: [r.level], wants: r.wants ? [r.wants] : [],
					offers: r.wants ? [offer(r)] : [] });
			}
		});
		merged.forEach(function (m) { m.levels.sort(function (a, b) { return a - b; }); });
		merged.sort(function (a, b) { return b.chance - a.chance; });
		if (!dupesOn()) {
			return merged;
		}
		if (fixed) {
			var owned = HC.run.ownedLines();
			merged.forEach(function (m) { m.dupe = owned.has(HC.run.familyRoot(m.key)); });
			return merged;
		}
		return HC.run.dupeOdds(merged, HC.run.ownedLines());
	}

	// The tables at a place, as {id, label, area, rows | times}.
	function tables(areaKeys) {
		var out = [];
		areaKeys.forEach(function (a) {
			var area = HC.db.areasBy.get(a);
			if (!area) {
				return;
			}
			area.pools.forEach(function (pool) {
				var label = (HC.labels.methods[pool.type] || HC.fmt.title(pool.type)) +
					(pool.table === pool.type ? "" : " " + pool.table.slice(pool.type.length + 1));
				var t = { id: a + ":" + pool.table, type: pool.type, label: label, area: a };
				if (Array.isArray(pool.pool)) {
					t.rows = pool.pool;
				} else {
					var keys = Object.keys(pool.pool);
					var same = keys.every(function (k) { return JSON.stringify(pool.pool[k]) === JSON.stringify(pool.pool[keys[0]]); });
					if (same) {
						t.rows = pool.pool[keys[0]] || [];
					} else {
						t.times = keys.map(function (k) { return { key: k, label: HC.labels.times[k] || HC.fmt.title(k), rows: pool.pool[k] }; });
					}
				}
				out.push(t);
			});
		});
		return out;
	}

	function battles(t) {
		return !NO_BATTLE[t.type];
	}

	function tablesAt(p) {
		return tables(p.locations.length ? p.locations : [p.key]).filter(battles);
	}

	/**
	 * The table a saved choice points at. A missing or old choice falls back to
	 * the place's first table and that table's first time of day.
	 *
	 * @return {object|null} null when the place has no wild battles
	 */
	function pick(w) {
		var p = w && HC.db.placesBy.get(w.place);
		var list = p ? tablesAt(p) : [];
		var table = list.find(function (t) { return t.id === w.id; }) || list[0];
		if (!table) {
			return null;
		}
		var time = table.times ? table.times.find(function (t) { return t.key === w.time; }) || table.times[0] : null;
		var rows = time ? time.rows : table.rows;
		return { place: p, table: table, list: list, time: time, mons: poolRows(rows, !!FIXED[table.type], table.type) };
	}

	function top(m) {
		return m.levels[m.levels.length - 1];
	}

	/**
	 * Can this row KO you? It knows what the game gives a wild Pokemon, the last
	 * four moves by its highest level, at DV 15 and the highest roll.
	 *
	 * @return {{ko: boolean, crit: boolean}} on a normal hit, and only on a crit
	 */
	function threat(m, me, field) {
		var foe = HC.mon({ species: m.key, level: top(m), side: "enemy" });
		var out = { ko: false, crit: false };
		HC.state.levelMoves(m.key, top(m)).filter(Boolean).forEach(function (k) {
			var res;
			try {
				res = HC.damage(foe, me, k, field);
			} catch (e) {
				return;
			}
			if (res.category === "status" || res.immune || res.varies || !res.rolls.length) {
				return;
			}
			if (HC.odds.range(res).max >= me.hp) {
				out.ko = true;
			}
			var c = HC.odds.critOnly(res);
			if (c && HC.odds.range(c).max >= me.hp) {
				out.crit = true;
			}
		});
		return out;
	}

	function weight(m) {
		return m.actual != null ? m.actual : m.dupe ? 0 : m.chance;
	}

	/**
	 * How much of a table can KO you. Odds are shares of the table after the
	 * dupes clause, so a line you already have counts for nothing.
	 *
	 * @return {{ko: number, crit: number, rows: Map}} percent on a normal hit,
	 *   percent counting crits too, and each row's threat by species
	 */
	function danger(mons, me, field) {
		var total = 0;
		var ko = 0;
		var crit = 0;
		var rows = new Map();
		mons.forEach(function (m) {
			var t = threat(m, me, field);
			var w = weight(m);
			rows.set(m.key, t);
			total += w;
			ko += t.ko ? w : 0;
			crit += t.ko || t.crit ? w : 0;
		});
		return { ko: total ? ko / total * 100 : 0, crit: total ? crit / total * 100 : 0, rows: rows };
	}

	// Open a table on the Calc, on the likeliest Pokemon you can still meet.
	function load(w) {
		var got = pick(w);
		if (!got || !got.mons.length) {
			return false;
		}
		var m = got.mons.find(function (x) { return !x.dupe; }) || got.mons[0];
		HC.state.setEnemyWild({ place: got.place.key, id: got.table.id, time: got.time ? got.time.key : null }, m.key, top(m));
		return true;
	}

	// The places with something to fight, for the Calc's picker, in run order.
	function places() {
		return HC.db.places.filter(function (p) {
			return tablesAt(p).length;
		}).sort(function (a, b) {
			return HC.townmap.firstRank(a) - HC.townmap.firstRank(b) || a.name.localeCompare(b.name);
		});
	}

	function pct(x, places) {
		return HC.fmt.pct(x / 100, places == null ? 1 : places);
	}

	function chips(items, act, on, extra) {
		return "<div class=\"chips wd-chips\">" + items.map(function (x) {
			return "<button class=\"chip" + (x.key === on ? " on" : "") + "\" data-act=\"" + act + "\" data-k=\"" + esc(x.key) + "\"" + (extra || "") + ">" +
				esc(x.label.toUpperCase()) + "</button>";
		}).join("") + "</div>";
	}

	function tile(m, d) {
		var odds = m.dupe ? "DUPE" : pct(m.actual != null ? m.actual : m.chance, 0);
		var on = m.key === HC.state.enemy.species;
		var t = d ? d.rows.get(m.key) : null;
		var cls = "et-mon" + (on ? " act" : "") + (m.dupe ? " dead" : "") + (t && t.ko ? " wd-ko" : t && t.crit ? " wd-crit" : "");
		var why = t && t.ko ? "\nCan KO you." : t && t.crit ? "\nCan KO you on a crit." : "";
		var level = m.levels.length > 1 ? m.levels[0] + "-" + top(m) : top(m);
		return "<div class=\"et-slot\"><button class=\"" + cls + "\" data-act=\"scoutmon\" data-key=\"" + esc(m.key) + "\" data-level=\"" + top(m) + "\" title=\"" +
			esc(HC.fmt.species(m.key) + " Lv " + level + (HC.fmt.genderOdds(m.key) ? "\n" + HC.fmt.genderOdds(m.key) : "") + why) + "\" aria-label=\"" + esc(HC.fmt.species(m.key)) + "\">" +
			HC.dom.sprite(m.key, "sprite") + "<span class=\"et-lv\">" + level + "</span></button>" +
			"<span class=\"wd-odds\">" + esc(odds) + "</span></div>";
	}

	// What the wild Pokemon on screen can be holding. data.json has no catch
	// rates, so there are no catch odds to show.
	function catchBox() {
		var foe = HC.state.mon("enemy");
		if (!foe) {
			return "";
		}
		var held = (foe.species.held || []).map(function (h) { return HC.dom.itemLink(h[0]) + " " + esc(pct(h[1] * 100, 0)); }).join(", ");
		return "<p class=\"faint\">Wild DVs are random, so its HP here is the highest it can have. " +
			(held ? "It can hold " + held + "." : "It holds nothing.") + "</p>";
	}

	function dangerLine(d, me) {
		var extra = d.crit > d.ko + 0.05 ? " <span class=\"faint\">(" + pct(d.crit, 0) + " with a crit)</span>" : "";
		return "<p class=\"wd-danger" + (d.ko > 0 ? " bad" : "") + "\"><b>" + pct(d.ko, 0) + "</b> of encounters here can KO you from " + me.hp + " HP" + extra + "</p>";
	}

	function panel(me) {
		var w = HC.state.wild;
		var got = w ? pick(w) : null;
		if (!got) {
			return "<div class=\"eteams\"><p class=\"faint\">Pick a trainer above, or a place under WILD on the Map.</p>" + catchBox(me, null) + "</div>";
		}
		var d = me ? danger(got.mons, me, HC.state.fieldFor()) : null;
		var many = new Set(got.list.map(function (t) { return t.area; })).size > 1;
		var bar = got.list.length > 1 ? chips(got.list.map(function (t) {
			return { key: t.id, label: (many ? HC.fmt.title(t.area) + " " : "") + t.label };
		}), "scouttable", got.table.id) : "";
		var times = got.table.times ? chips(got.table.times, "scouttime", got.time.key) : "";
		return "<div class=\"eteams wd\"><p class=\"et-set\">ROUTE SCOUT</p><p class=\"et-head\">" +
			HC.dom.link("#/area/" + got.place.key, esc(got.place.name.toUpperCase())) + " · " + esc(got.table.label.toUpperCase()) + "</p>" +
			bar + times + (d ? dangerLine(d, me) : "") +
			"<div class=\"et-row wd-row\">" + got.mons.map(function (m) { return tile(m, d); }).join("") + "</div>" +
			catchBox(me, got.table) + "</div>";
	}

	// Sorted levels as text, runs collapsed: [30..34] -> "30-34", [5, 7] -> "5, 7".
	// A surfing slot arrives at its table level +0 to +4 (Beta 1.2.3 data).
	function levelText(levels) {
		var out = [];
		levels.forEach(function (v) {
			var last = out[out.length - 1];
			if (last && v === last[1] + 1) {
				last[1] = v;
			} else {
				out.push([v, v]);
			}
		});
		return out.map(function (r) { return r[0] === r[1] ? String(r[0]) : r[0] + "-" + r[1]; }).join(", ");
	}

	HC.wild = { FIXED: FIXED, levelText: levelText, NO_BATTLE: NO_BATTLE, dupesOn: dupesOn, rerolled: rerolled, poolRows: poolRows, tables: tables, tablesAt: tablesAt,
		pick: pick, catchBox: catchBox, top: top, threat: threat, danger: danger, load: load, places: places, panel: panel };
})(window.HC);
