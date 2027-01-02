/*
 * data.json -> the calc's own data shape.
 *
 * site/data/data.json is the game's data exactly as its creator publishes it
 * (the format of emi's calc). The calc never edits that file: it is read on
 * every load and turned, here, into the object HC.db.load() takes. To update
 * the calc for a new version of the game, replace data.json and reload.
 *
 *   CN_translate(json, CN_SUPPLEMENT, CN_MOVE_EFFECTS) -> {data, report}
 *
 * report is {counts, warnings: [{kind, text}]}: everything the file named that
 * the calc could not fully place (an unknown move in a moveset, a move with
 * no known effect, a note it did not understand). Nothing here throws on odd
 * content; a bad entry is skipped and reported.
 *
 * Pure: no DOM, no HC. Runs under Node for tools/check-data.mjs.
 */
(function (root) {
	"use strict";

	function title(key) {
		return String(key || "").split(/[-_ ]+/).filter(Boolean).map(function (w) {
			return w.charAt(0).toUpperCase() + w.slice(1);
		}).join(" ");
	}

	function slug(s) {
		return String(s == null ? "" : s).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
	}

	function arr(x) {
		return Array.isArray(x) ? x : x == null ? [] : [x];
	}

	function num(x, fallback) {
		var n = Number(x);
		return isFinite(n) ? n : fallback;
	}

	function translate(json, sup, vanilla) {
		json = json && typeof json === "object" ? json : {};
		sup = sup || {};
		vanilla = vanilla || {};
		var warnings = [];
		function warn(kind, text) {
			warnings.push({ kind: kind, text: text });
		}

		// ------------------------------------------------------------ types
		var types = (sup.types || []).map(function (t) { return { key: t[0], special: !!t[1] }; });
		var typeSet = new Set(types.map(function (t) { return t.key; }));
		function type(t, what) {
			t = slug(t);
			if (!typeSet.has(t)) {
				typeSet.add(t);
				types.push({ key: t, special: false });
				warn("type", "New type \"" + t + "\" (" + what + "): treated as physical.");
			}
			return t;
		}

		// The chart as rows [attacker, defender, tenths]. Normal and Fighting
		// into Ghost go last, as in the ROM, so Foresight can stop before them.
		var chart = [];
		var late = [];
		var seenRow = new Set();
		arr(json.type_matchups).forEach(function (r) {
			if (!r || r.attacker == null || r.defender == null) {
				return;
			}
			var a = type(r.attacker, "type chart");
			var d = type(r.defender, "type chart");
			if (seenRow.has(a + ">" + d)) {
				return;
			}
			seenRow.add(a + ">" + d);
			var row = [a, d, Math.round(num(r.multiplier, 1) * 10)];
			if (d === "ghost" && row[2] === 0 && (a === "normal" || a === "fighting")) {
				late.push(row);
			} else {
				chart.push(row);
			}
		});
		var foresight = chart.length;
		chart = chart.concat(late);

		// ------------------------------------------------------------ moves
		var templates = (json.templates && json.templates.move) || {};
		var moves = [];
		var moveSet = new Set();
		arr(json.moves).forEach(function (m) {
			if (!m || !m.name) {
				return;
			}
			var key = slug(m.name);
			if (moveSet.has(key)) {
				warn("move", "Move \"" + key + "\" is listed twice; the first one is used.");
				return;
			}
			moveSet.add(key);
			var text = arr(m.extra).join("\n").replace(/\s*\n\s*/g, " ").trim();
			var tpl = m.template && templates[m.template] ? m.template : null;
			if (m.template && !tpl) {
				warn("move", "Move \"" + key + "\" uses template \"" + m.template + "\", which data.json does not define.");
			}
			var power = num(m.power, 0);
			var acc = num(m.accuracy, 100);
			var van = m.index != null ? vanilla[m.index] : null;
			var effect = van ? van[0] : null;
			var known = !!van;
			if (!effect) {
				effect = "EFFECT_NORMAL_HIT";
			}
			// The file's own words win over the vanilla effect.
			var needs = (sup.effectNeedsText || {})[effect];
			if (needs && !new RegExp(needs, "i").test(text)) {
				effect = "EFFECT_NORMAL_HIT";
			}
			(sup.effectRules || []).some(function (r) {
				if (power > 0 && new RegExp(r.re, "i").test(text + (tpl ? " " + tpl : "")) && r.ok.indexOf(effect) < 0) {
					if (r.effect === "EFFECT_RECOIL_HIT" && effect === "EFFECT_JUMP_KICK" && /miss/i.test(text)) {
						return false;
					}
					effect = r.effect;
					return true;
				}
				return false;
			});
			var multi = effect === "EFFECT_MULTI_HIT" || effect === "EFFECT_DOUBLE_HIT" || effect === "EFFECT_POISON_MULTI_HIT";
			if (tpl === "multi-hit") {
				effect = "EFFECT_MULTI_HIT";
			} else if (tpl === "double-hit") {
				if (effect !== "EFFECT_POISON_MULTI_HIT") {
					effect = "EFFECT_DOUBLE_HIT";
				}
			} else if (multi && known) {
				effect = "EFFECT_NORMAL_HIT";
			}
			var out = {
				key: key,
				name: (sup.moveNames || {})[key] || (/^hp-/.test(key) ? "HP " + title(key.slice(3)) : title(key)),
				type: type((sup.moveTypes || {})[key] || m.type || "normal", "move " + key),
				power: power,
				acc: acc,
				accByte: Math.min(255, Math.round(acc * 255 / 100)),
				pp: num(m.pp, 0),
				effect: effect,
				chance: van ? van[1] : 0,
				text: text,
				desc: text
			};
			if (m.index != null) {
				out.id = num(m.index, null);
			} else {
				out.trainerOnly = /^hp-/.test(key) || /enemy trainers only/i.test(text);
			}
			// High crit: the file's text if it has any, else the vanilla list.
			if (power > 0 && (/critical/i.test(text) ? !/normal critical/i.test(text) : !text && van && van[2])) {
				out.highCrit = true;
			}
			var prio = (sup.priority || {})[effect];
			if (/hits before other attacks|goes first|priority/i.test(text) && !prio && power > 0) {
				prio = 1;
			}
			if (prio) {
				out.prio = prio;
			}
			if (tpl === "drain-half" || /heals 50% of damage/i.test(text)) {
				out.drain = 0.5;
			}
			if (tpl === "recoil-third") {
				out.recoil = 1 / 3;
			} else if (effect === "EFFECT_RECOIL_HIT") {
				out.recoil = /33%/.test(text) ? 1 / 3 : 0.25;
			}
			if (!known && m.index == null && !out.trainerOnly) {
				warn("move", "Move \"" + key + "\" has no ROM index: it works as a plain " + (power ? "attack" : "status move") + ".");
			} else if (m.index != null && !van) {
				warn("move", "Move \"" + key + "\" has ROM index " + m.index + ", which is not a vanilla move: it works as a plain " +
					(power ? "attack" : "status move") + ".");
			}
			moves.push(out);
		});
		function moveKey(name, where) {
			var k = slug(name);
			if (!moveSet.has(k)) {
				warn("move", where + " names the move \"" + name + "\", which is not in the move list.");
				return null;
			}
			return k;
		}

		// ------------------------------------------------------------ items
		var items = [];
		var itemSet = new Set();
		var keyItems = new Set(sup.keyItems || []);
		arr(json.items).forEach(function (it) {
			if (!it || !it.name) {
				return;
			}
			var key = slug(it.name);
			if (itemSet.has(key)) {
				return;
			}
			itemSet.add(key);
			var out = { key: key, name: (sup.itemNames || {})[key] || title(key), text: String(it.description || "").trim() };
			var held = null;
			var fx = it.effects || {};
			arr(fx.attack).forEach(function (e) {
				var c = (e && e.condition) || {};
				var mod = (e && e.modifiers) || {};
				var who = c.attacker && c.attacker.name ? arr(c.attacker.name).map(slug) : null;
				if (mod["item-boost"] && c.move && c.move.type && !who) {
					held = { effect: "HELD_" + String(c.move.type).toUpperCase() + "_BOOST", param: parseFloat(mod["item-boost"]) || 10, boosts: slug(c.move.type) };
				} else if (mod["attack-boost"] && who && c.move && c.move.category) {
					held = { effect: "HELD_SPECIES_ATTACK", param: parseFloat(mod["attack-boost"]) || 100, species: who, category: c.move.category };
				} else {
					warn("item", "Item \"" + key + "\" has an attack effect the calc does not model.");
				}
			});
			arr(fx.defend).forEach(function (e) {
				var c = (e && e.condition) || {};
				var mod = (e && e.modifiers) || {};
				if (mod["defense-boost"] && c.defender && c.defender.name) {
					held = { effect: "HELD_METAL_POWDER", param: parseFloat(mod["defense-boost"]) || 50, species: arr(c.defender.name).map(slug) };
				} else if (!(c.defender && c.defender.transformed)) {
					warn("item", "Item \"" + key + "\" has a defense effect the calc does not model.");
				}
			});
			var hand = (sup.heldEffects || {})[key];
			if (!held && hand) {
				held = { effect: hand[0], param: hand[1] };
				if ((sup.critSpecies || {})[key]) {
					held.species = sup.critSpecies[key];
				}
			}
			if (held) {
				out.held = held;
			}
			out.pocket = keyItems.has(key) ? "KEY_ITEM" : /berry|juice|milk/.test(key) ? "BERRIES" : /-ball$/.test(key) ? "BALL" : "ITEM";
			items.push(out);
		});
		function itemKey(name, where) {
			var k = slug(name);
			if (!k || k === "no-item" || k === "none") {
				return null;
			}
			if (!itemSet.has(k)) {
				// Named in a team or on the map but not in the item list: keep it
				// as a plain item so the page still has something to show.
				itemSet.add(k);
				var tm = k.match(/^(tm|hm)-?(\d+)$/);
				items.push({ key: k, name: tm ? tm[1].toUpperCase() + tm[2] : (sup.itemNames || {})[k] || title(k), text: "",
					pocket: tm ? "TM_HM" : /-ball$/.test(k) ? "BALL" : "ITEM", unlisted: true });
				if (where) {
					warn("item", where + " names the item \"" + name + "\", which is not in the item list.");
				}
			}
			return k;
		}

		// ------------------------------------------------------------ species
		var species = [];
		var speciesSet = new Set();
		arr(json.pokemon).forEach(function (p) {
			if (p && p.name) {
				speciesSet.add(slug(p.name));
			}
		});
		var seenSpecies = new Set();
		arr(json.pokemon).forEach(function (p, i) {
			if (!p || !p.name) {
				return;
			}
			var key = slug(p.name);
			if (seenSpecies.has(key)) {
				warn("pokemon", "Pokemon \"" + key + "\" is listed twice; the first one is used.");
				return;
			}
			seenSpecies.add(key);
			var st = p.stats || {};
			var dex = num(p.pokedex, i + 1);
			var out = {
				key: key,
				name: (sup.speciesNames || {})[key] || title(key),
				dex: dex,
				idx: dex,
				types: arr(p.types).slice(0, 2).map(function (t) { return type(t, "Pokemon " + key); }),
				base: [num(st.hp, 1), num(st.atk, 1), num(st.def, 1), num(st.spa, 1), num(st.spd, 1), num(st.spe, 1)],
				gender: p.gender || "unknown",
				exp: num(p.base_experience, 0),
				learn: [],
				tm: [],
				evos: []
			};
			if (!out.types.length) {
				out.types = ["normal"];
			}
			arr(p.learnset).forEach(function (r) {
				var k = r && moveKey(r.move, "The learnset of " + key);
				if (k) {
					out.learn.push([num(r.level, 1), k]);
				}
			});
			out.learn.sort(function (a, b) { return a[0] - b[0]; });
			arr(p.tmhm).forEach(function (m) {
				var k = moveKey(m, "The TM list of " + key);
				if (k && out.tm.indexOf(k) < 0) {
					out.tm.push(k);
				}
			});
			arr(p.evolutions).forEach(function (e) {
				var to = e && slug(e.into);
				if (!to || !speciesSet.has(to)) {
					warn("pokemon", key + " evolves into \"" + (e && e.into) + "\", which is not in the Pokemon list.");
					return;
				}
				if (e.method === "item") {
					out.evos.push({ to: to, how: "item", item: itemKey(e.item, "The evolution of " + key) });
				} else {
					out.evos.push({ to: to, how: e.method || "level", level: num(e.level, null) });
				}
			});
			var held = [];
			arr(p.items).forEach(function (h) {
				var k = h && itemKey(h.item, "The wild items of " + key);
				if (k) {
					held.push([k, num(h.chance, 0)]);
				}
			});
			if (held.length) {
				out.held = held;
			}
			species.push(out);
		});
		function speciesKey(name, where) {
			var k = slug(name);
			if (!speciesSet.has(k)) {
				warn("pokemon", where + " names the Pokemon \"" + name + "\", which is not in the Pokemon list.");
				return null;
			}
			return k;
		}

		// ------------------------------------------------------------ legs
		var legs = (sup.legs || []).map(function (l) {
			return { key: l.key, id: l.id, label: l.label, place: l.place, color: l.color };
		});
		var legBoss = (sup.legs || []).filter(function (l) { return l.trainer; });

		// ------------------------------------------------------------ trainers
		var notes = sup.notes || {};
		function noteRe(k) {
			return notes[k] ? new RegExp(notes[k], "i") : null;
		}
		var reRain = noteRe("rain");
		var reSun = noteRe("sun");
		var reSpikes = noteRe("spikes");
		var reStarter = noteRe("starter");
		var reGStart = noteRe("gauntletStart");
		var reGEnd = noteRe("gauntletEnd");
		var classes = sup.trainerClasses || {};
		var classKeys = Object.keys(classes).sort(function (a, b) { return b.length - a.length; });

		function trainerName(raw) {
			var s = slug(raw);
			var cls = classKeys.find(function (c) { return s === c || s.indexOf(c + "-") === 0; });
			if (cls) {
				var rest = s.slice(cls.length + 1);
				return (classes[cls] + " " + title(rest)).trim();
			}
			return title(s);
		}

		var trainers = [];
		var trainerKeys = new Set();
		var legAt = 0;
		var gauntlet = null;
		var gauntlets = 0;
		var rivalFights = 0;
		var lastStarterAt = -9;
		arr(json.trainers).forEach(function (t, i) {
			if (!t || !t.name) {
				return;
			}
			var base = slug(t.name);
			var key = base;
			var n = 2;
			while (trainerKeys.has(key)) {
				key = base + "-" + n++;
			}
			trainerKeys.add(key);
			var note = String(t.meta || "").trim();
			var out = {
				key: key,
				raw: t.name,
				order: i,
				ai: "smart",
				label: trainerName(t.name),
				area: title(slug(t.area || "")),
				areaKey: slug(t.area || ""),
				place: null,
				team: []
			};
			arr(t.team).forEach(function (m) {
				var sp = m && speciesKey(m.name, "The team of " + t.name);
				if (!sp) {
					return;
				}
				var mon = {
					species: sp,
					level: Math.max(1, Math.min(100, num(m.level, 1))),
					moves: arr(m.moves).map(function (mv) { return moveKey(mv, "The team of " + t.name); }).filter(Boolean).slice(0, 4)
				};
				var it = itemKey(m.item, "The team of " + t.name);
				if (it) {
					mon.item = it;
				}
				if (m.dvs && typeof m.dvs === "object") {
					var d = m.dvs;
					var dv = function (v) { return Math.max(0, Math.min(15, num(v, 15))); };
					// The game stores Attack, Defense, Speed and one Special DV.
					mon.dvs = [dv(d.atk), dv(d.def), dv(d.spe), dv(d.spa != null ? d.spa : d.spd)];
				}
				out.team.push(mon);
			});
			if (!out.team.length) {
				warn("trainer", "Trainer \"" + t.name + "\" has no usable Pokemon and is left out.");
				trainerKeys.delete(key);
				return;
			}
			if (t.b2b) {
				out.b2b = true;
			}
			if (note) {
				out.note = note;
				var eff = { flags: [], against: [] };
				if (reRain && reRain.test(note)) {
					eff.weather = "rain";
				} else if (reSun && reSun.test(note)) {
					eff.weather = "sun";
				}
				if (reSpikes && reSpikes.test(note)) {
					eff.flags.push("spikes");
				}
				if (eff.weather || eff.flags.length) {
					out.effects = eff;
				}
				var st = reStarter && note.match(reStarter);
				if (st) {
					var pick = slug(st[1]);
					if ((sup.starters || []).indexOf(pick) >= 0) {
						out.starter = pick;
						if (lastStarterAt !== i - 1) {
							rivalFights++;
						}
						lastStarterAt = i;
						out.label = out.label.replace(/ \d+$/, "") + " " + rivalFights + " (you picked " + title(pick) + ")";
					} else {
						warn("trainer", "Trainer \"" + t.name + "\": the note names the starter \"" + st[1] + "\", which the calc does not know.");
					}
				}
			}
			// Gauntlets: from a "start" note to an "end" note, inclusive.
			var starts = note && reGStart && reGStart.test(note);
			var ends = note && reGEnd && reGEnd.test(note);
			if (starts && !gauntlet) {
				gauntlets++;
				gauntlet = "gauntlet-" + gauntlets;
			}
			if (gauntlet) {
				out.gauntlet = gauntlet;
			} else if (ends) {
				warn("trainer", "Trainer \"" + t.name + "\" ends a gauntlet that no earlier note started.");
			}
			if (ends) {
				gauntlet = null;
			}
			// The run part: up to and including each boss.
			var leg = legBoss[Math.min(legAt, legBoss.length - 1)];
			if (leg) {
				out.leg = leg.key;
				if (legAt < legBoss.length - 1 && base.indexOf(leg.trainer) === 0) {
					legAt++;
				}
			}
			if (/^(leader|elite-four|champion)-/.test(base)) {
				out.boss = true;
			}
			trainers.push(out);
		});
		if (gauntlet) {
			warn("trainer", "The last gauntlet is started by a note but never ended.");
		}
		legBoss.forEach(function (l) {
			if (!trainers.some(function (t) { return slug(t.raw).indexOf(l.trainer) === 0; })) {
				warn("trainer", "No trainer named \"" + l.trainer + "...\" was found, so the " + l.label + " part of the run has no end.");
			}
		});

		// ------------------------------------------------------------ wild
		var pools = json.encounter_pools || {};
		function resolve(ref, where) {
			var at = pools;
			String(ref).split(".").forEach(function (k) { at = at && at[k]; });
			if (!at) {
				warn("encounter", where + " points at the shared table \"" + ref + "\", which data.json does not have.");
			}
			return at || [];
		}
		function rows(list, where, type) {
			var out = [];
			arr(list).forEach(function (r) {
				var sp = r && speciesKey(r.pokemon, where);
				if (!sp) {
					return;
				}
				var row = { pokemon: sp, level: num(r.level, 1), chance: num(r.chance, 0) };
				if (r.extra) {
					row.note = String(r.extra);
				}
				// "Traded for sewaddle in the southern house": what you give, then where.
				var trade = type === "trade" && /^Traded for (\S+)\s*(.*)$/i.exec(row.note || "");
				var wants = trade && speciesKey(trade[1], where);
				if (wants) {
					row.wants = wants;
					row.note = trade[2];
				}
				out.push(row);
			});
			return out;
		}
		function pool(p, where, type) {
			if (typeof p === "string") {
				p = resolve(p, where);
			}
			if (Array.isArray(p)) {
				return rows(p, where, type);
			}
			var out = {};
			Object.keys(p || {}).forEach(function (k) { out[k] = rows(p[k], where, type); });
			return out;
		}
		var areas = [];
		var areaSet = new Set();
		arr(json.encounters).forEach(function (e) {
			if (!e || !e.area) {
				return;
			}
			var key = slug(e.area);
			if (areaSet.has(key)) {
				warn("encounter", "Area \"" + key + "\" is listed twice; the first one is used.");
				return;
			}
			areaSet.add(key);
			areas.push({
				key: key,
				pools: arr(e.pools).filter(function (p) { return p && p.type; }).map(function (p) {
					return { type: slug(p.type), pool: pool(p.pool, "The " + p.type + " table of " + key, slug(p.type)) };
				})
			});
		});

		// ------------------------------------------------------------ map
		var map = sup.map || {};
		var legOfPlace = {};
		Object.keys(sup.placeLegs || {}).forEach(function (leg) {
			sup.placeLegs[leg].forEach(function (p) { legOfPlace[p] = leg; });
		});
		var legId = {};
		legs.forEach(function (l) { legId[l.key] = l.id; });
		var lastLeg = legs.length ? legs[legs.length - 1] : null;
		var places = [];
		var sources = [];
		var placeSet = new Set();
		var codes = new Set();
		function code(name) {
			var m = name.match(/^route-(\d+)/);
			var c = m ? "R" + m[1] : name.split("-").map(function (w) { return w.charAt(0); }).join("").toUpperCase().slice(0, 3);
			var base = c;
			var n = 2;
			while (codes.has(c)) {
				c = base.slice(0, 2) + n++;
			}
			codes.add(c);
			return c;
		}
		arr(json.landmarks).forEach(function (l) {
			if (!l || !l.name) {
				return;
			}
			var key = slug(l.name);
			if (placeSet.has(key)) {
				return;
			}
			var pos = arr(l.positions).filter(function (p) { return p && p.x != null && p.y != null; });
			var its = [];
			arr(l.items).forEach(function (it) {
				var k = it && itemKey(it.item, null);
				if (k) {
					its.push([k, it.amount == null ? "" : String(it.amount), String(it.info || "")]);
				}
			});
			var locs = arr(l.locations).map(slug);
			if (!pos.length && !its.length && !locs.length) {
				return;
			}
			placeSet.add(key);
			// data.json draws both regions on one grid, Kanto to the right of
			// Johto. A piece that fits on the Johto screen is Johto's; the place
			// goes on the map that holds its biggest piece, and keeps only the
			// pieces on that map.
			var wide = map.johtoWidth || 18;
			var onKanto = function (q) { return num(q.x, 0) + num(q.width, 1) > wide; };
			var area = function (q) { return num(q.width, 1) * num(q.height, 1); };
			var big = pos.slice().sort(function (a, b) { return area(b) - area(a); })[0];
			var kanto = pos.length ? onKanto(big) : false;
			pos = pos.filter(function (q) { return onKanto(q) === kanto; });
			var legKey = legOfPlace[key] || (lastLeg && lastLeg.key);
			var p = {
				key: key,
				name: title(key).replace(/^Mt /, "Mt. "),
				id: l.id == null ? null : num(l.id, null),
				region: pos.length ? (kanto ? "kanto" : "johto") : "none",
				kind: /-(city|town)$/.test(key) ? "town" : /^route-/.test(key) ? "route" : "place",
				code: code(key),
				split: legKey != null ? legId[legKey] : null,
				locations: locs,
				items: its
			};
			if (pos.length) {
				var bars = pos.map(function (q) {
					var x = num(q.x, 0) - (kanto ? (map.kantoShift || 0) : 0) + 1;
					var w = num(q.width, 1);
					// Column 0 is the map's frame: a piece that starts on it is pulled in.
					if (x < 1) {
						w = Math.max(1, w - (1 - x));
						x = 1;
					}
					return [x, num(q.y, 0) + 1, w, num(q.height, 1)];
				});
				p.bar = bars[0];
				if (bars.length > 1) {
					p.more = bars.slice(1);
				}
				p.x = p.bar[0] * 8 + 4;
				p.y = p.bar[1] * 8 + 4;
			} else {
				p.stub = true;
			}
			places.push(p);
			its.forEach(function (it) {
				var info = it[2];
				var price = info.match(/\$([\d,]+)/);
				sources.push({
					item: it[0],
					kind: /mart|shop|buyable|purchasable|game corner/i.test(info) ? "mart" : /tree/i.test(info) ? "tree" : "gift",
					source: info || "Found here",
					area: key,
					leg: legKey || null,
					amount: it[1],
					price: price ? Number(price[1].replace(/,/g, "")) : null
				});
			});
		});
		// Where each fight is on the map: the trainer's area is free text
		// ("Violet City Gym", "route-40"), so find the place it means.
		var alias = sup.areaPlaces || {};
		function placeOf(a) {
			if (alias[a]) {
				return placeSet.has(alias[a]) ? alias[a] : null;
			}
			var base = a.replace(/-(gym|entrance)$/, "").replace(/^mount-/, "mt-");
			var tries = [a, base, base + "-city", base + "-town", base + "s"];
			for (var i = 0; i < tries.length; i++) {
				if (placeSet.has(tries[i])) {
					return tries[i];
				}
			}
			var hit = places.find(function (p) { return p.key.indexOf(base) === 0 || p.locations.indexOf(a) >= 0; });
			return hit ? hit.key : null;
		}
		var lost = new Set();
		trainers.forEach(function (t) {
			t.place = placeOf(t.areaKey);
			if (!t.place && t.areaKey && !lost.has(t.areaKey)) {
				lost.add(t.areaKey);
				warn("trainer", "The trainer area \"" + t.area + "\" matches no map place; its fights have no map link.");
			}
		});

		// An encounter area no place lists still needs a home on the map pages.
		var placed = new Set();
		places.forEach(function (p) { p.locations.forEach(function (a) { placed.add(a); }); });
		areas.forEach(function (a) {
			if (!placed.has(a.key) && !placeSet.has(a.key)) {
				warn("encounter", "Area \"" + a.key + "\" has wild Pokemon but no map place lists it; it is shown without a map marker.");
				placeSet.add(a.key);
				places.push({ key: a.key, name: title(a.key), id: null, region: "none", kind: "place", code: code(a.key),
					split: lastLeg ? lastLeg.id : null, locations: [a.key], items: [], stub: true });
			}
		});

		var data = {
			game: sup.game || "",
			credit: sup.credit || "",
			release: { version: "", date: "" },
			beta: null,
			legs: legs,
			types: types,
			chart: chart,
			foresight: foresight,
			badges: sup.badges || { stat: {}, types: {} },
			growth: {},
			species: species,
			moves: moves,
			items: items,
			trainers: trainers,
			areas: areas,
			places: places,
			eggs: [],
			sources: sources,
			rules: sup.rules || {},
			starters: sup.starters || []
		};
		var report = {
			counts: {
				pokemon: species.length, moves: moves.length, items: items.length, trainers: trainers.length,
				areas: areas.length, places: places.length
			},
			warnings: warnings
		};
		return { data: data, report: report };
	}

	root.CN_translate = translate;
})(typeof window !== "undefined" ? window : globalThis);
