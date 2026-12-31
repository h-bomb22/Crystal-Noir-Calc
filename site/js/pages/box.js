/*
 * Box: your party, your PC and the Pokemon you added by hand.
 *
 * Party and PC come from the live link (js/live/bridge.js fills HC.state.party
 * and HC.state.box). PC boxes 13-16 are the dead boxes: a run puts fainted
 * Pokemon there. Hand-added Pokemon live in HC.state.mine and can be edited,
 * marked dead, exported and imported. Every one of them can go into the calc.
 *
 * The layout is the shared box panel (js/shared/boxview.js): Game Order, or
 * My Plan for the fight loaded in the calc, which you arrange by dragging.
 *
 * Caught places (HC.caught) are where your Pokemon were met, from the caught
 * byte the game stores, plus any you tick by hand on a place page. The map
 * hatches them.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;
	var DEAD_FIRST = 13;
	var STATUS = ["alive", "dead"];

	// Each hand-added Pokemon carries a handId, which is its uid in the plan.
	function mine() {
		if (!Array.isArray(HC.state.mine)) {
			HC.state.mine = HC.store.get("mine", []);
		}
		HC.state.mine.forEach(function (m) {
			if (!m.handId) {
				m.handId = newId();
			}
		});
		return HC.state.mine;
	}

	function newId() {
		return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
	}

	function saveMine() {
		HC.store.set("mine", mine());
		HC.state.emit("box");
	}

	// ------------------------------------------------------------ caught places

	function caughtSet() {
		var set = new Set(HC.store.get("caught-extra", []));
		[].concat(HC.state.party || [], HC.state.box || [], mine()).forEach(function (m) {
			if (m.caught) {
				set.add(m.caught);
			}
		});
		return set;
	}

	function toggleCaught(key, on) {
		var extra = new Set(HC.store.get("caught-extra", []));
		if (on) {
			extra.add(key);
		} else {
			extra.delete(key);
		}
		HC.store.set("caught-extra", Array.from(extra));
	}

	HC.caught = { set: caughtSet, toggle: toggleCaught };

	// ------------------------------------------------------------ cards

	// The species name links to its Pokedex entry; the nickname does not.
	function card(m, where, i) {
		var dead = where === "mine" ? m.status === "dead" : m.box >= DEAD_FIRST;
		var place = m.caught && HC.db.placesBy.get(m.caught);
		var species = HC.dom.link("#/dex/pokemon/" + m.species, esc(HC.fmt.species(m.species)), "dexlink");
		var sp = HC.db.speciesBy.get(m.species);
		var types = sp ? sp.types.filter(function (t, n, a) { return a.indexOf(t) === n; }).map(HC.dom.typeTag).join("") : "";
		return "<div class=\"frame dark mon-box" + (dead ? " dead" : "") + "\">" +
			"<div class=\"mb-top\">" + HC.dom.sprite(m.species, "sprite") +
			"<div>" + (m.nickname ? "<b>" + esc(m.nickname) + "</b> " + species : "<b>" + species + "</b>") +
			HC.fmt.genderMark(m.species, m.dvs || [15, 15, 15, 15]) +
			"<p class=\"faint\">Lv " + m.level + (place ? " · " + esc(place.name) : "") +
			// The game stores caught level 1 for a hatched egg, and its hatch place.
			(m.caughtLevel === 1 ? " · hatched" : "") + "</p>" +
			(types ? "<p class=\"mb-types\">" + types + "</p>" : "") + "</div></div>" +
			(m.item ? "<p class=\"mb-item\">" + HC.dom.itemChip(m.item) + "</p>" : "") +
			"<p class=\"mb-moves\">" + HC.dom.moveChips(m.moves, "mb-move") + "</p>" +
			"<p class=\"faint mb-dvs\">DVs " + (m.dvs || [15, 15, 15, 15]).join("/") + "</p>" +
			"<div class=\"mb-actions\">" +
			"<button class=\"chip\" data-act=\"use\" data-where=\"" + where + "\" data-i=\"" + i + "\">USE IN CALC</button>" +
			(where === "mine" ? "<button class=\"chip\" data-act=\"edit\" data-i=\"" + i + "\">EDIT</button>" +
				"<button class=\"chip\" data-act=\"dead\" data-i=\"" + i + "\">" + (dead ? "ALIVE" : "DEAD") + "</button>" +
				"<button class=\"chip\" data-act=\"del\" data-i=\"" + i + "\">REMOVE</button>" : "") +
			"</div></div>";
	}

	// ------------------------------------------------------------ the editor

	var editing = null;   // index into mine(), or -1 for a new one

	function speciesOptions(v) {
		return HC.db.species.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (s) {
			return "<option value=\"" + esc(s.key) + "\"" + (s.key === v ? " selected" : "") + ">" + esc(s.name) + "</option>";
		}).join("");
	}

	function editor() {
		if (editing === null) {
			return "";
		}
		var m = editing >= 0 ? mine()[editing] : { species: "chikorita", level: 5, dvs: [15, 15, 15, 15], item: "", moves: [], caught: "" };
		var moves = (m.moves || []).concat(["", "", "", ""]).slice(0, 4);
		var places = HC.db.places.filter(function (p) { return !p.stub; }).slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
		var moveOpts = function (v) {
			return "<option value=\"\">-</option>" + HC.db.moves.slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
				.map(function (mv) {
					return "<option value=\"" + esc(mv.key) + "\"" + (mv.key === v ? " selected" : "") + ">" + esc(mv.name) + "</option>";
				}).join("");
		};
		return "<section class=\"frame box-editor\" id=\"box-editor\"><p class=\"frame-title\">" + (editing >= 0 ? "EDIT" : "ADD A POKEMON") + "</p>" +
			"<div class=\"fields\">" +
			"<label class=\"wide\">Pokemon <select id=\"be-species\">" + speciesOptions(m.species) + "</select></label>" +
			"<label>Nickname <input type=\"text\" id=\"be-nick\" maxlength=\"10\" value=\"" + esc(m.nickname || "") + "\"></label>" +
			"<label>Level <input type=\"number\" id=\"be-level\" min=\"1\" max=\"100\" value=\"" + m.level + "\"></label>" +
			"<label>Item <select id=\"be-item\"><option value=\"\">No item</option>" + HC.db.items.filter(function (it) {
				return it.pocket === "ITEM" || it.pocket === "HEALING" || it.held;
			}).map(function (it) {
				return HC.dom.itemOption(it, it.key === m.item);
			}).join("") + "</select></label>" +
			"<label class=\"wide\">Caught at <select id=\"be-caught\"><option value=\"\">Unknown</option>" + places.map(function (p) {
				return "<option value=\"" + esc(p.key) + "\"" + (p.key === m.caught ? " selected" : "") + ">" + esc(p.name) + "</option>";
			}).join("") + "</select></label>" +
			"</div>" +
			"<div class=\"moves\">" + moves.map(function (k, i) {
				return "<select id=\"be-move-" + i + "\" aria-label=\"Move " + (i + 1) + "\">" + moveOpts(k) + "</select>";
			}).join("") + "</div>" +
			"<div class=\"dvs\">" + ["ATK", "DEF", "SPE", "SPC"].map(function (n, i) {
				return "<label>" + n + " <input type=\"number\" id=\"be-dv-" + i + "\" min=\"0\" max=\"15\" value=\"" + (m.dvs || [15, 15, 15, 15])[i] + "\"></label>";
			}).join("") + "</div>" +
			"<div class=\"mb-actions\"><button class=\"btn\" data-act=\"save\">SAVE</button>" +
			"<button class=\"btn quiet\" data-act=\"cancel\">CANCEL</button></div></section>";
	}

	function readEditor() {
		var v = function (id) { return document.getElementById(id).value; };
		return {
			species: v("be-species"), nickname: v("be-nick").trim(), level: Math.max(1, Math.min(100, Number(v("be-level")) || 1)),
			item: v("be-item"), caught: v("be-caught"),
			moves: [0, 1, 2, 3].map(function (i) { return v("be-move-" + i); }).filter(Boolean),
			dvs: [0, 1, 2, 3].map(function (i) { return Math.max(0, Math.min(15, Number(v("be-dv-" + i)) || 0)); })
		};
	}

	// ------------------------------------------------------------ page

	// A tile in the shared box panel: the full card, keyed by uid.
	function tile(x) {
		var where = x.where === "party" ? "party" : x.where === "hand" ? "mine" : "pc";
		var list = where === "party" ? HC.state.party : where === "pc" ? HC.state.box : mine();
		return card(x.m, where, list.indexOf(x.m));
	}

	function render() {
		var own = mine().map(function (m, i) { return { m: m, i: i }; });
		var caught = caughtSet();
		var any = (HC.state.party || []).length || (HC.state.box || []).length || own.length;
		return "<h1>Box</h1>" +
			"<p class=\"dim\">Party and PC come from the live link.</p>" +
			"<section class=\"frame dark box-plan\">" + (any ? HC.boxview.render({ tile: tile, all: true }) :
				"<p class=\"faint\">No Pokemon yet. Turn on the live link on the Calc tab, or add one by hand below.</p>") + "</section>" +
			"<section><h2 class=\"sec\">ADDED BY HAND</h2>" +
			"<div class=\"mb-actions\"><button class=\"btn\" data-act=\"add\">ADD A POKEMON</button>" +
			"<button class=\"btn quiet\" data-act=\"export\">EXPORT</button>" +
			"<label class=\"btn quiet file-btn\">IMPORT<input type=\"file\" id=\"box-import\" accept=\".json,application/json\" data-input=\"import\"></label></div>" +
			editor() + "<p class=\"faint\">" + (own.length ? own.length + " added. They show with the rest above." : "None yet.") + "</p></section>" +
			"<section><h2 class=\"sec\">CAUGHT PLACES <span class=\"faint\">" + caught.size + "</span></h2>" +
			"<p class=\"chips\">" + (caught.size ? Array.from(caught).map(function (k) {
				return HC.dom.link("#/area/" + k, esc(HC.fmt.place(k)), "chip");
			}).join("") : "<span class=\"faint\">None yet. Mark a place caught on its page.</span>") + "</p></section>";
	}

	function pick(where, i) {
		return where === "party" ? HC.state.party[i] : where === "pc" ? HC.state.box[i] : mine()[i];
	}

	var acts = {
		use: function (el) {
			var m = pick(el.getAttribute("data-where"), Number(el.getAttribute("data-i")));
			if (m) {
				HC.state.setPlayer(m);
				HC.router.go("/calc");
			}
		},
		add: function () {
			editing = -1;
			HC.router.refresh();
			document.getElementById("box-editor").scrollIntoView();
		},
		edit: function (el) {
			editing = Number(el.getAttribute("data-i"));
			HC.router.refresh();
			document.getElementById("box-editor").scrollIntoView();
		},
		cancel: function () {
			editing = null;
			HC.router.refresh();
		},
		save: function () {
			var m = readEditor();
			if (editing >= 0) {
				m.status = mine()[editing].status || "alive";
				m.handId = mine()[editing].handId;
				mine()[editing] = m;
			} else {
				m.status = "alive";
				m.handId = newId();
				mine().push(m);
			}
			editing = null;
			saveMine();
			HC.router.refresh();
		},
		dead: function (el) {
			var m = mine()[Number(el.getAttribute("data-i"))];
			m.status = m.status === "dead" ? "alive" : "dead";
			saveMine();
			HC.router.refresh();
		},
		del: function (el) {
			mine().splice(Number(el.getAttribute("data-i")), 1);
			saveMine();
			HC.router.refresh();
		},
		export: function () {
			var text = JSON.stringify({ kind: "noir-box", version: 1, mons: mine() }, null, 1);
			var a = document.createElement("a");
			a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
			a.download = "noir-box.json";
			a.click();
			setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
		},
		import: function (el) {
			var f = el.files && el.files[0];
			if (!f) {
				return;
			}
			f.text().then(function (text) {
				var doc = JSON.parse(text);
				var list = doc && doc.kind === "noir-box" && Array.isArray(doc.mons) ? doc.mons : null;
				if (!list) {
					throw new Error("not a noir-box file");
				}
				list.forEach(function (m) {
					if (HC.db.speciesBy.has(m.species)) {
						mine().push(Object.assign({ status: "alive", dvs: [15, 15, 15, 15], moves: [] }, m, { handId: newId() }));
					}
				});
				saveMine();
				HC.router.refresh();
			}).catch(function () {
				var p = document.getElementById("page");
				p.insertAdjacentHTML("afterbegin", "<div class=\"textbox\">That file is not a Crystal Noir box export.</div>");
			});
		}
	};

	HC.pages.tab({ id: "box", label: "BOX", href: "#/box" });
	HC.pages.add({ id: "box", route: /^\/box\/?$/, render: render, acts: acts, title: function () { return "Box"; } });
	HC.box = { mine: mine, DEAD_FIRST: DEAD_FIRST, STATUS: STATUS };
})(window.HC);
