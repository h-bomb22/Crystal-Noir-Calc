/*
 * The Pokegear town map, drawn from the ROM's own map art
 * (images/map/johto.png, kanto.png)
 * with one marker per place at its data/maps/landmarks.asm point.
 *
 *   HC.townmap.html(region, {maxRank, focus, places,
 *                            noLinks, colorOf, base, caught, bars})
 *
 * With bars, each place is drawn over the map's own road as a bar in its
 * split's colour with its code on it (places[].bar). A route that bends has more pieces
 * (places[].more), drawn the same but without the code. Without bars, a place
 * is a square marker at its point. A multi-split place (places[].splits) is
 * striped in every split it opens in, and dims only past the first of them.
 * A place the bars would hide (it shares a point with another, or its bar sits
 * under another's) gets places[].chip instead: a one-tile square next to the
 * bar that hides it, linked straight to its page.
 *
 * Shared with the Dev Studio, which passes its own places and colours
 * (colorOf), no links, and base, the path to the site folder. Each marker
 * carries data-landmark, the first place at that point.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;
	var W = 160;
	var H = 144;

	function rank(splitId) {
		var leg = HC.db.legBySplit.get(splitId);
		return leg ? HC.db.legOrder.get(leg.key) : 999;
	}

	// Every split a place opens in, in run order. Most places have one; a
	// multi-split place (Route 36's Sudowoodo comes a few legs after the rest of
	// it) lists them all in splits.
	function splitsOf(p) {
		var out = p.split != null ? [p.split] : [];
		if (p.multi_split && Array.isArray(p.splits)) {
			p.splits.forEach(function (s) {
				if (out.indexOf(s) < 0) {
					out.push(s);
				}
			});
		}
		return out.sort(function (a, b) { return rank(a) - rank(b); });
	}

	function firstRank(p) {
		var list = splitsOf(p);
		return list.length ? rank(list[0]) : 999;
	}

	// The split one wild table opens in: its own (table_splits), else its place's.
	function tableSplit(p, area, type) {
		var own = p.multi_split && p.table_splits && p.table_splits[area];
		return own && own[type] != null ? own[type] : p.split;
	}

	function color(p) {
		var leg = HC.db.legBySplit.get(p.split);
		return (leg && leg.color) || "#62606c";
	}

	// A multi-split place in split colours: diagonal bands, one per split. They
	// run the other way from the caught hatch, so the two never read as each other.
	function stripes(p) {
		var colors = splitsOf(p).map(function (s) {
			var leg = HC.db.legBySplit.get(s);
			return (leg && leg.color) || "#62606c";
		});
		if (colors.length < 2) {
			return "";
		}
		var band = 4;
		return "repeating-linear-gradient(-45deg," + colors.map(function (c, i) {
			return c + " " + i * band + "px " + (i + 1) * band + "px";
		}).join(",") + ")";
	}

	// Places at the same point share one marker.
	function groups(region, places) {
		var by = new Map();
		(places || HC.db.places).forEach(function (p) {
			if (p.region !== region || p.x == null || p.stub && !p.locations.length) {
				return;
			}
			var k = p.x + "," + p.y;
			if (!by.has(k)) {
				by.set(k, []);
			}
			by.get(k).push(p);
		});
		return Array.from(by.values());
	}

	// One bar per place group, laid on the 20x18 tile grid, plus a piece for
	// each bend of a route.
	function bar(ps, opts, tag) {
		// A place with its own square is not part of the bar: catching or
		// dimming there must not mark the bar it shares a point with.
		var own = ps.filter(function (q) { return !q.chip; });
		ps = own.length ? own : ps;
		return [ps[0].bar].concat(ps[0].more || []).map(function (b, i) {
			return piece(ps, opts, tag, b, i === 0);
		}).join("");
	}

	function piece(ps, opts, tag, b, main) {
		var p = ps[0];
		var later = dimmed(ps, opts);
		var focus = opts.focus && ps.some(function (q) { return q.key === opts.focus; });
		var names = ps.map(function (q) { return q.name; }).join(" · ");
		var href = "#/area/" + (focus ? opts.focus : p.key);
		var caught = opts.caught && ps.some(function (q) { return opts.caught.has(q.key); });
		var c = opts.colorOf ? opts.colorOf(p) : color(p);
		var band = !opts.colorOf ? stripes(p) : "";
		return "<" + tag + " class=\"tm-bar" + (b[3] > b[2] ? " tall" : "") + (later ? " later" : "") + (focus ? " focus" : "") +
			(caught ? " caught" : "") + (band ? " striped" : "") + (ps.length > 1 && main ? " multi" : "") + "\"" + (opts.noLinks ? "" : " href=\"" + esc(href) + "\"") +
			" data-act=\"mark\" data-landmark=\"" + esc(focus ? opts.focus : p.key) + "\" data-keys=\"" +
			esc(ps.map(function (q) { return q.key; }).join(" ")) + "\" style=\"left:" + (b[0] * 8 / W * 100).toFixed(2) +
			"%;top:" + (b[1] * 8 / H * 100).toFixed(2) + "%;width:" + (b[2] * 8 / W * 100).toFixed(2) + "%;height:" +
			(b[3] * 8 / H * 100).toFixed(2) + "%;--m:" + esc(c) + (band ? ";--stripes:" + esc(band) : "") + "\" title=\"" + esc(names) + "\" aria-label=\"" + esc(names) + "\">" +
			(main ? "<span>" + esc(p.code || "") + "</span>" : "") + "</" + tag + ">";
	}

	// The square for a place the bars would hide.
	function chip(p, opts, tag) {
		var later = dimmed([p], opts);
		var focus = opts.focus === p.key;
		var caught = opts.caught && opts.caught.has(p.key);
		var c = opts.colorOf ? opts.colorOf(p) : color(p, opts.colorBy);
		var band = !opts.colorOf && opts.colorBy !== "kind" ? stripes(p) : "";
		return "<" + tag + " class=\"tm-chip" + (later ? " later" : "") + (focus ? " focus" : "") + (caught ? " caught" : "") +
			(band ? " striped" : "") + "\"" + (opts.noLinks ? "" : " href=\"#/area/" + esc(p.key) + "\"") +
			" data-act=\"mark\" data-landmark=\"" + esc(p.key) + "\" data-keys=\"" + esc(p.key) + "\" style=\"left:" +
			(p.chip[0] * 8 / W * 100).toFixed(2) + "%;top:" + (p.chip[1] * 8 / H * 100).toFixed(2) + "%;width:" +
			(8 / W * 100).toFixed(2) + "%;height:" + (8 / H * 100).toFixed(2) + "%;--m:" + esc(c) +
			(band ? ";--stripes:" + esc(band) : "") + "\" title=\"" + esc(p.name) + "\" aria-label=\"" + esc(p.name) + "\"></" + tag + ">";
	}

	// Dimmed on the map: past the split you are up to, or, with splits picked
	// one by one, in none of them. A place counts in every split it opens in.
	function dimmed(ps, opts) {
		if (opts.onlyRanks) {
			return !ps.some(function (q) {
				return splitsOf(q).some(function (s) { return opts.onlyRanks.has(rank(s)); });
			});
		}
		return opts.maxRank != null && ps.every(function (q) { return firstRank(q) > opts.maxRank; });
	}

	function html(region, opts) {
		opts = opts || {};
		var tag = opts.noLinks ? "span" : "a";
		var chips = [];
		var marks = groups(region, opts.places).map(function (ps) {
			if (opts.bars) {
				ps.forEach(function (q) {
					if (q.chip) {
						chips.push(chip(q, opts, tag));
					}
				});
				if (ps[0].bar) {
					return bar(ps, opts, tag);
				}
				if (ps[0].chip) {
					return "";
				}
			}
			var p = ps[0];
			var left = (p.x + 4) / W * 100;
			var top = (p.y + 4) / H * 100;
			var later = dimmed(ps, opts);
			var focus = opts.focus && ps.some(function (q) { return q.key === opts.focus; });
			var names = ps.map(function (q) { return q.name; }).join(" · ");
			var href = "#/area/" + (focus ? opts.focus : p.key);
			var caught = opts.caught && ps.some(function (q) { return opts.caught.has(q.key); });
			return "<" + tag + " class=\"tm-mark" + (later ? " later" : "") + (focus ? " focus" : "") + (caught ? " caught" : "") +
				(ps.length > 1 ? " multi" : "") + "\"" + (opts.noLinks ? "" : " href=\"" + esc(href) + "\"") +
				" data-act=\"mark\" data-landmark=\"" + esc(focus ? opts.focus : p.key) + "\" data-keys=\"" +
				esc(ps.map(function (q) { return q.key; }).join(" ")) + "\" style=\"left:" + left.toFixed(2) +
				"%;top:" + top.toFixed(2) + "%;--m:" + esc(opts.colorOf ? opts.colorOf(p) : color(p)) + "\" title=\"" + esc(names) +
				"\" aria-label=\"" + esc(names) + "\"></" + tag + ">";
		}).join("");
		return "<div class=\"townmap" + (opts.bars ? " bars" : "") + "\" data-region=\"" + region + "\">" +
			"<img class=\"pixel tm-art\" src=\"" + (opts.base || "") + "images/map/" + region + ".png\" alt=\"" +
			(region === "johto" ? "Johto" : "Kanto") + " town map\" width=\"160\" height=\"144\">" +
			marks + chips.join("") + "</div>";
	}

	HC.townmap = { html: html, rank: rank, color: color, splitsOf: splitsOf, firstRank: firstRank, dimmed: dimmed,
		tableSplit: tableSplit, stripes: stripes };
})(window.HC);
