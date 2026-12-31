/*
 * How enemy trainers pick a move and when they switch. All of it comes from
 * data/ai-doc.js, the written form of js/engine/ai.js.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;
	var moveRe = null;

	// Escape a rule's text and link every move it names to that move's page.
	function linked(text) {
		if (!moveRe) {
			var names = HC.db.moves.map(function (m) { return m.name; }).filter(function (n) { return n.length > 3; })
				.sort(function (a, b) { return b.length - a.length; })
				.map(function (n) { return n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); });
			moveRe = new RegExp("\\b(" + names.join("|") + ")\\b", "g");
		}
		return esc(text).replace(moveRe, function (n) {
			var m = HC.db.moves.find(function (x) { return x.name === n; });
			return m ? HC.dom.link("#/dex/move/" + m.key, n, "mv-link") : n;
		});
	}

	function delta(rule) {
		if (rule.delta == null) {
			return "";
		}
		if (rule.delta === "unusable") {
			return " <span class=\"delta never\" title=\"set to 80\">= 80</span>";
		}
		var d = rule.delta;
		var cls = d <= -2 ? "good2" : d < 0 ? "good" : d >= 10 ? "never" : d >= 2 ? "bad2" : "bad";
		var out = " <span class=\"delta " + cls + "\" title=\"" + esc(rule.word || "") + "\">" + (d > 0 ? "+" : "") + d + "</span>";
		if (rule.chance) {
			out += " <span class=\"delta\" title=\"" + esc((rule.p || []).join("/")) + " of the time\">" + esc(rule.chance) + "</span>";
		}
		return out;
	}

	function rules(list) {
		return "<ul class=\"ai-rules\">" + (list || []).map(function (r) {
			return "<li>" + (typeof r === "string" ? linked(r) : linked(r.text) + delta(r)) + "</li>";
		}).join("") + "</ul>";
	}

	function prose(list) {
		return (list || []).map(function (p) { return "<p>" + linked(p) + "</p>"; }).join("");
	}

	function effectMoves(effects) {
		return HC.db.moves.filter(function (m) { return effects.indexOf(m.effect) >= 0 && !m.trainerOnly; })
			.map(function (m) { return m.key; });
	}

	function render() {
		var d = HC.db.trainerAi;
		if (!d) {
			return "<div class=\"textbox\">No AI notes in this build.</div>";
		}
		var layers = d.layers.map(function (l) {
			return "<section class=\"frame dark\"><p class=\"frame-title\">" + esc(l.name.toUpperCase()) +
				"</p><p class=\"dim\">" + esc(l.summary) + "</p>" + rules(l.rules) + "</section>";
		}).join("");
		var handlers = d.handlers.map(function (h) {
			var keys = effectMoves(h.effects);
			if (!keys.length) {
				return "";
			}
			return "<section class=\"frame dark ai-handler\"><p class=\"frame-title\">" + esc(h.title.toUpperCase()) + "</p>" +
				"<p class=\"chips\">" + HC.dom.moveChips(keys, "chip") + "</p>" + rules(h.rules) + "</section>";
		}).join("");
		var lists = (d.lists || []).map(function (l) {
			return "<p><b>" + esc(l.name) + ":</b> " + linked(l.text) + "</p>";
		}).join("");
		var sw = d.switch || { intro: [], sections: [] };
		return "<h1>Trainer AI</h1>" +
			"<div class=\"textbox\">Every trainer in the game thinks the same way: four layers score each move, then the lowest score is used. " +
			"The AI picks at the start of the turn, from the Pokemon you have out; if you switch, that move hits whatever comes in. " +
			"These rules follow <a href=\"" + esc(d.source) + "\" target=\"_blank\" rel=\"noopener noreferrer\">Emi's write-up of the Crystal Kaizo+ AI</a>.</div>" +
			"<h2 class=\"sec\">How it picks</h2>" +
			"<p>Every move starts at <b>" + d.base_score + "</b>. Rules raise or lower it. The lowest score wins, " +
			"and ties are random. A move with no PP or Disabled is set to <b>" + d.unusable_score + "</b>. " +
			"The layers do not check whether a move can be used before they score it.</p>" +
			"<h2 class=\"sec\">Layers</h2>" + layers +
			"<h2 class=\"sec\">Smart, move by move</h2>" +
			"<p class=\"dim\">Only moves that are in the game are listed. A move not listed here has no rule of its own.</p>" +
			"<div class=\"ai-handlers\">" + handlers + "</div>" +
			"<h2 class=\"sec\">The lists the rules use</h2>" + lists +
			"<h2 class=\"sec\">Switching</h2>" + prose(sw.intro) + sw.sections.map(function (s) {
				return "<section class=\"frame dark\"><p class=\"frame-title\">" + esc(s.name.toUpperCase()) + "</p>" +
					prose(s.prose) + rules(s.rules) + prose(s.outro) + "</section>";
			}).join("") +
			"<h2 class=\"sec\">What the Calc does not model</h2><p>Trainers using items, and Rage and Fury Cutter counters. " +
			"Anything else the AI reads that is not on the board is a switch under AI DETAILS.</p>";
	}

	HC.pages.tab({ id: "ai", label: "TRAINER AI", href: "#/ai" });
	HC.pages.add({ id: "ai", route: /^\/ai\/?$/, render: render,
		title: function () { return "Trainer AI"; } });
})(window.HC);
