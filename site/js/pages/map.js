/*
 * The Map section: both town maps with every place as a bar over its road,
 * coloured by split (or kind) and labelled with its code, and a page per
 * place with its wild Pokemon, trainers and items.
 *
 *   #/map           the two maps. With the live link on, the split follows
 *                   your badges until you pick one.
 *   #/area/<key>    one place (a place key or one of its areas): the map and
 *                   name on the left, a tab per encounter table on the right
 *   #/area/<key>/<type>[/<time>]  the same, opened on one wild table
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;
	var link = HC.dom.link;

	var view = { upTo: null, picked: null, chose: false, only: new Set() };

	// The SPLIT ONLY tab: each split chip on and off by itself, and only those
	// splits' places show. BY SPLIT shows everything up to the split picked.
	function oneByOne() {
		return HC.store.setting("mapView") === "only";
	}

	// The split the map is dimmed to: the live one, unless you picked one.
	function upTo() {
		if (!view.chose && HC.run.liveOn()) {
			var cur = HC.run.currentLeg();
			if (cur) {
				return HC.db.legOrder.get(cur.key);
			}
		}
		return view.upTo;
	}

	function legChips() {
		var at = upTo();
		var single = oneByOne();
		var none = single ? !view.only.size : at == null;
		return "<div class=\"chips\">" + HC.db.legs.filter(function (l) { return l.id != null; }).map(function (l, i) {
			var rank = HC.db.legOrder.get(l.key);
			var on = single ? view.only.has(rank) : at != null && rank <= at;
			return "<button class=\"chip leg-chip" + (on ? " on" : "") + "\" data-act=\"upto\" data-rank=\"" +
				HC.db.legOrder.get(l.key) + "\" style=\"--leg:" + esc(l.color || "#62606c") + "\">" +
				esc(l.label) + "</button>";
		}).join("") + "<button class=\"chip" + (none ? " on" : "") + "\" data-act=\"upto\" data-rank=\"\">ALL</button></div>" +
			(!single && !view.chose && HC.run.liveOn() ? "<p class=\"faint\">Following your " + (HC.state.badges || 0) + " badges from the game.</p>" : "");
	}

	// The splits a place opens in, as labels. A split that opens only some of
	// its wild tables (not the place's own split) is marked "(part)".
	function splitLabels(p) {
		return HC.townmap.splitsOf(p).map(function (s) {
			var leg = HC.db.legBySplit.get(s);
			return { leg: leg, part: s !== p.split, text: (leg ? leg.label : "") + (s !== p.split ? " (part)" : "") };
		}).filter(function (x) { return x.leg; });
	}

	// The striped places, each with every split it opens in.
	function multiLegend() {
		var multi = HC.db.places.filter(function (p) { return HC.townmap.splitsOf(p).length > 1; });
		if (!multi.length) {
			return "";
		}
		return "<p class=\"dim\">Striped places open over more than one split.</p><ul class=\"multi-legend\">" + multi.map(function (p) {
			return "<li>" + link("#/area/" + p.key, "<span class=\"split-swatch\" style=\"background:" + esc(HC.townmap.stripes(p)) + "\"></span>" +
				esc(p.name)) + " <span class=\"faint\">" + esc(splitLabels(p).map(function (x) { return x.text; }).join(", ")) + "</span></li>";
		}).join("") + "</ul>";
	}

	// Every place in the splits picked on the SPLIT ONLY tab, in run order.
	function splitPlaces(opts) {
		var rows = HC.db.places.filter(function (p) {
			return p.split != null && !(p.stub && !p.locations.length) && !HC.townmap.dimmed([p], opts);
		}).sort(function (a, b) {
			return HC.townmap.firstRank(a) - HC.townmap.firstRank(b) || a.name.localeCompare(b.name);
		});
		return "<section class=\"frame dark\"><p class=\"frame-title\">PLACES IN THIS SPLIT <span class=\"faint\">" + rows.length + "</span></p>" +
			"<ul class=\"menu compact\">" + rows.map(function (p) {
				return "<li>" + link("#/area/" + p.key, esc(p.name) + " <span class=\"faint\">" +
					esc(splitLabels(p).map(function (x) { return x.text; }).join(", ")) + "</span>") + "</li>";
			}).join("") + "</ul></section>";
	}

	function picked() {
		if (!view.picked) {
			return "<p class=\"faint\">Pick a point on the map.</p>";
		}
		return "<ul class=\"menu\">" + view.picked.map(function (k) {
			var p = HC.db.placesBy.get(k);
			return "<li>" + link("#/area/" + k, esc(p.name) + " <span class=\"faint\">" +
				esc(splitLabels(p).map(function (x) { return x.text; }).join(", ")) + "</span>") + "</li>";
		}).join("") + "</ul>";
	}

	// Fight a place's wild table on the Calc. Places go by run order, in the
	// same split groups as the trainers.
	function wildBar() {
		var byLeg = new Map();
		HC.wild.places().forEach(function (p) {
			var leg = HC.db.legBySplit.get(p.split);
			var k = leg ? leg.key : "";
			if (!byLeg.has(k)) {
				byLeg.set(k, []);
			}
			byLeg.get(k).push(p);
		});
		var on = (HC.state.wild || {}).place;
		var group = function (label, list) {
			return list ? "<optgroup label=\"" + esc(label) + "\">" + list.map(function (p) {
				return "<option value=\"" + esc(p.key) + "\"" + (p.key === on ? " selected" : "") + ">" + esc(p.name) + "</option>";
			}).join("") + "</optgroup>" : "";
		};
		return "<label class=\"wbar\"><span class=\"wbar-label\">WILD</span><select data-input=\"wildplace\" aria-label=\"Wild Pokemon of a place\">" +
			"<option value=\"\">Scout a route's wild Pokemon</option>" +
			HC.db.legs.map(function (l) { return group(l.label, byLeg.get(l.key)); }).join("") + group("Other", byLeg.get("")) + "</select></label>";
	}

	function mapPage() {
		var beta = HC.db.beta;
		var cap = beta ? HC.townmap.rank(beta.maxSplit) : null;
		var single = oneByOne();
		var at = single ? null : upTo();
		var only = single && view.only.size ? view.only : null;
		var opts = { maxRank: at != null ? at : cap, bars: true, onlyRanks: only,
			caught: HC.caught ? HC.caught.set() : null };
		return "<h1>Map</h1>" +
			"<div class=\"map-tools\"><div class=\"chips\">" +
			"<button class=\"chip" + (single ? "" : " on") + "\" data-act=\"mapview\" data-v=\"split\">BY SPLIT</button>" +
			"<button class=\"chip" + (single ? " on" : "") + "\" data-act=\"mapview\" data-v=\"only\">SPLIT ONLY</button>" +
			"</div></div>" + wildBar() +
			"<p class=\"dim\">" + (single ? "Pick a split to see its places and no others. Pick more to add theirs." : "Pick a split to dim every place you cannot reach yet.") + "</p>" +
			legChips() + multiLegend() +
			"<div class=\"maps" + (only ? " only" : "") + "\">" +
			"<section class=\"frame dark\"><p class=\"frame-title\">JOHTO</p>" + HC.townmap.html("johto", opts) + "</section>" +
			"<section class=\"frame dark\"><p class=\"frame-title\">KANTO</p>" + HC.townmap.html("kanto", opts) + "</section>" +
			"</div>" +
			(only ? splitPlaces(opts) : "") +
			"<div class=\"frame dark\" id=\"map-picked\"><p class=\"frame-title\">PLACES HERE</p>" + picked() + "</div>";
	}

	// ------------------------------------------------------------ a place

	function resolve(key) {
		var p = HC.db.placesBy.get(key);
		if (p) {
			return { place: p, areas: p.locations.length ? p.locations : [key] };
		}
		var owner = HC.db.placeOfArea.get(key);
		return owner ? { place: owner, areas: [key], only: key } : null;
	}

	function pct(x) {
		return x == null ? "" : (Math.round(x * 10) / 10) + "%";
	}

	// When a trade is offered: its times of day, or any time (no list).
	var TIME_NAMES = { morning: "Morning", day: "Day", night: "Night" };
	function tradeTime(times) {
		if (!times || !times.length || times.length >= 3) {
			return "Any time";
		}
		return times.map(function (t) { return TIME_NAMES[t] || t; }).join(" / ");
	}

	// The Pokemon a trade asks for, each with its sprite, when the offer
	// stands and the item the Pokemon you get holds.
	function wants(m) {
		var offers = m.offers && m.offers.length ? m.offers : m.wants.map(function (k) { return { wants: k }; });
		return "<div class=\"trade-wants\">" + offers.map(function (o) {
			return "<span class=\"trade-offer\">" +
				link("#/dex/pokemon/" + o.wants, HC.dom.sprite(o.wants, "sprite small") + esc(HC.fmt.species(o.wants)), "trade-want") +
				" <span class=\"faint\">" + esc(tradeTime(o.time)) + "</span>" +
				(o.item ? " <span class=\"faint\">holds</span> " + HC.dom.itemChip(o.item) : "") + "</span>";
		}).join("<span class=\"faint\">or</span>") + "</div>";
	}

	function table(rows, type, scout) {
		var fixed = !!HC.wild.FIXED[type];
		var list = HC.wild.poolRows(rows, fixed, type);
		var odds = list.some(function (m) { return m.chance; });
		var dupes = HC.wild.dupesOn() && odds && !fixed && HC.wild.rerolled(type);
		// A traded Pokemon comes at the level of the one you give, so a trade
		// has no level of its own to show.
		var trade = type === "trade";
		return "<table class=\"grid enc-table\"><thead><tr><th></th><th>POKEMON</th>" + (trade ? "<th>YOU GIVE</th>" : "<th class=\"num\">LV</th>") +
			(odds && !trade ? "<th class=\"num\">GAME</th>" : "") + (dupes ? "<th class=\"num\">ACTUAL</th>" : "") + (scout ? "<th></th>" : "") + "</tr></thead><tbody>" +
			list.map(function (m) {
				return "<tr class=\"" + (m.dupe || m.caught ? "dupe" : "") + "\"><td>" + HC.dom.sprite(m.key, "sprite small") + "</td>" +
					"<td>" + link("#/dex/pokemon/" + m.key, esc(HC.fmt.species(m.key)), "enc-name") + (m.dupe || m.caught ? " <span class=\"cat\">DUPE</span>" : "") +
					(HC.fmt.genderOdds(m.key) ? " <span class=\"faint enc-gender\">" + esc(HC.fmt.genderOdds(m.key)) + "</span>" : "") + "</td>" +
					(trade ? "<td>" + wants(m) + "</td>" : "<td class=\"num lv-range\">" + esc(HC.wild.levelText(m.levels)) + "</td>") +
					(odds && !trade ? "<td class=\"num enc-pct" + (dupes ? " game" : "") + "\">" + pct(m.chance) + "</td>" : "") +
					(dupes ? "<td class=\"num enc-pct\">" + (m.dupe ? "-" : pct(m.actual)) + "</td>" : "") +
					(scout ? "<td class=\"num\"><button class=\"chip mini\" data-act=\"scout\" data-key=\"" + esc(m.key) + "\" data-level=\"" + HC.wild.top(m) +
						"\"" + scout + " title=\"Fight this table on the Calc\">CALC</button></td>" : "") + "</tr>";
			}).join("") + "</tbody></table>";
	}

	var tabs = { table: {}, area: {}, time: "day" };

	// What a CALC button needs to open this table, or "" for one you never fight.
	function scoutAttrs(place, t, time) {
		return HC.wild.NO_BATTLE[t.type] ? "" : " data-place=\"" + esc(place) + "\" data-id=\"" + esc(t.id) + "\"" +
			(time ? " data-t=\"" + esc(time.key) + "\"" : "");
	}

	// The save's game mode (Hardcore: is this area spent; Randomizer: these are
	// the unshuffled tables), above the tables.
	function encounters(place, areaKeys) {
		return (HC.gameMode ? HC.gameMode.areaNote(place) : "") + wildTables(place, areaKeys);
	}

	function wildTables(place, areaKeys) {
		var all = HC.wild.tables(areaKeys);
		var p = HC.db.placesBy.get(place);
		var multi = p && HC.townmap.splitsOf(p).length > 1;
		if (!all.length) {
			return "<section class=\"frame dark enc-box\"><p class=\"frame-title\">WILD POKEMON</p><p class=\"faint\">No wild Pokemon here.</p></section>";
		}
		// A place with several maps (cave floors) picks the map first, then the table.
		var areas = areaKeys.filter(function (a) { return all.some(function (t) { return t.area === a; }); });
		var area = areas.indexOf(tabs.area[place]) >= 0 ? tabs.area[place] : areas[0];
		var list = all.filter(function (t) { return t.area === area; });
		var pick = list.find(function (t) { return t.id === tabs.table[place]; }) || list[0];
		var floors = areas.length > 1 ? "<div class=\"chips enc-areas\">" + areas.map(function (a) {
			return "<button class=\"chip" + (a === area ? " on" : "") + "\" data-act=\"area\" data-place=\"" + esc(place) + "\" data-a=\"" + esc(a) + "\">" +
				esc(HC.fmt.title(a).toUpperCase()) + "</button>";
		}).join("") + "</div>" : "";
		var bar = floors + "<div class=\"chips enc-tabs\" role=\"tablist\">" + list.map(function (t) {
			return "<button class=\"chip" + (t === pick ? " on" : "") + "\" role=\"tab\" aria-selected=\"" + (t === pick) + "\" data-act=\"tab\" data-place=\"" +
				esc(place) + "\" data-id=\"" + esc(t.id) + "\">" + esc(t.label.toUpperCase()) + (multi ? splitTag(p, t) : "") + "</button>";
		}).join("") + "</div>";
		var body;
		if (pick.times) {
			// Every time of day at once, top to bottom: Morning, Day, Night. A
			// fishing table has no morning of its own; its day table covers both.
			// A link that names a time outlines that one.
			var morning = pick.times.some(function (x) { return x.key === "morning"; });
			body = pick.times.map(function (x) {
				var label = x.key === "day" && !morning ? "Morning / Day" : x.label;
				return "<div class=\"enc-time t-" + esc(x.key) + (x.key === tabs.linked ? " linked" : "") + "\"><p class=\"enc-time-h\"><span>" +
					esc(label.toUpperCase()) + "</span></p>" + table(x.rows, pick.type, scoutAttrs(place, pick, x)) + "</div>";
			}).join("");
		} else {
			body = table(pick.rows, pick.type, scoutAttrs(place, pick, null));
		}
		if (HC.wild.dupesOn() && !HC.wild.rerolled(pick.type) && !HC.wild.FIXED[pick.type]) {
			body += "<p class=\"faint enc-note\">The game's dupes clause doesn't reroll " + esc(pick.label) +
				". A DUPE here can still appear.</p>";
		}
		return "<section class=\"frame dark enc-box\"><div class=\"enc-head\"><p class=\"frame-title\">WILD POKEMON</p>" +
			"<label class=\"tick\"><input type=\"checkbox\" id=\"dupes-on\" data-input=\"dupes\"" + (HC.wild.dupesOn() ? " checked" : "") +
			"> Dupes clause</label></div>" + bar + body + "</section>";
	}

	// On a multi-split place, the split each wild table opens in.
	function splitTag(p, t) {
		var leg = HC.db.legBySplit.get(HC.townmap.tableSplit(p, t.area, t.type));
		return leg ? " <span class=\"split-tag\"><span class=\"leg-dot\" style=\"--leg:" + esc(leg.color || "#62606c") +
			"\"></span>" + esc(leg.label.toUpperCase()) + "</span>" : "";
	}

	function placeTrainers(p, areas) {
		var keys = new Set(areas.concat([p.key]));
		var names = new Set([p.name.toLowerCase()]);
		return HC.db.trainers.filter(function (t) {
			var a = String(t.area || "");
			return keys.has(a) || names.has(a.toLowerCase()) || a.toLowerCase().indexOf(p.name.toLowerCase() + " ") === 0;
		});
	}

	// Other places on the same map point that are their own landmark (their
	// own caught location) drawn on one bar. Places
	// that share a landmark number are one location and are left out, and so
	// is any place with its own square on the map (it is its own tile there).
	function samePoint(p) {
		var seen = {};
		if (p.chip) {
			return [p];
		}
		var out = HC.db.places.filter(function (q) {
			if (q.region !== p.region || q.x !== p.x || q.y !== p.y || q.stub && !q.locations.length) {
				return false;
			}
			if (q.chip && q.id !== p.id) {
				return false;
			}
			var id = q.id === p.id ? "self" : q.id;
			if (seen[id]) {
				return false;
			}
			seen[id] = true;
			return true;
		});
		// Keep the open place in its own slot, not the first place with its number.
		return out.map(function (q) { return q.id === p.id ? p : q; });
	}

	function locationTabs(p) {
		var here = samePoint(p);
		if (here.length < 2) {
			return "";
		}
		return "<nav class=\"loc-tabs\" aria-label=\"Locations here\"><span class=\"loc-tabs-label\">LOCATIONS HERE</span>" +
			here.map(function (q) {
				var leg = HC.db.legBySplit.get(q.split);
				return "<a class=\"chip leg-chip" + (q === p ? " on" : "") + "\" href=\"#/area/" + esc(q.key) + "\"" +
					(q === p ? " aria-current=\"page\"" : "") + " style=\"--leg:" + esc((leg && leg.color) || "#62606c") + "\">" +
					esc(q.name.toUpperCase()) + "</a>";
			}).join("") + "</nav>";
	}

	function listBox(title, rows) {
		return "<section class=\"frame dark place-list\"><p class=\"frame-title\">" + title +
			(rows.length ? " <span class=\"faint\">" + rows.length + "</span>" : "") + "</p>" +
			(rows.length ? "<ul class=\"menu compact\">" + rows.join("") + "</ul>" : "<p class=\"faint\">None.</p>") + "</section>";
	}

	function placePage(m) {
		var r = resolve(m[1]);
		if (!r) {
			return "<div class=\"textbox\">No place called " + esc(m[1]) + ".</div>";
		}
		var p = r.place;
		tabs.linked = "";
		if (m[2]) {
			tabs.area[p.key] = m[1];
			tabs.table[p.key] = m[1] + ":" + m[2];
			tabs.time = m[3] || tabs.time;
			tabs.linked = m[3] || "";
		}
		var beta = HC.db.beta;
		if (beta && p.split != null && HC.townmap.rank(p.split) > HC.townmap.rank(beta.maxSplit)) {
			return "<p>" + link("#/map", "◀ Map") + "</p><h1>" + esc(p.name) + "</h1>" +
				"<div class=\"textbox\">Unavailable with this patch.</div>";
		}
		var legs = splitLabels(p);
		var trainers = placeTrainers(p, r.areas);
		var items = HC.db.sources.filter(function (s) { return r.areas.indexOf(s.area) >= 0 || s.area === p.key; });
		var region = p.region || "johto";
		return "<p>" + link("#/map", "◀ Map") + "</p>" + locationTabs(p) +
			"<div class=\"place-head\"><div class=\"frame place-card\">" +
			"<h1>" + esc(p.name) + "</h1>" +
			(r.only ? "<p class=\"dim\">" + esc(HC.fmt.title(r.only)) + "</p>" : "") +
			"<dl class=\"facts\">" + (legs.length ? "<dt>Split" + (legs.length > 1 ? "s" : "") + "</dt><dd>" + legs.map(function (x) {
				return "<span class=\"leg-dot\" style=\"--leg:" + esc(x.leg.color || "#62606c") + "\"></span>" + esc(x.leg.label) +
					(x.leg.place ? " <span class=\"faint\">(" + esc(x.leg.place) + ")</span>" : "") +
					(x.part ? " <span class=\"cat\" title=\"Only some of its wild Pokemon open in this split\">PART</span>" : "");
			}).join("<br>") + "</dd>" : "") +
			(p.kind ? "<dt>Kind</dt><dd>" + esc(HC.fmt.title(p.kind)) + "</dd>" : "") +
			(p.code ? "<dt>Code</dt><dd>" + esc(p.code) + "</dd>" : "") + "</dl>" +
			(HC.caught ? "<label class=\"tick\"><input type=\"checkbox\" id=\"caught-here\" data-input=\"caught\" data-key=\"" + esc(p.key) + "\"" +
				(HC.caught.set().has(p.key) ? " checked" : "") + "> Caught a Pokemon here</label>" : "") +
			(p.note ? "<div class=\"textbox\">" + esc(p.note) + "</div>" : "") +
			"<div class=\"place-map\">" + HC.townmap.html(region, { focus: p.key, bars: true }) + "</div></div>" +
			encounters(p.key, r.areas) + "</div>" +
			"<div class=\"two place-lists\">" +
			listBox("TRAINERS", trainers.filter(function (t) {
				// A tag battle is one entry, its lead's.
				var tag = HC.run.tagOf(t);
				return !(tag && tag.e2 === t && trainers.indexOf(tag.e1) >= 0);
			}).map(function (t) {
				var tag = HC.run.tagOf(t);
				if (tag) {
					return "<li>" + link("#/trainer/" + tag.lead.key, esc(HC.fmt.tagName(tag)) + " <span class=\"cat tag\">TAG</span> <span class=\"faint\">" +
						(tag.partner ? "with " + esc(HC.fmt.partner(tag.partner)) + " · " : "") + (tag.e1.team.length + tag.e2.team.length) + " Pokemon · " +
						esc(HC.fmt.leg(t.leg)) + "</span>") + "</li>";
				}
				return "<li>" + link("#/trainer/" + t.key, esc(HC.fmt.trainer(t)) + " <span class=\"faint\">" + t.team.length + " Pokemon · " +
					esc(HC.fmt.leg(t.leg)) + "</span>") + "</li>";
			})) +
			listBox("ITEMS", items.map(function (s) {
				return "<li>" + HC.dom.itemLink(s.item, (s.amount > 1 ? " x" + s.amount : "") +
					" <span class=\"faint\">" + esc(s.source || s.kind) + "</span>") + "</li>";
			})) + "</div>";
	}

	// Picking another table leaves the one the link named, or the next redraw
	// would put it back.
	function leaveTableLink() {
		var m = /^(#\/area\/[\w-]+)\/./.exec(location.hash);
		if (m) {
			history.replaceState(null, "", m[1]);
		}
	}

	var acts = {
		mapview: function (el) {
			HC.store.setting("mapView", el.getAttribute("data-v"));
			HC.router.refresh();
		},
		upto: function (el) {
			var r = el.getAttribute("data-rank");
			if (oneByOne()) {
				if (r === "") {
					view.only.clear();
				} else if (!view.only.delete(Number(r))) {
					view.only.add(Number(r));
				}
			} else {
				view.upTo = r === "" ? null : Number(r);
				view.chose = true;
			}
			HC.router.refresh();
		},
		wildplace: function (el) {
			if (el.value && HC.wild.load({ place: el.value })) {
				HC.router.go("/calc");
			}
		},
		scout: function (el) {
			HC.state.setEnemyWild({ place: el.getAttribute("data-place"), id: el.getAttribute("data-id"), time: el.getAttribute("data-t") },
				el.getAttribute("data-key"), Number(el.getAttribute("data-level")));
			HC.router.go("/calc");
		},
		tab: function (el) {
			tabs.table[el.getAttribute("data-place")] = el.getAttribute("data-id");
			leaveTableLink();
			HC.router.refresh();
		},
		area: function (el) {
			tabs.area[el.getAttribute("data-place")] = el.getAttribute("data-a");
			leaveTableLink();
			HC.router.refresh();
		},
		dupes: function (el) {
			HC.store.setting("dupes", el.checked);
			HC.router.refresh();
		},
		caught: function (el) {
			HC.caught.toggle(el.getAttribute("data-key"), el.checked);
		},
		mark: function (el, e) {
			if (!document.getElementById("map-picked")) {
				return;
			}
			e.preventDefault();
			view.picked = el.getAttribute("data-keys").split(" ");
			HC.dom.qs("#map-picked").innerHTML = "<p class=\"frame-title\">PLACES HERE</p>" + picked();
			if (view.picked.length === 1) {
				HC.router.go("/area/" + view.picked[0]);
			}
		}
	};

	HC.pages.tab({ id: "map", label: "MAP", href: "#/map" });
	// With the live link on, a sync that changes your split redraws the map.
	var drawnAt = null;
	var drawnOwned = "";
	// A catch changes the egg section's dupe column.
	function ownedSig() {
		return Array.from(HC.run.ownedLines()).sort().join(" ");
	}
	function mount(root, m) {
		drawnAt = upTo();
		drawnOwned = ownedSig();
		// #/map/eggs opens the map at its egg section: after the router's own
		// scroll to the top, and not on a refresh, which keeps your place.
		if (m && m[1] === "eggs") {
			setTimeout(function () {
				var at = document.getElementById("map-eggs");
				if (at && window.pageYOffset === 0) {
					window.scrollTo(0, at.getBoundingClientRect().top + window.pageYOffset - 12);
				}
			}, 0);
		}
		if (mount.hooked) {
			return;
		}
		mount.hooked = true;
		HC.state.on(function (what) {
			if (what === "live" && /^#\/map(\/eggs)?\/?$/.test(location.hash) &&
					(upTo() !== drawnAt || ownedSig() !== drawnOwned)) {
				HC.router.refresh();
			}
		});
	}

	// A link to one table lands on it: after the router's own scroll to the top,
	// and not on a refresh, which keeps your place.
	function mountPlace(root, m) {
		if (m[2]) {
			setTimeout(function () {
				var at = root.querySelector(".enc-box");
				if (at && window.pageYOffset === 0) {
					window.scrollTo(0, at.getBoundingClientRect().top + window.pageYOffset - 12);
				}
			}, 0);
		}
	}

	HC.pages.add({ id: "map", route: /^\/map(?:\/(eggs))?\/?$/, render: mapPage, mount: mount, acts: acts,
		title: function () { return "Map"; } });
	HC.pages.add({ id: "map", route: /^\/area\/([\w-]+)(?:\/([\w-]+)(?:\/(\w+))?)?\/?$/, render: placePage, mount: mountPlace, acts: acts,
		title: function (m) { return HC.fmt.place(m[1]); } });
})(window.HC);
