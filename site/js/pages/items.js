/*
 * Items by place: every item source, in the order a run reaches it.
 * gen_calc sorts the list by split, then place, then map position, so this
 * only groups it.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;
	var link = HC.dom.link;
	var view = { leg: "" };

	// "CeruleanGym" -> "Cerulean Gym", "Route32Pokecenter1F" -> "Route 32 Pokecenter 1F"
	function mapName(name) {
		return String(name || "")
			.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
			.replace(/([a-z])(\d)/g, "$1 $2")
			.replace(/\b(B?\d+) F\b/g, "$1F");
	}

	function cost(r) {
		if (r.coins != null) {
			return r.coins.toLocaleString("en-US") + " coins";
		}
		return r.price && r.kind === "mart" ? HC.fmt.money(r.price) : "";
	}

	function rows() {
		var out = "";
		var area = null;
		var shown = 0;
		HC.db.sources.forEach(function (r) {
			if (view.leg && r.leg !== view.leg) {
				return;
			}
			if (r.area !== area) {
				if (area !== null) {
					out += "</tbody></table></div></section>";
				}
				area = r.area;
				out += "<section class=\"frame dark item-place\"><p class=\"frame-title\">" +
					link("#/area/" + r.area, esc(HC.fmt.place(r.area).toUpperCase())) + "</p>" +
					"<div class=\"table-wrap\"><table class=\"grid\"><thead><tr><th>ITEM</th><th>HOW</th><th>MAP</th>" +
					"<th class=\"num\">COST</th></tr></thead><tbody>";
			}
			out += "<tr><td>" + HC.dom.itemLink(r.item) + (r.amount > 1 ? " x" + r.amount : "") + "</td>" +
				"<td class=\"dim\">" + esc(r.source || r.kind) + "</td><td class=\"faint\">" + esc(mapName(r.map)) + "</td>" +
				"<td class=\"num\">" + esc(cost(r)) + (r.later ? "<br><span class=\"faint\">" + esc(r.later) + "</span>" : "") +
				"</td></tr>";
			shown++;
		});
		if (area !== null) {
			out += "</tbody></table></div></section>";
		}
		return shown ? out : "<p class=\"faint\">No items match.</p>";
	}

	function render() {
		var legs = [];
		HC.db.sources.forEach(function (r) {
			if (legs.indexOf(r.leg) < 0) {
				legs.push(r.leg);
			}
		});
		return "<h1>Items by place</h1>" +
			"<div class=\"chips\"><button class=\"chip" + (!view.leg ? " on" : "") + "\" data-act=\"leg\" data-leg=\"\">ALL</button>" +
			legs.map(function (l) {
				return "<button class=\"chip" + (view.leg === l ? " on" : "") + "\" data-act=\"leg\" data-leg=\"" + esc(l) + "\">" +
					esc(HC.fmt.leg(l)) + "</button>";
			}).join("") + "</div>" +
			"<div id=\"item-rows\">" + rows() + "</div>";
	}

	var acts = {
		leg: function (el) {
			view.leg = el.getAttribute("data-leg");
			HC.router.refresh();
		}
	};

	HC.pages.tab({ id: "items", label: "ITEMS", href: "#/items" });
	HC.pages.add({ id: "items", route: /^\/items\/?$/, render: render, acts: acts,
		title: function () { return "Items"; } });
	HC.items = { mapName: mapName };
})(window.HC);
