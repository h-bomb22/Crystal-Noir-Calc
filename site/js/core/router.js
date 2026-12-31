/*
 * Pages and hash routes.
 *
 * A section of the site is one call:
 *
 *   HC.pages.add({
 *     id: "dex",                      // the nav tab it lights up
 *     route: /^\/dex\/pokemon\/([\w-]+)$/,
 *     render: function (match) { return "<h1>..</h1>"; },
 *     mount: function (root, match) {},   // optional, after the HTML is in
 *     acts: { name: function (el, event) {} },  // data-act click handlers
 *     title: function (match) { return "Pikachu"; }
 *   });
 *
 * Routes are tried in the order pages were added. Links are plain
 * href="#/..." anchors, so the back button and bookmarks just work.
 */
(function (HC) {
	"use strict";

	var pages = [];
	var nav = [];
	var current = null;
	var redirects = [];

	function add(page) {
		pages.push(page);
	}

	function tab(item) {
		nav.push(item);
	}

	function redirect(from, to) {
		redirects.push([from, to]);
	}

	function path() {
		var h = window.location.hash || "#/";
		return h.replace(/^#/, "") || "/";
	}

	function go(p) {
		window.location.hash = "#" + p;
	}

	function find(p) {
		for (var i = 0; i < pages.length; i++) {
			var m = pages[i].route.exec(p);
			if (m) {
				return { page: pages[i], match: m };
			}
		}
		return null;
	}

	function show() {
		var p = path();
		for (var r = 0; r < redirects.length; r++) {
			var m = redirects[r][0].exec(p);
			if (m) {
				go(redirects[r][1](m));
				return;
			}
		}
		var hit = find(p);
		var lost = !hit;
		hit = hit || find("/");
		var root = document.getElementById("page");
		current = hit;
		try {
			root.innerHTML = (lost ? "<div class=\"textbox\">No page at " + HC.dom.esc(p) + ". This is the home page.</div>" : "") +
				hit.page.render(hit.match);
			if (hit.page.mount) {
				hit.page.mount(root, hit.match);
			}
		} catch (e) {
			// Say what broke, and offer a way out: a bad saved calc is the usual cause.
			root.innerHTML = "<div class=\"textbox\">This page could not load.<br><span class=\"faint\">" +
				HC.dom.esc(String(e && e.message || e)) + "</span></div>" +
				"<p><button class=\"btn quiet\" id=\"page-reset\">CLEAR SAVED CALC AND RELOAD</button></p>";
			document.getElementById("page-reset").addEventListener("click", function () {
				HC.store.set("calc", null);
				window.location.reload();
			});
			if (window.console) {
				console.error(e);
			}
		}
		var name = hit.page.title ? hit.page.title(hit.match) : "";
		document.title = (name ? name + " - " : "") + "Crystal Noir Calc";
		HC.dom.qsa(".site-nav .tab").forEach(function (a) {
			var on = a.getAttribute("data-tab") === hit.page.id;
			a.classList.toggle("on", on);
			// On phones the tabs scroll sideways; keep this one in view.
			var nav = a.parentNode;
			if (on && nav.scrollWidth > nav.clientWidth) {
				nav.scrollLeft = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2;
			}
		});
		document.body.setAttribute("data-page", hit.page.id);
		// A new page starts at the top; refresh() puts the old position back.
		window.scrollTo(0, 0);
		(HC.router.listeners || []).forEach(function (fn) { fn(p, hit.page.id); });
	}

	// Re-render the current page in place (after a setting changes, say).
	function refresh() {
		if (!current) {
			return;
		}
		var y = window.scrollY;
		show();
		window.scrollTo(0, y);
	}

	function onClick(e) {
		var el = e.target.closest ? e.target.closest("[data-act]") : null;
		if (!el || !current || !current.page.acts) {
			return;
		}
		var fn = current.page.acts[el.getAttribute("data-act")];
		if (fn) {
			fn(el, e);
		}
	}

	function onInput(e) {
		var el = e.target;
		if (!el.getAttribute || !current || !current.page.acts) {
			return;
		}
		// Text boxes act as you type; selects and checkboxes once, on change.
		var picker = el.tagName === "SELECT" || el.type === "checkbox" || el.type === "radio";
		if ((e.type === "input") === picker) {
			return;
		}
		var name = el.getAttribute("data-input");
		var fn = name && current.page.acts[name];
		if (fn) {
			fn(el, e);
		}
	}

	function start() {
		window.addEventListener("hashchange", show);
		document.addEventListener("click", onClick);
		document.addEventListener("input", onInput);
		document.addEventListener("change", onInput);
		show();
	}

	HC.pages = { add: add, tab: tab, redirect: redirect, nav: nav, list: pages };
	HC.router = { start: start, go: go, path: path, refresh: refresh, listeners: [] };
})(window.HC);
