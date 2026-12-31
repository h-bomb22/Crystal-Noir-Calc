/*
 * Playtest notes. Each note belongs to one thing: a trainer, one Pokemon on a
 * trainer's team, a species, a move, an item, a place, or the general note.
 *
 * The NOTE button (bottom right, every page) opens the note for what is on
 * screen, and saves as you type. A page about more than one thing gives a
 * row of tabs: on the Calc that is the fight, its Pokemon out now, that
 * species, your species and General. The Notes page lists them, exports them
 * as JSON (to send) or Markdown (to read), and imports a tester's JSON, shown
 * read-only under their name until you take them as your own. Files use the
 * "noir-notes" format.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;
	var KINDS = { general: "General", trainer: "Trainers", tmon: "Trainer Pokemon", pokemon: "Pokemon",
		move: "Moves", item: "Items", area: "Places" };
	var pending = null;
	var cur = null;
	var picked = null;

	function store() {
		var s = HC.store.get("notes", null) || {};
		s.mine = s.mine || {};
		s.imported = s.imported || [];
		return s;
	}

	function save(s) {
		HC.store.set("notes", s);
	}

	function get(kind, key) {
		return store().mine[kind + ":" + key] || null;
	}

	// A trainer's Pokemon is keyed by the fight and its place in the team.
	function tmonKey(trainer, i) {
		return trainer + "~" + i;
	}

	function tmonLabel(key) {
		var at = key.lastIndexOf("~");
		var t = HC.db.trainersBy.get(key.slice(0, at));
		var m = t && t.team[Number(key.slice(at + 1))];
		return t && m ? HC.fmt.trainer(t) + "'s " + HC.fmt.species(m.species) : key;
	}

	function general() {
		return { kind: "general", key: "general", label: "General", tab: "GENERAL", role: "general" };
	}

	// What the current page is about: every thing a note could go on, first
	// the one the box opens on.
	function targets(path) {
		var m;
		var list = [];
		if ((m = /^\/trainer\/([\w-]+)/.exec(path)) && HC.db.trainersBy.has(m[1])) {
			list.push({ kind: "trainer", key: m[1], label: HC.fmt.trainer(m[1]), tab: "TRAINER" });
		} else if ((m = /^\/dex\/pokemon\/([\w-]+)/.exec(path)) && HC.db.speciesBy.has(m[1])) {
			list.push({ kind: "pokemon", key: m[1], label: HC.fmt.species(m[1]), tab: "POKEMON" });
		} else if ((m = /^\/dex\/move\/([\w-]+)/.exec(path)) && HC.db.movesBy.has(m[1])) {
			list.push({ kind: "move", key: m[1], label: HC.fmt.move(m[1]), tab: "MOVE" });
		} else if ((m = /^\/dex\/item\/([\w-]+)/.exec(path)) && HC.db.itemsBy.has(m[1])) {
			list.push({ kind: "item", key: m[1], label: HC.fmt.item(m[1]), tab: "ITEM" });
		} else if ((m = /^\/area\/([\w-]+)/.exec(path))) {
			list.push({ kind: "area", key: m[1], label: HC.fmt.place(m[1]), tab: "PLACE" });
		} else if (/^\/calc\/?$/.test(path) && HC.state) {
			calcTargets(list);
		}
		list.push(general());
		return list;
	}

	// The Calc: the fight, its Pokemon out now, that species, and yours.
	function calcTargets(list) {
		var t = HC.db.trainersBy.get(HC.state.trainer);
		var foe = HC.state.enemy && HC.state.enemy.species;
		var me = HC.state.player && HC.state.player.species;
		if (t) {
			// Both halves of a tag battle share its lead's fight note.
			var tag = HC.run && HC.run.tagOf ? HC.run.tagOf(t) : null;
			var lead = tag ? tag.lead : t;
			list.push({ kind: "trainer", key: lead.key, label: tag ? HC.fmt.tagName(tag) : HC.fmt.trainer(t), tab: "FIGHT", role: "fight" });
			var m = t.team[HC.state.enemyIndex];
			if (m && m.species === foe) {
				var k = tmonKey(t.key, HC.state.enemyIndex);
				list.push({ kind: "tmon", key: k, label: tmonLabel(k), tab: "THIS " + HC.fmt.species(foe).toUpperCase(), role: "tmon" });
			}
		}
		if (foe && HC.db.speciesBy.has(foe)) {
			list.push({ kind: "pokemon", key: foe, label: HC.fmt.species(foe), tab: HC.fmt.species(foe).toUpperCase(), role: "foe" });
		}
		if (me && me !== foe && HC.db.speciesBy.has(me)) {
			list.push({ kind: "pokemon", key: me, label: HC.fmt.species(me), tab: "YOUR " + HC.fmt.species(me).toUpperCase(), role: "you" });
		}
	}

	function same(a, b) {
		return !!(a && b && a.kind === b.kind && a.key === b.key);
	}

	function href(n) {
		if (n.kind === "tmon") {
			return "#/trainer/" + n.key.slice(0, n.key.lastIndexOf("~"));
		}
		var base = { trainer: "#/trainer/", pokemon: "#/dex/pokemon/", move: "#/dex/move/", item: "#/dex/item/", area: "#/area/" }[n.kind];
		return base ? base + n.key : "#/notes";
	}

	// ------------------------------------------------------------ note box

	function noteBox() {
		var el = document.getElementById("hc-notebox");
		if (!el) {
			document.body.insertAdjacentHTML("beforeend",
				"<button id=\"hc-notebtn\" class=\"btn violet\" type=\"button\" aria-expanded=\"false\" aria-controls=\"hc-notebox\">NOTE</button>" +
				"<aside id=\"hc-notebox\" class=\"frame\" hidden><p class=\"frame-title\" id=\"hc-notehead\"></p>" +
				"<div class=\"nb-tabs\" id=\"hc-notetabs\" role=\"tablist\" aria-label=\"What the note is about\"></div>" +
				"<textarea id=\"hc-notetext\" rows=\"7\" aria-label=\"Note\"></textarea>" +
				"<p class=\"nb-foot\"><span class=\"faint\" id=\"hc-notetime\"></span><span id=\"hc-notelinks\"></span></p></aside>");
			el = document.getElementById("hc-notebox");
			document.getElementById("hc-notebtn").addEventListener("click", function () { toggle(); });
			document.getElementById("hc-notetext").addEventListener("input", queue);
			document.getElementById("hc-notetabs").addEventListener("click", function (e) {
				var b = e.target.closest ? e.target.closest("[data-note-i]") : null;
				if (b) {
					var t = targets(HC.router.path())[Number(b.getAttribute("data-note-i"))];
					if (t) {
						picked = t;
						fill(t);
						document.getElementById("hc-notetext").focus();
					}
				}
			});
		}
		return el;
	}

	// Show one target's note. With none given, keep the one in the box if the
	// page still offers it, then the tab you last picked, then the first.
	function fill(want) {
		flush();
		var list = targets(HC.router.path());
		var t = want && list.find(function (x) { return same(x, want); }) ||
			list.find(function (x) { return same(x, cur); }) ||
			picked && list.find(function (x) { return x.role && x.role === picked.role; }) ||
			list[0];
		// Still on the same thing while you type: keep the text and the caret.
		var typing = same(t, cur) && document.activeElement === document.getElementById("hc-notetext");
		cur = t;
		var n = get(t.kind, t.key);
		document.getElementById("hc-notehead").textContent = "NOTE · " + t.label.toUpperCase();
		if (!typing) {
			document.getElementById("hc-notetext").value = n ? n.text : "";
		}
		document.getElementById("hc-notetext").setAttribute("placeholder", t.kind === "general" ?
			"Anything that is not about one trainer, Pokemon or place" : "Your note on " + t.label);
		if (!typing) {
			document.getElementById("hc-notetime").textContent = n ? "Saved " + new Date(n.updated).toLocaleString() : "";
		}
		document.getElementById("hc-notelinks").innerHTML = (t.kind !== "general" && !HC.router.path().startsWith(href(t).slice(1)) ?
			HC.dom.link(href(t), "Open") + " · " : "") + HC.dom.link("#/notes", "All notes");
		document.getElementById("hc-notetabs").innerHTML = list.length < 2 ? "" : list.map(function (x, i) {
			var on = same(x, t);
			return "<button class=\"chip mini" + (on ? " on" : "") + (get(x.kind, x.key) ? " has-note" : "") + "\" type=\"button\" role=\"tab\"" +
				" aria-selected=\"" + on + "\" data-note-i=\"" + i + "\" title=\"" + esc(x.label) + "\">" + esc(x.tab) + "</button>";
		}).join("");
		mark(list);
	}

	// The button gets a dot when anything on this page has a note.
	function mark(list) {
		var btn = document.getElementById("hc-notebtn");
		if (btn) {
			btn.classList.toggle("has-note", (list || targets(HC.router.path())).some(function (x) { return x.kind !== "general" && get(x.kind, x.key); }));
		}
	}

	function toggle(open) {
		var el = noteBox();
		open = open == null ? el.hidden : open;
		el.hidden = !open;
		document.getElementById("hc-notebtn").setAttribute("aria-expanded", String(open));
		if (open) {
			fill();
			document.getElementById("hc-notetext").focus();
		} else {
			flush();
		}
	}

	// Open the box on one thing (the Calc's note marks use this).
	function open(kind, key) {
		noteBox();
		var t = targets(HC.router.path()).find(function (x) { return x.kind === kind && x.key === key; });
		picked = t || picked;
		toggle(true);
		if (t) {
			fill(t);
		}
	}

	function queue() {
		clearTimeout(pending);
		pending = setTimeout(flush, 400);
	}

	// Write the box to the target it was opened on, even if the page moved on.
	function flush() {
		if (pending == null || !cur) {
			return;
		}
		clearTimeout(pending);
		pending = null;
		var text = document.getElementById("hc-notetext").value;
		var s = store();
		var id = cur.kind + ":" + cur.key;
		if (text.trim()) {
			s.mine[id] = { kind: cur.kind, key: cur.key, label: cur.label, text: text, updated: new Date().toISOString() };
		} else {
			delete s.mine[id];
		}
		save(s);
		document.getElementById("hc-notetime").textContent = "Saved";
		var tab = document.querySelector("#hc-notetabs .chip.on");
		if (tab) {
			tab.classList.toggle("has-note", !!text.trim());
		}
		mark();
		if (HC.notes.onChange) {
			HC.notes.onChange();
		}
	}

	// ------------------------------------------------------------ Notes page

	function list(notes, editable) {
		var groups = {};
		notes.forEach(function (n) { (groups[n.kind] = groups[n.kind] || []).push(n); });
		return Object.keys(KINDS).filter(function (k) { return groups[k]; }).map(function (k) {
			return "<h3>" + esc(KINDS[k].toUpperCase()) + " <span class=\"faint\">" + groups[k].length + "</span></h3>" +
				groups[k].sort(function (a, b) { return (a.label || a.key).localeCompare(b.label || b.key); }).map(function (n) {
					return "<div class=\"frame dark note-card\"><p class=\"note-head\">" + HC.dom.link(href(n), esc(n.label || n.key)) +
						" <span class=\"faint\">" + esc(n.updated ? new Date(n.updated).toLocaleDateString() : "") + "</span>" +
						(editable ? " <button class=\"chip\" data-act=\"del\" data-id=\"" + esc(n.kind + ":" + n.key) + "\">DELETE</button>" : "") +
						"</p><p class=\"note-text\">" + esc(n.text) + "</p></div>";
				}).join("");
		}).join("");
	}

	function render() {
		var s = store();
		var mine = mineList();
		var author = HC.store.setting("noteAuthor") || "";
		return "<h1>Notes</h1>" +
			"<p class=\"dim\">Press NOTE on any page. On the Calc, pick the fight, the Pokemon out now, or a species.</p>" +
			"<div class=\"mb-actions\"><label class=\"aic-last\">Your name <input type=\"text\" id=\"note-author\" data-input=\"author\" value=\"" +
			esc(author) + "\" maxlength=\"30\"></label>" +
			"<button class=\"btn quiet\" data-act=\"json\">EXPORT JSON</button><button class=\"btn quiet\" data-act=\"md\">EXPORT MARKDOWN</button>" +
			"<label class=\"btn quiet file-btn\">IMPORT<input type=\"file\" id=\"notes-import\" accept=\".json,application/json\" data-input=\"import\"></label>" +
			(mine.length ? "<button class=\"btn quiet\" data-act=\"clear\">DELETE ALL MINE</button>" : "") + "</div>" +
			"<section><h2 class=\"sec\">MINE <span class=\"faint\">" + mine.length + "</span></h2>" +
			(mine.length ? list(mine, true) : "<p class=\"faint\">No notes yet.</p>") + "</section>" +
			s.imported.map(function (imp, i) {
				return "<section><h2 class=\"sec\">FROM " + esc((imp.author || "a tester").toUpperCase()) + " <span class=\"faint\">" +
					esc((imp.build ? imp.build + " · " : "") + (imp.exported ? new Date(imp.exported).toLocaleDateString() : "")) + "</span> " +
					"<button class=\"chip\" data-act=\"take\" data-i=\"" + i + "\" title=\"Copy these into your own notes, so you can edit them\">MAKE MINE</button> " +
					"<button class=\"chip\" data-act=\"drop\" data-i=\"" + i + "\">REMOVE</button></h2>" + list(imp.notes || [], false) + "</section>";
			}).join("");
	}

	function download(name, text, type) {
		var a = document.createElement("a");
		a.href = URL.createObjectURL(new Blob([text], { type: type }));
		a.download = name;
		a.click();
		setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
	}

	function mineList() {
		var s = store();
		return Object.keys(s.mine).map(function (k) { return s.mine[k]; });
	}

	// A file's notes, kept only if they name a kind this site knows.
	function clean(notes) {
		return notes.filter(function (n) {
			return n && KINDS[n.kind] && typeof n.key === "string" && typeof n.text === "string" && n.text.trim();
		});
	}

	var acts = {
		author: function (el) { HC.store.setting("noteAuthor", el.value.trim()); },
		del: function (el) {
			var s = store();
			delete s.mine[el.getAttribute("data-id")];
			save(s);
			HC.router.refresh();
		},
		clear: function () {
			if (!window.confirm("Delete every note of yours? Imported notes stay.")) {
				return;
			}
			var s = store();
			s.mine = {};
			save(s);
			HC.router.refresh();
		},
		drop: function (el) {
			var s = store();
			s.imported.splice(Number(el.getAttribute("data-i")), 1);
			save(s);
			HC.router.refresh();
		},
		// Imported notes become yours. Where you already have a note on the
		// same thing, theirs goes underneath it.
		take: function (el) {
			var s = store();
			var imp = s.imported[Number(el.getAttribute("data-i"))];
			if (!imp) {
				return;
			}
			clean(imp.notes || []).forEach(function (n) {
				var id = n.kind + ":" + n.key;
				var had = s.mine[id];
				var text = had && had.text.indexOf(n.text) < 0 ? had.text + "\n\n" + n.text : had ? had.text : n.text;
				s.mine[id] = { kind: n.kind, key: n.key, label: n.label || n.key, text: text, updated: n.updated || new Date().toISOString() };
			});
			s.imported.splice(Number(el.getAttribute("data-i")), 1);
			save(s);
			HC.router.refresh();
		},
		json: function () {
			var doc = { kind: "noir-notes", version: 1, author: HC.store.setting("noteAuthor") || "",
				exported: new Date().toISOString(), build: (HC.db.beta || HC.db.release || {}).label || (HC.db.release || {}).version || "",
				notes: mineList() };
			download("noir-notes.json", JSON.stringify(doc, null, 1), "application/json");
		},
		md: function () {
			var by = {};
			mineList().forEach(function (n) { (by[n.kind] = by[n.kind] || []).push(n); });
			var md = "# Crystal Noir notes" + (HC.store.setting("noteAuthor") ? " - " + HC.store.setting("noteAuthor") : "") + "\n";
			Object.keys(KINDS).filter(function (k) { return by[k]; }).forEach(function (k) {
				md += "\n## " + KINDS[k] + "\n";
				by[k].forEach(function (n) { md += "\n### " + (n.label || n.key) + "\n\n" + n.text + "\n"; });
			});
			download("noir-notes.md", md, "text/markdown");
		},
		import: function (el) {
			var f = el.files && el.files[0];
			if (!f) {
				return;
			}
			f.text().then(function (text) {
				var doc = JSON.parse(text);
				if (!doc || doc.kind !== "noir-notes" || !Array.isArray(doc.notes)) {
					throw new Error("not a notes file");
				}
				var s = store();
				s.imported.push({ author: doc.author || "", exported: doc.exported || "", build: doc.build || "", notes: clean(doc.notes) });
				save(s);
				HC.router.refresh();
			}).catch(function () {
				document.getElementById("page").insertAdjacentHTML("afterbegin",
					"<div class=\"textbox\">That file is not a Crystal Noir notes export.</div>");
			});
		}
	};

	// A new page starts on its own first thing, or the kind of tab you picked.
	HC.router.listeners.push(function () {
		flush();
		cur = null;
		if (document.getElementById("hc-notebox")) {
			fill();
		}
	});
	// The Calc changes what is on screen without a new page: follow it.
	if (HC.state && HC.state.on) {
		HC.state.on(function () {
			var box = document.getElementById("hc-notebox");
			if (box && document.body.getAttribute("data-page") === "calc") {
				if (box.hidden) {
					mark();
				} else {
					fill();
				}
			}
		});
	}
	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", noteBox);
	} else {
		noteBox();
	}

	HC.pages.tab({ id: "notes", label: "NOTES", href: "#/notes" });
	HC.pages.add({ id: "notes", route: /^\/notes\/?$/, render: render, acts: acts, title: function () { return "Notes"; } });
	HC.notes = { targets: targets, toggle: toggle, open: open, get: get, tmonKey: tmonKey, onChange: null };
})(window.HC);
