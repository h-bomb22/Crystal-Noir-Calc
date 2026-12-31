/*
 * Frags: KOs per Pokemon you caught.
 *
 *   BY SPLIT     one row per Pokemon, one column per split
 *   WHERE FROM   per Pokemon, every fight its KOs came from, for one split or
 *                the whole game
 *
 * Counts come from two places and add up:
 *   frag-log     every KO the live link saw (js/live/bridge.js), with the
 *                killer, its nickname and caught place, and the fight
 *   frag-manual  {rowId: {leg: n}} - the + and - buttons
 *   frag-save    the save file those two belong to (player id and name)
 *   frag-shelf   {save: {log, manual, at}} - the sheets of the last few other saves
 * A row is a Pokemon: nickname, evolution line and caught place, so a Pokemon
 * keeps one row as it evolves and shows its latest form. Rows come from the
 * party, the PC, the Box tab's hand-added Pokemon and the log itself, so a
 * Pokemon you released keeps its KOs. Wild KOs count only when ticked.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;

	// Letters and digits only: the game writes MR.MIME where the Dex has Mr. Mime,
	// and a nickname can lose its gender sign on the way out of the game.
	function squash(s) {
		return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
	}

	var lineNames = null;

	// An unnamed Pokemon's "nickname" is its species name, which the game rewrites
	// as it evolves, so any name from its own line counts as no nickname.
	function nickOf(m) {
		if (!lineNames) {
			lineNames = new Set(HC.db.species.map(function (s) { return HC.run.familyRoot(s.key) + "|" + squash(s.name); }));
		}
		var nick = m.nickname || "";
		return lineNames.has(HC.run.familyRoot(m.species) + "|" + squash(nick)) ? "" : nick;
	}

	function rowId(m) {
		return [nickOf(m).toUpperCase(), HC.run.familyRoot(m.species), m.caught || ""].join("|");
	}

	// The split a KO belongs to: the fight's own, else the badges held then.
	// At 8 badges the Elite Gauntlet comes before Jasmine; a KO logged by an
	// older script has no Gauntlet flag and is filed under the Gauntlet.
	function legOf(entry) {
		var t = entry.trainer && HC.db.trainersBy.get(entry.trainer);
		if (t) {
			return t.leg;
		}
		var leg = HC.run.legFor(entry.badges || 0);
		return leg ? leg.key : HC.db.legs[0].key;
	}

	function countWild() {
		return HC.store.setting("fragsWild") === true;
	}

	// A state read and a KO can pass each other, so a KO a moment ahead of the
	// play time just read is not from the future.
	var AHEAD_SECONDS = 3;
	// The same trainer again straight after, this soon in play time, is the
	// fight redone after a reset, not a retry after a whiteout.
	var REDO_SECONDS = 90;

	/**
	 * The second and later copies of one KO. A KO is one script load's seq
	 * (boot:fseq, script v15). Older records have no seq, but nothing but a copy
	 * matches another on the save, the play time to the second, the fight, the
	 * enemy slot, the victim and the killer. Copies came from the calc open in
	 * two tabs, each logging every KO: left in, the second copy of a fight read
	 * as the fight redone after a reset and took the first one off.
	 *
	 * @param {Array} log frag-log
	 * @return {Set<number>} indices into log
	 */
	function dupes(log) {
		var seen = new Set();
		var out = new Set();
		log.forEach(function (e, i) {
			var key = null;
			if (e.boot != null && e.fseq != null) {
				key = "s|" + e.boot + "|" + e.fseq;
			} else if (e.played != null) {
				key = "c|" + [e.save || "", e.played, e.trainer || "", e.wild ? 1 : 0, e.slot, e.victim,
					e.level, e.killer, e.nickname || "", e.caught || "", e.badges].join("|");
			}
			if (key === null) {
				return;
			}
			if (seen.has(key)) {
				out.add(i);
			} else {
				seen.add(key);
			}
		});
		return out;
	}

	/**
	 * KOs that never happened in the game as it stands: the player reset or
	 * loaded an older save and played on, so the log holds both tries.
	 *
	 *   rewound   a KO logged later carries an earlier play time, so the game
	 *             went back past this one
	 *   refought  the same trainer was fought again, starting before the play
	 *             time had passed the end of the first try (the game went back
	 *             to before that fight), or straight after with nothing between
	 *             and within REDO_SECONDS of it ending. A rematch, or a retry
	 *             after a whiteout, comes later in play time and keeps both.
	 *             Without play time (an old script), the last fight counts.
	 *
	 * A new fight starts at another trainer, when the play time goes back, or
	 * when an enemy slot faints a second time. KOs are only weighed against KOs
	 * of the same save (e.save), so a KO from the next run that slips in before
	 * the sheet changes saves takes nothing off this one. The order is the order
	 * the KOs reached this browser, so a merged file slots in by time.
	 *
	 * @param {Array} log frag-log
	 * @return {Set<number>} indices into log
	 */
	function deadKos(log) {
		var dead = dupes(log);
		var bySave = new Map();
		log.forEach(function (e, i) {
			if (dead.has(i)) {
				return;
			}
			var k = e.save || "";
			if (!bySave.has(k)) {
				bySave.set(k, []);
			}
			bySave.get(k).push(i);
		});
		bySave.forEach(function (idx) { deadInSave(log, idx, dead); });
		return dead;
	}

	// The battle a KO is from: the lead of a tag battle (the live link sets
	// e.fight to it), else the trainer.
	function fightOf(e) {
		return HC.run.fightKey(e.fight || e.trainer);
	}

	// Which enemy Pokemon fainted: the victim's own trainer and its slot.
	function slotOf(e) {
		return e.slot == null ? null : (e.trainer || "") + ":" + e.slot;
	}

	function deadInSave(log, idx, dead) {
		var order = idx.slice().sort(function (a, b) {
			return ((log[a].at || 0) - (log[b].at || 0)) || a - b;
		});
		var low = null;
		for (var k = order.length - 1; k >= 0; k--) {
			var e = log[order[k]];
			if (e.played == null) {
				continue;
			}
			if (low != null && e.played > low + AHEAD_SECONDS) {
				dead.add(order[k]);
			}
			low = low == null ? e.played : Math.min(low, e.played);
		}
		var fights = [];
		var cur = null;
		order.forEach(function (i) {
			var e = log[i];
			// A tag partner's KO is not yours: it never counts, and never ends a fight.
			if (e.partner) {
				return;
			}
			if (e.wild || !e.trainer) {
				// Something else happened in between: the next fight is not the
				// one straight after.
				if (fights.length && fights[fights.length - 1]) {
					fights.push(null);
				}
				cur = null;
				return;
			}
			// A tag battle is one fight (its lead's), and a slot is the victim's
			// own trainer's: enemy 1's first and enemy 2's first are two slots.
			var fk = fightOf(e);
			var sl = slotOf(e);
			var again = cur && ((e.played != null && cur.played != null && e.played + AHEAD_SECONDS < cur.played) ||
				(sl != null && cur.slots.has(sl)));
			if (!cur || cur.trainer !== fk || again) {
				cur = { trainer: fk, idx: [], slots: new Set(), first: null, played: null };
				fights.push(cur);
			}
			cur.idx.push(i);
			if (sl != null) {
				cur.slots.add(sl);
			}
			if (e.played != null) {
				cur.first = cur.first == null ? e.played : cur.first;
				cur.played = e.played;
			}
		});
		fights.forEach(function (f, at) {
			if (!f) {
				return;
			}
			var redos = fights.slice(at + 1).filter(function (g, n) {
				if (!g || g.trainer !== f.trainer) {
					return false;
				}
				if (f.played == null || g.first == null) {
					return true;
				}
				// Straight after, a slower retry still started soon after the
				// first try ended; a rematch or a walk back from a whiteout is
				// longer than that.
				return g.first < f.played + (n === 0 ? REDO_SECONDS : AHEAD_SECONDS);
			});
			if (!redos.length) {
				return;
			}
			// Only the enemy Pokemon fought again were undone. A savestate loaded
			// partway through a fight replays the rest of it, and the KOs from
			// before that state still happened. Without slots, the whole try goes.
			var again = new Set();
			var bySlot = redos.every(function (g) { return g.slots.size > 0; });
			redos.forEach(function (g) { g.slots.forEach(function (sl) { again.add(sl); }); });
			f.idx.forEach(function (i) {
				var sl = slotOf(log[i]);
				if (!bySlot || sl == null || again.has(sl)) {
					dead.add(i);
				}
			});
		});
	}

	/**
	 * Take the KOs that never happened off a log.
	 *
	 * @param {Array} log frag-log
	 * @return {Array} what is left, in the same order
	 */
	function tidy(log) {
		var dead = deadKos(log);
		return dead.size ? log.filter(function (e, i) { return !dead.has(i); }) : log;
	}

	// Tidies the stored log; true if anything came off.
	function tidyStored() {
		var log = HC.store.get("frag-log", []);
		var kept = tidy(log);
		if (kept.length === log.length) {
			return false;
		}
		HC.store.set("frag-log", kept);
		return true;
	}

	function sheet() {
		var rows = new Map();
		function row(m) {
			var id = rowId(m);
			var r = rows.get(id);
			if (!r) {
				r = { id: id, nickname: nickOf(m), species: m.species, caught: m.caught || "", dead: false, counts: {} };
				rows.set(id, r);
			}
			// Gender needs the DVs, which only a Pokemon you still have carries.
			if (Array.isArray(m.dvs) && !r.dvs) {
				r.dvs = m.dvs;
			}
			if (HC.run.familyStage(m.species) > HC.run.familyStage(r.species)) {
				r.species = m.species;
			}
			return r;
		}
		(HC.state.party || []).forEach(row);
		(HC.state.box || []).forEach(function (m) {
			row(m).dead = m.box >= (HC.box ? HC.box.DEAD_FIRST : 13);
		});
		(HC.box ? HC.box.mine() : []).forEach(function (m) {
			row(m).dead = m.status === "dead";
		});
		var log = HC.store.get("frag-log", []);
		var dead = deadKos(log);
		log.forEach(function (e, i) {
			if (!e.killer || e.partner || dead.has(i) || (e.wild && !countWild())) {
				return;
			}
			var r = row({ nickname: e.nickname, species: e.killer, caught: e.caught });
			var leg = legOf(e);
			r.counts[leg] = (r.counts[leg] || 0) + 1;
			r.log = r.log || [];
			r.log.push({ leg: leg, e: e, i: i });
		});
		var manual = HC.store.get("frag-manual", {});
		Object.keys(manual).forEach(function (id) {
			// Saved before rows went by evolution line, an id can name any form.
			var parts = id.split("|");
			var r = row({ nickname: parts[0], species: parts[1], caught: parts[2] });
			Object.keys(manual[id]).forEach(function (key) {
				var leg = manualLeg(key);
				r.counts[leg] = Math.max(0, (r.counts[leg] || 0) + manual[id][key]);
				r.manual = r.manual || {};
				r.manual[leg] = (r.manual[leg] || 0) + manual[id][key];
				r.manualIds = (r.manualIds || []).concat(r.manualIds && r.manualIds.indexOf(id) >= 0 ? [] : [id]);
			});
		});
		return Array.from(rows.values()).filter(function (r) { return HC.db.speciesBy.has(r.species); });
	}

	function total(r) {
		return Object.keys(r.counts).reduce(function (a, k) { return a + r.counts[k]; }, 0);
	}

	function mode() {
		return HC.store.setting("fragsView") === "from" ? "from" : "split";
	}

	// WHERE FROM: per Pokemon, a line per fight with what it knocked out.
	function fromView(rows) {
		var pick = HC.store.setting("fragsFrom") || "";
		var order = new Map(HC.db.legs.map(function (l, i) { return [l.key, i]; }));
		var runAt = new Map(HC.db.trainers.map(function (t, i) { return [t.key, i]; }));
		// KOs by a tag partner, per battle: shown as "+n by H" on its line.
		var byAlly = new Map();
		var log = HC.store.get("frag-log", []);
		var gone = deadKos(log);
		log.forEach(function (e, i) {
			if (e.partner && !gone.has(i) && (e.fight || e.trainer)) {
				var k = fightOf(e);
				byAlly.set(k, (byAlly.get(k) || 0) + 1);
			}
		});
		var chips = "<div class=\"chips frag-legs\"><button class=\"chip" + (!pick ? " on" : "") + "\" data-act=\"from\" data-leg=\"\">ALL GAME</button>" +
			HC.db.legs.map(function (l) {
				return "<button class=\"chip leg-chip" + (pick === l.key ? " on" : "") + "\" data-act=\"from\" data-leg=\"" + esc(l.key) +
					"\" style=\"--leg:" + esc(l.color || "#62606c") + "\">" + esc(l.label) + "</button>";
			}).join("") + "</div>";
		var cards = rows.map(function (r, at) {
			var fights = new Map();
			(r.log || []).forEach(function (x) {
				if (pick && x.leg !== pick) {
					return;
				}
				var fk = x.e.trainer ? fightOf(x.e) : "";
				var k = x.leg + "|" + (fk || (x.e.wild ? "wild" : "?"));
				if (!fights.has(k)) {
					fights.set(k, { leg: x.leg, trainer: fk, wild: x.e.wild, victims: [] });
				}
				fights.get(k).victims.push({ key: x.e.victim, i: x.i });
			});
			Object.keys(r.manual || {}).forEach(function (leg) {
				if ((!pick || leg === pick) && r.manual[leg]) {
					fights.set(leg + "|manual", { leg: leg, manual: r.manual[leg], victims: [] });
				}
			});
			if (!fights.size) {
				return "";
			}
			var lines = Array.from(fights.values()).sort(function (a, b) {
				return (order.get(a.leg) - order.get(b.leg)) || ((runAt.get(a.trainer) || 1e9) - (runAt.get(b.trainer) || 1e9));
			}).map(function (f) {
				var leg = HC.db.legsBy.get(f.leg) || {};
				var t = f.trainer && HC.db.trainersBy.get(f.trainer);
				var tag = t && HC.run.tagOf(t);
				var ally = tag && tag.partner && byAlly.get(t.key);
				var fight = f.manual != null ? "Counted by hand" : t ? HC.dom.link("#/trainer/" + t.key, esc(tag ? HC.fmt.tagName(tag) : HC.fmt.trainer(t))) +
					(tag ? " <span class=\"cat tag\">TAG</span>" : "") +
					" <span class=\"faint\">" + esc(HC.fmt.place(t.area)) + "</span>" +
					(ally ? " <span class=\"faint frag-ally\" title=\"" + esc("KOs by " + HC.fmt.partner(tag.partner) + "'s Pokemon: not yours, so not counted") + "\">+" +
						ally + " by " + esc(HC.fmt.partner(tag.partner)) + "</span>" : "") : f.wild ? "Wild Pokemon" : "Unknown fight";
				var n = f.manual != null ? f.manual : f.victims.length;
				var kod = f.victims.map(function (v) {
					return (v.key ? HC.dom.link("#/dex/pokemon/" + v.key, esc(HC.fmt.species(v.key)), "dexlink") : "<span class=\"faint\">?</span>") +
						"<button class=\"fc-x\" data-act=\"dropko\" data-i=\"" + v.i + "\" title=\"Remove this KO\" aria-label=\"Remove this KO\">×</button>";
				});
				var clear = f.manual != null ? "<button class=\"fc-x\" data-act=\"dropmanual\" data-row=\"" + at + "\" data-leg=\"" + esc(f.leg) +
					"\" title=\"Clear what was counted by hand\" aria-label=\"Clear what was counted by hand\">×</button>" : "";
				return "<tr><td><span class=\"leg-dot\" style=\"--leg:" + esc(leg.color || "#62606c") + "\"></span>" + esc(leg.label || f.leg) + "</td>" +
					"<td>" + fight + clear + "</td><td>" + (kod.join(", ") || "<span class=\"faint\">-</span>") + "</td><td class=\"num\"><b>" + n + "</b></td></tr>";
			}).join("");
			var sum = Array.from(fights.values()).reduce(function (a, f) { return a + (f.manual != null ? f.manual : f.victims.length); }, 0);
			return "<section class=\"frame dark frag-from" + (r.dead ? " dead" : "") + "\"><p class=\"frame-title\">" + HC.dom.sprite(r.species, "sprite small") +
				esc((r.nickname || HC.fmt.species(r.species)).toUpperCase()) + HC.fmt.genderMark(r.species, r.dvs) + " <span class=\"faint\">" + esc(HC.fmt.species(r.species)) + " · " + sum +
				" frag" + (sum === 1 ? "" : "s") + "</span>" + (r.dead ? " <span class=\"cat kill\">DEAD</span>" : "") + "</p>" +
				"<div class=\"table-wrap\"><table class=\"grid\"><thead><tr><th>SPLIT</th><th>FIGHT</th><th>KO'D</th><th class=\"num\">#</th></tr></thead><tbody>" +
				lines + "</tbody></table></div></section>";
		}).filter(Boolean).join("");
		return chips + (cards || "<p class=\"faint\">No frags " + (pick ? "in this split" : "yet") + ".</p>");
	}

	function render() {
		tidyStored();
		var rows = sheet().sort(function (a, b) { return total(b) - total(a); });
		var hideEmpty = HC.store.setting("fragsHideEmpty") !== false;
		var cur = HC.run.currentLeg();
		var now = cur ? cur.key : HC.db.legs[0].key;
		var legs = HC.db.legs.filter(function (l) {
			return !hideEmpty || l.key === now || rows.some(function (r) { return r.counts[l.key]; });
		});
		var head = "<tr><th>POKEMON</th>" + legs.map(function (l) {
			return "<th class=\"num frag-leg\" style=\"--leg:" + esc(l.color || "#62606c") + "\" title=\"" + esc(l.label) + "\">" +
				esc(l.label.replace(/^The /, "").slice(0, 7)) + "</th>";
		}).join("") + "<th class=\"num\">TOTAL</th></tr>";
		var body = rows.map(function (r, i) {
			return "<tr class=\"" + (r.dead ? "dead" : "") + "\"><td class=\"frag-mon\">" + HC.dom.sprite(r.species, "sprite small") +
				"<span><b>" + esc(r.nickname || HC.fmt.species(r.species)) + "</b>" + HC.fmt.genderMark(r.species, r.dvs) + (r.dead ? " <span class=\"cat kill\">DEAD</span>" : "") +
				"<br><span class=\"faint\">" + esc(HC.fmt.species(r.species)) + (r.caught ? " · " + esc(HC.fmt.place(r.caught)) : "") +
				"</span></span></td>" + legs.map(function (l) {
					var n = r.counts[l.key] || 0;
					return "<td class=\"num frag-cell\"><button class=\"fc-btn\" data-act=\"minus\" data-row=\"" + i + "\" data-leg=\"" + esc(l.key) +
						"\" aria-label=\"One fewer\">-</button><span>" + (n || "") + "</span><button class=\"fc-btn\" data-act=\"plus\" data-row=\"" + i +
						"\" data-leg=\"" + esc(l.key) + "\" aria-label=\"One more\">+</button></td>";
				}).join("") + "<td class=\"num\"><b>" + total(r) + "</b></td></tr>";
		}).join("");
		sheet.rows = rows;
		var log = HC.store.get("frag-log", []);
		var m = mode();
		return "<h1>Frags</h1>" +
			"<p class=\"dim\">KOs by each Pokemon you caught. The live link counts them as you play. + and - fix a count, and - takes off the latest KO. " +
				"If you reset or load an older save and fight a trainer again, only the last try counts, and a new game starts a new sheet.</p>" +
			"<div class=\"mb-actions\">" +
			"<span class=\"bv-views\"><button class=\"chip" + (m === "split" ? " on" : "") + "\" data-act=\"mode\" data-m=\"split\">BY SPLIT</button>" +
			"<button class=\"chip" + (m === "from" ? " on" : "") + "\" data-act=\"mode\" data-m=\"from\">WHERE FROM</button></span>" +
			"<label class=\"tick\"><input type=\"checkbox\" id=\"frags-wild\" data-input=\"wild\"" + (countWild() ? " checked" : "") + "> Count wild KOs</label>" +
			"<label class=\"tick\"><input type=\"checkbox\" id=\"frags-hide\" data-input=\"hide\"" + (hideEmpty ? " checked" : "") + "> Hide empty splits</label>" +
			"<button class=\"btn quiet\" data-act=\"csv\" title=\"The sheet as a spreadsheet\">DOWNLOAD CSV</button>" +
			"<button class=\"btn quiet\" data-act=\"export\" title=\"Every KO, to bring back with IMPORT\">BACKUP (.JSON)</button>" +
			"<label class=\"btn quiet file-btn\">IMPORT<input type=\"file\" id=\"frags-import\" accept=\".json,application/json\" data-input=\"import\"></label>" +
			"<button class=\"btn quiet\" data-act=\"reset\">RESET</button>" +
			"</div>" + importBox() +
			(!rows.length ? "<p class=\"faint\">No Pokemon yet. Read your party on the Calc tab, or add them on the Box tab.</p>" :
				m === "from" ? fromView(rows) :
				"<div class=\"frame dark table-wrap\"><table class=\"grid frag-table\"><thead>" + head + "</thead><tbody>" + body +
				"</tbody></table></div>") +
			"<p class=\"faint\">" + log.length + " KO" + (log.length === 1 ? "" : "s") + " logged by the live link.</p>";
	}

	function dropKo(i) {
		var log = HC.store.get("frag-log", []);
		log.splice(i, 1);
		HC.store.set("frag-log", log);
	}

	// The last KO in this split, or null. Log order is the order they happened.
	function latestKo(r, leg) {
		var hits = (r.log || []).filter(function (x) { return x.leg === leg; });
		return hits.length ? hits[hits.length - 1] : null;
	}

	/**
	 * + counts one by hand. - undoes a count made by hand, then takes the
	 * latest logged KO off the log, so the kill goes from every view.
	 */
	function bump(r, leg, d) {
		if (!r || (d < 0 && !(r.counts[leg] > 0))) {
			return;
		}
		var ko = d < 0 && !((r.manual || {})[leg] > 0) ? latestKo(r, leg) : null;
		if (ko) {
			dropKo(ko.i);
		} else {
			var manual = HC.store.get("frag-manual", {});
			manual[r.id] = manual[r.id] || {};
			manual[r.id][leg] = (manual[r.id][leg] || 0) + d;
			HC.store.set("frag-manual", manual);
		}
	}

	function bumpFrom(el, d) {
		bump(sheet.rows[Number(el.getAttribute("data-row"))], el.getAttribute("data-leg"), d);
		HC.router.refresh();
	}

	// Old exports call the unnumbered section "postgame". A limited
	// build may have no such section yet.
	function manualLeg(key) {
		if (key === "postgame") {
			var section = HC.db.legs.find(function (l) { return l.id === null; });
			return section ? section.key : key;
		}
		return key;
	}

	function clearManual(r, leg) {
		var manual = HC.store.get("frag-manual", {});
		(r.manualIds || []).forEach(function (id) {
			if (manual[id]) {
				delete manual[id][leg];
				if (leg === manualLeg("postgame")) {
					delete manual[id].postgame;
				}
			}
		});
		HC.store.set("frag-manual", manual);
	}

	/**
	 * Take in an exported file. Replace makes this browser match the file, so a
	 * kill taken out of the file goes. Merge keeps what is here and adds what is
	 * new; a hand count in the file wins, since those are signed corrections and
	 * the larger one need not be the right one. Importing the same file twice
	 * adds nothing. Neither touches frag-cursor: that is where the running
	 * script is up to, and rewinding it would resend old KOs.
	 */
	function takeFile(doc, how) {
		var from = Array.isArray(doc.log) ? doc.log : [];
		var hand = doc.manual && typeof doc.manual === "object" ? doc.manual : {};
		if (how === "replace") {
			HC.store.set("frag-log", from);
			HC.store.set("frag-manual", hand);
			return;
		}
		var log = HC.store.get("frag-log", []);
		var seen = new Set(log.map(function (e) { return JSON.stringify(e); }));
		from.forEach(function (e) {
			var k = JSON.stringify(e);
			if (!seen.has(k)) {
				seen.add(k);
				log.push(e);
			}
		});
		HC.store.set("frag-log", log);
		var manual = HC.store.get("frag-manual", {});
		Object.keys(hand).forEach(function (id) {
			manual[id] = Object.assign(manual[id] || {}, hand[id]);
		});
		HC.store.set("frag-manual", manual);
	}

	// Keeps the sheets of a few other saves, so loading one brings its sheet back.
	var SHELF_SAVES = 4;
	var seen = { save: null, ahead: false };

	function saveOf(s) {
		var p = s.player;
		return p && p.id && (s.party || []).length ? p.id + ":" + p.name : null;
	}

	// KOs from the save coming in, logged before the sheet changed over, go
	// with it and not on the shelf.
	function shelve(from, to) {
		var shelf = HC.store.get("frag-shelf", {});
		var all = HC.store.get("frag-log", []);
		var log = all.filter(function (e) { return e.save !== to; });
		var early = all.filter(function (e) { return e.save === to; });
		var manual = HC.store.get("frag-manual", {});
		if (log.length || Object.keys(manual).length) {
			shelf[from] = { log: log, manual: manual, at: Date.now() };
		}
		var back = shelf[to] || {};
		delete shelf[to];
		Object.keys(shelf).sort(function (a, b) { return shelf[b].at - shelf[a].at; }).slice(SHELF_SAVES).forEach(function (k) {
			delete shelf[k];
		});
		HC.store.set("frag-shelf", shelf);
		HC.store.set("frag-log", tidy((back.log || []).concat(early)));
		HC.store.set("frag-manual", back.manual || {});
		HC.store.set("frag-save", to);
	}

	// Later than the game is now: by play time, or on an older script or an
	// older KO, by badges.
	function isAhead(e, s) {
		if (e.played != null && s.played != null) {
			return e.played > s.played + AHEAD_SECONDS;
		}
		return e.badges != null && s.badges != null && e.badges > s.badges;
	}

	/**
	 * Keep the sheet on the save in the game, from what the live link reads.
	 * A new run has a new player id, so it starts empty and the last run's sheet
	 * goes on the shelf. A KO later than where the player is now never happened
	 * in this save (an older save or a savestate was loaded), so it comes off.
	 * Either needs two reads in a row, since a read can catch the game loading.
	 * With no Pokemon yet there is no save to go by, so nothing changes.
	 *
	 * @param {object} s a /state answer
	 * @return {boolean} true if the sheet changed
	 */
	function follow(s) {
		var key = saveOf(s);
		if (!key) {
			return false;
		}
		var cur = HC.store.get("frag-save", null);
		if (!cur) {
			HC.store.set("frag-save", key);
			cur = key;
		}
		if (key !== cur) {
			if (seen.save !== key) {
				seen.save = key;
				return false;
			}
			seen.save = null;
			seen.ahead = false;
			shelve(cur, key);
			return true;
		}
		seen.save = null;
		// KOs logged before they carried their save are this save's.
		var log = HC.store.get("frag-log", []);
		if (log.some(function (e) { return !e.save; })) {
			HC.store.set("frag-log", log.map(function (e) { return e.save ? e : Object.assign({}, e, { save: cur }); }));
		}
		var tidied = tidyStored();
		log = HC.store.get("frag-log", []);
		var kept = log.filter(function (e) { return e.save !== cur || !isAhead(e, s); });
		if (kept.length === log.length) {
			seen.ahead = false;
			return tidied;
		}
		if (!seen.ahead) {
			seen.ahead = true;
			return tidied;
		}
		seen.ahead = false;
		HC.store.set("frag-log", kept);
		return true;
	}

	/**
	 * Start the sheet over. The cursor and the save stay: the script's buffer
	 * already sent is not sent again, and the sheet still follows this save.
	 */
	function reset() {
		HC.store.set("frag-log", []);
		HC.store.set("frag-manual", {});
	}

	function csvCell(v) {
		var t = String(v == null ? "" : v);
		return /[",\r\n]/.test(t) ? "\"" + t.replace(/"/g, "\"\"") + "\"" : t;
	}

	/**
	 * The BY SPLIT sheet as CSV, every split and the total, most frags first.
	 *
	 * @return {string}
	 */
	function csv() {
		var rows = sheet().sort(function (a, b) { return total(b) - total(a); });
		var head = ["Pokemon", "Species", "Caught", "Dead"].concat(HC.db.legs.map(function (l) { return l.label; }), ["Total"]);
		var lines = rows.map(function (r) {
			return [r.nickname || HC.fmt.species(r.species), HC.fmt.species(r.species), r.caught ? HC.fmt.place(r.caught) : "",
				r.dead ? "yes" : ""].concat(HC.db.legs.map(function (l) { return r.counts[l.key] || 0; }), [total(r)]);
		});
		return [head].concat(lines).map(function (l) { return l.map(csvCell).join(","); }).join("\r\n") + "\r\n";
	}

	function download(name, text, type) {
		var a = document.createElement("a");
		a.href = URL.createObjectURL(new Blob([text], { type: type }));
		a.download = name;
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
	}

	var incoming = null;

	function importBox() {
		if (!incoming) {
			return "";
		}
		var n = (incoming.log || []).length;
		return "<div class=\"textbox\">This file has " + n + " KO" + (n === 1 ? "" : "s") + ". REPLACE makes the sheet match the file. " +
			"MERGE keeps what is here and adds what is new.<div class=\"mb-actions\">" +
			"<button class=\"btn\" data-act=\"take\" data-how=\"replace\">REPLACE</button>" +
			"<button class=\"btn quiet\" data-act=\"take\" data-how=\"merge\">MERGE</button>" +
			"<button class=\"btn quiet\" data-act=\"take\" data-how=\"\">CANCEL</button></div></div>";
	}

	var acts = {
		mode: function (el) { HC.store.setting("fragsView", el.getAttribute("data-m")); HC.router.refresh(); },
		from: function (el) { HC.store.setting("fragsFrom", el.getAttribute("data-leg")); HC.router.refresh(); },
		plus: function (el) { bumpFrom(el, 1); },
		minus: function (el) { bumpFrom(el, -1); },
		dropko: function (el) { dropKo(Number(el.getAttribute("data-i"))); HC.router.refresh(); },
		dropmanual: function (el) {
			clearManual(sheet.rows[Number(el.getAttribute("data-row"))], el.getAttribute("data-leg"));
			HC.router.refresh();
		},
		take: function (el) {
			var how = el.getAttribute("data-how");
			if (how) {
				takeFile(incoming, how);
			}
			incoming = null;
			HC.router.refresh();
		},
		wild: function (el) { HC.store.setting("fragsWild", el.checked); HC.router.refresh(); },
		hide: function (el) { HC.store.setting("fragsHideEmpty", el.checked); HC.router.refresh(); },
		export: function () {
			var doc = { kind: "noir-frags", version: 2, log: HC.store.get("frag-log", []), manual: HC.store.get("frag-manual", {}) };
			download("noir-frags.json", JSON.stringify(doc, null, 1), "application/json");
		},
		csv: function () {
			// The BOM tells Excel the file is UTF-8, so Pokemon keeps its accent.
			download("noir-frags.csv", "\ufeff" + csv(), "text/csv;charset=utf-8");
		},
		reset: function () {
			if (window.confirm("Clear every KO on the frag sheet, and every count made by hand? Save a BACKUP first if you may want it back.")) {
				reset();
				HC.router.refresh();
			}
		},
		import: function (el) {
			var f = el.files && el.files[0];
			if (!f) {
				return;
			}
			f.text().then(function (text) {
				var doc = JSON.parse(text);
				if (!doc || doc.kind !== "noir-frags") {
					throw new Error("not a frags file");
				}
				incoming = doc;
				HC.router.refresh();
			}).catch(function () {
				document.getElementById("page").insertAdjacentHTML("afterbegin",
					"<div class=\"textbox\">That file is not a Crystal Noir frags export.</div>");
			});
		}
	};

	HC.pages.tab({ id: "frags", label: "FRAGS", href: "#/frags" });
	HC.pages.add({ id: "frags", route: /^\/frags\/?$/, render: render, acts: acts, title: function () { return "Frags"; } });
	HC.frags = { sheet: sheet, legOf: legOf, bump: bump, dropKo: dropKo, clearManual: clearManual, takeFile: takeFile, follow: follow,
		deadKos: deadKos, tidy: tidy, saveOf: saveOf, reset: reset, csv: csv };
})(window.HC);
