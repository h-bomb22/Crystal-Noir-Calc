/*
 * The site-wide search: one box in the header (and under PRESS START on the
 * home page) that finds anything on the site - sections, Pokemon, moves,
 * items, trainers, places, types and Trainer AI rules.
 *
 *   HC.search.mount(el)      draw a search box into el
 *   HC.search.find(q, max)   ranked hits: [{kind, name, sub, href, ...}]
 *
 * The index is built on first use. A hit inside a long page (an AI rule)
 * scrolls to and flashes its spot after the page draws.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;

	var KINDS = [
		["page", "SECTIONS"], ["pokemon", "POKEMON"], ["move", "MOVES"], ["item", "ITEMS"],
		["trainer", "TRAINERS"], ["ally", "TAG PARTNERS"], ["place", "PLACES"], ["type", "TYPES"], ["weather", "WEATHER"], ["ai", "TRAINER AI"],
		["docs", "DOCS"], ["release", "CHANGELOG"]
	];
	var KIND_ORDER = {};
	KINDS.forEach(function (k, i) { KIND_ORDER[k[0]] = i; });

	var index = null;
	var docsAdded = false;
	var pending = null;
	var boxes = [];
	var uid = 0;
	var lastFlat = [];

	function norm(s) {
		return String(s == null ? "" : s).toLowerCase().replace(/[é]/g, "e").replace(/\s+/g, " ").trim();
	}

	function plain(html) {
		return String(html || "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
			.replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
	}

	function entry(kind, name, href, sub, hay, extra) {
		var e = { kind: kind, name: name, href: href, sub: sub || "", n: norm(name), hay: norm(hay || "") };
		e.all = e.n + " " + e.hay;
		if (extra) {
			Object.keys(extra).forEach(function (k) { e[k] = extra[k]; });
		}
		return e;
	}

	function aiMoveKey(d, m) {
		var names = (d.engine && d.engine.move_names) || {};
		return String(names[m.const] || m.name).toLowerCase().replace(/[ _]+/g, "-");
	}

	function build() {
		var db = HC.db;
		var out = [];
		var tabs = (HC.pages.nav || []).filter(function (t) { return !t.local || HC.local; });
		tabs.concat([
			{ label: "MOVES A-Z", href: "#/dex/moves" }, { label: "ITEMS A-Z", href: "#/dex/items" },
			{ label: "TYPE CHART", href: "#/dex/types" }
		]).forEach(function (t) {
			out.push(entry("page", HC.fmt.title(t.label.toLowerCase().replace(/ /g, "-")), t.href, "Section"));
		});
		db.species.forEach(function (s) {
			out.push(entry("pokemon", s.name, "#/dex/pokemon/" + s.key, HC.fmt.dex(s.dex) + " · " +
				s.types.filter(function (t, i) { return s.types.indexOf(t) === i; }).join("/"),
				s.key + " " + s.dex + " " + s.types.join(" "), { icon: s.key }));
		});
		db.moves.forEach(function (m) {
			out.push(entry("move", m.name, "#/dex/move/" + m.key,
				m.power ? m.power + " power" : "Status",
				m.key + " " + m.type + " " + (m.desc || "") + " " + (m.text || ""), { type: m.type }));
		});
		db.items.forEach(function (it) {
			out.push(entry("item", it.name, "#/dex/item/" + it.key, HC.fmt.title(String(it.pocket || "").toLowerCase()),
				it.key + " " + (it.text || ""), { hax: HC.dom.isHax(it.key) }));
		});
		db.trainers.forEach(function (t) {
			var where = t.area ? HC.fmt.place(t.area) : "";
			// A tag battle's foe says so, and who it fights beside.
			var tag = db.tagOf ? db.tagOf(t) : null;
			var other = tag && (tag.e1 === t ? tag.e2 : tag.e1);
			out.push(entry("trainer", HC.fmt.trainer(t), "#/trainer/" + t.key,
				[tag ? "TAG with " + HC.fmt.shortTrainer(other) : "", where, t.leg ? HC.fmt.leg(t.leg) : ""].filter(Boolean).join(" · "),
				t.key + " " + where + " " + (tag ? "tag 2v2 double " + HC.fmt.trainer(other) + " " : "") +
				(t.team || []).map(function (p) { return HC.fmt.species(p.species); }).join(" ")));
		});
		// Tag partners fight beside you: found here, never as a fight.
		(db.partners || []).forEach(function (p) {
			var lead = (p.for || []).map(function (k) { return db.trainersBy.get(k); }).filter(Boolean)[0];
			var tag = lead && db.tagOf ? db.tagOf(lead) : null;
			if (!tag) {
				return;
			}
			out.push(entry("ally", HC.fmt.partner(p), "#/trainer/" + tag.lead.key, "Partner in " + HC.fmt.tagName(tag),
				p.key + " partner ally tag " + HC.fmt.tagName(tag) + " " + (p.team || []).map(function (m) { return HC.fmt.species(m.species); }).join(" ")));
		});
		db.places.forEach(function (p) {
			if (p.stub) {
				return;
			}
			out.push(entry("place", p.name, "#/area/" + p.key, HC.fmt.title(p.kind || "") +
				(p.code ? " · " + p.code : ""), p.key + " " + (p.code || "")));
		});
		db.types.filter(function (t) { return t !== "curse" && t !== "unknown" && t !== "bird"; }).forEach(function (t) {
			out.push(entry("type", HC.fmt.title(t), "#/dex/types", "Type chart", t, { type: t }));
		});
		(db.weather || []).forEach(function (w) {
			out.push(entry("weather", w.name, "#/dex/weather/" + w.key, "Weather",
				w.key + " " + w.aliases + " " + w.text + " " + w.effects.join(" ") + " " + w.moves.join(" ")));
		});
		var ai = db.trainerAi;
		if (ai) {
			(ai.handlers || []).forEach(function (h) {
				out.push(entry("ai", HC.fmt.title(h.title.toLowerCase().replace(/ /g, "-")), "#/ai", "Trainer AI rule",
					(h.effects || []).join(" ").toLowerCase().replace(/effect_|_/g, " ") + " " +
					(h.rules || []).map(function (r) { return typeof r === "string" ? r : r.text; }).join(" "),
					{ spot: { sel: ".ai-handler .frame-title", text: h.title.toUpperCase() } }));
			});
			(ai.layers || []).forEach(function (l) {
				out.push(entry("ai", HC.fmt.title(l.name.toLowerCase().replace(/ /g, "-")), "#/ai", "Trainer AI layer",
					l.summary || "", { spot: { sel: ".frame-title", text: l.name.toUpperCase() } }));
			});
			(ai.classes || []).forEach(function (c) {
				out.push(entry("ai", HC.fmt.title(c.name.toLowerCase().replace(/ /g, "-")) + " trainers", "#/ai",
					"Trainer AI class", c.summary, { spot: { sel: ".frame-title", text: c.name.toUpperCase() } }));
			});
		}
		index = out;
		return index;
	}

	function addDocs(d) {
		if (docsAdded || !index) {
			return;
		}
		docsAdded = true;
		(d.docs || []).forEach(function (p) {
			index.push(entry("docs", p.title, "#/docs/" + p.id, "Documentation", (p.intro || "") + " " + plain(p.html)));
			if (!p.table) {
				return;
			}
			p.table.rows.forEach(function (r) {
				// A row is named by its first two cells: "1 · Falkner", not just "1".
				var name = r.cells.slice(0, 2).map(function (c) { return plain(c); }).filter(Boolean).join(" · ");
				if (name.length > 70) {
					name = name.slice(0, 67) + "...";
				}
				index.push(entry("docs", name, "#/docs/" + p.id, p.title, r.cells.slice(2).join(" "),
					{ spot: { sel: "tbody tr", text: r.cells.join(" ").replace(/\s+/g, " ").slice(0, 60), row: true }, low: true }));
			});
		});
		(d.changelog || []).forEach(function (r) {
			index.push(entry("release", r.version, "#/changelog", r.date, plain(r.html),
				{ spot: { sel: ".rel-version", text: r.version } }));
		});
	}

	function ensure() {
		if (!index) {
			build();
		}
		if (!docsAdded && HC.docs && HC.docs.load) {
			HC.docs.load().then(function (d) {
				addDocs(d);
				boxes.forEach(function (b) {
					if (b.open) {
						b.update();
					}
				});
				if (HC.router.path().indexOf("/search") === 0) {
					HC.router.refresh();
				}
			}, function () {});
		}
		return index;
	}

	// Lower is better. Every word of the query has to appear somewhere.
	function score(e, q, words) {
		var s;
		if (e.n === q) {
			s = 0;
		} else if (e.n.indexOf(q) === 0) {
			s = 1;
		} else if ((" " + e.n).indexOf(" " + q) >= 0) {
			s = 2;
		} else if (e.n.indexOf(q) >= 0) {
			s = 3;
		} else {
			var all = e.all;
			for (var i = 0; i < words.length; i++) {
				if (all.indexOf(words[i]) < 0) {
					return -1;
				}
			}
			s = words.every(function (w) { return e.n.indexOf(w) >= 0; }) ? 4 : 6;
		}
		return s + (e.low ? 3.5 : 0);
	}

	function find(q, max) {
		q = norm(q);
		if (!q) {
			return [];
		}
		var words = q.split(" ");
		var hits = [];
		ensure().forEach(function (e) {
			var s = score(e, q, words);
			if (s >= 0) {
				hits.push({ e: e, s: s });
			}
		});
		hits.sort(function (a, b) {
			return a.s - b.s || KIND_ORDER[a.e.kind] - KIND_ORDER[b.e.kind] ||
				a.e.n.length - b.e.n.length || a.e.n.localeCompare(b.e.n);
		});
		return hits.slice(0, max || hits.length).map(function (h) { return h.e; });
	}

	// The dropdown takes the best few of each kind, kinds ordered by their best hit.
	function grouped(hits, perKind, fixed) {
		var groups = [];
		var by = {};
		hits.forEach(function (e) {
			if (!by[e.kind]) {
				by[e.kind] = [];
				groups.push(e.kind);
			}
			if (!perKind || by[e.kind].length < perKind) {
				by[e.kind].push(e);
			}
		});
		if (fixed) {
			groups.sort(function (a, b) { return KIND_ORDER[a] - KIND_ORDER[b]; });
		}
		return groups.map(function (k) {
			return { kind: k, label: KINDS[KIND_ORDER[k]][1], items: by[k],
				total: hits.filter(function (e) { return e.kind === k; }).length };
		});
	}

	function icon(e) {
		if (e.kind === "pokemon") {
			return "<img class=\"pixel hs-icon\" src=\"" + esc(HC.dom.pokemonImg(e.icon)) + "\" alt=\"\" loading=\"lazy\">";
		}
		if (e.type) {
			return HC.dom.typeTag(e.type);
		}
		return "";
	}

	function row(e, id, cls) {
		return "<a class=\"" + cls + "\" role=\"option\" id=\"" + id + "\" href=\"" + esc(e.href) + "\"" +
			" data-hs=\"" + esc(e.href) + "\">" + icon(e) +
			"<span class=\"hs-name\">" + (e.hax ? "<span class=\"hax-name\">" + esc(e.name) + "</span>" : esc(e.name)) + "</span>" +
			(e.sub ? "<span class=\"hs-sub\">" + esc(e.sub) + "</span>" : "") + "</a>";
	}

	// --------------------------------------------------------------- the box

	function mount(el) {
		if (!el) {
			return;
		}
		var id = "hs" + (++uid);
		el.innerHTML = "<div class=\"hs\" role=\"search\">" +
			"<input type=\"search\" class=\"hs-input\" id=\"" + id + "-q\" autocomplete=\"off\" spellcheck=\"false\"" +
			" placeholder=\"Search Pokemon, moves, trainers...\" aria-label=\"Search the site\"" +
			" role=\"combobox\" aria-autocomplete=\"list\" aria-expanded=\"false\" aria-controls=\"" + id + "-list\">" +
			"<span class=\"hs-key\" aria-hidden=\"true\">/</span>" +
			"<div class=\"hs-pop\" id=\"" + id + "-list\" role=\"listbox\" hidden></div></div>";
		var input = el.querySelector(".hs-input");
		var pop = el.querySelector(".hs-pop");
		var box = { el: el, input: input, open: false, hits: [], active: -1 };

		function close() {
			box.open = false;
			pop.hidden = true;
			input.setAttribute("aria-expanded", "false");
			input.removeAttribute("aria-activedescendant");
		}

		function setActive(i) {
			var opts = pop.querySelectorAll("[role=option]");
			if (!opts.length) {
				return;
			}
			box.active = (i + opts.length) % opts.length;
			Array.prototype.forEach.call(opts, function (o, j) { o.classList.toggle("on", j === box.active); });
			var on = opts[box.active];
			input.setAttribute("aria-activedescendant", on.id);
			on.scrollIntoView({ block: "nearest" });
		}

		box.update = function () {
			var q = input.value.trim();
			if (!q) {
				close();
				return;
			}
			var hits = find(q);
			var groups = grouped(hits, 5);
			var n = 0;
			box.flat = [];
			var html = groups.map(function (g) {
				return "<div class=\"hs-group\">" + esc(g.label) +
					(g.total > g.items.length ? " <span class=\"faint\">" + g.total + "</span>" : "") + "</div>" +
					g.items.map(function (e) {
						box.flat.push(e);
						return row(e, id + "-o" + (n++), "hs-item");
					}).join("");
			}).join("");
			pop.innerHTML = (html || "<p class=\"hs-none\">Nothing matches \"" + esc(q) + "\".</p>") +
				(hits.length ? "<a class=\"hs-all\" role=\"option\" id=\"" + id + "-o" + n + "\" href=\"#/search/" +
					encodeURIComponent(q) + "\" data-hs=\"all\">See all " + hits.length + " results</a>" : "");
			box.open = true;
			pop.hidden = false;
			input.setAttribute("aria-expanded", "true");
			box.active = -1;
			setActive(0);
		};

		function choose(a) {
			var href = a.getAttribute("href");
			var e = (box.flat || []).filter(function (x, i) { return a.id === id + "-o" + i; })[0];
			pending = e && e.spot ? { path: href.slice(1), spot: e.spot } : null;
			close();
			input.value = "";
			input.blur();
			if (window.location.hash === href) {
				HC.router.refresh();
				spotNow();
			} else {
				window.location.hash = href;
			}
		}

		input.addEventListener("focus", function () {
			ensure();
			if (input.value.trim()) {
				box.update();
			}
		});
		input.addEventListener("input", function () {
			// Some keyboards still type the "/" that jumped here; drop it.
			if (box.slashed && input.value.charAt(0) === "/") {
				input.value = input.value.slice(1);
			}
			box.slashed = false;
			box.update();
		});
		input.addEventListener("keydown", function (ev) {
			if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
				if (!box.open) {
					box.update();
				} else {
					setActive(box.active + (ev.key === "ArrowDown" ? 1 : -1));
				}
				ev.preventDefault();
			} else if (ev.key === "Enter") {
				var opts = pop.querySelectorAll("[role=option]");
				if (box.open && opts[box.active]) {
					choose(opts[box.active]);
				} else if (input.value.trim()) {
					window.location.hash = "#/search/" + encodeURIComponent(input.value.trim());
					close();
				}
				ev.preventDefault();
			} else if (ev.key === "Escape") {
				if (box.open) {
					close();
				} else {
					input.value = "";
					input.blur();
				}
				ev.preventDefault();
			}
		});
		pop.addEventListener("mousedown", function (ev) {
			// Keep focus in the box so a click lands before blur closes the list.
			ev.preventDefault();
		});
		pop.addEventListener("click", function (ev) {
			var a = ev.target.closest("[role=option]");
			if (a) {
				ev.preventDefault();
				choose(a);
			}
		});
		pop.addEventListener("mousemove", function (ev) {
			var a = ev.target.closest("[role=option]");
			if (a) {
				var opts = Array.prototype.slice.call(pop.querySelectorAll("[role=option]"));
				var i = opts.indexOf(a);
				if (i !== box.active) {
					setActive(i);
				}
			}
		});
		input.addEventListener("blur", function () { setTimeout(close, 120); });
		boxes = boxes.filter(function (b) { return document.body.contains(b.el) && b.el !== el; });
		boxes.push(box);
		return box;
	}

	// "/" jumps to the search box that is on screen.
	document.addEventListener("keydown", function (ev) {
		if (ev.key !== "/" || ev.ctrlKey || ev.metaKey || ev.altKey) {
			return;
		}
		var t = ev.target;
		if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) {
			return;
		}
		var box = boxes.filter(function (b) {
			return document.body.contains(b.el) && b.input.offsetParent !== null;
		})[0];
		if (box) {
			ev.preventDefault();
			box.slashed = true;
			box.input.focus();
		}
	});

	// ------------------------------------------------- landing on the right spot

	function spotNow() {
		if (!pending) {
			return false;
		}
		var s = pending.spot;
		// Table cells run together in textContent, so rows compare without spaces.
		var squash = function (t) { return norm(t).replace(/ /g, ""); };
		var want = s.row ? squash(s.text) : norm(s.text);
		var el = HC.dom.qsa("#page " + s.sel).filter(function (x) {
			return s.row ? squash(x.textContent).indexOf(want) === 0 : norm(x.textContent).indexOf(want) === 0;
		})[0];
		if (!el) {
			return false;
		}
		pending = null;
		var target = el.closest("section, tr, details, .frame") || el;
		var details = el.closest("details");
		if (details) {
			details.open = true;
		}
		target.scrollIntoView({ block: "center" });
		target.classList.remove("hs-flash");
		void target.offsetWidth;
		target.classList.add("hs-flash");
		return true;
	}

	HC.router.listeners.push(function (p) {
		if (!pending) {
			return;
		}
		if (p !== pending.path) {
			pending = null;
			return;
		}
		// Docs pages draw "Loading..." first; the refresh after the load calls back here.
		setTimeout(spotNow, 0);
	});

	// ------------------------------------------------------- the results page

	function resultsPage(m) {
		var q = "";
		try {
			q = decodeURIComponent(m[1] || "");
		} catch (e) {
			q = m[1] || "";
		}
		var hits = find(q);
		ensure();
		var head = "<h1>Search</h1>";
		if (!q.trim()) {
			return head + "<div class=\"textbox\">Type in the search box at the top right to search the whole site.</div>";
		}
		var groups = grouped(hits, 0, true);
		var n = 0;
		lastFlat = [];
		groups.forEach(function (g) { lastFlat = lastFlat.concat(g.items); });
		return head + "<p class=\"dim\">" + hits.length + " result" + (hits.length === 1 ? "" : "s") +
			" for <b>" + esc(q) + "</b>" + (docsAdded ? "" : " <span class=\"faint\">(loading the docs...)</span>") + "</p>" +
			(groups.length ? "<nav class=\"chips hs-jump\">" + groups.map(function (g) {
				return "<a class=\"chip\" href=\"#/search/" + encodeURIComponent(q) + "\" data-act=\"jump\" data-kind=\"" +
					esc(g.kind) + "\">" + esc(g.label) + " " + g.total + "</a>";
			}).join("") + "</nav>" : "<div class=\"textbox\">Nothing matches that.</div>") +
			groups.map(function (g) {
				return "<section class=\"frame dark hs-results\" id=\"hs-" + esc(g.kind) + "\"><p class=\"frame-title\">" +
					esc(g.label) + "</p>" + g.items.map(function (e) {
						return row(e, "hsr-o" + (n++), "hs-item");
					}).join("") + "</section>";
			}).join("");
	}

	// A click on a results-page row lands on its spot, like the dropdown does.
	document.addEventListener("click", function (ev) {
		var a = ev.target.closest ? ev.target.closest(".hs-results [role=option]") : null;
		if (a) {
			var e = lastFlat[Number(a.id.replace("hsr-o", ""))];
			pending = e && e.spot ? { path: e.href.slice(1), spot: e.spot } : null;
		}
	});

	HC.pages.add({
		id: "search", route: /^\/search(?:\/(.*))?$/, render: resultsPage,
		acts: {
			jump: function (el, ev) {
				ev.preventDefault();
				var s = document.getElementById("hs-" + el.getAttribute("data-kind"));
				if (s) {
					s.scrollIntoView({ block: "start" });
				}
			}
		},
		title: function () { return "Search"; }
	});

	HC.search = { mount: mount, find: find, build: build, addDocs: addDocs };
})(window.HC);
