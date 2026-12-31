/*
 * Fight history: every trainer you beat, with the team you brought.
 *
 * The live link files one record per win under "vs-records" (js/live/bridge.js):
 *   {trainer, pokemon, badges, level_cap, runner, patch, at}
 * pokemon is in send-out order, so the first one is the lead. A fight that
 * matched no trainer is kept in the save but left out here. at is missing on
 * records from before it was added.
 *
 *   HC.history.forTrainer(key)   that trainer's wins, newest first (a tag
 *                                battle's: both halves are its lead's)
 *   HC.history.counts(fights)    {total, leads, brings}, each [{species, n}], most used first
 *   HC.history.usage(species)    the fights it came to, in run order
 *   HC.history.key(r)            what makes two records the same fight
 *   HC.history.drop(i, k, at)    delete one win
 *   HC.history.clearTrainer(key) delete every win against that trainer
 *   HC.history.panel(key, every) the block on a trainer's page
 *
 * all() hands out copies with i, the record's place in the saved list, so a
 * delete can find it. i is never saved.
 */
(function (HC) {
	"use strict";

	var MAX_TEAMS = 20;

	function all() {
		var out = [];
		HC.store.get("vs-records", []).forEach(function (r, i) {
			if (r && r.trainer && Array.isArray(r.pokemon) && r.pokemon.length) {
				out.push(Object.assign({}, r, { i: i }));
			}
		});
		return out;
	}

	// The live link skips a record it already has by this (js/live/bridge.js).
	function key(r) {
		return [r.class, r.trainer_id, r.badges, r.level_cap, (r.pokemon || []).join(",")].join("|");
	}

	// The battle a record or a key is filed under: a tag battle's lead for
	// either half (the live link files a tag win under its lead, enemy 1).
	function battleKey(key) {
		return HC.run && HC.run.fightKey ? HC.run.fightKey(key) : key;
	}

	function forTrainer(key) {
		var k = battleKey(key);
		return all().filter(function (r) { return battleKey(r.trainer) === k; }).reverse();
	}

	function sorted(map) {
		return Array.from(map.keys()).map(function (k) {
			return { species: k, n: map.get(k) };
		}).sort(function (a, b) { return b.n - a.n; });
	}

	function counts(fights) {
		var firstOut = new Map();
		var onTeam = new Map();
		fights.forEach(function (f) {
			firstOut.set(f.pokemon[0], (firstOut.get(f.pokemon[0]) || 0) + 1);
			new Set(f.pokemon).forEach(function (s) {
				onTeam.set(s, (onTeam.get(s) || 0) + 1);
			});
		});
		return { total: fights.length, leads: sorted(firstOut), brings: sorted(onTeam) };
	}

	function usage(species) {
		var byTrainer = new Map();
		all().forEach(function (r) {
			var k = battleKey(r.trainer);
			if (!byTrainer.has(k)) {
				byTrainer.set(k, []);
			}
			byTrainer.get(k).push(r);
		});
		var out = [];
		HC.db.trainers.forEach(function (t) {
			// A tag battle counts once, under its lead.
			if (HC.run && HC.run.tagE2 && HC.run.tagE2(t)) {
				return;
			}
			var fights = byTrainer.get(t.key) || [];
			var c = counts(fights);
			var used = c.brings.find(function (b) { return b.species === species; });
			if (used) {
				var led = c.leads.find(function (b) { return b.species === species; });
				out.push({ trainer: t, n: used.n, led: led ? led.n : 0, total: c.total });
			}
		});
		return out;
	}

	function clear() {
		HC.store.set("vs-records", []);
		HC.state.emit("history");
	}

	function sameAt(r, at) {
		return (r.at || null) === (at || null);
	}

	// i is where the page saw it. If the list has moved since (a win came in
	// or another was deleted), the record is found by its key and time instead.
	// Nothing is removed when neither matches.
	function drop(i, k, at) {
		var records = HC.store.get("vs-records", []);
		var r = records[i];
		if (!r || key(r) !== k || !sameAt(r, at)) {
			i = records.findIndex(function (x) { return x && key(x) === k && sameAt(x, at); });
		}
		if (i < 0 || i == null) {
			return false;
		}
		records = records.slice();
		records.splice(i, 1);
		HC.store.set("vs-records", records);
		HC.state.emit("history");
		return true;
	}

	function clearTrainer(trainer) {
		var records = HC.store.get("vs-records", []);
		var k = battleKey(trainer);
		var kept = records.filter(function (r) { return !r || battleKey(r.trainer) !== k; });
		if (kept.length === records.length) {
			return 0;
		}
		HC.store.set("vs-records", kept);
		HC.state.emit("history");
		return records.length - kept.length;
	}

	// ------------------------------------------------------------ the page

	var esc = function (s) { return HC.dom.esc(s); };

	function tile(species, label) {
		return "<span class=\"hist-mon\">" + HC.dom.link("#/dex/pokemon/" + species, HC.dom.sprite(species, "sprite small")) +
			(label ? "<span class=\"hist-pct\">" + esc(label) + "</span>" : "") + "</span>";
	}

	function tiles(list, total) {
		return "<div class=\"hist-row\">" + list.map(function (b) {
			return tile(b.species, Math.round(b.n * 100 / total) + "%");
		}).join("") + "</div>";
	}

	// The build it was won on stays in the title: it is the ROM's own name, not words.
	function pastTeam(f, trainer) {
		var bits = [];
		if (f.at) {
			bits.push(new Date(f.at).toLocaleDateString());
		}
		if (f.badges != null) {
			bits.push(f.badges + (f.badges === 1 ? " badge" : " badges"));
		}
		if (f.level_cap) {
			bits.push("cap " + f.level_cap);
		}
		if (f.runner && f.runner !== "you") {
			bits.push(f.runner);
		}
		var x = "<button class=\"btn quiet danger hist-erase\" data-act=\"dropfight\" data-i=\"" + f.i + "\" data-k=\"" + esc(key(f)) + "\" data-at=\"" + (f.at || "") +
			"\" data-key=\"" + esc(trainer) + "\" title=\"Erase this win\" aria-label=\"Erase this win\">ERASE</button>";
		return "<div class=\"hist-team\"" + (f.patch ? " title=\"" + esc(f.patch) + "\"" : "") + "><p class=\"faint\">" + esc(bits.join(" · ")) + x + "</p>" +
			"<div class=\"hist-row\">" + f.pokemon.map(function (s) { return tile(s); }).join("") + "</div></div>";
	}

	// every: list all the past teams, not just the newest MAX_TEAMS.
	function panel(trainer, every) {
		var fights = forTrainer(trainer);
		if (!fights.length) {
			return HC.live ? "<div class=\"frame dark hist\"><p class=\"frame-title\">YOUR HISTORY</p>" +
				"<p class=\"faint\">No wins logged yet. With Live on, every trainer you beat is saved here with the team you brought.</p></div>" : "";
		}
		var c = counts(fights);
		return "<div class=\"frame dark hist\"><p class=\"frame-title\">YOUR HISTORY <span class=\"faint\">" + c.total + " win" + (c.total === 1 ? "" : "s") + "</span></p>" +
			"<h3 class=\"bv-head\">COMMON LEADS</h3>" + tiles(c.leads.slice(0, 7), c.total) +
			"<h3 class=\"bv-head\">COMMON POKEMON</h3>" + tiles(c.brings.slice(0, 21), c.total) +
			"<h3 class=\"bv-head\">PAST TEAMS</h3>" + (every ? fights : fights.slice(0, MAX_TEAMS)).map(function (f) {
				return pastTeam(f, trainer);
			}).join("") +
			"<div class=\"mb-actions\">" + (fights.length > MAX_TEAMS ? "<button class=\"btn quiet\" data-act=\"showallfights\" data-key=\"" + esc(trainer) + "\">" +
				(every ? "SHOW THE NEWEST " + MAX_TEAMS : "SHOW ALL " + fights.length) + "</button>" : "") +
			"<button class=\"btn quiet danger\" data-act=\"clearfights\" data-key=\"" + esc(trainer) + "\">CLEAR THIS TRAINER'S HISTORY</button></div></div>";
	}

	HC.history = { MAX_TEAMS: MAX_TEAMS, all: all, key: key, forTrainer: forTrainer, counts: counts, usage: usage, clear: clear,
		drop: drop, clearTrainer: clearTrainer, panel: panel };
})(window.HC);
