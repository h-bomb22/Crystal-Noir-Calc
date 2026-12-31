/*
 * Trainers: every fight in run order, one split at a time, in sections by
 * location.
 *
 *   #/trainers            one split (or a search across all of them)
 *   #/trainer/<key>       one fight, with the teams you beat it with
 *
 * The data is already in run order. Rival fights come in one version per starter; with a starter picked,
 * only the matching one shows. With the live link on, the split follows your
 * badges until you pick one yourself. Back-to-back chains sit on one rail,
 * labelled B2B, B2B2B and so on. A tag (2v2) battle's two foes sit on their
 * own aqua rail, with the partner who fights beside you under them (ALLY).
 *
 * The Extra tab, after Jasmine's, lists fights as they were before a release
 * changed them (HC.db.extraTrainers). They open and load like any fight but
 * are not in the run: no PREV or NEXT reaches them, and none leads out.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;
	var starter = HC.run.starter;
	var shown = HC.run.shown;

	var view = { leg: HC.store.setting("trainerLeg") || "" };
	var EXTRA = "extra";
	var EXTRA_AFTER = "jasmine";
	var EXTRA_COLOR = "#6d5a7a";

	function legs() {
		var out = [];
		HC.db.trainers.forEach(function (t) {
			if (out.indexOf(t.leg) < 0) {
				out.push(t.leg);
			}
		});
		return out;
	}

	// The tabs: every split, with Extra after Jasmine's (last, if she has none).
	function tabs() {
		var all = legs();
		if (HC.db.extraTrainers.length) {
			var at = all.indexOf(EXTRA_AFTER);
			all.splice(at < 0 ? all.length : at + 1, 0, EXTRA);
		}
		return all;
	}

	// The split on show: yours while live, else the one you picked, else the first.
	function currentLeg() {
		var all = tabs();
		if (HC.run.liveOn() && !view.picked) {
			var cur = HC.run.currentLeg();
			if (cur && cur.key !== EXTRA && all.indexOf(cur.key) >= 0) {
				return cur.key;
			}
		}
		return all.indexOf(view.leg) >= 0 ? view.leg : all[0];
	}

	function effectTags(t) {
		var e = t.effects;
		if (!e) {
			return "";
		}
		var out = [];
		if (e.weather) {
			// Battle effects say "sandstorm"; the weather pages and the calc say "sand".
			var wk = e.weather === "sandstorm" ? "sand" : e.weather;
			out.push("<span class=\"cat fx\">" + esc(HC.fmt.title(wk === "sand" ? "sandstorm" : wk)) + "</span>");
		}
		(e.flags || []).forEach(function (f) { out.push("<span class=\"cat fx\">" + esc(HC.fmt.title(f)) + "</span>"); });
		return out.join("");
	}

	// One team member: sprite (loads it in the calc), name and moves (to the dex).
	function monChip(t, m, i) {
		return "<div class=\"fight-mon\">" +
			"<button class=\"fm-pic\" data-act=\"load\" data-key=\"" + esc(t.key) + "\" data-i=\"" + i + "\" title=\"Load " +
			esc(HC.fmt.species(m.species)) + " in the calc\">" + HC.dom.sprite(m.species, "sprite small") + "</button>" +
			"<div class=\"fm-text\"><span>" + HC.dom.link("#/dex/pokemon/" + m.species, esc(HC.fmt.species(m.species)), "fm-name") +
			HC.fmt.genderMark(m.species, m.dvs || [15, 15, 15, 15]) +
			"<span class=\"faint\"> Lv " + m.level + "</span></span>" +
			(m.item ? HC.dom.itemChip(m.item, "fm-item") : "") + "</div>" +
			"<p class=\"fm-moves\">" + HC.dom.moveChips(m.moves, "fm-move") + "</p></div>";
	}

	function card(t) {
		var leg = HC.db.legsBy.get(t.leg) || {};
		var chain = HC.run.b2bChain(t.key);
		// Battles in the chain: a tag pair is one, so the pair alone is no B2B.
		var units = HC.run.units(chain);
		var unitAt = HC.run.units(chain.slice(0, chain.indexOf(t) + 1));
		var tag = t.original ? null : HC.run.tagOf(t);
		var other = tag && (tag.e1 === t ? tag.e2 : tag.e1);
		var lv = Math.max.apply(null, t.team.map(function (m) { return m.level; }));
		return "<article class=\"frame dark fight\" id=\"fight-" + esc(t.key) + "\" style=\"--leg:" + esc(leg.color || "#62606c") + "\">" +
			"<header class=\"fight-head\">" +
			"<div class=\"fight-title\"><h3>" + HC.dom.link("#/trainer/" + t.key, esc(HC.fmt.trainer(t))) + "</h3>" +
			"<p class=\"faint\">Max Lv " + lv + (t.boss ? " · Boss" : "") + "</p>" +
			"<p class=\"tags\">" + (t.gauntlet ? "<span class=\"cat gauntlet\">GAUNTLET</span>" : "") +
			(chain.length > 1 ? "<span class=\"cat b2b\">" + HC.run.chainLabel(chain.length) + " " + (chain.indexOf(t) + 1) + "/" +
				chain.length + "</span>" : "") + effectTags(t) + "</p></div>" +
			"<button class=\"btn\" data-act=\"load\" data-key=\"" + esc(t.key) + "\" data-i=\"0\">LOAD IN CALC</button>" +
			"</header>" +
			(t.note ? "<p class=\"fight-note\">" + esc(t.note) + "</p>" : "") +
			"<div class=\"fight-team\">" + t.team.map(function (m, i) { return monChip(t, m, i); }).join("") + "</div>" +
			"</article>";
	}

	/**
	 * A tag battle's partner under its two foes: the team that fights beside
	 * you, smaller, with no prize and no LOAD. A sprite opens the calc on
	 * this tag battle with that Pokemon on your side.
	 */
	function allyRow(tag) {
		var p = tag.partner;
		if (!p) {
			return "";
		}
		var who = HC.fmt.partner(p);
		return "<div class=\"tag-ally\"><p class=\"tag-ally-label\">ALLY · " + esc(who.toUpperCase()) +
			" <span class=\"faint\">fights beside you · own AI · gains no exp" +
			(p.sameAs ? " · the same team as " + HC.dom.link("#/trainer/" + p.sameAs, esc(HC.fmt.trainer(p.sameAs))) : "") + "</span></p>" +
			"<div class=\"tag-ally-team\">" + p.team.map(function (m, i) {
				return "<div class=\"ally-chip\"><button class=\"fm-pic\" data-act=\"loadally\" data-key=\"" + esc(tag.lead.key) + "\" data-p=\"" + esc(p.key) +
					"\" data-i=\"" + i + "\" title=\"" + esc("Calc " + who + "'s " + HC.fmt.species(m.species) + " in this tag battle") + "\">" +
					HC.dom.sprite(m.species, "sprite small") + "</button><span class=\"ally-chip-text\">" +
					HC.dom.link("#/dex/pokemon/" + m.species, esc(HC.fmt.species(m.species)), "fm-name") +
					"<span class=\"faint\"> Lv " + m.level + "</span>" + (m.item ? HC.dom.itemChip(m.item, "fm-item") : "") + "</span></div>";
			}).join("") + "</div></div>";
	}

	// The rail label of a tag battle: its kind and the prize from both foes.
	function tagLabel(tag) {
		var sum = HC.fmt.prizeTotal([tag.e1, tag.e2]);
		return "<p class=\"chain-label tag-label\">TAG BATTLE · 2 VS 2" + (sum ? " · " + esc(sum) : "") + "</p>";
	}

	function matches(t, leg) {
		return t.leg === leg || (t.alsoLegs || []).indexOf(leg) >= 0;
	}

	// The Extra tab: each original under its split and the release it is
	// from, a gauntlet's in one frame. No rails: nothing here is fought in a row.
	function extraList() {
		var out = "<h2 class=\"sec leg-head\" style=\"--leg:" + EXTRA_COLOR + "\">EXTRA <span class=\"faint\">Fights as they were before a change</span></h2>";
		var group = null;
		var gauntlet = null;
		var rows = HC.db.extraTrainers.filter(shown);
		rows.forEach(function (t) {
			var here = HC.fmt.leg(t.leg) + " · " + t.version;
			var color = esc((HC.db.legsBy.get(t.leg) || {}).color || EXTRA_COLOR);
			if (here !== group || (t.gauntlet || null) !== gauntlet) {
				if (gauntlet) {
					out += "</div>";
				}
				gauntlet = null;
			}
			if (here !== group) {
				group = here;
				out += "<h3 class=\"loc-bar\" style=\"--leg:" + color + "\">" + esc(here.toUpperCase()) + "</h3>";
			}
			if (t.gauntlet && t.gauntlet !== gauntlet) {
				gauntlet = t.gauntlet;
				out += "<div class=\"gauntlet-group\"><p class=\"gauntlet-name\">" + esc(HC.fmt.title(gauntlet) + " (" + t.version + ")") + "</p>";
			}
			out += card(t);
		});
		if (gauntlet) {
			out += "</div>";
		}
		return rows.length ? out : "<p class=\"faint\">No fights match.</p>";
	}

	// Fights in order: a heading per split, a bar per location, a frame
	// around each gauntlet and a rail down each back-to-back chain.
	function list() {
		var out = "";
		var leg = null;
		var place = null;
		var gauntlet = null;
		var chainEnd = null;
		var tagEnd = null;
		var count = 0;
		var want = currentLeg();
		if (want === EXTRA) {
			return extraList();
		}
		var rows = HC.db.trainers.filter(shown).filter(function (t) { return matches(t, want); });
		var listed = new Set(rows.map(function (t) { return t.key; }));
		rows.forEach(function (t) {
			var here = HC.fmt.place(t.area);
			if (t.leg !== leg || here !== place) {
				if (chainEnd) {
					out += "</div>";
					chainEnd = null;
				}
				if (gauntlet) {
					out += "</div>";
					gauntlet = null;
				}
			}
			if (t.leg !== leg) {
				leg = t.leg;
				place = null;
				var l = HC.db.legsBy.get(leg) || {};
				// Every fight the split lists, in the starter version you see.
				var total = HC.fmt.prizeTotal(rows);
				out += "<h2 class=\"sec leg-head\" style=\"--leg:" + esc(l.color || "#62606c") + "\">" +
					esc((l.label || HC.fmt.title(leg)).toUpperCase()) + (l.place ? " <span class=\"faint\">" + esc(l.place) + "</span>" : "") +
					(total ? " <span class=\"prize leg-prize\" title=\"Prize money for every fight listed here. " +
						esc(HC.fmt.prizeTotal(rows, true)) + " with Amulet Coin.\">" + esc(total) + " in prizes</span>" : "") + "</h2>";
			}
			if (here !== place) {
				place = here;
				var pk = HC.db.placesBy.get(t.place);
				out += "<h3 class=\"loc-bar\" style=\"--leg:" + esc((HC.db.legsBy.get(t.leg) || {}).color || "#62606c") + "\">" +
					(pk ? HC.dom.link("#/area/" + pk.key, esc(here.toUpperCase())) : esc(here.toUpperCase())) + "</h3>" + HC.dom.locationNote(pk);
			}
			if ((t.gauntlet || null) !== gauntlet) {
				if (chainEnd) {
					out += "</div>";
					chainEnd = null;
				}
				if (gauntlet) {
					out += "</div>";
				}
				gauntlet = t.gauntlet || null;
				if (gauntlet) {
					out += "<div class=\"gauntlet-group\"><p class=\"gauntlet-name\">" + esc(HC.fmt.title(gauntlet)) + "</p>";
				}
			}
			// A chain opens at its first listed fight and closes after its last.
			var chain = HC.run.b2bChain(t.key).filter(function (f) { return listed.has(f.key); });
			if (!chainEnd && HC.run.units(chain) > 1 && chain[0] === t) {
				chainEnd = chain[chain.length - 1].key;
				out += "<div class=\"chain\" style=\"--leg:" + esc((HC.db.legsBy.get(t.leg) || {}).color || "#62606c") + "\">" +
					"<p class=\"chain-label\">" + HC.run.chainLabel(HC.run.units(HC.run.b2bChain(t.key))) +
					(HC.fmt.prizeTotal(chain) ? " · " + esc(HC.fmt.prizeTotal(chain)) : "") + "</p>";
			}
			// A tag battle: both foes on their own rail (inside a chain's), its
			// partner under them.
			var tag = HC.run.tagOf(t);
			if (!tagEnd && tag && tag.e1 === t && listed.has(tag.e2.key)) {
				tagEnd = tag;
				out += "<div class=\"chain tag\">" + tagLabel(tag);
			}
			out += card(t);
			if (tagEnd && tagEnd.e2 === t) {
				out += allyRow(tagEnd) + "</div>";
				tagEnd = null;
			}
			if (chainEnd === t.key) {
				out += "</div>";
				chainEnd = null;
			}
			count++;
		});
		if (tagEnd) {
			out += "</div>";
		}
		if (chainEnd) {
			out += "</div>";
		}
		if (gauntlet) {
			out += "</div>";
		}
		return count ? out : "<p class=\"faint\">No fights match.</p>";
	}

	/**
	 * The starter picker, shared with Settings: read from the game (the bridge
	 * script finds it in your save), every rival version, or one starter.
	 */
	function starterSelect(attrs) {
		var pick = HC.store.setting("starter") || "";
		var live = HC.run.liveStarter();
		// The public build has no live link, so there "" simply means every version.
		var opts = (HC.live ? [["", "From the game" + (live ? " (" + HC.fmt.species(live) + ")" : ", not read yet")], ["all", "All rival versions"]] :
			[["", "All rival versions"]]).concat(HC.run.starters().map(function (k) { return [k, HC.fmt.species(k)]; }));
		return "<select data-input=\"starter\" " + (attrs || "") + ">" + opts.map(function (o) {
			return "<option value=\"" + o[0] + "\"" + (pick === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>";
		}).join("") + "</select>";
	}

	function render() {
		var cur = currentLeg();
		return "<h1>Trainers</h1>" +
			"<div class=\"trainer-tools\">" +
			"<label class=\"starter-pick\">Your starter " + HC.trainers.starterSelect("id=\"starter-pick\"") + "</label>" +
			"</div>" +
			"<div class=\"chips\">" +
			tabs().map(function (l) {
				var leg = l === EXTRA ? { label: "Extra", color: EXTRA_COLOR } : HC.db.legsBy.get(l) || {};
				return "<button class=\"chip leg-chip" + (cur === l ? " on" : "") + "\" data-act=\"leg\" data-leg=\"" + esc(l) +
					"\" style=\"--leg:" + esc(leg.color || "#62606c") + "\">" + esc(leg.label || HC.fmt.title(l)) + "</button>";
			}).join("") + "</div>" +
			"<div id=\"fight-list\">" + list() + "</div>";
	}

	function one(m) {
		var t = HC.db.trainersBy.get(m[1]);
		if (!t) {
			return "<div class=\"textbox\">No fight called " + esc(m[1]) + ".</div>";
		}
		if (t.original) {
			// No YOUR HISTORY: the live link files every win under the fight
			// as it is now, so nothing is ever logged against an original.
			return "<div class=\"pager\"><span></span><a href=\"#/trainers\" data-act=\"leg\" data-leg=\"" + EXTRA + "\">EXTRA FIGHTS</a><span></span></div>" +
				"<p class=\"faint\">The " + esc(t.version) + " version, before it changed. Now: " +
				HC.dom.link("#/trainer/" + t.original, esc(HC.fmt.trainer(t.original))) + "</p>" +
				card(t);
		}
		var i = HC.db.trainers.indexOf(t);
		var tag = HC.run.tagOf(t);
		// A tag battle is one page for both foes, stepped over as one.
		var lo = tag ? HC.db.trainers.indexOf(tag.e1) : i;
		var hi = tag ? HC.db.trainers.indexOf(tag.e2) : i;
		var stop = function (f) { return shown(f) && !HC.run.tagE2(f); };
		var prev = HC.db.trainers.slice(0, lo).reverse().find(stop);
		var next = HC.db.trainers.slice(Math.max(lo, hi) + 1).find(stop);
		var name = function (f) { var g = HC.run.tagOf(f); return g ? HC.fmt.tagName(g) : HC.fmt.trainer(f); };
		var key = HC.run.fightKey(t.key);
		return "<div class=\"pager\">" + (prev ? HC.dom.link("#/trainer/" + prev.key, "◀ " + esc(name(prev))) : "<span></span>") +
			HC.dom.link("#/trainers", "ALL FIGHTS") +
			(next ? HC.dom.link("#/trainer/" + next.key, esc(name(next)) + " ▶") : "<span></span>") + "</div>" +
			"<p class=\"faint\">" + esc(HC.fmt.leg(t.leg)) + " · fight " + (lo + 1) + " of " + HC.db.trainers.length +
			(tag ? " · tag battle: " + esc(HC.fmt.tagName(tag)) + (tag.partner ? ", with " + esc(HC.fmt.partner(tag.partner)) : "") : "") + "</p>" +
			HC.dom.locationNote(HC.db.placesBy.get(t.area) || HC.db.placeOfArea.get(t.area)) +
			(tag ? "<div class=\"chain tag\">" + tagLabel(tag) + card(tag.e1) + card(tag.e2) + allyRow(tag) + "</div>" : card(t)) +
			HC.history.panel(key, view.allFights === key);
	}

	var acts = {
		leg: function (el) {
			view.leg = el.getAttribute("data-leg");
			view.picked = true;
			HC.store.setting("trainerLeg", view.leg);
			HC.router.refresh();
		},
		starter: function (el) {
			HC.store.setting("starter", el.value);
			HC.router.refresh();
		},
		// A delete tells the pages ("history"), and mount() redraws on that.
		dropfight: function (el) {
			if (!window.confirm("Erase this win from your history?")) {
				return;
			}
			if (!HC.history.drop(Number(el.getAttribute("data-i")), el.getAttribute("data-k"), Number(el.getAttribute("data-at")) || null)) {
				HC.router.refresh();
			}
		},
		clearfights: function (el) {
			var t = HC.db.trainersBy.get(el.getAttribute("data-key"));
			if (t && window.confirm("Erase your fight history for " + HC.fmt.trainer(t) + "? Every other fight keeps its own.") &&
				!HC.history.clearTrainer(t.key)) {
				HC.router.refresh();
			}
		},
		showallfights: function (el) {
			var key = el.getAttribute("data-key");
			view.allFights = view.allFights === key ? "" : key;
			HC.router.refresh();
		},
		load: function (el) {
			HC.state.resetAi();
			HC.state.setEnemyFromTrainer(el.getAttribute("data-key"), Number(el.getAttribute("data-i")) || 0);
			HC.router.go("/calc");
		},
		// A tag partner's Pokemon: the calc on its tag battle, that one on your side.
		loadally: function (el) {
			var p = HC.db.partnersBy.get(el.getAttribute("data-p"));
			HC.state.resetAi();
			HC.state.setEnemyFromTrainer(el.getAttribute("data-key"), 0, { restart: true });
			if (p) {
				HC.state.setAlly(p, Number(el.getAttribute("data-i")) || 0);
			}
			HC.router.go("/calc");
		}
	};

	// Follow the live split: when a sync changes it, show the new one.
	var shownLeg = null;
	function mount() {
		shownLeg = currentLeg();
		if (mount.hooked) {
			return;
		}
		mount.hooked = true;
		HC.state.on(function (what) {
			if (what === "live" && document.body.getAttribute("data-page") === "trainers" &&
				!view.picked && /^#\/trainers\/?$/.test(location.hash) && currentLeg() !== shownLeg) {
				HC.router.refresh();
			}
			if (what === "history" && /^#\/trainer\//.test(location.hash)) {
				HC.router.refresh();
			}
		});
	}

	HC.pages.tab({ id: "trainers", label: "TRAINERS", href: "#/trainers" });
	HC.pages.add({ id: "trainers", route: /^\/trainers\/?$/, render: render, mount: mount, acts: acts,
		title: function () { return "Trainers"; } });
	HC.pages.add({ id: "trainers", route: /^\/trainer\/([\w-]+)\/?$/, render: one, mount: mount, acts: acts,
		title: function (m) { return HC.fmt.trainer(m[1]); } });
	HC.trainers = { starter: starter, starterSelect: starterSelect };
})(window.HC);
