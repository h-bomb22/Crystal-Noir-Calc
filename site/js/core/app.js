/*
 * Start the site: load the data, draw the header and nav, start the router.
 * Loaded last; every page file has registered itself by now.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;

	function header() {
		var n = HC.db.report.warnings.length;
		var strip = [
			HC.dom.link("#/ai", "How the AI thinks"),
			"<span class=\"sep\">|</span>",
			"<span>Game data by " + esc(HC.db.credit) + "</span>"
		];
		if (n) {
			strip.push("<span class=\"sep\">|</span>", HC.dom.link("#/settings", n + " data note" + (n > 1 ? "s" : "")));
		}
		HC.dom.qs("#doc-strip").innerHTML = strip.join(" ");
		HC.dom.qs("#nav").innerHTML = HC.pages.nav.filter(function (t) {
			return !t.local || HC.local;
		}).map(function (t) {
			return "<a class=\"tab\" data-tab=\"" + esc(t.id) + "\" href=\"" + esc(t.href) + "\">" +
				esc(t.label) + "</a>";
		}).join("");
		HC.search.mount(HC.dom.qs("#site-search"));
	}

	function boot() {
		document.getElementById("page").innerHTML = "<div class=\"textbox\">Reading the game data...</div>";
		HC.db.fetch(function (err) {
			if (err) {
				document.getElementById("page").innerHTML =
					"<div class=\"textbox\"><p><b>The game data did not load.</b></p><p>" + esc(err.message) + "</p></div>";
				return;
			}
			start();
		});
	}

	function start() {
		// A public build marks its index.html (<meta name="noir-build" content="public">).
		var build = document.querySelector("meta[name=noir-build]");
		HC.local = !build || build.getAttribute("content") !== "public";
		if (HC.state && HC.state.ready) {
			HC.state.ready();
		}
		header();
		HC.router.start();
		if (HC.live && HC.live.start) {
			HC.live.start();
		}
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", boot);
	} else {
		boot();
	}
})(window.HC);
