/*
 * HTML helpers. Pages build markup as strings with esc() around every value
 * from data, then hand it to the router. Clicks are handled by delegation:
 * an element with data-act="name" calls the page's acts[name](el, event).
 */
(function (HC) {
	"use strict";

	var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };

	function esc(s) {
		return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ESC[c]; });
	}

	function link(href, text, cls) {
		return "<a href=\"" + esc(href) + "\"" + (cls ? " class=\"" + esc(cls) + "\"" : "") + ">" + text + "</a>";
	}

	function typeTag(t) {
		return "<span class=\"type " + esc(t) + "\">" + esc(t) + "</span>";
	}

	function qs(sel, root) {
		return (root || document).querySelector(sel);
	}

	function qsa(sel, root) {
		return Array.prototype.slice.call((root || document).querySelectorAll(sel));
	}

	// Sprite paths: images/pokemon/<key>.png, and <key>-shiny.png.
	function pokemonImg(key, shiny) {
		return "images/pokemon/" + key + (shiny ? "-shiny" : "") + ".png";
	}

	// Item icons use the data's name with its first hyphen as an underscore.
	function itemImg(key) {
		return "images/items/" + String(key).replace("-", "_") + ".png";
	}

	function sprite(key, cls) {
		return "<img class=\"pixel " + (cls || "sprite") + "\" src=\"" + esc(pokemonImg(key)) +
			"\" alt=\"\" loading=\"lazy\" width=\"56\" height=\"56\">";
	}

	// Move links coloured by their type, each to its Dex page.
	function moveChips(keys, cls) {
		return (keys || []).filter(Boolean).map(function (k) {
			var m = HC.db.movesBy.get(k);
			return link("#/dex/move/" + k, esc(m ? m.name : HC.fmt.move(k)), (cls ? cls + " " : "") + "tc " + (m ? m.type : "unknown"));
		}).join("");
	}

	// Held items that win on a roll rather than on numbers. Every page draws
	// them red, through the helpers below.
	var HAX_ITEMS = { "focus-band": 1, "quick-claw": 1, "kings-rock": 1,
		"brightpowder": 1, "scope-lens": 1, "berserk-gene": 1,
		"sacred-ash": 1, "thick-club": 1, "stick": 1 };

	function isHax(key) {
		return HAX_ITEMS[key] === 1;
	}

	// The held-item chip on a Pokemon: gold, or red for a hax item.
	function itemChip(key, cls) {
		return link("#/dex/item/" + key, esc(HC.fmt.item(key).toUpperCase()), "held" + (isHax(key) ? " hax" : "") + (cls ? " " + cls : ""));
	}

	// An item in a list, with text after its name inside the link. A hax name
	// sits in a red box, a plain one stays a plain link.
	function itemLink(key, after) {
		var name = esc(HC.fmt.item(key));
		return link("#/dex/item/" + key, (isHax(key) ? "<span class=\"hax-name\">" + name + "</span>" : name) + (after || ""));
	}

	function itemOption(it, selected) {
		return "<option value=\"" + esc(it.key) + "\"" + (isHax(it.key) ? " class=\"opt-hax\"" : "") + (selected ? " selected" : "") + ">" + esc(it.name) + "</option>";
	}

	function locationNote(place) {
		return place && place.note && place.note.trim() ?
			"<p class='location-note'>" + esc(place.note) + "</p>" : "";
	}

	HC.dom = { locationNote: locationNote, esc: esc, link: link, typeTag: typeTag, qs: qs, qsa: qsa,
		pokemonImg: pokemonImg, itemImg: itemImg, sprite: sprite, moveChips: moveChips,
		isHax: isHax, itemChip: itemChip, itemLink: itemLink, itemOption: itemOption };
})(window.HC);
