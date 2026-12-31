/*
 * The landing page: the game's name, then a short menu of sections.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;

	var TILES = [
		["#/calc", "CALC", "Damage, KO odds and the AI's next move."],
		["#/trainers", "TRAINERS", "Every fight in run order."],
		["#/dex", "DEX", "Pokemon, moves, items and types."],
		["#/map", "MAP", "The town map, split by split."],
		["#/items", "ITEMS", "Where every item is."],
		["#/ai", "TRAINER AI", "How the enemy picks a move, and when it switches."],
		["#/settings", "SETTINGS", "Your starter, saved data and the data check."]
	];

	function render() {
		var n = HC.db.report.counts;
		return "<div class=\"home-bg\" aria-hidden=\"true\"></div>" +
			"<section class=\"home\">" +
			"<div class=\"home-hero\">" +
			"<h1 class=\"home-title home-wordmark\">CRYSTAL <span>NOIR</span></h1>" +
			"<p class=\"home-sub\">Calc and guide · " + esc(n.pokemon + " Pokemon, " + n.trainers + " trainers") + "</p>" +
			"<p class=\"home-credit\">Game data by " + esc(HC.db.credit) + "</p>" +
			"<a class=\"home-start\" href=\"#/calc\"><span class=\"blink\">▶</span> PRESS START</a>" +
			"<div class=\"home-search\" id=\"home-search\"></div>" +
			"</div>" +
			"<div class=\"home-tiles\">" + TILES.filter(function (t) {
				return !t[3] || HC.pages.list.some(function (p) { return p.id === t[0].slice(2); });
			}).map(function (t) {
				return "<a class=\"frame home-tile\" href=\"" + t[0] + "\">" +
					"<span class=\"home-tile-name\">" + esc(t[1]) + "</span>" +
					"<span class=\"home-tile-text\">" + esc(t[2]) + "</span></a>";
			}).join("") + "</div>" +
			"</section>";
	}

	HC.pages.tab({ id: "home", label: "HOME", href: "#/" });
	HC.pages.add({ id: "home", route: /^\/?$/, render: render, mount: function () {
		HC.search.mount(HC.dom.qs("#home-search"));
	} });
})(window.HC);
