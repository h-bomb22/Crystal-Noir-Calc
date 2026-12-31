/*
 * The Calc tab, laid out like Crystal's battle screen.
 *
 *   trainer bar: PREV, the trainer picker, NEXT (run order)
 *   enemy info box | enemy sprite
 *   your sprite    | your info box        (each with an EDIT drawer)
 *   live strip     | battle effects
 *   your fight menu | its fight menu      (damage as HP-bar ranges)
 *   your team and boxes | its team(s), far right, coloured by switch-in
 *
 * Back-to-backs and gauntlets list every team in the set down the right side,
 * each back-to-back chain on a rail labelled B2B, B2B2B and so on, with the
 * trainer's own note under its team. Right-click an enemy Pokemon to mark it
 * dead; dead ones never switch in.
 *
 * A tag (2v2) battle is one battle: both foes' teams on one TAG rail, one of
 * their Pokemon in the calc at a time (the other foe's one on the field is
 * marked OUT), and the tag partner's team above YOUR POKEMON. Any partner
 * Pokemon or any of yours can go on your side; the AI odds then weigh both
 * Pokemon on your side, and a partner's Pokemon shows its own AI's pick.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;
	var STATUS = ["none", "psn", "tox", "brn", "frz", "prz", "slp"];
	// The info box reads Speed last. HC.stats.ORDER is the ROM's own order
	// (Speed before the specials) and stays that way for the stat maths.
	var STAT_ROW = ["hp", "atk", "def", "spa", "spd", "spe"];
	var WEATHERS = [["rain", "RAIN"], ["sun", "SUN"], ["sand", "SAND"]];
	var EFFECTS = [["reflect", "REFLECT"], ["lightScreen", "L.SCREEN"], ["safeguard", "SAFEGUARD"], ["leechSeed", "LEECH SEED"], ["perish", "PERISH"], ["spikes", "SPIKES"]];

	// ------------------------------------------------------------ options

	var speciesOptions = null;
	var itemOptions = null;

	function options() {
		if (speciesOptions) {
			return;
		}
		speciesOptions = HC.db.species.slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
			.map(function (s) { return "<option value=\"" + esc(s.key) + "\">" + esc(s.name) + "</option>"; }).join("");
		itemOptions = "<option value=\"\">No item</option>" + HC.db.items.filter(function (i) {
			return i.pocket === "ITEM" || i.pocket === "HEALING" || i.held;
		}).sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (i) {
			return HC.dom.itemOption(i);
		}).join("");
	}

	// Every fight in run order, split by split, each with its split and place
	// after the name. Rival versions for another starter drop out, except the
	// one loaded now.
	// A tag battle is one option, its lead's (enemy 1), named for both foes; it
	// is the one selected while either half is loaded.
	function trainerOptions(current) {
		var byLeg = new Map();
		var lead = HC.run.fightKey(current);
		HC.db.trainers.forEach(function (t) {
			if ((!HC.run.shown(t) && t.key !== current) || HC.run.tagE2(t)) {
				return;
			}
			if (!byLeg.has(t.leg)) {
				byLeg.set(t.leg, []);
			}
			byLeg.get(t.leg).push(t);
		});
		// An original is listed only while it is the one loaded, so the box
		// can show it; the Extra tab is the way to the rest.
		var extra = HC.db.trainersBy.get(current);
		extra = extra && extra.original ? "<optgroup label=\"Extra\"><option value=\"" + esc(extra.key) + "\" selected>" +
			esc(HC.fmt.trainer(extra)) + "</option></optgroup>" : "";
		return "<option value=\"\">Pick a trainer</option>" + extra + HC.db.legs.map(function (l) {
			var list = byLeg.get(l.key) || [];
			return list.length ? "<optgroup label=\"" + esc(l.label) + "\">" + list.map(function (t) {
				var tag = HC.run.tagOf(t);
				return "<option value=\"" + esc(t.key) + "\"" + (t.key === current || (tag && t.key === lead) ? " selected" : "") + ">" +
					esc(tag ? HC.fmt.tagName(tag) + " (tag)" : HC.fmt.trainer(t)) +
					"\u00a0\u00a0·\u00a0\u00a0" + esc(l.label + " · " + HC.fmt.place(t.area)) + "</option>";
			}).join("") + "</optgroup>" : "";
		}).join("");
	}

	// The corner of a team tile: gold if it holds an item, red for a hax item.
	function itemMark(key) {
		return key ? "<i class=\"et-item" + (HC.dom.isHax(key) ? " hax" : "") + "\" aria-hidden=\"true\"></i>" : "";
	}

	// ------------------------------------------------------------ tag battles

	// The tag battle loaded in the calc (either half), or null.
	function loadedTag() {
		return HC.state.trainer ? HC.run.tagOf(HC.state.trainer) : null;
	}

	// The tag partner whose Pokemon is on your side now, or null.
	function allyOf() {
		var a = HC.state.player.ally;
		return a && HC.db.partnersBy ? HC.db.partnersBy.get(a.key) || null : null;
	}

	// A fight by name; a tag battle by both its foes.
	function battleName(t) {
		var tag = HC.run.tagOf(t);
		return tag ? HC.fmt.tagName(tag) : HC.fmt.trainer(t);
	}

	// The foe of a tag battle that is not the one loaded.
	function otherFoe(tag) {
		return HC.state.trainer === tag.e1.key ? tag.e2 : tag.e1;
	}

	// A party's row for one slot while the game is in this battle, else null.
	function liveRow(key, i) {
		var rows = HC.run.liveParty(key);
		if (!Array.isArray(rows)) {
			return null;
		}
		return rows.find(function (r, n) { return r && (r.slot == null ? n : r.slot) === i; }) || null;
	}

	// A team Pokemon (a trainer's or a partner's) as a side for HC.state.monOf.
	function teamSide(m, extra) {
		return Object.assign({
			species: m.species, level: m.level, dvs: m.dvs || [15, 15, 15, 15], item: m.item || "",
			moves: (m.moves || []).concat(["", "", "", ""]).slice(0, 4), status: "none", stages: {}, flags: {}
		}, extra || {});
	}

	function select(html, value, attrs) {
		return "<select " + attrs + ">" + html.replace("value=\"" + esc(value) + "\"", "value=\"" + esc(value) + "\" selected") + "</select>";
	}

	// The four slots use the same sorted, escaped options. Cache the groups
	// per species and keep selection and search local to each open drawer.
	var moveRows, moveGroups = new Map();

	function moveList(speciesKey) {
		if (moveGroups.has(speciesKey)) return moveGroups.get(speciesKey);
		if (!moveRows) {
			moveRows = HC.db.moves.slice().sort((a, b) => a.name.localeCompare(b.name)).map(m => ({
				key: m.key, search: (m.name + " " + m.type).toLowerCase(),
				html: '<option value="' + esc(m.key) + '">' + esc(m.name) + '</option>'
			}));
		}
		var s = HC.db.speciesBy.get(speciesKey);
		var learn = new Set(s ? s.learn.map(r => r[1]).concat(s.tm || [], s.tutor || []) : []);
		var groups = [[], []];
		moveRows.forEach(m => groups[learn.has(m.key) ? 0 : 1].push(m));
		moveGroups.set(speciesKey, groups);
		return groups;
	}

	function moveOptions(groups, value, query, learned) {
		var html = '<option value="">-</option>';
		groups.forEach(function (rows, i) {
			var options = "";
			rows.forEach(function (m) {
				if (m.key === value) options += m.html.replace("<option ", "<option selected ");
				else if (!(learned && i) && (!query || m.search.includes(query))) options += m.html;
			});
			if (options) html += '<optgroup label="' + (i ? "Other moves" : "Learns") + '">' + options + '</optgroup>';
		});
		return html;
	}

	function filterMoves(el) {
		var side = el.closest(".side");
		var s = HC.state[sideOf(el)];
		var groups = moveList(s.transform ? s.transform.species : s.species);
		var q = side.querySelector('input[type="search"]').value.trim().toLowerCase();
		var learned = side.querySelector('[data-input="learned"]').checked;
		side.querySelectorAll('select[data-input="move"]').forEach(function (slot) {
			slot.innerHTML = moveOptions(groups, slot.value, q, learned);
		});
	}

	// ------------------------------------------------------------ info boxes

	// Who moves first, as arrows: green up on the faster, red down on the
	// slower, amber on both for a tie. The title has the numbers.
	function speedMarks(p, e) {
		if (!p || !e) {
			return { player: "", enemy: "" };
		}
		var a = p.battle.spe;
		var b = e.battle.spe;
		var first = HC.speed.firstChance(p, e, null, null);
		var why = "Speed " + a + " vs " + b + (first > 0 && first < 1 && first !== 0.5 ?
			". You move first " + HC.fmt.pct(first) + " of the time (Quick Claw)" : "");
		var up = "<span class=\"spd up\" title=\"" + esc(why) + "\" aria-label=\"Moves first\">▲</span>";
		var down = "<span class=\"spd down\" title=\"" + esc(why) + "\" aria-label=\"Moves second\">▼</span>";
		var tie = "<span class=\"spd tie\" title=\"" + esc(why + ". A tie: each moves first half the time") + "\" aria-label=\"Speed tie\">◆</span>";
		if (a === b) {
			return { player: tie, enemy: tie };
		}
		return a > b ? { player: up, enemy: down } : { player: down, enemy: up };
	}

	function hpClass(frac) {
		return frac > 0.5 ? "" : frac > 0.2 ? " mid" : " low";
	}

	// What knocking the enemy out gives the Pokemon on your side, alone. The calc
	// cannot see a traded mon or who else fought, so the title gives those.
	// A tag partner's Pokemon gains none (only yours that faced the foe do).
	function expTag(mon) {
		if (HC.state.player.ally) {
			return "";
		}
		var o = { trainer: !!HC.state.trainer, luckyEgg: HC.state.player.item === "lucky-egg" };
		return " <span class=\"ib-exp\" title=\"EXP for a KO, if only this Pokemon fought it. Traded: " +
			HC.mon.expYield(mon, Object.assign({ traded: true }, o)) + ". Shared by 2: " +
			HC.mon.expYield(mon, Object.assign({ share: 2 }, o)) + " each.\">" + HC.mon.expYield(mon, o) + " EXP</span>";
	}

	// Beta 1.2.3: the enemy is a wild Pokemon in a live battle. Its DVs stay
	// hidden: no DV fields, and no stat but HP, which comes from the game.
	function liveWild(key) {
		var s = HC.state[key];
		return key === "enemy" && !!s && !!s.liveWild && !HC.state.trainer &&
			!!(HC.live && HC.live.state && HC.live.state.inBattle);
	}

	var HIDDEN_DV = "Set by its hidden DVs. Damage covers every DV from 0 to 15";

	function infoBox(key, mon, arrow) {
		var s = HC.state[key];
		if (!mon) {
			return "<div class=\"ib\"><p class=\"faint\">Pick a Pokemon.</p></div>";
		}
		var wild = liveWild(key);
		var maxHp = wild && s.gameMaxHp ? s.gameMaxHp : mon.maxHp;
		var curHp = wild && s.gameMaxHp && s.gameHp != null && s.gameHp !== "" ? Number(s.gameHp) : mon.hp;
		var frac = maxHp ? curHp / maxHp : 1;
		var boost = HC.db.badges.stat || {};
		var badges = Number(HC.state.badges) || 0;
		var stages = s.stages || {};
		var stats = STAT_ROW.map(function (st) {
			var v = st === "hp" ? maxHp : mon.battle[st];
			if (wild && st !== "hp") {
				v = "<span title=\"" + HIDDEN_DV + "\">?</span>";
			}
			var boosted = key === "player" && st !== "hp" && boost[st] && badges >= boost[st];
			return "<div><span>" + st.toUpperCase() + "</span><b" + (boosted ? " class=\"boost\" title=\"Badge boost\"" : "") + ">" + v + "</b>" +
				(st === "hp" ? "<i class=\"stg-none\"></i>" : stepper(key, st, stages[st] || 0)) + "</div>";
		}).join("");
		var hits = ["acc", "eva"].map(function (st) {
			return "<span class=\"ib-hit\"><span>" + st.toUpperCase() + "</span>" + stepper(key, st, stages[st] || 0) + "</span>";
		}).join("");
		var types = mon.types.filter(function (t, i, a) { return a.indexOf(t) === i; }).map(HC.dom.typeTag).join("");
		var entry = s.entryUsed && HC.state.ENTRY_ITEMS[s.entryUsed];
		var held = s.item ? HC.dom.itemChip(s.item, "ib-held") + (entry && s.entryUsed === s.item ?
			" <span class=\"ib-entry\" title=\"Used: eaten the moment it was sent out\">+1 " + entry.toUpperCase() + "</span>" : "") : "";
		var sub = s.status && s.status !== "none" ? "<span class=\"ib-status st-" + esc(s.status) + "\">" + esc(s.status.toUpperCase()) + "</span>" : "";
		var ally = key === "player" && allyOf();
		if (ally) {
			sub += "<span class=\"ib-ally\" title=\"" + esc(HC.fmt.partner(ally) + "'s Pokemon, fighting beside you: its own set, item and DVs. It gains no exp.") +
				"\">PARTNER · " + esc(HC.fmt.partner(ally).toUpperCase()) + "</span>";
		}
		if (mon.transformedFrom) {
			sub += "<span class=\"ib-transformed\" title=\"" + esc(HC.fmt.species(mon.transformedFrom)) + " transformed. Its level and HP are its own\">" +
				"TRANSFORMED <button class=\"chip\" data-act=\"untransform\" data-side=\"" + key + "\" title=\"Back to " +
				esc(HC.fmt.species(mon.transformedFrom)) + ", with the moves and stages it had\">REVERT</button></span>";
		}
		return "<div class=\"ib\">" +
			"<div class=\"ib-head\">" + HC.dom.link("#/dex/pokemon/" + mon.key, esc(HC.fmt.species(mon.key).toUpperCase()), "ib-name") +
			// A wild Pokemon's DVs are not known, so only a one-gender species shows a sign.
			(mon.transformedFrom ? "" : HC.fmt.genderMark(mon.key, key === "enemy" && !HC.state.trainer ? null : mon.dvs)) + sub + noteMark(key, mon) +
			"<span class=\"ib-lv\">" + (key === "enemy" ? arrow + " :L" + mon.level + expTag(mon) : ":L" + mon.level + " " + arrow) + "</span></div>" +
			"<div class=\"ib-hp\"><span class=\"ib-hplabel\">HP</span><span class=\"hpbar" + hpClass(frac) + "\" style=\"--fill:" +
			Math.round(frac * 100) + "%\"><span class=\"bar\"></span></span></div>" +
			"<div class=\"ib-sub\"><span class=\"ib-types\">" + types + "</span>" +
			(held ? "<span class=\"ib-item\">" + held + "</span>" : "") +
			"<span class=\"ib-hpnum\">" + curHp + "/" + maxHp + "</span></div>" +
			"<div class=\"ib-stats\">" + stats + "</div>" +
			"<div class=\"ib-hits\">" + hits + "</div>" +
			"<button class=\"chip ib-edit" + (editOpen[key] ? " on" : "") + "\" data-act=\"edit\" data-side=\"" + key + "\">EDIT</button>" +
			"</div>";
	}

	// The note for the Pokemon in an info box: for the enemy, the one on this
	// trainer's team first, then the species. Shown only when there is one.
	function noteMark(key, mon) {
		if (!HC.notes) {
			return "";
		}
		var t = key === "enemy" && HC.db.trainersBy.get(HC.state.trainer);
		var m = t && t.team[HC.state.enemyIndex];
		var tk = m && m.species === mon.key ? HC.notes.tmonKey(t.key, HC.state.enemyIndex) : null;
		var n = tk && HC.notes.get("tmon", tk) ? { kind: "tmon", key: tk } : HC.notes.get("pokemon", mon.key) ? { kind: "pokemon", key: mon.key } : null;
		if (!n) {
			return "";
		}
		var text = HC.notes.get(n.kind, n.key).text;
		return "<button class=\"ib-note\" data-act=\"note\" data-kind=\"" + n.kind + "\" data-key=\"" + esc(n.key) + "\" title=\"" +
			esc((n.kind === "tmon" ? "Your note on this one: " : "Your note on the species: ") + text.slice(0, 200)) + "\" aria-label=\"Open the note\">✎</button>";
	}

	// A stat stage, -6 to +6: the number, with a step either side. Clicking
	// the number puts it back to 0.
	function stepper(key, st, v) {
		var cls = v > 0 ? " up" : v < 0 ? " down" : "";
		var name = st.toUpperCase() + " stage";
		return "<span class=\"stg" + cls + "\">" +
			"<button data-act=\"stg\" data-side=\"" + key + "\" data-k=\"" + st + "\" data-d=\"-1\" aria-label=\"Lower " + name + "\"" +
			(v <= -6 ? " disabled" : "") + ">-</button>" +
			"<button class=\"stg-v\" data-act=\"stg\" data-side=\"" + key + "\" data-k=\"" + st + "\" data-d=\"0\" title=\"" + name +
			". Click to reset\">" + (v > 0 ? "+" + v : v) + "</button>" +
			"<button data-act=\"stg\" data-side=\"" + key + "\" data-k=\"" + st + "\" data-d=\"1\" aria-label=\"Raise " + name + "\"" +
			(v >= 6 ? " disabled" : "") + ">+</button></span>";
	}

	function battleRow(key, mon, arrow) {
		var s = HC.state[key];
		var shown = mon && mon.transformedFrom ? mon.key : s.species;
		var pic = "<img class=\"pixel sprite xl" + (key === "player" ? " back" : " foe") + "\" src=\"" + esc(HC.dom.pokemonImg(shown)) +
			"\" alt=\"" + esc(HC.fmt.species(shown)) + "\" width=\"112\" height=\"112\">";
		var box = infoBox(key, mon, arrow);
		return "<div class=\"brow brow-" + key + "\" id=\"row-" + key + "\">" + (key === "enemy" ? box + pic : pic + box) + "</div>";
	}

	// ------------------------------------------------------------ editors

	var editOpen = { player: false, enemy: false };

	// A shut drawer stays empty: its selects are most of the page's elements.
	function editor(key) {
		var s = HC.state[key];
		var mon = HC.state.mon(key);
		var head = "<div class=\"side side-" + key + (editOpen[key] ? "" : " shut") + "\" data-side=\"" + key + "\" id=\"edit-" + key + "\">";
		if (!editOpen[key]) {
			return head + "</div>";
		}
		return head +
			"<div class=\"fields\">" +
			"<label class=\"wide\">Pokemon " + select(speciesOptions, s.species, "data-input=\"species\"") + "</label>" +
			"<label>Level <input type=\"number\" min=\"1\" max=\"100\" data-input=\"level\" value=\"" + esc(s.level) + "\"></label>" +
			"<label>Item " + select(itemOptions, s.item, "data-input=\"item\"") + "</label>" +
			"<label>Status " + select(STATUS.filter(function (k) {
				return !mon || HC.mon.statusAllowed(mon.types, k);
			}).map(function (k) {
				return "<option value=\"" + k + "\">" + (k === "none" ? "OK" : k.toUpperCase()) + "</option>";
			}).join(""), mon ? mon.status : s.status, "data-input=\"status\"") + "</label>" +
			"<label>HP <input type=\"number\" min=\"0\" data-input=\"hp\" value=\"" + (s.hp == null ? "" : esc(s.hp)) +
			"\" placeholder=\"" + (mon ? mon.maxHp : "") + "\"></label>" +
			"</div>" +
			'<div class="move-filter"><input type="search" data-input="moveSearch" aria-label="Filter moves by name or type" placeholder="Move name or type">' +
			'<label class="tick"><input type="checkbox" data-input="learned"> Learns only</label></div>' +
			"<div class=\"moves\">" + [0, 1, 2, 3].map(function (i) {
				return "<select data-input=\"move\" data-i=\"" + i + "\" aria-label=\"Move " + (i + 1) + "\">" +
					moveOptions(moveList(s.transform ? s.transform.species : s.species), s.moves[i]) + "</select>";
			}).join("") + "</div>" +
			(liveWild(key) ? "<p class=\"faint dvs-hidden\">A wild Pokemon's DVs stay hidden in a live battle. " +
				"Damage covers every DV from 0 to 15.</p>" :
			"<div class=\"dvs\">" + ["ATK", "DEF", "SPE", "SPC"].map(function (n, i) {
				return "<label>DV " + n + " <input type=\"number\" min=\"0\" max=\"15\" data-input=\"dv\" data-i=\"" + i + "\" value=\"" + s.dvs[i] + "\"></label>";
			}).join("") + "</div>") +
			"</div>";
	}

	// ------------------------------------------------------------ live strip

	var liveSlot = null;

	function ago(t) {
		if (!t) {
			return "";
		}
		var s = Math.max(0, Math.round((Date.now() - t) / 1000));
		return s < 60 ? s + "s ago" : Math.round(s / 60) + "m ago";
	}

	// The badge count: read from the game while live, a 0-16 picker otherwise.
	function badgeControl(connected) {
		var n = Number(HC.state.badges) || 0;
		if (connected) {
			return "<span class=\"ls-badges\" title=\"From the game\">" + n + (n === 1 ? " BADGE" : " BADGES") + "</span>";
		}
		var opts = "";
		for (var i = 0; i <= 16; i++) {
			opts += "<option value=\"" + i + "\"" + (i === n ? " selected" : "") + ">" + i + (i === 1 ? " BADGE" : " BADGES") + "</option>";
		}
		return "<select class=\"ls-badges pick\" data-input=\"badges\" aria-label=\"Badges\" title=\"Badges you hold, for badge boosts\">" + opts + "</select>";
	}

	function liveStrip() {
		if (!HC.live) {
			return "<div class=\"ls\" id=\"live-strip\"><div class=\"ls-top\">" + badgeControl(false) + "</div></div>";
		}
		var L = HC.live.state;
		var on = HC.live.enabled();
		var up = on && L.connected;
		var dot = !on ? "off" : L.connected ? "on" : "warn";
		var line = !on ? "off" : L.connected ? "on · port " + HC.live.port() + (L.stateAt ? " · " + ago(L.stateAt) : "") :
			"looking on port " + HC.live.port();
		var dis = up ? "" : " disabled";
		// Heal, edge and status write to the game; the script can have them off.
		var cmdOff = up && !L.commands;
		// A partner's Pokemon on your side is not yours to edit, and the game
		// refuses every edit while a tag battle is on.
		var ally = allyOf();
		var tagLive = up && HC.live.tag && HC.live.tag();
		var lockWhy = tagLive ? "The game refuses edits during a tag battle" :
			ally ? "That is " + HC.fmt.partner(ally) + "'s Pokemon, not yours" : "";
		var cmdDis = up && !cmdOff && !lockWhy ? "" : " disabled";
		var cmdTitle = function (title) {
			return cmdOff ? HC.live.COMMANDS_OFF : lockWhy || title;
		};
		var btn = function (name, label, title, cmd) {
			return "<button class=\"chip" + (L.busy[name] ? " busy" : "") + "\" data-act=\"live\" data-name=\"" + name + "\"" +
				(cmd ? cmdDis : dis) + " title=\"" + esc(cmd ? cmdTitle(title) : title) + "\">" + label + "</button>";
		};
		var auto = HC.store.setting("liveAutoSync") !== false;
		var party = HC.state.party || [];
		var inCalc = function (m) { return m.species === HC.state.player.species && m.level === Number(HC.state.player.level); };
		var cur = ally ? null : party.find(function (m) { return m.slot === liveSlot && inCalc(m); }) || party.find(inCalc);
		var curSp = HC.db.speciesBy.get(cur ? cur.species : HC.state.player.species);
		var curTypes = curSp ? curSp.types : [];
		var chips = cur || ally ? "<span class=\"faint\">" + esc(cur ? cur.nickname || HC.fmt.species(cur.species) :
			HC.fmt.partner(ally) + "'s " + HC.fmt.species(HC.state.player.species)) + "</span>" +
			["psn", "tox", "brn", "frz", "par", "none"].filter(function (k) {
				// No chip for a status its type is immune to (Poison/Steel, Fire, Ice).
				return HC.mon.statusAllowed(curTypes, k);
			}).map(function (k) {
				return "<button class=\"chip mini\" data-act=\"status\"" + (cur ? " data-arg=\"" + k + "@" + cur.slot + "\"" + cmdDis : " disabled") +
					" title=\"" + esc(cmdTitle(k === "none" ? "Clear its status in the game" : "Give it " + k.toUpperCase() + " in the game")) + "\">" +
					(k === "none" ? "OK" : k.toUpperCase()) + "</button>";
			}).join("") : "";
		return "<div class=\"ls\" id=\"live-strip\">" +
			"<div class=\"ls-top\"><span class=\"live-label\"><span class=\"dot " + dot + "\"></span> LIVE</span>" +
			"<span class=\"faint\">" + esc(line) + "</span>" + badgeControl(up) +
			(up && HC.gameMode ? HC.gameMode.badge() : "") + "</div>" +
			"<div class=\"ls-btns\">" +
			"<button class=\"chip" + (on ? " on" : "") + "\" data-act=\"livetoggle\">" + (on ? "TURN OFF" : "TURN ON") + "</button>" +
			(on ? btn("sync", "PULL PARTY", "Read your party from the game now") + btn("boxes", "PULL BOXES", "Read every PC box now") +
				"<button class=\"chip" + (auto ? " on" : "") + "\" data-act=\"autosync\" title=\"Follow the game by itself\">AUTO SYNC</button>" +
				btn("heal", "HEAL", "Fully heal every Pokemon in your party that has not fainted", true) +
				btn("edge", "EDGE", "Put your party one exp point short of its next level", true) : "") +
			"</div>" +
			(on && chips ? "<div class=\"ls-status\">" + chips + "</div>" : "") +
			(L.note ? "<p class=\"live-note" + (L.noteBad ? " bad" : "") + "\">" + esc(L.note) + "</p>" : "") +
			(!on ? "<p class=\"faint\">Load the script in mGBA (get it in " + HC.dom.link("#/settings", "Settings") + "), then turn Live on.</p>" : "") +
			(cmdOff ? "<p class=\"faint\">Heal, edge and status are off in the script. " + esc(HC.live.COMMANDS_OFF.replace(/^Practice commands are off\. /, "")) + "</p>" : "") +
			"</div>";
	}

	// ------------------------------------------------------------ chip

	var chipOpen = false;

	function chipValue(r) {
		if (r.immune) {
			return "<span class=\"cp-none\">" + esc(r.immune) + "</span>";
		}
		var sign = r.heal ? "+" : "-";
		var hp = r.ladder ? r.ladder.join(" ") : r.min != null && r.min !== r.max ? r.min + " to " + sign + r.max : r.min != null ? r.min : r.hp;
		return sign + hp;
	}

	function chipRows(title, rows) {
		return "<p class=\"cp-title\">" + title + "</p>" + rows.map(function (r) {
			return "<div class=\"cp-row" + (r.active ? " on" : "") + (r.heal ? " heal" : "") + "\"" + (r.note ? " title=\"" + esc(r.note) + "\"" : "") + ">" +
				"<span>" + esc(r.label) + "</span><b>" + chipValue(r) + "</b></div>";
		}).join("");
	}

	function chipSide(key, foeKey, label) {
		var me = HC.state.mon(key);
		var foe = HC.state.mon(foeKey);
		if (!me || !foe) {
			return "";
		}
		var c = HC.chip.side(me, foe, {
			field: HC.state.fieldFor(), moves: HC.state[key].moves,
			substitute: key === "player" && !!(HC.state.aiCtx || {}).playerSubstitute
		});
		var total = c.total ? (c.total > 0 ? "-" : "+") + Math.abs(c.total) + " HP A TURN" : "NO CHIP NOW";
		return "<div class=\"cp-side\"><p class=\"cp-head\"><span>" + label + " " + esc(HC.fmt.species(me.key).toUpperCase()) + "</span>" +
			"<b class=\"" + (c.total > 0 ? "cp-lose" : c.total < 0 ? "cp-gain" : "") + "\">" + total + "</b></p>" +
			chipRows("END OF TURN", c.turn) + chipRows("SWITCHING IN", c.entry) + chipRows("ITS OWN DOING", c.own) + "</div>";
	}

	function chipPanel() {
		return "<div class=\"chip-panel\"><p class=\"faint\">HP lost out of max HP. Bright rows are on now.</p><div class=\"cp-sides\">" +
			chipSide("player", "enemy", "YOU") + chipSide("enemy", "player", "IT") + "</div></div>";
	}

	// ------------------------------------------------------------ effects

	function effectsStrip() {
		var f = HC.state.field;
		var chip = function (act, attrs, on, label) {
			return "<button class=\"chip fx" + (on ? " on" : "") + "\" data-act=\"" + act + "\" " + attrs + " aria-pressed=\"" + !!on + "\">" + label + "</button>";
		};
		// who: the Pokemon a side's effects cover, in a tag battle both of
		// them ("YOU + SILVER", "RED & BLUE"). OFF clears the row in one click.
		var row = function (side, label, who) {
			var s = f[side] || {};
			var any = EFFECTS.some(function (e) { return !!s[e[0]]; });
			return "<div class=\"fx-row\"><span class=\"fx-side\"" + (who ? " title=\"" + esc("Covers both Pokemon on this side: " + who) + "\"" : "") + ">" +
				label + (who ? "<small class=\"fx-who\">" + esc(who.toUpperCase()) + "</small>" : "") + "</span>" + EFFECTS.map(function (e) {
				return chip("fx", "data-side=\"" + side + "\" data-k=\"" + e[0] + "\" title=\"" + esc(e[1] + (s[e[0]] ? " is on: click to turn it off" : " is off: click to turn it on")) + "\"", s[e[0]], e[1]);
			}).join("") + "<button class=\"chip fx fx-off\" data-act=\"fxoff\" data-side=\"" + side + "\"" + (any ? "" : " disabled") +
				" title=\"Turn every effect on this side off\">OFF</button></div>";
		};
		return "<div class=\"effects\" id=\"effects\"><div class=\"fx-row\"><span class=\"fx-side\">BATTLE EFFECTS</span>" +
			WEATHERS.map(function (w) { return chip("weather", "data-w=\"" + w[0] + "\"", f.weather === w[0], w[1]); }).join("") +
			chip("chip", "title=\"Exact HP each kind of chip takes, on both sides\"", chipOpen, "CHIP") + "</div>" +
			row("player", "YOU") + row("enemy", "IT") + (chipOpen ? chipPanel() : "") + "</div>";
	}

	// ------------------------------------------------------------ fight menus

	/**
	 * The three damage colours. Kill: every roll takes all its HP. Big: some
	 * roll reaches half its max HP, or could finish it. Small: everything else.
	 */
	function tier(rg, def) {
		if (rg.min >= def.hp) {
			return "kill";
		}
		if (rg.max * 2 >= def.maxHp || rg.max >= def.hp) {
			return "big";
		}
		return "small";
	}

	/**
	 * The move capsule. The left half is the move in its type colour; the right
	 * half is a track for the HP the target has now, full at a KO. The solid
	 * fill is what every roll takes, and the lighter fill what some rolls reach.
	 */
	// Each roll as damage per use: a multi-hit move counts its average hits.
	function perUse(res) {
		return res.hits.reduce(function (n, h) { return n + h[0] * h[1]; }, 0) || 1;
	}

	// Hits picked for each multi-hit move, by side and move: the track shows
	// one count at a time.
	var hitPick = {};
	// Moves showing crit damage in the big box, by side and move.
	var critView = {};
	// The move whose rolls popup was opened with a click, which keeps it open
	// through a redraw.
	var rollsOpen = null;

	// Damage range after n hits: Triple Kick adds its kicks, the rest repeat one hit.
	function nHits(res, n, crit) {
		var key = crit ? "critRolls" : "rolls";
		if (res.kicks) {
			return res.kicks.slice(0, n).reduce(function (t, k) {
				return { min: t.min + Math.min.apply(null, k[key]), max: t.max + Math.max.apply(null, k[key]) };
			}, { min: 0, max: 0 });
		}
		return { min: Math.min.apply(null, res[key]) * n, max: Math.max.apply(null, res[key]) * n };
	}

	function capsule(type, left, track) {
		return "<div class=\"cap\"><span class=\"cap-l tc " + esc(type || "unknown") + "\">" + left + "</span>" +
			"<span class=\"cap-r\">" + track + "</span></div>";
	}

	/**
	 * The rolls popup, on the HP numbers. Of the 39 rolls, each damage value
	 * shows once with how many rolls give it, coloured by how many uses it
	 * needs to KO; the crit rolls follow. Magnitude lists every magnitude, a
	 * multi-hit move what each hit count adds up to. A click (or tap) keeps it
	 * open; hover or focus shows it too.
	 */
	function rollCells(rolls, times, hp) {
		var seen = new Map();
		rolls.forEach(function (x) { seen.set(x, (seen.get(x) || 0) + 1); });
		return Array.from(seen.keys()).sort(function (x, y) { return x - y; }).map(function (x) {
			var need = x > 0 ? Math.ceil(hp / (x * times)) : 9;
			var n = seen.get(x);
			return "<i class=\"k" + Math.min(need, 4) + "\" title=\"" + n + " of " + rolls.length + " rolls\">" + x +
				(n > 1 ? "<sub>×" + n + "</sub>" : "") + "</i>";
		}).join("");
	}

	function rollRow(head, rolls, times, hp, crit) {
		var c = crit ? " c" : "";
		return "<span class=\"rp-h" + c + "\">" + head + "</span><span class=\"rp-g" + c + "\">" + rollCells(rolls, times, hp) + "</span>";
	}

	// One total as a cell, coloured by the uses its lowest roll needs to KO.
	function totalCell(r, hp, crit) {
		var need = r.min > 0 ? Math.ceil(hp / r.min) : 9;
		return "<i class=\"k" + Math.min(need, 4) + (crit ? " c" : "") + "\">" + r.min + "-" + r.max + "</i>";
	}

	// What each hit count adds up to, with the odds when the count is random.
	function hitTotals(res, cres, hp) {
		return "<span class=\"rp-h\">TOTAL" + (cres ? " <small>normal, then all crits</small>" : "") + "</span>" + res.hits.map(function (h) {
			return "<span class=\"rp-t\"><span class=\"rp-n\">" + h[0] + " hits" + (res.hits.length > 1 ? " <small>" + esc(HC.fmt.pct(h[1])) + "</small>" : "") +
				"</span><span class=\"rp-g\">" + totalCell(nHits(res, h[0], false), hp) + (cres ? totalCell(nHits(res, h[0], true), hp, true) : "") + "</span></span>";
		}).join("");
	}

	function rollsBody(res, cres, def) {
		var hp = def.hp;
		var multi = res.hits.length > 1 || res.hits[0][0] > 1;
		if (res.magnitude) {
			return "<span class=\"rp-h\">CRITS <small>" + esc(HC.fmt.pct(res.critChance)) + " on any magnitude</small></span>" +
				res.magnitude.map(function (m) {
					return rollRow("MAGNITUDE " + m.magnitude + " <small>" + esc(HC.fmt.pct(m.p)) + " · power " + m.power + "</small>", m.rolls, 1, hp) +
						rollRow("CRIT", m.critRolls, 1, hp, true);
				}).join("");
		}
		if (res.kicks) {
			return "<span class=\"rp-h\">CRITS <small>" + esc(HC.fmt.pct(res.critChance)) + " on any kick</small></span>" +
				res.kicks.map(function (k, i) {
					return rollRow("KICK " + (i + 1), k.rolls, 1, hp) + rollRow("CRIT", k.critRolls, 1, hp, true);
				}).join("") + hitTotals(res, cres, hp);
		}
		var times = perUse(res);
		return rollRow("ROLLS" + (multi ? " <small>each hit</small>" : ""), res.rolls, times, hp) +
			(cres ? rollRow("CRITS <small>" + esc(HC.fmt.pct(res.critChance)) + "</small>", cres.rolls, times, hp, true) : "<span class=\"rp-h\">CANNOT CRIT</span>") +
			(multi ? hitTotals(res, cres, hp) : "");
	}

	function rollsPop(res, cres, def, label, key) {
		return "<span class=\"rolls" + (rollsOpen === key ? " open" : "") + "\" tabindex=\"0\" data-act=\"rolls\" data-k=\"" + esc(key) + "\">" +
			esc(label) + " <b class=\"rolls-i\" aria-hidden=\"true\">▾</b>" +
			"<span class=\"rpop\" role=\"tooltip\">" + rollsBody(res, cres, def) +
			"<span class=\"rp-key\"><i class=\"k1\"></i>KO in 1 <i class=\"k2\"></i>2 <i class=\"k3\"></i>3 <i class=\"k4\"></i>4+</span></span></span>";
	}

	// The HP a move gives its user. Full HP dims it: nothing lands until it is hurt.
	function healTag(g) {
		var hp = g.min == null ? g.hp : g.min === g.max ? g.min : g.min + "-" + g.max;
		return "<span class=\"cap-heal" + (g.full ? " full" : "") + "\" title=\"" +
			esc(g.full ? "Gives this back once it is hurt. It is at full HP now" : "HP it gets back, up to its max HP") + "\">+" + hp + " HP</span>";
	}

	// The HP a recoil move costs its user, in the same place as a heal.
	function recoilTag(g) {
		return "<span class=\"cap-heal cap-recoil\" title=\"HP it loses to recoil: 1/4 of the damage it deals\">-" +
			(g.min === g.max ? g.min : g.min + "-" + g.max) + " HP</span>";
	}

	// The defender as the game last showed it: its reported HP, else full.
	function gameView(def) {
		var s = HC.state[def.side] || {};
		var hp = s.gameHp == null || s.gameHp === "" ? def.maxHp : Math.max(0, Math.min(Number(s.gameHp), def.maxHp));
		return { hp: hp, maxHp: def.maxHp };
	}

	/**
	 * What a wild Pokemon's random DVs do to one move, as a share of the
	 * target's max HP: lowest at the DVs that help you, highest at those that
	 * hurt. Null in a trainer fight, where the DVs are known.
	 */
	function dvSpread(att, def, key, field) {
		if (HC.state.trainer) {
			return null;
		}
		var at = function (dv) {
			var foe = HC.state.mon("enemy", [dv, dv, dv, dv]);
			var a = att.side === "enemy" ? foe : att;
			var d = att.side === "enemy" ? def : foe;
			var rg = HC.odds.range(HC.damage(a, d, key, field));
			return rg ? { min: rg.min / d.maxHp * 100, max: rg.max / d.maxHp * 100 } : null;
		};
		var lo = at(0);
		var hi = at(15);
		if (!lo || !hi) {
			return null;
		}
		return { min: Math.min(lo.min, hi.min), max: Math.max(lo.max, hi.max) };
	}

	function spreadTag(att, def, key, field) {
		var s = dvSpread(att, def, key, field);
		return s ? "<span class=\"cap-dv\" title=\"Wild DVs are random. This is every DV from 0 to 15, lowest roll to highest\">DV 0-15 " +
			Math.round(s.min * 10) / 10 + "-" + Math.round(s.max * 10) / 10 + "%</span>" : "";
	}

	// One fight-menu line: the result, plus what the cursor should rank by.
	function moveRow(att, def, key, field, aiPct) {
		var mv = HC.db.movesBy.get(key);
		if (!mv) {
			return null;
		}
		var res;
		try {
			res = HC.damage(att, def, key, field);
		} catch (e) {
			return null;
		}
		var prio = HC.speed.priority(mv, att);
		var name = HC.dom.link("#/dex/move/" + mv.key, esc(mv.name.toUpperCase()), "mv-name") +
			(prio ? " <small class=\"mv-prio\">" + (prio > 0 ? "+" : "") + prio + "</small>" : "") +
			(aiPct == null ? "" : " <span class=\"ai-badge" + (att.side === "player" ? " ally-badge" : "") + "\" title=\"" +
				(att.side === "player" ? "Chance your partner's AI picks this move, at this foe" :
					loadedTag() ? "Chance the AI picks this move, at the Pokemon in the calc" : "Chance the AI picks this move") + "\">" +
				aiBadgePct(aiPct) + "</span>");
		var flat = function (text, title) {
			return { score: -1, html: "<div class=\"mr\" title=\"" + esc(title || "") + "\"><span class=\"cur\"></span>" +
				capsule(mv.type, "<span class=\"cap-name\">" + name + "</span>", "<span class=\"cap-flat\">" + esc(text) + "</span>") + "</div>" };
		};
		if (mv.effect === "EFFECT_HEAL") {
			return { score: -1, html: "<div class=\"mr\" title=\"" + esc(mv.text || "") + "\"><span class=\"cur\"></span>" +
				capsule(mv.type, "<span class=\"cap-name\">" + name + "</span>", "<span class=\"cap-flat\">" + healTag(HC.chip.heal(att, key)) + "</span>") + "</div>" };
		}
		if (key === "transform" && att.side === "enemy") {
			var you = HC.state.mon("player");
			return { score: -1, html: "<div class=\"mr\"><span class=\"cur\"></span>" +
				capsule(mv.type, "<span class=\"cap-name\">" + name + "</span>",
					you ? "<button class=\"cap-flat cap-transform\" data-act=\"transform\" title=\"Copy your " +
						esc(HC.fmt.species(you.key)) + " as it is now: species, types, moves, DVs, stats and stages. It keeps its own level and HP." +
						" Picking another of yours afterwards leaves it as it is.\">TRANSFORM INTO " + esc(HC.fmt.species(you.key).toUpperCase()) + "</button>" :
						"<span class=\"cap-flat\">status</span>") + "</div>" };
		}
		if (res.category === "status") {
			return flat("status", mv.text);
		}
		if (res.immune) {
			return flat("no effect");
		}
		if (res.varies) {
			return flat("depends on the last hit");
		}
		var fang = mv.effect === "EFFECT_SUPER_FANG";
		// Crits always show beside the normal hits. A move that cannot crit has none.
		var cres = HC.odds.critOnly(res);
		var rg = HC.odds.range(res);
		var sum = fang ? null : HC.odds.summary(res, def.hp);
		var crg = cres ? HC.odds.range(cres) : null;
		var pct = function (x) {
			var v = x / def.maxHp * 100;
			return v >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
		};
		var counts = res.hits.map(function (h) { return h[0]; });
		// Triple Kick's kicks differ, so it names its total, not one hit.
		var each = !res.kicks && (counts.length > 1 || counts[0] > 1);
		var hits = each ? " · each hit" : res.kicks ? " · all kicks" : "";
		// A multi-hit move shows the hit count picked on its toggle.
		var pickKey = att.side + ":" + key;
		var picked = counts.length > 1 ? (counts.indexOf(hitPick[pickKey]) >= 0 ? hitPick[pickKey] : counts[0]) : null;
		var toggle = counts.length > 1 ? "<span class=\"hit-pick\">" + counts.map(function (n) {
			return "<button class=\"hp-n" + (n === picked ? " on" : "") + "\" data-act=\"hits\" data-k=\"" + esc(pickKey) + "\" data-n=\"" + n + "\">" +
				n + "</button>";
		}).join("") + "<small>HITS</small></span>" : "";
		if (picked || res.kicks) {
			rg = nHits(res, picked || counts[0], false);
			crg = cres ? nHits(res, picked || counts[0], true) : null;
		}
		// The colours and the track follow the HP the game reported (full HP
		// when it has reported none); an HP typed into EDIT changes only the
		// OHKO chance.
		var seen = gameView(def);
		// Clicking the small box swaps it with the big one: the big box, the
		// track, its colour and the OHKO tag then follow the crit damage.
		var showCrit = !!(crg && critView[pickKey]);
		var big = showCrit ? crg : rg;
		var small = showCrit ? rg : crg;
		var t = tier(big, seen);
		// The track is the HP it has now, so it is full exactly at a KO.
		var fill = function (x) { return (Math.min(1, x / Math.max(1, seen.hp)) * 100).toFixed(1) + "%"; };
		// OHKO only when every normal roll kills; a chance or a crit says nothing.
		var ohko = !fang && big.min >= def.hp;
		var swap = " data-act=\"critview\" data-k=\"" + esc(pickKey) + "\" title=\"Swap normal and crit damage\"";
		// The HP numbers follow the big box.
		var shown = (showCrit ? cres : res).rolls;
		var hpText = (each ? Math.min.apply(null, shown) + "-" + Math.max.apply(null, shown) : big.min + "-" + big.max) + " HP" + hits;
		var gain = mv.effect === "EFFECT_LEECH_HIT" ? healTag(HC.chip.drain(att, def, shown)) :
			mv.effect === "EFFECT_RECOIL_HIT" ? recoilTag(HC.chip.recoil(att, def, shown)) : "";
		return {
			score: rg.max / def.hp + (sum && sum.hits === 1 ? sum.chance : 0),
			html: "<div class=\"mr " + t + "\"><span class=\"cur\"></span>" +
				capsule(mv.type, "<span class=\"cap-name\">" + name + "</span><span class=\"cap-sub\">" + rollsPop(res, cres, seen, hpText, pickKey) + "</span>" + toggle,
					"<i class=\"cap-some\" style=\"width:" + fill(big.max) + "\"></i><i class=\"cap-all\" style=\"width:" + fill(big.min) + "\"></i>" +
					"<span class=\"cap-out\"><b class=\"cap-pct" + (showCrit ? " is-crit\"" + swap : "\"") + ">" + (showCrit ? "<small>CRIT</small> " : "") +
					pct(big.min) + "-" + pct(big.max) + "%</b>" +
					(ohko ? "<span class=\"cap-ohko\">OHKO</span>" : "") + gain +
					(small ? "<span class=\"cap-critpct" + (showCrit ? " is-normal" : "") + "\"" + swap + ">" + (showCrit ? "NORMAL " : "CRIT ") +
						pct(small.min) + "-" + pct(small.max) + "%</span>" : "") + spreadTag(att, def, key, field) + "</span>") + "</div>"
		};
	}

	// The cursor sits on your strongest move, and on the move the AI likes most.
	// `head` goes above the moves (the enemy's turn chip).
	function fightMenu(att, def, moves, field, pctOf, head) {
		var rows = moves.filter(Boolean).map(function (k) {
			var r = moveRow(att, def, k, field, pctOf ? (pctOf[k] == null ? null : pctOf[k]) : null);
			if (r) {
				r.key = k;
			}
			return r;
		}).filter(Boolean);
		if (!rows.length) {
			return "<div class=\"fmenu\">" + (head || "") + "<p class=\"mr-flat\">No moves.</p></div>";
		}
		var best = 0;
		rows.forEach(function (r, i) {
			var s = pctOf ? (pctOf[r.key] || 0) : r.score;
			var b = pctOf ? (pctOf[rows[best].key] || 0) : rows[best].score;
			if (s > b) {
				best = i;
			}
		});
		return "<div class=\"fmenu\">" + (head || "") + rows.map(function (r, i) {
			return i === best ? r.html.replace("<span class=\"cur\"></span>", "<span class=\"cur\">▶</span>") : r.html;
		}).join("") + "</div>";
	}

	// ------------------------------------------------------------ AI

	// What the AI reads that the calc cannot see on the board.
	// Leech Seed, Perish Song, the screens and Safeguard come from BATTLE EFFECTS.
	var AI_FLAGS = [
		["enemyFirstTurn", "It hasn't moved since it came in"],
		["playerFirstTurn", "You haven't moved since you came in"],
		["enemyLastMon", "It is its last Pokemon"],
		["playerLastMon", "You are on your last Pokemon"],
		["noDamageTurns", "It has not hurt you for 4 turns"],
		["playerSubstitute", "You have a Substitute"],
		["playerConfused", "You are confused"],
		["playerToxic", "You are badly poisoned"],
		["playerAttracted", "You are in love"],
		["playerCursed", "You are cursed"],
		["playerNightmare", "You have a Nightmare"],
		["playerEncored", "You are Encored"],
		["playerTrapped", "You cannot switch (Mean Look)"],
		["playerBound", "You are wrapped (Wrap, Fire Spin...)"],
		["playerRollout", "You are mid Rollout or Fury Cutter"],
		["playerMinimized", "You used Minimize"],
		["playerUnderground", "You are underground (Dig)"],
		["playerFlying", "You are in the air (Fly)"],
		["playerCharging", "You are charging a move"],
		["enemyProtectedLastTurn", "It used Protect or Endure last turn"],
		["enemyLockedOn", "It has locked on to you"],
		["enemyConfused", "It is confused"],
		["enemyPartyStatused", "One of its benched Pokemon has a status"],
		["enemyFocusEnergy", "It used Focus Energy"],
		["playerFocusEnergy", "You used Focus Energy"],
		["enemySubstitute", "It has a Substitute"]
	];

	// These live on the side, not in the AI context, so a switch clears them
	// and the crit odds read them too.
	var SIDE_FLAGS = {
		enemyFocusEnergy: ["enemy", "focusEnergy"],
		playerFocusEnergy: ["player", "focusEnergy"],
		enemySubstitute: ["enemy", "substitute"]
	};

	/**
	 * The fight-menu badge is whole percent, but a move the AI can still pick
	 * must never read 0% (a Risky boom at full HP is often 0.1-0.5%), nor
	 * one it might skip read 100%.
	 */
	function aiBadgePct(p) {
		if (p > 0 && p < 0.005) {
			return "<1%";
		}
		if (p < 1 && p > 0.995) {
			return ">99%";
		}
		return HC.fmt.pct(p, 0);
	}

	function aiOn() {
		return HC.store.setting("aiOdds") !== false && !!HC.ai;
	}

	function aiContext() {
		var c = Object.assign({ enemyFirstTurn: true, playerFirstTurn: true }, HC.state.aiCtx || {});
		var fe = HC.state.field.enemy || {};
		var fp = HC.state.field.player || {};
		c.enemyReflect = !!fe.reflect;
		c.enemyLightScreen = !!fe.lightScreen;
		c.enemySafeguard = !!fe.safeguard;
		c.enemySeeded = !!fe.leechSeed;
		c.enemySpikes = !!fe.spikes;
		c.playerSafeguard = !!fp.safeguard;
		c.playerSpikes = !!fp.spikes;
		// Leech Seed never takes on a Grass type, so a seeding fight leaves it alone.
		var me = HC.state.mon("player");
		c.playerSeeded = !!fp.leechSeed && !(me && me.types.indexOf("grass") >= 0);
		c.playerPerish = !!fp.perish;
		c.playerIdentified = !!(HC.state.player.flags || {}).identified;
		c.playerMinimized = !!c.playerMinimized || !!(HC.state.player.flags || {}).minimized;
		// Only moves your Pokemon still has count as seen.
		var mine = HC.state.player.moves.filter(Boolean);
		c.playerRevealed = (c.playerRevealed || []).filter(function (k) { return mine.indexOf(k) >= 0; });
		if (c.playerLastMove && mine.indexOf(c.playerLastMove) < 0) {
			c.playerLastMove = "";
		}
		if (c.playerLastMove && c.playerRevealed.indexOf(c.playerLastMove) < 0) {
			c.playerRevealed.push(c.playerLastMove);
		}
		c.wild = !HC.state.trainer;
		c.enemyTransformed = !!HC.state.enemy.transform;
		// The AI's own sleep turns: the game's counter while live, else 2 (fast
		// asleep) for an enemy set to SLP. Snore and Sleep Talk go by it.
		if (HC.state.enemy.status === "slp" && !c.enemySleepCounter) {
			var lb = HC.live && HC.live.state && HC.live.state.snapshot && HC.live.state.snapshot.battle;
			c.enemySleepCounter = (lb && lb.enemy && (lb.enemy.status & 7)) || 2;
		}
		Object.keys(SIDE_FLAGS).forEach(function (k) {
			c[k] = !!(HC.state[SIDE_FLAGS[k][0]].flags || {})[SIDE_FLAGS[k][1]];
		});
		if ((HC.state.aiCtx || {}).enemyLastMon == null) {
			var t = HC.db.trainersBy.get(HC.state.trainer);
			if (t) {
				var dead = HC.run.deadSlots(t.key);
				c.enemyLastMon = !t.team.some(function (m, i) { return i !== HC.state.enemyIndex && !dead.has(i); });
			} else {
				c.enemyLastMon = true;
			}
		}
		return c;
	}

	/**
	 * Which turn the odds are for, over the enemy's moves. The ROM's set-up and
	 * first-turn rules read whether each side has moved since it came in, and
	 * the live link sets both; a click sets both to the other reading.
	 */
	function turnChip() {
		var c = aiContext();
		var label = c.enemyFirstTurn && c.playerFirstTurn ? "TURN 1" : c.enemyFirstTurn ? "ITS TURN 1" :
			c.playerFirstTurn ? "YOUR TURN 1" : "LATER TURN";
		var first = c.enemyFirstTurn || c.playerFirstTurn;
		return "<p class=\"ai-turn\"><button class=\"chip mini" + (first ? " on" : "") + "\" data-act=\"aiturn\" title=\"" +
			esc("The AI's odds for " + (first ? "a Pokemon that has not moved since it came in" : "a later turn") +
				". Click for " + (first ? "a later turn." : "turn 1.")) + "\">" + label + "</button></p>";
	}

	function aiPrediction(e, p, f) {
		if (!aiOn()) {
			return null;
		}
		try {
			return HC.ai.predict(e, p, HC.state.enemy.moves.filter(Boolean), "smart", aiContext(), f);
		} catch (err) {
			if (window.console) {
				console.error(err);
			}
			return null;
		}
	}

	// "+2", or "+2 61%, 0 39%" when the layer is a coin flip.
	function distText(d) {
		var keys = Object.keys(d || {}).map(Number).sort(function (a, b) { return a - b; });
		var sign = function (k) { return (k > 0 ? "+" : "") + k; };
		if (keys.length === 1) {
			return sign(keys[0]);
		}
		return keys.map(function (k) { return sign(k) + " " + HC.fmt.pct(d[k], 0); }).join(", ");
	}

	function layerLines(m) {
		return (m.layers || []).map(function (l) {
			return "<span class=\"ai-layer\"><b>" + esc(l.layer) + "</b> " + (l.dist ? esc(distText(l.dist)) : "") +
				(l.note ? " <i>" + esc(l.note) + "</i>" : "") + "</span>";
		}).join("");
	}

	/**
	 * Move smearing, per move: which move the AI was really looking at when it
	 * scored this slot, and how often that changed the score.
	 */
	function smearTags(m) {
		var other = (m.seenAs || []).filter(function (x) { return x.index !== m.index && x.p > 0.004; });
		if (!other.length) {
			return "";
		}
		var seen = other.map(function (x) {
			return esc(x.name.toUpperCase()) + (x.p < 0.995 ? " " + HC.fmt.pct(x.p, 0) : "");
		}).join(", ");
		var mv = HC.db.movesBy.get(m.key);
		var what = HC.ai.isAttack(mv) ?
			"This attack should be discouraged (+2) when it is not the strongest, but the AI is reading another move here, so it can escape." :
			"This is not an attack, so Aggressive should leave it alone, but the AI is reading an attack here and discourages it (+2).";
		var tag = "<span class=\"cat seen\" title=\"When Aggressive scores this slot it is reading this move instead: its pointer fell behind after it discouraged an earlier move.\">SEEN AS " + seen + "</span>";
		if (m.smear > 0.004) {
			tag += "<span class=\"cat smear\" title=\"" + esc(what) + "\">SMEAR" + (m.smear < 0.995 ? " " + HC.fmt.pct(m.smear, 0) : "") + "</span>";
		}
		return tag;
	}

	// Does the trainer switch instead of attacking?
	function switchLine(e, p) {
		var t = HC.db.trainersBy.get(HC.state.trainer);
		if (!t || t.team.length < 2 || !HC.ai.predictSwitch) {
			return "";
		}
		var sw;
		try {
			sw = HC.ai.predictSwitch(t.team, { active: HC.state.enemyIndex, fainted: HC.run.deadSlots(t.key), enemy: e, player: p,
				enemyMoves: HC.state.enemy.moves.filter(Boolean), ctx: aiContext() });
		} catch (err) {
			return "";
		}
		var to = sw.target >= 0 && t.team[sw.target] ? HC.fmt.species(t.team[sw.target].species) : "";
		var head = sw.chance > 0 ?
			"<b class=\"sw-odds\">" + HC.fmt.pct(sw.chance, 0) + "</b> to switch to <b>" + esc(to) + "</b> instead of attacking" :
			"<b class=\"sw-odds none\">0%</b> It stays in";
		return "<div class=\"ai-switch" + (sw.chance > 0 ? " on" : "") + "\"><p class=\"ai-sub\">MID-TURN SWITCH" +
			(sw.score != null ? " <span class=\"faint\">matchup " + sw.score + " (10 is even)</span>" : "") + "</p>" +
			"<p>" + head + ".</p>" +
			(sw.notes.length ? "<p class=\"faint\">" + sw.notes.map(esc).join(" · ") + "</p>" : "") +
			"<p class=\"faint\">The move odds above are for the turns it attacks.</p></div>";
	}

	function aiDetails(pred, e, p) {
		if (!HC.ai) {
			return "";
		}
		var note = pred ? {
			wild: "Wild Pokemon pick a usable move at random.",
			locked: "It is locked into " + HC.fmt.move(pred.lockedMove) + ".",
			none: "No moves to score."
		}[pred.mode] || "" : "";
		var scored = pred && pred.mode === "scored";
		var rows = pred && pred.moves ? pred.moves.map(function (m) {
			return "<li class=\"ai-row" + (m.smear > 0.004 ? " smeared" : "") + "\"><div class=\"ai-top\">" +
				"<span class=\"ai-name\">" + HC.dom.link("#/dex/move/" + m.key, esc(m.name)) + "</span>" +
				"<b>" + HC.fmt.pct(m.pct, 1) + "</b>" +
				(scored ? "<span class=\"ai-score\" title=\"Average score. Every move starts at 20 and the lowest wins.\">" + (Math.round(m.score * 10) / 10) + "</span>" : "") +
				(m.unusable ? "<span class=\"cat\">CANNOT USE</span>" : "") +
				(m.sureKill ? "<span class=\"cat kill\">SURE KO</span>" : m.kill > 0 ? "<span class=\"cat kill\">KO " + HC.fmt.pct(m.kill, 0) + "</span>" : "") +
				smearTags(m) + "</div>" +
				(m.layers && m.layers.length ? "<div class=\"ai-layers\">" + layerLines(m) + "</div>" : "") + "</li>";
		}).join("") : "";
		var smear = scored && pred.smear > 0.004 ?
			"<div class=\"textbox ai-smear\"><b>MOVE SMEARING</b> is changing scores here" + (pred.smear < 0.995 ? " " + HC.fmt.pct(pred.smear, 0) + " of the time" : "") +
			". When Aggressive discourages a move, it forgets to step on to the next one, so the slots below are scored as if they " +
			"were that earlier move: a status move can be discouraged like an attack, and a weak attack can escape. " +
			HC.dom.link("#/ai", "How it works") + "</div>" : "";
		var ctx = HC.state.aiCtx || {};
		var now = aiContext();
		var flags = AI_FLAGS.map(function (fl) {
			return "<label class=\"tick\"><input type=\"checkbox\" data-input=\"aictx\" data-k=\"" + fl[0] + "\" id=\"ai-" + fl[0] + "\"" +
				(now[fl[0]] ? " checked" : "") + "> " + esc(fl[1]) + "</label>";
		}).join("");
		var mine = HC.state.player.moves.filter(Boolean);
		var revealed = mine.map(function (k) {
			return "<label class=\"tick\"><input type=\"checkbox\" data-input=\"airev\" data-k=\"" + esc(k) + "\"" +
				(now.playerRevealed.indexOf(k) >= 0 ? " checked" : "") + "> " + esc(HC.fmt.move(k)) + "</label>";
		}).join("");
		return "<details class=\"more ai-more\"" + (aiDetails.open ? " open" : "") + "><summary data-act=\"aiopen\">AI DETAILS" +
			(scored && pred.smear > 0.004 ? " <span class=\"cat smear\">SMEAR</span>" : "") + "</summary>" +
			"<p class=\"mb-actions\"><button class=\"chip" + (aiOn() ? " on" : "") + "\" data-act=\"aitoggle\">AI ODDS " + (aiOn() ? "ON" : "OFF") + "</button></p>" +
			(note ? "<p class=\"dim\">" + esc(note) + "</p>" : "") +
			(rows ? "<ul class=\"ai-list\">" + rows + "</ul>" +
				(scored ? "<p class=\"faint\">Every move starts at 20. Each line is what a layer added; the lowest total is used, ties at random.</p>" : "") : "") +
			smear + (scored && e && p ? switchLine(e, p) : "") +
			"<p class=\"ai-sub\">WHAT HAS HAPPENED</p>" +
			"<div class=\"ai-flags\">" + flags +
			"<label class=\"aic-last\">Your last move <select data-input=\"ailast\" id=\"ai-last\"><option value=\"\">None</option>" +
			mine.map(function (k) {
				return "<option value=\"" + esc(k) + "\"" + (ctx.playerLastMove === k ? " selected" : "") + ">" + esc(HC.fmt.move(k)) + "</option>";
			}).join("") + "</select></label></div>" +
			(revealed ? "<p class=\"ai-sub\">MOVES OF YOURS IT HAS SEEN <span class=\"faint\">for its matchup score, Counter and Mirror Coat</span></p>" +
				"<div class=\"ai-flags\">" + revealed + "</div>" : "") + "</details>";
	}

	// ------------------------------------------------------------ teams

	/**
	 * Every team in the fight's set, down the right side. The fight on screen
	 * is coloured by what switches in after its Pokemon faints:
	 *   next   the one the ROM sends next (an arrow over it)
	 *   random every remaining one is a bad pick, so the ROM picks at random
	 *   no     cannot come in;  dead  right-clicked or 0 HP live
	 * Fights that run back to back sit together on one rail, labelled B2B,
	 * B2B2B and so on. Each trainer's own note goes under its team.
	 */
	// Prize money is doubled once a Pokemon holding Amulet Coin is sent out
	// (CheckAmuletCoin), so the calc doubles it while yours holds one.
	// In a tag battle it is your own Pokemon's item that counts, not a partner's.
	function coin() {
		var s = HC.state.player.ally ? HC.state.tagMine : HC.state.player;
		return !!s && s.item === "amulet-coin";
	}

	function prizeTitle() {
		return coin() ? "Prize money, doubled: your Pokemon holds Amulet Coin." :
			"Prize money. Doubled if a Pokemon holding Amulet Coin is sent out.";
	}

	function teams(p) {
		var t = HC.db.trainersBy.get(HC.state.trainer);
		if (!t) {
			return HC.wild.panel(p);
		}
		var set = HC.run.fightSet(t.key);
		var sw = null;
		var dead = HC.run.deadSlots(t.key);
		if (p && HC.ai && t.team.length > 1) {
			var fainted = new Set(dead);
			fainted.add(HC.state.enemyIndex);
			sw = HC.ai.predictSwitchIn(t.team,
				{ active: HC.state.enemyIndex, fainted: fainted, myTypes: p.types, myName: p.key });
		}
		// The tag battle in the calc: the other foe's Pokemon out now is marked OUT.
		var here = HC.run.tagOf(t);
		var field = HC.state.tagField || {};
		// "FIGHT n OF N" counts battles: a tag pair is one.
		var unitOf = new Map();
		var units = 0;
		set.fights.forEach(function (f, n) {
			if (!(n > 0 && HC.run.tagE2(f) && set.fights[n - 1].key === f.tag.lead)) {
				units++;
			}
			unitOf.set(f.key, units);
		});
		// foe: 1 or 2 inside a tag battle, else 0.
		function fight(f, foe) {
			var on = f.key === t.key;
			var tagHere = !!(foe && here && HC.run.fightKey(f.key) === here.lead.key);
			var fdead = on ? dead : HC.run.deadSlots(f.key);
			var outAt = tagHere && !on && field[f.key] != null ? Number(field[f.key]) : -1;
			var tiles = f.team.map(function (m, i) {
				var cls = "et-mon";
				var mark = "";
				var why = "";
				var out = false;
				if (fdead.has(i)) {
					cls += " dead";
					why = "Dead. Right-click to bring it back.";
				} else if (on && i === HC.state.enemyIndex) {
					cls += " act";
					why = foe ? "In the calc now." : "Out now.";
				} else if (i === outAt) {
					cls += " out";
					out = true;
					why = "Out now beside the one you are calcing. Click to calc it.";
				} else if (on && sw) {
					var s = sw.slots[i];
					if (i === sw.next) {
						cls += " nx";
						mark = "▼";
						why = "Comes in next: " + s.reason + ".";
					} else if (sw.randomPool && sw.randomPool.indexOf(i) >= 0) {
						cls += " rd";
						mark = "▼";
						why = "Every remaining pick is bad, so the game picks one of these at random.";
					} else if (s && s.eligible) {
						cls += " no";
						why = "Not next: " + s.reason + ".";
					}
				}
				var note = HC.notes && HC.notes.get("tmon", HC.notes.tmonKey(f.key, i));
				if (note) {
					cls += " noted";
				}
				var dvs = m.dvs || [15, 15, 15, 15];
				var sign = HC.fmt.genderSign(m.species, dvs);
				var title = HC.fmt.species(m.species) + (sign ? " " + sign : "") + " Lv " + m.level + (m.item ? " holding " + HC.fmt.item(m.item) + (HC.dom.isHax(m.item) ? " (hax item)" : "") : "") +
					(why ? "\n" + why : "") + (note ? "\nNote: " + note.text.slice(0, 200) : "") + "\nRight-click to mark it dead.";
				var label = foe ? HC.fmt.species(m.species) + " Lv " + m.level + ", foe " + foe + " " + HC.fmt.shortTrainer(f) +
					(cls.indexOf(" act") >= 0 ? ", in the calc" : out ? ", out now" : "") + (cls.indexOf(" dead") >= 0 ? ", dead" : "") :
					HC.fmt.species(m.species) + (why ? ". " + why : "");
				return "<div class=\"et-slot\"><span class=\"et-arrow" + (cls.indexOf(" rd") >= 0 ? " rd" : "") + "\" aria-hidden=\"true\">" + mark + "</span>" +
					"<button class=\"" + cls + "\" data-act=\"enemy\" data-key=\"" + esc(f.key) + "\" data-i=\"" + i + "\" data-dead=\"" + esc(f.key) +
					"\" title=\"" + esc(title) + "\" aria-label=\"" + esc(label) + "\">" +
					HC.dom.sprite(m.species, "sprite") + "<span class=\"et-lv\">" + m.level + "</span>" + itemMark(m.item) +
					HC.fmt.genderMark(m.species, dvs, "et-gen") + (out ? "<span class=\"et-out\" aria-hidden=\"true\">OUT</span>" : "") + "</button></div>";
			}).join("");
			var head = foe ? "FOE " + foe + " · " : set.units > 1 ? "FIGHT " + unitOf.get(f.key) + " OF " + set.units + " · " : "";
			return "<div class=\"et-fight" + (on ? " here" : "") + "\">" +
				"<p class=\"et-head\">" + head +
				HC.dom.link("#/trainer/" + f.key, esc(HC.fmt.trainer(f).toUpperCase())) +
				(f.reward ? " <span class=\"prize\" title=\"" + esc(prizeTitle()) + "\">" + esc(HC.fmt.prize(f, coin()) + (coin() ? " ×2" : "")) + "</span>" : "") + "</p>" +
				"<div class=\"et-row\">" + tiles + "</div>" +
				(f.note ? "<p class=\"et-tnote\">" + esc(f.note) + "</p>" : "") + "</div>";
		}
		// A tag battle: both foes' teams on one aqua rail, full colour while it
		// is the battle in the calc. Alone it names the battle and its prize.
		function tagRail(e1, e2, nested) {
			var sum = HC.fmt.prizeTotal([e1, e2], coin());
			var on = here && HC.run.fightKey(e1.key) === here.lead.key;
			return "<div class=\"et-tag" + (on ? " here" : "") + "\"><p class=\"et-tag-label\" title=\"" +
				esc("Both teams fight you at once, one Pokemon each on the field. The game pays both prizes.") + "\">" +
				(nested ? "TAG · 2 VS 2" : "TAG BATTLE · 2 VS 2") + (sum && !nested ? " · " + esc(sum) : "") + "</p>" +
				fight(e1, 1) + fight(e2, 2) + "</div>";
		}
		// A group's fights, each tag pair on its own rail.
		function groupHtml(g, nested) {
			var out = "";
			for (var k = 0; k < g.length; k++) {
				var f = g[k];
				var nx = g[k + 1];
				var tg = HC.run.tagOf(f);
				if (tg && nx && tg.e1.key === f.key && tg.e2.key === nx.key) {
					out += tagRail(f, nx, nested);
					k++;
				} else {
					out += fight(f, 0);
				}
			}
			return out;
		}
		// A b2b fight (or a tag battle's second foe) joins the one before it,
		// inside the same gauntlet.
		var groups = [];
		set.fights.forEach(function (f) {
			var last = groups[groups.length - 1];
			if (last && HC.run.joined(f) && (f.gauntlet || "") === (last[0].gauntlet || "")) {
				last.push(f);
			} else {
				groups.push([f]);
			}
		});
		var gauntlet = set.kind === "gauntlet";
		var body = groups.map(function (g) {
			var n = HC.run.units(g);
			var sum = HC.fmt.prizeTotal(g, coin());
			return n < 2 ? groupHtml(g, gauntlet) : "<div class=\"et-chain\"><p class=\"et-chain-label\">" + HC.run.chainLabel(n) +
				(sum ? " · " + esc(sum) : "") + "</p>" + groupHtml(g, true) + "</div>";
		}).join("");
		return "<div class=\"eteams\"><button class=\"chip quiet tb-clear\" data-act=\"cleardead\" title=\"Bring every Pokemon in this set back\">CLEAR DEAD</button>" +
			(gauntlet ? "<p class=\"et-set\">" +
			esc(HC.fmt.title(set.fights[0].gauntlet).toUpperCase()) +
			(HC.fmt.prizeTotal(set.fights) ? " · " + esc(HC.fmt.prizeTotal(set.fights, coin())) : "") + "</p>" : "") +
			body + "</div>";
	}

	// info.team: in Game Order, this Pokemon is on the loaded fight's team.
	function myTile(x, info) {
		var m = x.m;
		// Never lit while a tag partner's Pokemon is in the calc, even one of
		// yours of the same species and level.
		var on = !HC.state.player.ally && m.species === HC.state.player.species && m.level === Number(HC.state.player.level);
		// Game Order also greys a Pokemon the game says has fainted (0 HP).
		var dead = m.box >= HC.box.DEAD_FIRST || m.status === "dead" ||
			(HC.plan.view() === "game" && m.hp === 0 && m.maxhp > 0);
		var frac = m.maxhp ? m.hp / m.maxhp : null;
		return "<button class=\"my-mon" + (on ? " on" : "") + (dead ? " dead" : "") + "\" data-act=\"use\" data-uid=\"" + esc(x.uid) + "\"" +
			(loadedTag() ? " aria-pressed=\"" + on + "\"" : "") + " title=\"" +
			esc((m.nickname ? m.nickname + " (" + HC.fmt.species(m.species) + ")" : HC.fmt.species(m.species)) +
				(HC.fmt.genderSign(m.species, m.dvs) ? " " + HC.fmt.genderSign(m.species, m.dvs) : "") + " Lv " + m.level +
				(m.hp != null && m.maxhp ? " " + m.hp + "/" + m.maxhp : "") +
				(m.item ? " holding " + HC.fmt.item(m.item) + (HC.dom.isHax(m.item) ? " (hax item)" : "") : "")) + "\">" +
			HC.dom.sprite(m.species, "sprite") + "<span class=\"et-lv\">" + m.level + "</span>" + itemMark(m.item) +
			HC.fmt.genderMark(m.species, m.dvs, "et-gen") +
			(info && info.team ? "<span class=\"bv-onteam\" title=\"On your team for this fight\">T</span>" : "") +
			(frac == null ? "" : "<span class=\"hpbar mini" + hpClass(frac) + "\" style=\"--fill:" + Math.round(frac * 100) + "%\"><span class=\"bar\"></span></span>") +
			"</button>";
	}

	// The box panel is mid-drag: a repaint would drop the tile being dragged.
	function boxHeld() {
		return !!(HC.boxview && HC.boxview.busy && HC.boxview.busy());
	}

	// ------------------------------------------------------------ page

	function battle() {
		var p = HC.state.mon("player");
		var e = HC.state.mon("enemy");
		var sp = speedMarks(p, e);
		// Yours on the left, its on the right, level with each other.
		return battleRow("player", p, sp.player) + battleRow("enemy", e, sp.enemy);
	}

	function results() {
		var p = HC.state.mon("player");
		var e = HC.state.mon("enemy");
		if (!p || !e) {
			return "<p class=\"faint\">Pick both Pokemon.</p>";
		}
		var f = HC.state.fieldFor();
		var pred = aiPrediction(e, p, f);
		var pctOf = null;
		if (pred && pred.mode === "scored" && pred.moves) {
			pctOf = {};
			pred.moves.forEach(function (m) { pctOf[m.key] = m.pct; });
		}
		var key = "<p class=\"dmg-view faint\"><span class=\"dv-key\"><i class=\"s\"></i>every roll <i class=\"m\"></i>some rolls" +
			" · full means a KO · click the HP for every roll</span></p>";
		return key + "<div class=\"fmenus\">" + fightMenu(p, e, HC.state.player.moves, f, null) +
			fightMenu(e, p, HC.state.enemy.moves, f, pctOf, pctOf ? turnChip() : "") + "</div>" + aiDetails(pred, e, p);
	}

	function bottom() {
		var p = HC.state.mon("player");
		return "<div class=\"cbottom\"><div class=\"cleft\">" + "<div class=\"frame dark mybox\">" +
			HC.boxview.render({ tile: myTile, title: "YOUR POKEMON", usable: true }) + "</div></div>" +
			"<div class=\"frame dark theirs\">" + teams(p) + "</div></div>";
	}

	/**
	 * The fights either side of the one loaded, in run order: the order the
	 * Trainers tab lists, so PREV and NEXT walk a back-to-back or a gauntlet
	 * fight by fight. Rival versions for another starter are skipped. With no
	 * trainer loaded, NEXT is the first fight.
	 */
	function neighbours(key) {
		var all = HC.db.trainers;
		var t = HC.db.trainersBy.get(key);
		// An original from the Extra tab is not in the run: no step either way.
		if (t && t.original) {
			return { prev: null, next: null };
		}
		// A tag battle is one step: from either half, PREV goes from before its
		// lead and NEXT from after its second foe, and no step lands on a
		// second foe (its lead stands for the battle).
		var tag = t ? HC.run.tagOf(t) : null;
		var lo = tag ? all.indexOf(tag.e1) : t ? all.indexOf(t) : -1;
		var hi = tag ? all.indexOf(tag.e2) : lo;
		var stop = function (f) { return HC.run.shown(f) && !HC.run.tagE2(f); };
		return {
			prev: lo < 0 ? null : all.slice(0, lo).reverse().find(stop) || null,
			next: (hi < 0 ? all : all.slice(Math.max(lo, hi) + 1)).find(stop) || null
		};
	}

	/**
	 * The way out of a back-to-back or gauntlet the loaded fight is part of:
	 * the fight before its first fight and the one after its last. A gauntlet
	 * is skipped whole, back-to-backs inside it too.
	 *
	 * @return {object|null} {label: "GAUNTLET" | "B2B" | "B2B2B" ..., before, after}
	 */
	function skips(t) {
		if (!t || t.original) {
			return null;
		}
		var set = HC.run.fightSet(t.key);
		// A tag battle alone is one battle: PREV and NEXT already step over it.
		if (set.kind === "single" || set.kind === "tag" || set.fights.length < 2) {
			return null;
		}
		return {
			label: set.kind === "gauntlet" ? "GAUNTLET" : HC.run.chainLabel(set.units),
			before: neighbours(set.fights[0].key).prev,
			after: neighbours(set.fights[set.fights.length - 1].key).next
		};
	}

	// The trainer picker as a Crystal text box, centred, PREV left and NEXT
	// right; in a back-to-back or gauntlet, SKIP buttons sit outside those.
	// The box shows the name with its split and place on a line below; the
	// real select lies invisibly over it, so clicks and keys open the list.
	// A fight's leg and place, once when they have the same name.
	function legPlace(t) {
		var leg = HC.fmt.leg(t.leg), place = HC.fmt.place(t.area);
		return leg === place ? [leg] : [leg, place];
	}

	function trainerBar() {
		var w = HC.state.wild;
		var got = w ? HC.wild.pick(w) : null;
		var nb = neighbours(HC.state.trainer || (w && w.from) || "");
		var t = HC.db.trainersBy.get(HC.state.trainer);
		var sk = skips(t);
		var tag = t ? HC.run.tagOf(t) : null;
		var tagPrize = tag ? HC.fmt.prizeTotal([tag.e1, tag.e2]) : "";
		var shown = tag ? "<b>" + esc(HC.fmt.tagName(tag)) + "</b><small>" + esc(["TAG 2 VS 2"].concat(legPlace(tag.e1))
			.concat(tagPrize ? [tagPrize + " prize"] : [], tag.partner ? ["with " + HC.fmt.partner(tag.partner)] : []).join(" · ")) + "</small>" : null;
		var skip = function (to, dir) {
			if (!sk) {
				return "";
			}
			var words = dir < 0 ? "◀◀ SKIP<small>to before the " + sk.label + "</small>" : "SKIP ▶▶<small>to after the " + sk.label + "</small>";
			return to ? "<button class=\"chip tb-step tb-skip\" data-act=\"step\" data-key=\"" + esc(to.key) + "\" title=\"" +
				esc((dir < 0 ? "Skip back past the " : "Skip past the ") + sk.label + ": " + battleName(to)) + "\">" + words + "</button>" :
				"<button class=\"chip tb-step tb-skip\" disabled>" + words + "</button>";
		};
		var step = function (to, dir) {
			var label = dir < 0 ? "◀ PREV" : "NEXT ▶";
			return to ? "<button class=\"chip tb-step\" data-act=\"step\" data-key=\"" + esc(to.key) + "\" title=\"" +
				esc((dir < 0 ? "Previous: " : "Next: ") + battleName(to)) + "\">" + label + "</button>" :
				"<button class=\"chip tb-step\" disabled>" + label + "</button>";
		};
		return "<div class=\"tbar\">" + skip(sk && sk.before, -1) + step(nb.prev, -1) + "<label class=\"tb-pick\"><span class=\"tb-cur\" aria-hidden=\"true\">▶</span>" +
			"<span class=\"tb-show\" aria-hidden=\"true\">" + (shown || "<b>" + esc(t ? HC.fmt.trainer(t) : got ? "Wild Pokemon" : "Pick a trainer") + "</b>" +
			(t ? "<small>" + esc(legPlace(t).join(" · ") + (t.reward ? " · " + HC.fmt.prize(t) + " prize" : "")) + "</small>" : got ? "<small>" + esc(got.place.name + " · " + got.table.label +
				(got.time ? " · " + got.time.label : "")) + "</small>" : "")) + "</span>" +
			"<span class=\"tb-arrow\" aria-hidden=\"true\">▼</span>" +
			"<select data-input=\"trainer\" aria-label=\"Trainer\">" + trainerOptions(HC.state.trainer) + "</select></label>" +
			step(nb.next, 1) + skip(sk && sk.after, 1) + "</div>" +
			HC.dom.locationNote(t ? HC.db.placesBy.get(t.area) || HC.db.placeOfArea.get(t.area) : got && got.place);
	}

	var drawnSig = "";

	function render() {
		options();
		drawnSig = fightSig();
		return "<h1 class=\"calc-title\">Calc</h1>" +
			"<section class=\"frame bscreen\">" + trainerBar() +
			"<div id=\"calc-battle\">" + battle() + "</div>" +
			editor("enemy") + editor("player") +
			"<div class=\"strips\">" + liveStrip() + effectsStrip() + "</div>" +
			"</section>" +
			"<div id=\"calc-results\">" + results() + "</div>" +
			"<div id=\"calc-bottom\">" + bottom() + "</div>";
	}

	// Only touch a region whose HTML changed. A live update mostly changes
	// nothing, and rebuilding what is on screen costs far more than comparing.
	function paint(id, html) {
		var el = document.getElementById(id);
		if (el && el.paintedHtml !== html) {
			el.innerHTML = html;
			el.paintedHtml = html;
		}
	}

	function redraw() {
		if (boxHeld()) {
			return;
		}
		paint("calc-battle", battle());
		paint("calc-results", results());
		// Not while you are typing fight notes: that would drop the caret.
		var a = document.activeElement;
		if (!(a && a.closest && a.closest("#calc-bottom .bv-notes"))) {
			paint("calc-bottom", bottom());
		}
		var fx = document.getElementById("effects");
		var html = effectsStrip();
		if (fx && fx.outerHTML !== html) {
			fx.outerHTML = html;
		}
	}

	function redrawEditor(key) {
		var el = document.getElementById("edit-" + key);
		if (el) {
			el.outerHTML = editor(key);
		}
	}

	// What the rest of the page is drawn from: the trainer bar and the open
	// drawers only change when one of these does.
	function fightSig() {
		var s = HC.state;
		return [s.trainer, s.enemyIndex, s.enemy.species, s.enemy.level, s.player.species, s.player.level, !!s.wild,
			s.enemy.transform ? s.enemy.transform.species : "",
			// A tag battle: which partner Pokemon is yours now, and who is out.
			s.player.ally ? s.player.ally.key + ":" + s.player.ally.i : "", s.tagField ? JSON.stringify(s.tagField) : ""].join("|");
	}

	function sideOf(el) {
		var s = el.closest("[data-side]");
		return s ? s.getAttribute("data-side") : null;
	}

	function update(el, fn, again) {
		var key = sideOf(el);
		fn(HC.state[key], key);
		HC.state.emit("edit");
		if (again) {
			redrawEditor(key);
		}
		redraw();
	}

	function findUid(uid) {
		var x = HC.plan.gameMons().find(function (y) { return y.uid === uid; });
		return x ? x.m : null;
	}

	var acts = {
		rolls: function (el, e) {
			// Reading or scrolling the open popup leaves it open.
			if (e && e.target.closest && e.target.closest(".rpop")) {
				return;
			}
			var k = el.getAttribute("data-k");
			rollsOpen = rollsOpen === k ? null : k;
			HC.router.refresh();
		},
		transform: function () {
			HC.state.transformEnemy();
			HC.router.refresh();
		},
		untransform: function () {
			HC.state.untransformEnemy();
			HC.router.refresh();
		},
		critview: function (el) {
			var k = el.getAttribute("data-k");
			critView[k] = !critView[k];
			HC.router.refresh();
		},
		hits: function (el) {
			hitPick[el.getAttribute("data-k")] = Number(el.getAttribute("data-n"));
			HC.router.refresh();
		},
		species: function (el) {
			update(el, function (s) {
				s.species = el.value;
				var sp = HC.db.speciesBy.get(el.value);
				s.moves = sp ? HC.state.levelMoves(sp.key, Number(s.level) || 1) : s.moves;
				if (sp && !HC.mon.statusAllowed(sp.types, s.status)) {
					s.status = "none";
				}
				s.hp = null;
				s.gameHp = null;
			}, true);
		},
		level: function (el) { update(el, function (s) { s.level = el.value; s.hp = null; s.gameHp = null; }); },
		item: function (el) {
			update(el, function (s) {
				var old = s.item;
				s.item = el.value;
				HC.state.entryItem(s, old);
			});
		},
		status: function (el) { update(el, function (s) { s.status = el.value; }); },
		hp: function (el) { update(el, function (s) { s.hp = el.value === "" ? null : Number(el.value); }); },
		moveSearch: filterMoves,
		learned: filterMoves,
		move: function (el) {
			update(el, function (s) { s.moves[Number(el.getAttribute("data-i"))] = el.value; });
			var side = el.closest(".side");
			if (side.querySelector('input[type="search"]').value || side.querySelector('[data-input="learned"]').checked) {
				filterMoves(el);
			}
		},
		dv: function (el) {
			update(el, function (s) {
				s.dvs[Number(el.getAttribute("data-i"))] = Math.max(0, Math.min(15, Number(el.value) || 0));
			});
		},
		stg: function (el) {
			var side = HC.state[el.getAttribute("data-side")];
			var k = el.getAttribute("data-k");
			var d = Number(el.getAttribute("data-d"));
			side.stages = side.stages || {};
			side.stages[k] = d === 0 ? 0 : Math.max(-6, Math.min(6, (side.stages[k] || 0) + d));
			HC.state.emit("edit");
			redraw();
		},
		edit: function (el) {
			var key = el.getAttribute("data-side");
			editOpen[key] = !editOpen[key];
			redrawEditor(key);
			el.classList.toggle("on", editOpen[key]);
		},
		badges: function (el) {
			HC.state.badges = Math.max(0, Math.min(16, Number(el.value) || 0));
			HC.state.emit("edit");
			redraw();
		},
		trainer: function (el) {
			HC.state.resetAi();
			// A tag battle picked here starts over: every first Pokemon out.
			HC.state.setEnemyFromTrainer(el.value, 0, { restart: true });
			HC.router.refresh();
		},
		scouttable: function (el) {
			HC.wild.load({ place: HC.state.wild.place, id: el.getAttribute("data-k"), time: HC.state.wild.time });
			HC.router.refresh();
		},
		scouttime: function (el) {
			HC.wild.load({ place: HC.state.wild.place, id: HC.state.wild.id, time: el.getAttribute("data-k") });
			HC.router.refresh();
		},
		scoutmon: function (el) {
			var w = HC.state.wild;
			HC.state.setEnemyWild(w, el.getAttribute("data-key"), Number(el.getAttribute("data-level")));
			HC.router.refresh();
		},
		step: function (el) {
			HC.state.resetAi();
			HC.state.setEnemyFromTrainer(el.getAttribute("data-key"), 0);
			HC.router.refresh();
		},
		enemy: function (el) {
			// Another Pokemon of this fight came in; a tile from another fight in
			// the set is a new fight. The other foe of a tag battle is the same
			// battle: the field, your side and the plan stay.
			var key = el.getAttribute("data-key") || HC.state.trainer;
			var i = Number(el.getAttribute("data-i"));
			if (key === HC.state.trainer || HC.state.sameTag(HC.state.trainer, key)) {
				HC.state.newEnemy();
			} else {
				HC.state.resetAi();
			}
			HC.state.setEnemyFromTrainer(key, i);
			HC.router.refresh();
		},
		// A tag partner's Pokemon onto your side; yours is kept for the way back.
		ally: function (el) {
			var p = HC.db.partnersBy.get(el.getAttribute("data-key"));
			if (p) {
				liveSlot = null;
				HC.state.setAlly(p, Number(el.getAttribute("data-i")) || 0);
				HC.router.refresh();
			}
		},
		allyback: function () {
			HC.state.allyBack();
			HC.router.refresh();
		},
		cleardead: function () {
			var t = HC.db.trainersBy.get(HC.state.trainer);
			if (t) {
				HC.run.fightSet(t.key).fights.forEach(function (f) { HC.run.clearDead(f.key); });
				redraw();
			}
		},
		chip: function () {
			chipOpen = !chipOpen;
			redraw();
		},
		weather: function (el) {
			var w = el.getAttribute("data-w");
			HC.state.field.weather = HC.state.field.weather === w ? "none" : w;
			HC.state.emit("edit");
			redraw();
		},
		fxoff: function (el) {
			var side = el.getAttribute("data-side");
			HC.state.field[side] = {};
			HC.state.emit("edit");
			redraw();
		},
		fx: function (el) {
			var side = el.getAttribute("data-side");
			var k = el.getAttribute("data-k");
			HC.state.field[side] = HC.state.field[side] || {};
			HC.state.field[side][k] = !HC.state.field[side][k];
			HC.state.emit("edit");
			redraw();
		},
		use: function (el) {
			var m = findUid(el.getAttribute("data-uid"));
			if (m) {
				liveSlot = m.slot;
				// One of yours in place of a partner's: the kept one is stale now.
				HC.state.tagMine = null;
				HC.state.setPlayer(m);
				HC.router.refresh();
			}
		},
		live: function (el) {
			HC.live.run(el.getAttribute("data-name"));
		},
		autosync: function () {
			HC.store.setting("liveAutoSync", HC.store.setting("liveAutoSync") === false);
			redrawLive();
		},
		note: function (el) {
			HC.notes.open(el.getAttribute("data-kind"), el.getAttribute("data-key"));
		},
		aitoggle: function () {
			HC.store.setting("aiOdds", !aiOn());
			redraw();
		},
		aiopen: function (el) {
			aiDetails.open = !el.parentNode.open;
		},
		aictx: function (el) {
			var k = el.getAttribute("data-k");
			if (SIDE_FLAGS[k]) {
				var side = HC.state[SIDE_FLAGS[k][0]];
				side.flags = Object.assign({}, side.flags);
				side.flags[SIDE_FLAGS[k][1]] = el.checked;
			} else {
				HC.state.aiCtx = Object.assign({}, HC.state.aiCtx || {});
				HC.state.aiCtx[k] = el.checked;
			}
			HC.state.emit("edit");
			redraw();
		},
		airev: function (el) {
			var k = el.getAttribute("data-k");
			var cur = ((HC.state.aiCtx || {}).playerRevealed || []).filter(function (m) { return m !== k; });
			if (el.checked) {
				cur.push(k);
			}
			HC.state.aiCtx = Object.assign({}, HC.state.aiCtx || {}, { playerRevealed: cur });
			HC.state.emit("ai");
		},
		aiturn: function () {
			var c = aiContext();
			var first = !(c.enemyFirstTurn || c.playerFirstTurn);
			HC.state.aiCtx = Object.assign({}, HC.state.aiCtx || {}, { enemyFirstTurn: first, playerFirstTurn: first });
			HC.state.emit("edit");
			redraw();
		},
		ailast: function (el) {
			HC.state.aiCtx = Object.assign({}, HC.state.aiCtx || {}, { playerLastMove: el.value });
			HC.state.emit("edit");
			redraw();
		},
		livetoggle: function () {
			HC.live.choose(!HC.live.enabled());
		}
	};
	// The live status chips (data-act="status") share a name with the editor's
	// status select (data-input="status"); tell them apart here.
	var editStatus = acts.status;
	acts.status = function (el) {
		if (el.tagName === "SELECT") {
			editStatus(el);
		} else {
			HC.live.run("status", el.getAttribute("data-arg"));
		}
	};

	function redrawLive() {
		if (boxHeld()) {
			return;
		}
		var ls = document.getElementById("live-strip");
		if (ls) {
			ls.outerHTML = liveStrip();
		}
	}

	function onCalc() {
		return document.body.getAttribute("data-page") === "calc";
	}

	// Right-click an enemy Pokemon to mark it dead, or alive again.
	function onContext(e) {
		var el = e.target.closest ? e.target.closest("[data-dead]") : null;
		if (!el || !onCalc()) {
			return;
		}
		e.preventDefault();
		HC.run.toggleDead(el.getAttribute("data-dead"), Number(el.getAttribute("data-i")));
		redraw();
	}

	// Live changes repaint the strip; a new snapshot repaints the tab, unless
	// you are typing in an editor.
	function mount() {
		if (mount.hooked) {
			return;
		}
		mount.hooked = true;
		document.addEventListener("contextmenu", onContext);
		// A saved note shows its mark straight away.
		if (HC.notes) {
			HC.notes.onChange = function () {
				if (onCalc()) {
					redraw();
				}
			};
		}
		if (!HC.live) {
			return;
		}
		HC.live.on(function () {
			if (onCalc()) {
				redrawLive();
			}
		});
		HC.state.on(function (what) {
			// Mid-drag the drop repaints; dragend repaints a missed one.
			if ((what !== "live" && what !== "box") || !onCalc() || boxHeld()) {
				return;
			}
			var a = document.activeElement;
			if (fightSig() === drawnSig || (a && a.closest && a.closest(".side, .bv-notes"))) {
				redraw();
				return;
			}
			HC.router.refresh();
		});
	}

	HC.pages.tab({ id: "calc", label: "CALC", href: "#/calc" });
	HC.pages.add({ id: "calc", route: /^\/calc\/?$/, render: render, mount: mount, acts: acts,
		title: function () { return "Calc"; } });
	HC.calc = { results: results, tier: tier, moveRow: moveRow, teams: teams, bottom: bottom,
		trainerOptions: trainerOptions, trainerBar: trainerBar, neighbours: neighbours, skips: skips,
		aiPrediction: aiPrediction, effectsStrip: effectsStrip,
		liveStrip: liveStrip, battle: battle, fightSig: fightSig, acts: acts };
})(window.HC);
