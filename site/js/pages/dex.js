/*
 * The Pokedex: Pokemon by dex number, Moves A-Z, Items A-Z and the type
 * chart, each with a page per entry.
 *
 *   #/dex                 Pokemon list      #/dex/pokemon/<key>
 *   #/dex/moves           Move list         #/dex/move/<key>
 *   #/dex/items           Item list         #/dex/item/<key>
 *   #/dex/types           Type chart
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;
	var link = HC.dom.link;
	var STATS = ["HP", "ATK", "DEF", "SPA", "SPD", "SPE"];

	var view = { type: "" };

	function subnav(on) {
		var tabs = [["pokemon", "#/dex", "POKEMON"], ["moves", "#/dex/moves", "MOVES A-Z"],
			["items", "#/dex/items", "ITEMS A-Z"], ["types", "#/dex/types", "TYPES"]];
		return "<nav class=\"subnav\" aria-label=\"Dex\">" + tabs.map(function (t) {
			return "<a class=\"chip" + (t[0] === on ? " on" : "") + "\" href=\"" + t[1] + "\">" + t[2] + "</a>";
		}).join("") + "</nav>";
	}

	function category(m) {
		if (m.fixed) {
			return "fixed";
		}
		if (!m.power && m.effect !== "EFFECT_HIDDEN_POWER") {
			return "status";
		}
		return HC.db.special.has(m.type) ? "special" : "physical";
	}

	function typeChips(on) {
		return "<div class=\"chips type-chips\">" + ["", ].concat(HC.db.types.filter(function (t) {
			return t !== "curse" && t !== "unknown" && t !== "bird";
		})).map(function (t) {
			return "<button class=\"chip" + (t === on ? " on" : "") + "\" data-act=\"type\" data-type=\"" +
				esc(t) + "\">" + (t ? esc(t.toUpperCase()) : "ALL") + "</button>";
		}).join("") + "</div>";
	}

	// ------------------------------------------------------------ Pokemon

	function bst(s) {
		return s.base.reduce(function (a, b) { return a + b; }, 0);
	}

	function pokemonList() {
		var rows = HC.db.species.slice().sort(function (a, b) {
			return a.dex - b.dex || a.key.localeCompare(b.key);
		}).map(function (s) {
			var hay = (s.name + " " + s.key + " " + s.types.join(" ") + " " + s.dex).toLowerCase();
			return "<a class=\"dex-row\" href=\"#/dex/pokemon/" + esc(s.key) + "\" data-hay=\"" + esc(hay) +
				"\" data-types=\"" + esc(s.types.join(" ")) + "\">" +
				"<span class=\"dex-no faint\">" + HC.fmt.dex(s.dex) + "</span>" +
				HC.dom.sprite(s.key, "sprite small") +
				"<span class=\"dex-name\">" + esc(s.name) + "</span>" +
				"<span class=\"dex-types\">" + uniq(s.types).map(HC.dom.typeTag).join("") + "</span>" +
				"<span class=\"dex-bst faint\">" + bst(s) + "</span></a>";
		}).join("");
		return "<h1>Dex</h1>" + subnav("pokemon") +
			"<div class=\"dex-tools\">" + typeChips(view.type) + "</div>" +
			"<div class=\"frame dark dex-list\" id=\"dex-list\">" + rows + "</div>";
	}

	function uniq(a) {
		return a.filter(function (x, i) { return a.indexOf(x) === i; });
	}

	function applyListFilter(root) {
		var shown = 0;
		HC.dom.qsa("[data-hay]", root).forEach(function (el) {
			var ok = (!view.type || (" " + (el.getAttribute("data-types") || "") + " ").indexOf(" " + view.type + " ") >= 0);
			el.classList.toggle("hidden", !ok);
			shown += ok ? 1 : 0;
		});
		return shown;
	}

	// Bars run red to bright green as a stat rises, in steps of 20 from 40.
	function statTier(v) {
		return v < 40 ? 0 : v < 60 ? 1 : v < 80 ? 2 : v < 100 ? 3 : v < 120 ? 4 : 5;
	}

	function statBars(s) {
		return s.base.map(function (v, i) {
			return "<div class=\"stat-row\"><b>" + STATS[i] + "</b><span>" + v + "</span>" +
				"<span class=\"bar\"><i class=\"st" + statTier(v) + "\" style=\"width:" + Math.min(100, v / 1.6) + "%\"></i></span></div>";
		}).join("") + "<div class=\"stat-row\"><b>TOTAL</b><span>" + bst(s) + "</span><span></span></div>";
	}

	function evoText(e) {
		var how = e.how;
		if (how === "level") {
			return "Lv " + e.level;
		}
		if (how === "item") {
			return HC.fmt.item(e.item);
		}
		if (how === "trade") {
			return "Trade" + (e.trade_item ? " with " + HC.fmt.item(e.trade_item) : "");
		}
		if (how === "happiness") {
			return "Happiness" + (e.time ? " (" + e.time + ")" : "");
		}
		if (how === "stat") {
			return "Lv " + (e.level || "") + " " + (e.stat || "");
		}
		return HC.fmt.title(String(how));
	}

	// The whole evolution tree around a species, root first, each with how it
	// is reached and the species it comes from.
	function familySteps(s) {
		var into = new Map();
		HC.db.species.forEach(function (p) {
			(p.evos || []).forEach(function (e) { into.set(e.to, { from: p.key, e: e }); });
		});
		var root = s.key;
		while (into.has(root)) {
			root = into.get(root).from;
		}
		var steps = [];
		(function walk(key, depth) {
			var sp = HC.db.speciesBy.get(key);
			steps.push({ key: key, depth: depth, how: depth ? evoText(into.get(key).e) : "", from: depth ? into.get(key).from : null });
			((sp && sp.evos) || []).forEach(function (e) { walk(e.to, depth + 1); });
		})(root, 0);
		return steps;
	}

	function family(s) {
		var steps = familySteps(s);
		if (steps.length < 2) {
			return "<p class=\"faint\">Does not evolve.</p>";
		}
		return "<div class=\"evo\">" + steps.map(function (st) {
			return "<a class=\"evo-step" + (st.key === s.key ? " on" : "") + "\" style=\"--d:" + st.depth +
				"\" href=\"#/dex/pokemon/" + esc(st.key) + "\">" + HC.dom.sprite(st.key, "sprite small") +
				"<span>" + esc(HC.fmt.species(st.key)) + "</span>" +
				(st.how ? "<span class=\"faint\">" + esc(st.how) + "</span>" : "") + "</a>";
		}).join("") + "</div>";
	}

	// The Pokedex page from the ROM: kind, height, weight and the two pages of text.
	function dexEntry(s) {
		var e = s.entry;
		if (!e || !e.text) {
			return "";
		}
		return "<div class=\"dex-entry\"><p class=\"frame-title\">POKEDEX</p>" +
			"<dl class=\"facts\">" + (e.kind ? "<dt>Kind</dt><dd>" + esc(e.kind) + " Pokemon</dd>" : "") +
			(e.height ? "<dt>Height</dt><dd>" + esc(e.height) + "</dd>" : "") +
			(e.weight ? "<dt>Weight</dt><dd>" + esc(e.weight) + "</dd>" : "") + "</dl>" +
			"<div class=\"textbox\">" + esc(e.text) + "</div></div>";
	}

	// Include ancestors and descendants, excluding sibling branches.
	function evoMoveRows(s) {
		var steps = familySteps(s);
		var parent = new Map(steps.map(function (st) { return [st.key, st.from]; }));
		var before = [];
		for (var k = parent.get(s.key); k; k = parent.get(k)) {
			before.unshift(k);
		}
		var after = [];
		(function down(key) {
			var sp = HC.db.speciesBy.get(key);
			((sp && sp.evos) || []).forEach(function (e) {
				if (after.indexOf(e.to) < 0) {
					after.push(e.to);
					down(e.to);
				}
			});
		})(s.key);
		var line = before.concat([s.key], after);
		var moves = new Map();
		function getRow(move) {
			if (!moves.has(move)) {
				moves.set(move, { move: move, first: Infinity, stages: line.map(function () {
					return { levels: [], machine: false };
				}) });
			}
			return moves.get(move);
		}
		line.forEach(function (key, i) {
			var stage = HC.db.speciesBy.get(key);
			stage.learn.forEach(function (entry) {
				var row = getRow(entry[1]);
				var levels = row.stages[i].levels;
				if (levels.indexOf(entry[0]) < 0) {
					levels.push(entry[0]);
				}
				row.first = Math.min(row.first, entry[0]);
			});
			(stage.tm || []).concat(stage.tutor || []).forEach(function (move) {
				getRow(move).stages[i].machine = true;
			});
		});
		var rows = Array.from(moves.values()).sort(function (a, b) {
			return a.first === b.first ? a.move.localeCompare(b.move) : a.first - b.first;
		});
		return { line: line, rows: rows };
	}

	// Level-up moves and machine moves, a box each. A move learned both ways is in both.
	function evoMoves(s) {
		var r = evoMoveRows(s);
		var slot = function (row) { return HC.db.movesBy.get(row.move).tm || ""; };
		var level = r.rows.filter(function (row) { return row.first !== Infinity; });
		var machine = r.rows.filter(function (row) {
			return row.stages.some(function (stage) { return stage.machine; });
		}).sort(function (a, b) { return slot(a).localeCompare(slot(b)) || a.move.localeCompare(b.move); });
		return moveBox("LEVEL-UP MOVES", s, r.line, level, function (stage) {
			return stage.levels.length ? "Lv " + stage.levels.join(", ") : "";
		}) + moveBox("TM AND HM MOVES", s, r.line, machine, function (stage, move) {
			return stage.machine ? machineTag(move) : "";
		});
	}

	function moveBox(title, s, line, rows, cell) {
		var here = function (i) { return line[i] === s.key ? ' class="here"' : ''; };
		var head = line.map(function (key, i) {
			return '<th scope="col"' + here(i) + '>' + esc(HC.fmt.species(key)) + '</th>';
		}).join("");
		var body = rows.map(function (row) {
			var move = HC.db.movesBy.get(row.move);
			return '<tr><td>' + link("#/dex/move/" + row.move, esc(HC.fmt.move(row.move))) + '</td>' +
				row.stages.map(function (stage, i) {
					return '<td' + here(i) + '>' + (cell(stage, move) || '<span class="faint">–</span>') + '</td>';
				}).join("") + '</tr>';
		}).join("");
		return '<div class="frame dark evo-moves"><p class="frame-title">' + title + '</p>' + (rows.length ?
			'<div class="table-wrap"><table class="grid"><thead><tr><th scope="col">Move</th>' + head +
			'</tr></thead><tbody>' + body + '</tbody></table></div>' : '<p class="faint">None.</p>') + '</div>';
	}

	// The TM, HM or tutor tag for a move, from its slot label (TM05, HM01, MT02).
	function machineTag(m) {
		var l = m.tm || "";
		var kind = l.indexOf("HM") === 0 ? "hm" : l.indexOf("MT") === 0 ? "tutor" : "tm";
		return "<span class=\"mtag " + kind + "\">" + esc(kind === "tutor" ? "TUTOR" : l || "TM") + "</span>";
	}

	function encounterLink(f, name) {
		var owner = HC.db.placeOfArea.get(f.area);
		var area = owner && owner.key !== f.area ? HC.fmt.title(f.area) : "";
		var label = HC.labels.methods[f.type] || HC.fmt.title(f.type);
		var times = (f.times || []).map(function (k) { return HC.labels.times[k] || HC.fmt.title(k); });
		return link("#/area/" + f.area + "/" + f.table + (f.time ? "/" + f.time : ""),
			(name ? esc(name) : "") + (area ? ' <span class="faint">' + esc(area) + '</span>' : "") +
			' <span class="cat">' + esc(label.toUpperCase()) + '</span>' +
			(times.length ? ' <span class="faint">' + esc(times.join(", ")) + '</span>' : ""));
	}

	function locations(s) {
		var places = new Map();
		(HC.db.foundIn.get(s.key) || []).forEach(function (f) {
			var name = HC.fmt.place(f.area);
			if (!places.has(name)) {
				places.set(name, []);
			}
			places.get(name).push(f);
		});
		var items = [];
		places.forEach(function (tables, name) {
			if (tables.length === 1) {
				items.push("<li>" + encounterLink(tables[0], name) + "</li>");
			} else {
				items.push("<li><details><summary>" + esc(name) + ' <span class="faint">' + tables.length +
					" tables</span></summary>" + tables.map(function (f) { return encounterLink(f); }).join("") + "</details></li>");
			}
		});
		return '<div class="frame dark dex-locations"><p class="frame-title">WHERE TO FIND</p>' +
			(items.length ? '<ul class="menu">' + items.join("") + '</ul>' : '<p class="faint">Not found in the wild.</p>') + '</div>';
	}

	function genderText(g) {
		var map = { f0: "Always male", f100: "Always female", unknown: "No gender", "f12.5": "12.5% female",
			f25: "25% female", f50: "50% female", f75: "75% female" };
		return map[g] || HC.fmt.title(g || "");
	}

	function pokemonPage(m) {
		var s = HC.db.speciesBy.get(m[1]);
		if (!s) {
			return "<div class=\"textbox\">No Pokemon called " + esc(m[1]) + ".</div>";
		}
		var list = HC.db.species.slice().sort(function (a, b) { return a.dex - b.dex || a.key.localeCompare(b.key); });
		var i = list.indexOf(s);
		var prev = list[i - 1];
		var next = list[i + 1];
		var brought = HC.history.usage(s.key);
		var held = (s.held || []).map(function (h) {
			return HC.dom.itemLink(h[0]) + " <span class=\"faint\">" +
				HC.fmt.pct(h[1]) + "</span>";
		}).join(", ");
		return subnav("pokemon") +
			"<div class=\"pager\">" + (prev ? link("#/dex/pokemon/" + prev.key, "◀ " + esc(prev.name)) : "<span></span>") +
			(next ? link("#/dex/pokemon/" + next.key, esc(next.name) + " ▶") : "") + "</div>" +
			"<div class=\"mon-head\">" +
			"<div class=\"frame mon-card\">" +
			"<div class=\"mon-pics\"><img class=\"pixel big\" src=\"" + esc(HC.dom.pokemonImg(s.key)) + "\" alt=\"" +
			esc(s.name) + "\"></div>" +
			"<p class=\"faint\">" + HC.fmt.dex(s.dex) + "</p><h1>" + esc(s.name) + "</h1>" +
			"<p>" + uniq(s.types).map(HC.dom.typeTag).join(" ") + "</p>" +
			"<dl class=\"facts\"><dt>Gender</dt><dd>" + esc(genderText(s.gender)) + "</dd>" +
			"<dt>Base exp</dt><dd>" + s.exp + "</dd>" +
			(held ? "<dt>Wild item</dt><dd>" + held + "</dd>" : "") + "</dl>" +
			"<p class=\"shiny\"><img class=\"pixel\" src=\"" + esc(HC.dom.pokemonImg(s.key, true)) + "\" alt=\"" + esc(s.name) +
			", shiny\" width=\"32\" height=\"32\"><span class=\"faint\">Shiny</span></p></div>" +
			"<div class=\"frame dark\"><p class=\"frame-title\">BASE STATS</p>" + statBars(s) + dexEntry(s) + "</div>" +
			"</div>" +
			"<div class=\"frame dark\"><p class=\"frame-title\">EVOLUTION</p>" + family(s) + "</div>" +
			'<div class="two dex-details">' + evoMoves(s) + '</div>' + locations(s) +
			(brought.length ? "<div class=\"frame dark\"><p class=\"frame-title\">YOU BROUGHT IT TO</p><ul class=\"menu compact\">" +
				brought.map(function (b) {
					return "<li>" + link("#/trainer/" + b.trainer.key, esc(HC.fmt.trainer(b.trainer)) + " <span class=\"faint\">" + b.n + " of " + b.total +
						" win" + (b.total === 1 ? "" : "s") + (b.led ? ", led " + b.led : "") + "</span>") + "</li>";
				}).join("") + "</ul></div>" : "");
	}

	// ------------------------------------------------------------ moves

	function movesList() {
		var rows = HC.db.moves.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (m) {
			var hay = (m.name + " " + m.type + " " + category(m) + " " + (m.text || "")).toLowerCase();
			return "<tr data-hay=\"" + esc(hay) + "\" data-types=\"" + esc(m.type) + "\"><td>" +
				link("#/dex/move/" + m.key, esc(m.name)) + "</td><td>" + HC.dom.typeTag(m.type) + "</td>" +
				"<td><span class=\"cat\">" + category(m) + "</span></td><td class=\"num\">" + (m.power || "-") +
				"</td><td class=\"num\">" + (m.acc || "-") + "</td><td class=\"num\">" + m.pp + "</td>" +
				"<td class=\"num\">" + (m.effect === "EFFECT_FACADE" ? "+1*" : m.prio ? (m.prio > 0 ? "+" : "") + m.prio : "") + "</td>" +
				"<td class=\"dim\">" + esc(m.text || "") + "</td></tr>";
		}).join("");
		return "<h1>Moves</h1>" + subnav("moves") +
			"<div class=\"dex-tools\">" + typeChips(view.type) + "</div>" +
			"<div class=\"frame dark\"><div class=\"table-wrap\"><table class=\"grid\"><thead><tr><th>MOVE</th><th>TYPE</th>" +
			"<th>CAT</th><th class=\"num\">POW</th><th class=\"num\">ACC</th><th class=\"num\">PP</th>" +
			"<th class=\"num\">PRI</th><th>EFFECT</th></tr></thead><tbody>" + rows + "</tbody></table></div></div>";
	}

	function movePage(m) {
		var mv = HC.db.movesBy.get(m[1]);
		if (!mv) {
			return "<div class=\"textbox\">No move called " + esc(m[1]) + ".</div>";
		}
		var who = (HC.db.learners.get(mv.key) || []).slice().sort(function (a, b) {
			return HC.db.speciesBy.get(a.species).dex - HC.db.speciesBy.get(b.species).dex;
		});
		return subnav("moves") + "<div class=\"mon-head\"><div class=\"frame mon-card\"><h1>" + esc(mv.name) + "</h1>" +
			"<p>" + HC.dom.typeTag(mv.type) + " <span class=\"cat\">" + category(mv) + "</span></p>" +
			"<dl class=\"facts\"><dt>Power</dt><dd>" + (mv.power || "-") + "</dd><dt>Accuracy</dt><dd>" +
			(mv.acc ? mv.acc + "%" : "-") + "</dd><dt>PP</dt><dd>" + mv.pp + "</dd>" +
			(mv.effect === "EFFECT_FACADE" ? "<dt>Priority</dt><dd>+1 while burned, else 0</dd>" :
				mv.prio ? "<dt>Priority</dt><dd>" + (mv.prio > 0 ? "+" : "") + mv.prio + "</dd>" : "") +
			(mv.highCrit ? "<dt>Crit</dt><dd>High crit rate</dd>" : "") + "</dl>" +
			(mv.desc ? "<div class=\"textbox\">" + esc(mv.desc) + "</div>" : "") +
			(mv.trainerOnly ? "<p class=\"dim\">Enemy trainers only.</p>" : "") +
			(mv.recoil ? "<p class=\"dim\">Recoil: " + Math.round(mv.recoil * 100) + "% of the damage dealt.</p>" : "") +
			(mv.drain ? "<p class=\"dim\">Heals " + Math.round(mv.drain * 100) + "% of the damage dealt.</p>" : "") +
			"<p class=\"frame-title\" style=\"margin-top:14px\">HOW THE AI PICKS IT</p>" + aiRules(mv) + "</div>" +
			"<div class=\"frame dark\"><p class=\"frame-title\">LEARNED BY (" + who.length + ")</p>" +
			"<div class=\"learners\">" + who.map(function (w) {
				return "<a class=\"learner\" href=\"#/dex/pokemon/" + esc(w.species) + "\">" + HC.dom.sprite(w.species, "sprite small") +
					"<span>" + esc(HC.fmt.species(w.species)) + "</span><span class=\"faint\">" + esc(w.how) + "</span></a>";
			}).join("") + "</div></div></div>";
	}

	// ------------------------------------------------------------ AI per move

	function plain(x) {
		return String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
	}

	/**
	 * What the trainer AI does with this move: its Smart rule, the Basic and
	 * Status dismissals that can hit it, and how Aggressive treats it.
	 */
	function aiRules(mv) {
		var ai = HC.db.trainerAi;
		if (!ai) {
			return "<p class=\"faint\">No AI notes in this build.</p>";
		}
		var eng = ai.engine || {};
		var has = function (list) { return (list || []).indexOf(mv.effect) >= 0; };
		var out = [];
		var sign = function (d) { return (d > 0 ? "+" : "") + d; };
		(ai.handlers || []).filter(function (h) { return (h.effects || []).indexOf(mv.effect) >= 0; }).forEach(function (h) {
			(h.rules || []).forEach(function (r) {
				if (typeof r === "string") {
					out.push("<li class=\"faint\">" + esc(r) + "</li>");
				} else {
					out.push("<li><b>Smart:</b> " + esc(r.text) + "<span class=\"cat\">" + esc(sign(r.delta)) + "</span>" +
						(r.chance ? "<span class=\"cat\">" + esc(r.chance) + "</span>" : "") + "</li>");
				}
			});
		});
		if (mv.effect === "EFFECT_SELFDESTRUCT") {
			out.push("<li><b>Boom:</b> thrown out (+10) on its last Pokemon, when any move already rolls a knockout, 90% of the time at full HP " +
				"and 75% above half HP. Otherwise -2 above half HP.</li>");
		}
		if (has(eng.status_only_effects)) {
			out.push("<li><b>Basic:</b> dismissed when you already have a status or your Safeguard is up.</li>");
			out.push("<li><b>Status:</b> dismissed when your type is immune to " + esc(HC.fmt.title(mv.type)) + ", and behind a Substitute.</li>");
		}
		if (has(eng.redundant_effects)) {
			out.push("<li><b>Basic:</b> dismissed when it would do nothing right now.</li>");
		}
		if (HC.ai.isAttack(mv)) {
			out.push("<li><b>Aggressive:</b> -2 when its damage roll knocks you out" + (mv.acc >= 100 ? "" : mv.acc >= 75 ? " (-1 at this accuracy)" : " (nothing at this accuracy)") +
				". +2 when it is not the strongest attack" + (has(eng.reckless_effects) ? ", except that this move is never discouraged" : "") +
				", unless move smearing lets it escape.</li>");
			out.push("<li><b>Status:</b> dismissed when you are immune to its type.</li>");
		} else {
			out.push("<li><b>Aggressive:</b> not an attack, so it should be left alone, but move smearing can discourage it (+2) when it sits below a weak attack.</li>");
		}
		return (out.length ? "<ul class=\"ai-rules\">" + out.join("") + "</ul>" :
			"") +
			"<p class=\"faint\">" + link("#/ai", "How the trainer AI scores moves") + "</p>";
	}

	// ------------------------------------------------------------ item effects

	var STATUS_CURE = {
		HELD_HEAL_POISON: "poison", HELD_HEAL_PARALYZE: "paralysis", HELD_HEAL_FREEZE: "freezing",
		HELD_HEAL_BURN: "a burn", HELD_HEAL_SLEEP: "sleep", HELD_HEAL_CONFUSION: "confusion"
	};

	function chance(n) {
		return HC.fmt.pct(n / 256) + " (" + n + " in 256)";
	}

	// The crit chance at a stage, from the ROM's table.
	function critAt(stage) {
		var t = HC.db.rules.crit;
		return HC.fmt.pct(t[Math.min(stage, t.length - 1)] / 256);
	}

	/**
	 * An item's effect with its numbers, from the ROM's held-effect table and
	 * the battle code that reads it. Empty for items with nothing to add.
	 */
	function itemEffect(it) {
		var h = it.held || {};
		var p = h.param;
		var who = (h.species || []).map(function (k) { return HC.fmt.species(k); }).join(" or ");
		if (h.effect === "HELD_SPECIES_CRIT") {
			return "Held by " + who + ": crit stage +2, so " + critAt(2) + " of hits crit.";
		}
		if (h.effect === "HELD_SPECIES_ATTACK") {
			return "Held by " + who + ": " + (h.category === "special" ? "Special Attack" : "Attack") + " x2 in damage, up to 999.";
		}
		if (h.effect === "HELD_METAL_POWDER") {
			return "Held by " + who + ": Defense and Special Defense x1.5 in damage.";
		}
		if (h.effect === "HELD_BERSERK") {
			return "Held: Attack +2 stages the moment its holder is sent out, and it is confused. Used up for good.";
		}
		if (h.effect === "HELD_FLINCH") {
			return "Held: " + chance(p) + " chance to make the target flinch when its holder attacks first.";
		}
		if (h.boosts) {
			return "Held: " + HC.fmt.title(h.boosts) + "-type moves do " + p + "% more damage (x" + (1 + p / 100).toFixed(2).replace(/0$/, "") + ").";
		}
		switch (h.effect) {
			case "HELD_BERRY":
				return "Held: heals " + p + " HP once, as soon as its holder drops below half its max HP.";
			case "HELD_LEFTOVERS":
				return "Held: heals 1/16 of max HP at the end of every turn, unless HP is full.";
			case "HELD_QUICK_CLAW":
				return "Held: moves first " + chance(p) + " of the time when both sides use moves of the same priority.";
			case "HELD_FOCUS_BAND":
				return "Held: " + chance(p) + " chance to live a knockout hit with 1 HP.";
			case "HELD_BRIGHTPOWDER":
				return "Held: takes " + p + " off the accuracy of moves used on it, out of 255 (about " + HC.fmt.pct(p / 255, 0) + " lower).";
			case "HELD_CRITICAL_UP":
				return "Held: crit stage +1, so " + critAt(1) + " of hits crit instead of " + critAt(0) + ".";
			case "HELD_AMULET_COIN":
				return "Held: doubles the prize money if its holder is sent out in the battle.";
			case "HELD_CLEANSE_TAG":
				return "Held by any party Pokemon: halves the wild encounter rate.";
			case "HELD_ESCAPE":
				return "Held: always escape from a wild battle.";
			case "HELD_HEAL_STATUS":
				return "Held: cures any status or confusion once, the moment it happens.";
			case "HELD_RESTORE_PP":
				return "Held: restores 5 PP to a move once it runs out.";
		}
		if (STATUS_CURE[h.effect]) {
			return "Held: cures " + STATUS_CURE[h.effect] + " once, the moment it happens.";
		}
		return "";
	}

	// Pokemon this item evolves, for stones and the like.
	function evolvesWith(it) {
		var rows = [];
		HC.db.species.forEach(function (s) {
			(s.evos || []).forEach(function (e) {
				if (e.item === it.key || e.trade_item === it.key) {
					rows.push(link("#/dex/pokemon/" + s.key, esc(s.name)) + " into " + link("#/dex/pokemon/" + e.to, esc(HC.fmt.species(e.to))) +
						(e.how === "trade" ? " <span class=\"faint\">(trade)</span>" : ""));
				}
			});
		});
		return rows.length ? "<p class=\"frame-title\" style=\"margin-top:14px\">EVOLVES</p><p>" + rows.join("<br>") + "</p>" : "";
	}

	// ------------------------------------------------------------ items

	function itemsList() {
		var rows = HC.db.items.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (it) {
			var hay = (it.name + " " + (it.pocket || "") + " " + (it.text || "")).toLowerCase();
			return "<tr data-hay=\"" + esc(hay) + "\"><td>" + HC.dom.itemLink(it.key) + "</td>" +
				"<td class=\"faint\">" + esc(HC.fmt.title((it.pocket || "").toLowerCase())) + "</td>" +
				"<td class=\"num\">" + (it.price ? HC.fmt.money(it.price) : "-") + "</td>" +
				"<td class=\"dim\">" + esc(it.text || "") + (itemEffect(it) ? "<br><b class=\"item-fx\">" + esc(itemEffect(it)) + "</b>" : "") + "</td></tr>";
		}).join("");
		return "<h1>Items</h1>" + subnav("items") +
			"<div class=\"frame dark\"><div class=\"table-wrap\"><table class=\"grid\"><thead><tr><th>ITEM</th>" +
			"<th>POCKET</th><th class=\"num\">PRICE</th><th>EFFECT</th></tr></thead><tbody>" + rows +
			"</tbody></table></div></div>";
	}

	function itemPage(m) {
		var it = HC.db.itemsBy.get(m[1]);
		if (!it) {
			return "<div class=\"textbox\">No item called " + esc(m[1]) + ".</div>";
		}
		var where = HC.db.sources.filter(function (r) { return r.item === it.key; });
		var wild = HC.db.species.filter(function (s) {
			return (s.held || []).some(function (h) { return h[0] === it.key; });
		});
		var trainers = HC.db.trainers.filter(function (t) {
			return t.team.some(function (x) { return x.item === it.key; });
		});
		return subnav("items") + "<div class=\"mon-head\"><div class=\"frame mon-card\"><h1>" +
			(HC.dom.isHax(it.key) ? "<span class=\"hax-name\">" + esc(it.name) + "</span>" : esc(it.name)) + "</h1>" +
			"<dl class=\"facts\">" + (it.pocket ? "<dt>Pocket</dt><dd>" + esc(HC.fmt.title(it.pocket.toLowerCase())) + "</dd>" : "") +
			(it.price ? "<dt>Price</dt><dd>" + HC.fmt.money(it.price) + "</dd>" : "") +
			(it.later ? "<dt>Later</dt><dd>" + esc(it.later) + "</dd>" : "") +
			(it.price ? "<dt>Sells for</dt><dd>" + HC.fmt.money(it.sell) + "</dd>" : "") +
			"</dl>" + (it.text ? "<div class=\"textbox\">" + esc(it.text) + "</div>" : "") +
			(itemEffect(it) ? "<p class=\"frame-title\" style=\"margin-top:14px\">EXACT EFFECT</p><p class=\"item-fx\">" + esc(itemEffect(it)) + "</p>" : "") +
			evolvesWith(it) + "</div>" +
			"<div class=\"frame dark\"><p class=\"frame-title\">WHERE TO GET IT</p>" +
			(where.length ? "<div class=\"table-wrap\"><table class=\"grid\"><thead><tr><th>PLACE</th><th>HOW</th>" +
				"<th>SPLIT</th></tr></thead><tbody>" + where.map(function (r) {
					return "<tr><td>" + link("#/area/" + r.area, esc(HC.fmt.place(r.area))) + "</td><td>" + esc(r.source || r.kind) +
						(r.price ? " <span class=\"faint\">" + HC.fmt.money(r.price) + "</span>" : "") + "</td><td class=\"faint\">" +
						esc(HC.fmt.leg(r.leg)) + "</td></tr>";
				}).join("") + "</tbody></table></div>" : "<p class=\"faint\">Not found anywhere.</p>") +
			(wild.length ? "<p class=\"frame-title\" style=\"margin-top:14px\">HELD BY WILD</p><p>" + wild.map(function (s) {
				return link("#/dex/pokemon/" + s.key, esc(s.name));
			}).join(", ") + "</p>" : "") +
			(trainers.length ? "<p class=\"faint\">Held by Pokemon of " + trainers.length + " trainer" +
				(trainers.length === 1 ? "" : "s") + ".</p>" : "") + "</div></div>";
	}

	// ------------------------------------------------------------ types

	function typesPage() {
		var types = HC.db.types.filter(function (t) { return t !== "curse" && t !== "unknown" && t !== "bird"; });
		var head = "<tr><th class=\"corner\">ATK \\ DEF</th>" + types.map(function (t) {
			return "<th><span class=\"type " + esc(t) + " v\">" + esc(t.slice(0, 3)) + "</span></th>";
		}).join("") + "</tr>";
		var body = types.map(function (a) {
			return "<tr><th>" + HC.dom.typeTag(a) + "</th>" + types.map(function (d) {
				var x = HC.matchup(a, d, false);
				var cls = x === 0 ? "x0" : x > 1 ? "x2" : x < 1 ? "xh" : "";
				var txt = x === 0 ? "0" : x === 2 ? "2" : x === 0.5 ? "½" : x === 1 ? "" : String(x);
				return "<td class=\"" + cls + "\" title=\"" + esc(a + " vs " + d + ": x" + x) + "\">" + txt + "</td>";
			}).join("") + "</tr>";
		}).join("");
		return "<h1>Type chart</h1>" + subnav("types") +
			"<p class=\"dim\">Rows attack, columns defend. Foresight lets Normal and Fighting hit Ghost. " +
			"Future Sight and Psywave have no type, so nothing resists them.</p>" +
			"<div class=\"frame dark\"><div class=\"table-wrap\"><table class=\"chart\">" + head + body +
			"</table></div></div>";
	}

	var acts = {
		type: function (btn) {
			view.type = btn.getAttribute("data-type");
			HC.dom.qsa(".type-chips .chip").forEach(function (c) { c.classList.toggle("on", c === btn); });
			applyListFilter(document.getElementById("page"));
		}
	};

	function mountList(root) {
		applyListFilter(root);
	}

	HC.pages.tab({ id: "dex", label: "DEX", href: "#/dex" });
	HC.pages.add({ id: "dex", route: /^\/dex\/?$/, render: pokemonList, mount: mountList, acts: acts,
		title: function () { return "Dex"; } });
	HC.pages.add({ id: "dex", route: /^\/dex\/pokemon\/([\w-]+)\/?$/, render: pokemonPage,
		title: function (m) { return HC.fmt.species(m[1]); } });
	HC.pages.add({ id: "dex", route: /^\/dex\/moves\/?$/, render: movesList, mount: mountList, acts: acts,
		title: function () { return "Moves"; } });
	HC.pages.add({ id: "dex", route: /^\/dex\/move\/([\w-]+)\/?$/, render: movePage,
		title: function (m) { return HC.fmt.move(m[1]); } });
	HC.pages.add({ id: "dex", route: /^\/dex\/items\/?$/, render: itemsList, mount: mountList, acts: acts,
		title: function () { return "Items"; } });
	HC.pages.add({ id: "dex", route: /^\/dex\/item\/([\w-]+)\/?$/, render: itemPage,
		title: function (m) { return HC.fmt.item(m[1]); } });
	HC.pages.add({ id: "dex", route: /^\/dex\/types\/?$/, render: typesPage,
		title: function () { return "Type chart"; } });
	// Links saved in old notes and bookmarks.
	HC.pages.redirect(/^\/pokemon\/([\w-]+)\/?$/, function (m) { return "/dex/pokemon/" + m[1]; });
	HC.pages.redirect(/^\/move\/([\w-]+)\/?$/, function (m) { return "/dex/move/" + m[1]; });
	HC.pages.redirect(/^\/item\/([\w-]+)\/?$/, function (m) { return "/dex/item/" + m[1]; });
	HC.dex = { category: category, itemEffect: itemEffect, evoMoveRows: evoMoveRows };
})(window.HC);
