/*
 * The party-and-boxes panel the Calc tab and the Box page share.
 *
 * Two views (setting "boxView"):
 *   GAME ORDER  the default: your party and PC as the game has them, read-only.
 *               The Calc tab shows every usable box at once and leaves out the
 *               dead boxes (13-16); the Box page shows every box.
 *   MY PLAN     the fight loaded in the calc: a TEAM of six numbered slots, then
 *               the rest in one list, both arranged by dragging, and your notes
 *               for that fight. ERASE clears that fight's plan and notes and
 *               nothing else.
 *
 * Pages pass their own tile markup; this file draws the rest and handles the
 * drags. A drop lands before or after the tile under the pointer, by which
 * half it is on. Phones have no drag: ARRANGE turns taps into pick-then-drop.
 * While it is on, a tap on a tile picks it, the next tap on a tile, a team
 * slot or the end of a zone puts it there, and a tap on the picked tile or
 * Esc puts it down again. MOVE TO picks an exact position. The page's own
 * click on a tile does nothing while ARRANGE is on.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;

	var ui = { box: 1, arrange: false, picked: null };
	var dragging = null;
	var dragSeen = 0;

	function boxLabel(b) {
		return Number(b) >= HC.box.DEAD_FIRST ? "DEAD " + b : "BOX " + b;
	}

	function teamMax() {
		return HC.plan.TEAM_MAX || 6;
	}

	// place: the plan zone a tile sits in ("team" or "box"), which makes it
	// draggable; number: the position to show; tag: a corner label (its box).
	function tileWrap(x, i, html, place, number, tag) {
		return "<div class=\"bv-tile" + (ui.picked === x.uid ? " picked" : "") + "\"" +
			(place ? " draggable=\"true\" data-uid=\"" + esc(x.uid) + "\" data-zone=\"" + place + "\" data-idx=\"" + i + "\"" : "") + ">" +
			(number ? "<span class=\"bv-num\">" + number + "</span>" : "") +
			(tag ? "<span class=\"bv-num\" title=\"" + esc(boxLabel(tag)) + "\">B" + esc(tag) + "</span>" : "") + html + "</div>";
	}

	function zone(list, tile, empty, tagged) {
		return "<div class=\"bv-zone\">" + (list.length ? list.map(function (x, i) {
			return tileWrap(x, i, tile(x), "", 0, tagged ? x.where.slice(4) : "");
		}).join("") : "<p class=\"faint bv-empty\">" + esc(empty) + "</p>") + "</div>";
	}

	// The game's own layout: party, boxes, then hand-added Pokemon.
	function gameLayout() {
		var out = { team: [], boxes: {}, hand: [] };
		HC.plan.gameMons().forEach(function (x) {
			if (x.where === "party") {
				out.team.push(x);
			} else if (x.where.indexOf("box:") === 0) {
				(out.boxes[x.where.slice(4)] = out.boxes[x.where.slice(4)] || []).push(x);
			} else {
				out.hand.push(x);
			}
		});
		return out;
	}

	// Party, then every Pokemon in boxes 1-12 in one grid, each tagged with
	// its box. The dead boxes cannot be used in a fight, so they stay out.
	function usableView(o, r) {
		var pc = [];
		var hand = r.hand.filter(function (x) { return x.m.status !== "dead"; });
		Object.keys(r.boxes).map(Number).sort(function (a, b) { return a - b; }).forEach(function (b) {
			if (b < HC.box.DEAD_FIRST) {
				pc = pc.concat(r.boxes[b]);
			}
		});
		return "<h3 class=\"bv-head\">PARTY <span class=\"faint\">" + r.team.length + "</span></h3>" + zone(r.team, o.tile, "No party yet.") +
			"<h3 class=\"bv-head\">BOXES 1-" + (HC.box.DEAD_FIRST - 1) + " <span class=\"faint\">" + pc.length + "</span></h3>" +
			zone(pc, o.tile, "No Pokemon in the PC yet.", true) +
			(hand.length ? "<h3 class=\"bv-head\">ADDED BY HAND <span class=\"faint\">" + hand.length + "</span></h3>" +
				zone(hand, o.tile, "") : "");
	}

	function gameView(o) {
		var r = gameLayout();
		if (o.usable) {
			return usableView(o, r);
		}
		var tabs = "";
		for (var b = 1; b <= 16; b++) {
			var n = (r.boxes[b] || []).length;
			tabs += "<button class=\"chip bv-tab" + (!o.all && ui.box === b ? " on" : "") + (n ? "" : " empty") +
				(b >= HC.box.DEAD_FIRST ? " dead" : "") + "\" data-bv=\"box\" data-b=\"" + b + "\" title=\"" + esc(boxLabel(b)) + ", " + n +
				" Pokemon\">" + b + "</button>";
		}
		var boxes = o.all ? Object.keys(r.boxes).filter(function (k) { return r.boxes[k].length; }).map(function (k) {
			return "<h3 class=\"bv-head\">" + esc(boxLabel(k)) + "</h3>" + zone(r.boxes[k], o.tile, "Empty");
		}).join("") : "<h3 class=\"bv-head\">" + esc(boxLabel(ui.box)) + "</h3>" + zone(r.boxes[ui.box] || [], o.tile, "Empty");
		return "<h3 class=\"bv-head\">PARTY <span class=\"faint\">" + r.team.length + "</span></h3>" + zone(r.team, o.tile, "No party yet.") +
			(o.all ? "" : "<div class=\"bv-tabs\" role=\"tablist\" aria-label=\"PC boxes\">" + tabs + "</div>") + boxes +
			(r.hand.length ? "<h3 class=\"bv-head\">ADDED BY HAND <span class=\"faint\">" + r.hand.length + "</span></h3>" +
				zone(r.hand, o.tile, "") : "");
	}

	// Where a uid sits in a zone's list, or -1.
	function findIn(list, uid) {
		return list.map(function (x) { return x.uid; }).indexOf(uid);
	}

	// Six numbered slots; the empty ones take a drop or a tap too.
	function teamZone(o, team) {
		var html = "";
		for (var i = 0; i < teamMax(); i++) {
			html += team[i] ? tileWrap(team[i], i, o.tile(team[i]), "team", i + 1) :
				"<div class=\"bv-slot\" data-zone=\"team\" data-idx=\"" + i + "\"><span class=\"bv-num\">" + (i + 1) + "</span></div>";
		}
		return "<div class=\"bv-zone bv-team\" data-drop=\"team\">" + html + "</div>";
	}

	// The picked Pokemon's exact-position select: team slots it can take, then
	// every place in the box list. Values are the place it ends up at.
	function moveTo(l) {
		var inTeam = findIn(l.team, ui.picked);
		var inRest = findIn(l.rest, ui.picked);
		if (inTeam < 0 && inRest < 0) {
			return "";
		}
		var x = inTeam >= 0 ? l.team[inTeam] : l.rest[inRest];
		var full = l.team.length >= teamMax();
		var nTeam = inTeam >= 0 ? l.team.length : !HC.plan.alive(x) ? 0 : full ? teamMax() : l.team.length + 1;
		var nBox = inRest >= 0 ? l.rest.length : l.rest.length + 1;
		var opts = "";
		var opt = function (v, label, on) {
			opts += "<option value=\"" + v + "\"" + (on ? " selected" : "") + ">" + label + "</option>";
		};
		for (var i = 0; i < nTeam; i++) {
			opt("team:" + i, "TEAM " + (i + 1) + (inTeam < 0 && full ? " (swap)" : ""), i === inTeam);
		}
		for (var j = 0; j < nBox; j++) {
			opt("box:" + j, "BOX " + (j + 1), j === inRest);
		}
		var name = x.m.nickname || HC.fmt.species(x.m.species);
		return "<div class=\"bv-moveto\"><span>MOVING <b>" + esc(name) + "</b></span>" +
			"<label>MOVE TO <select data-bv-to=\"1\" aria-label=\"Move to position\">" + opts + "</select></label>" +
			"<button class=\"chip quiet\" data-bv=\"unpick\" title=\"Or press Esc, or tap it again\">PUT DOWN</button></div>";
	}

	function planView(o, key) {
		if (!key) {
			return "<p class=\"faint bv-empty\">Pick a trainer in the calc to make a plan for that fight.</p>";
		}
		var l = HC.plan.layout(key);
		var any = l.team.length + l.rest.length;
		var party = HC.plan.partyUids().length;
		var last = HC.plan.lastTeam(key).length;
		// Notes first, so they stay in view above a long list.
		return "<label class=\"bv-notes\"><span class=\"bv-head\">FIGHT NOTES</span>" +
			"<textarea data-bv-notes=\"" + esc(key) + "\" rows=\"3\" maxlength=\"4000\" placeholder=\"Leads, switches, items to use, what went wrong last time\">" +
			esc(HC.plan.notes(key)) + "</textarea></label>" +
			(!any ? "<p class=\"faint bv-empty\">No Pokemon yet. Turn on the live link, or add some on the Box page.</p>" :
				(ui.arrange ? (ui.picked ? moveTo(l) : "<div class=\"bv-moveto idle\"><span class=\"faint\">Tap a Pokemon to pick it up, then tap where it goes or choose MOVE TO.</span></div>") : "") +
				"<h3 class=\"bv-head\">TEAM <span class=\"faint\">" + l.team.length + "/" + teamMax() + "</span></h3>" +
				"<div class=\"bv-teambar\">" +
				"<button class=\"chip\" data-bv=\"party\" title=\"Make your party, in game order, this fight's team\"" + (party ? "" : " disabled") + ">PARTY → TEAM</button>" +
				"<button class=\"chip\" data-bv=\"copyteam\" title=\"Copy the team from the fight before this one\"" + (last ? "" : " disabled") + ">COPY LAST FIGHT'S TEAM</button>" +
				"<button class=\"chip quiet\" data-bv=\"clearteam\" title=\"Empty the team; its Pokemon go to the front of the box list\"" +
				(l.team.length ? "" : " disabled") + ">CLEAR TEAM</button></div>" +
				teamZone(o, l.team) +
				"<h3 class=\"bv-head\">BOX <span class=\"faint\">" + (ui.arrange ? "tap one, then tap where it goes" : "drag any Pokemon to any spot, or right-click to send it to the team or back") + "</span></h3>" +
				"<div class=\"bv-zone bv-plan\" data-drop=\"box\">" + l.rest.map(function (x, i) {
					return tileWrap(x, i, o.tile(x), "box", i + 1);
				}).join("") + "<div class=\"bv-end\" data-zone=\"box\" data-idx=\"" + l.rest.length + "\">END</div></div>");
	}

	/**
	 * @param {object} o {tile: fn({uid, m, where}, {team}) -> html, all: bool
	 *        (every non-empty box at once, for the Box page), usable: bool
	 *        (party and boxes 1-12 in one grid, for the Calc tab), title: string}
	 *        In Game Order the tile's second argument says whether that Pokemon
	 *        is on the loaded fight's team.
	 */
	function render(o) {
		var view = HC.plan.view();
		var key = HC.plan.fightKey();
		var fight = key && HC.db.trainersBy.get(key);
		var body;
		if (view === "plan") {
			body = planView(o, key);
		} else {
			var team = new Set(key ? HC.plan.layout(key).team.map(function (x) { return x.uid; }) : []);
			body = gameView({ all: o.all, usable: o.usable, tile: function (x) { return o.tile(x, { team: team.has(x.uid) }); } });
		}
		return "<div class=\"bv" + (ui.arrange ? " arranging" : "") + "\" id=\"bv\">" +
			"<div class=\"bv-bar\">" + (o.title ? "<span class=\"frame-title\">" + esc(o.title) + "</span>" : "") +
			"<span class=\"bv-views\"><button class=\"chip" + (view === "game" ? " on" : "") + "\" data-bv=\"view\" data-v=\"game\">GAME ORDER</button>" +
			"<button class=\"chip" + (view === "plan" ? " on" : "") + "\" data-bv=\"view\" data-v=\"plan\">MY PLAN</button></span>" +
			(view === "plan" && key ? "<button class=\"chip" + (ui.arrange ? " on" : "") + "\" data-bv=\"arrange\" title=\"Tap to pick, tap to drop\">ARRANGE</button>" +
				"<button class=\"chip quiet bv-erase\" data-bv=\"erase\" title=\"Erase the plan and notes for this fight only\">ERASE</button>" : "") +
			"</div>" +
			(view === "plan" && fight ? "<p class=\"bv-for\">Plan for <b>" + esc(HC.run && HC.run.tagOf(fight) ? HC.fmt.tagName(HC.run.tagOf(fight)) : HC.fmt.trainer(fight)) + "</b>" +
				(HC.plan.has(key) ? "" : " <span class=\"faint\">· starts in game order</span>") + "</p>" : "") +
			body + "</div>";
	}

	// ------------------------------------------------------------ events

	function redraw() {
		HC.state.emit("plan");
		HC.router.refresh();
	}

	function unpick() {
		ui.picked = null;
		HC.router.refresh();
	}

	// Put a Pokemon where a drop or tap landed. Onto a full team from outside
	// it, the slot itself is the target: the two swap.
	function land(uid, t) {
		var key = HC.plan.fightKey();
		var idx = t.idx;
		if (t.zone === "team" && t.slot != null) {
			var l = HC.plan.layout(key);
			if (findIn(l.team, uid) < 0 && l.team.length >= teamMax()) {
				idx = t.slot;
			}
		}
		HC.plan.place(key, uid, t.zone, idx);
		ui.picked = null;
		redraw();
	}

	// After, when the pointer is on the right half of a tile.
	function afterHalf(el, x) {
		if (x == null || !el.getBoundingClientRect) {
			return false;
		}
		var r = el.getBoundingClientRect();
		return r.width > 0 && x > r.left + r.width / 2;
	}

	/**
	 * Where a drop or tap lands: {zone, idx, slot, after, el}. On a tile it is
	 * before or after it, by the pointer's side; on an empty team slot or the
	 * END slot, there; on a zone's empty space, its end (idx null).
	 */
	function target(el, x) {
		var dz = el && el.closest ? el.closest("#bv [data-drop]") : null;
		if (!dz) {
			return null;
		}
		var s = el.closest("[data-zone][data-idx]");
		if (!s || !dz.contains(s)) {
			return { zone: dz.getAttribute("data-drop"), idx: null, slot: null, after: false, el: dz };
		}
		var slot = Number(s.getAttribute("data-idx"));
		var after = s.classList.contains("bv-tile") && afterHalf(s, x);
		return { zone: dz.getAttribute("data-drop"), idx: after ? slot + 1 : slot, slot: slot, after: after, el: s };
	}

	function act(what, el) {
		var key = HC.plan.fightKey();
		if (what === "box") {
			ui.box = Number(el.getAttribute("data-b"));
			HC.router.refresh();
		} else if (what === "view") {
			HC.store.setting("boxView", el.getAttribute("data-v"));
			ui.arrange = false;
			ui.picked = null;
			HC.router.refresh();
		} else if (what === "arrange") {
			ui.arrange = !ui.arrange;
			unpick();
		} else if (what === "unpick") {
			unpick();
		} else if (what === "party") {
			HC.plan.setTeam(key, HC.plan.partyUids());
			redraw();
		} else if (what === "copyteam") {
			HC.plan.setTeam(key, HC.plan.lastTeam(key));
			redraw();
		} else if (what === "clearteam") {
			HC.plan.setTeam(key, []);
			redraw();
		} else if (what === "erase") {
			var t = HC.db.trainersBy.get(key);
			if (key && window.confirm("Erase your plan and notes for " + (t ? HC.fmt.trainer(t) : "this fight") +
				"? Every other fight keeps its own.")) {
				HC.plan.erase(key);
				ui.picked = null;
				redraw();
			}
		}
	}

	function onClick(e) {
		var el = e.target.closest ? e.target.closest("[data-bv]") : null;
		if (el && el.closest("#bv")) {
			act(el.getAttribute("data-bv"), el);
			e.stopPropagation();
			e.preventDefault();
			return;
		}
		if (!ui.arrange || !e.target.closest || !e.target.closest("#bv [data-drop]")) {
			return;
		}
		// Arranging: taps move Pokemon, and nothing else on a tile fires.
		var tile = e.target.closest(".bv-tile[data-uid]");
		if (!ui.picked) {
			if (tile) {
				ui.picked = tile.getAttribute("data-uid");
				HC.router.refresh();
			}
		} else if (tile && tile.getAttribute("data-uid") === ui.picked) {
			unpick();
		} else {
			land(ui.picked, target(e.target, e.clientX));
		}
		e.stopPropagation();
		e.preventDefault();
	}

	// MOVE TO: the value is where it ends up, so a move down its own zone
	// passes the place after it (place() counts before taking it out).
	function onChange(e) {
		var el = e.target;
		if (!el || !el.getAttribute || !el.hasAttribute("data-bv-to") || !ui.picked) {
			return;
		}
		var v = String(el.value).split(":");
		var to = Number(v[1]);
		var l = HC.plan.layout(HC.plan.fightKey());
		var from = findIn(v[0] === "team" ? l.team : l.rest, ui.picked);
		land(ui.picked, { zone: v[0], idx: from >= 0 && to > from ? to + 1 : to, slot: v[0] === "team" ? to : null });
	}

	// Notes save as you type, for the fight they belong to.
	function onInput(e) {
		var el = e.target;
		if (el && el.getAttribute && el.hasAttribute("data-bv-notes")) {
			HC.plan.notes(el.getAttribute("data-bv-notes"), el.value);
		}
	}

	function onKey(e) {
		if (e.key === "Escape" && ui.arrange && ui.picked) {
			unpick();
		}
	}

	var cueAt = null;

	function clearCue() {
		HC.dom.qsa(".drop-on, .drop-after").forEach(function (x) { x.classList.remove("drop-on", "drop-after"); });
		cueAt = null;
	}

	function onDragStart(e) {
		var tile = e.target.closest && e.target.closest("#bv [data-drop] .bv-tile[data-idx]");
		if (!tile) {
			return;
		}
		dragging = tile.getAttribute("data-uid");
		dragSeen = Date.now();
		e.dataTransfer.effectAllowed = "move";
		e.dataTransfer.setData("text/plain", dragging);
		tile.classList.add("dragging");
	}

	function onDragOver(e) {
		if (!dragging) {
			return;
		}
		dragSeen = Date.now();
		var t = target(e.target, e.clientX);
		if (!t) {
			return;
		}
		e.preventDefault();
		e.dataTransfer.dropEffect = "move";
		var cls = t.after ? "drop-after" : "drop-on";
		if (cueAt !== t.el || !t.el.classList.contains(cls)) {
			clearCue();
			t.el.classList.add(cls);
			cueAt = t.el;
		}
	}

	function onDrop(e) {
		var t = dragging && target(e.target, e.clientX);
		if (!t) {
			return;
		}
		e.preventDefault();
		var uid = dragging;
		dragging = null;
		land(uid, t);
	}

	// A drag let go anywhere else: paint what the page held back meanwhile.
	function onDragEnd() {
		var missed = dragging !== null;
		dragging = null;
		clearCue();
		HC.dom.qsa(".dragging").forEach(function (x) { x.classList.remove("dragging"); });
		if (missed) {
			HC.router.refresh();
		}
	}

	// Right-click, the quick form of a drag. On a box tile: into the team, in
	// the first open slot (the team is kept packed, so that is next to the
	// others). On a team tile: back out, to the top of the box.
	function onContext(e) {
		var el = e.target && e.target.closest ? e.target.closest("#bv [data-drop] .bv-tile[data-uid]") : null;
		if (!el) {
			return;
		}
		e.preventDefault();
		quick(el.getAttribute("data-uid"), el.getAttribute("data-zone"));
	}

	function quick(uid, from) {
		var key = HC.plan.fightKey();
		var moved = from === "team" ? HC.plan.place(key, uid, "box", 0) : HC.plan.place(key, uid, "team");
		if (moved === false) {
			return false;
		}
		ui.picked = null;
		redraw();
		return true;
	}

	/**
	 * True while a Pokemon is being dragged: a repaint then would pull the
	 * tile out from under the pointer and lose the drop. Ends a few seconds
	 * after the last dragover, in case dragend never comes.
	 */
	function busy() {
		return dragging !== null && Date.now() - dragSeen < 3000;
	}

	if (typeof document !== "undefined" && document.addEventListener) {
		// Capture, so ARRANGE taps are handled before the page's own data-act.
		document.addEventListener("click", onClick, true);
		document.addEventListener("input", onInput);
		document.addEventListener("change", onChange);
		document.addEventListener("keydown", onKey);
		document.addEventListener("dragstart", onDragStart);
		document.addEventListener("dragover", onDragOver);
		document.addEventListener("drop", onDrop);
		document.addEventListener("dragend", onDragEnd);
		document.addEventListener("contextmenu", onContext);
	}

	HC.boxview = { render: render, ui: ui, busy: busy, target: target, quick: quick };
})(window.HC);
