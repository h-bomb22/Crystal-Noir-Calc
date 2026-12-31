/* Display text for keys and numbers. */
(function (HC) {
	"use strict";

	function title(key) {
		return String(key || "").split("-").map(function (w) {
			return w.charAt(0).toUpperCase() + w.slice(1);
		}).join(" ");
	}

	function species(key) {
		var s = HC.db.speciesBy.get(key);
		return s ? s.name : title(key);
	}

	function move(key) {
		var m = HC.db.movesBy.get(key);
		return m ? m.name : title(key);
	}

	function item(key) {
		var i = HC.db.itemsBy.get(key);
		return i ? i.name : title(key);
	}

	function place(key) {
		var p = HC.db.placesBy.get(key);
		if (p) {
			return p.name;
		}
		var owner = HC.db.placeOfArea.get(key);
		return owner ? owner.name : title(key);
	}

	function trainer(t) {
		if (typeof t === "string") {
			t = HC.db.trainersBy.get(t);
		}
		if (!t) {
			return "";
		}
		if (t.original) {
			var of = HC.db.trainersBy.get(t.original);
			return (of ? trainer(of) : title(t.original)) + " (" + t.version + ")";
		}
		return t.label || title(t.key.replace(/-\d+$/, ""));
	}

	function leg(key) {
		var l = HC.db.legsBy.get(key);
		return l ? l.label : title(key);
	}

	function pct(x, digits) {
		return (x * 100).toFixed(digits == null ? 1 : digits).replace(/\.0+$/, "") + "%";
	}

	function money(n) {
		return "¥" + Number(n || 0).toLocaleString("en-US");
	}

	/**
	 * A fight's prize money: ComputeTrainerReward's base reward x the level of
	 * the trainer's last Pokemon, computed at build time (gen_calc). `coin`
	 * doubles it, as a Pokemon holding Amulet Coin being sent out does.
	 * "" for a fight that has none.
	 */
	function prize(t, coin) {
		return t && t.reward ? money(t.reward * (coin ? 2 : 1)) : "";
	}

	// The prize over a list of fights, for a split or a back-to-back.
	function prizeTotal(fights, coin) {
		var n = 0;
		fights.forEach(function (t) { n += (t && t.reward) || 0; });
		return n ? money(n * (coin ? 2 : 1)) : "";
	}

	function dex(n) {
		return "#" + String(n).padStart(3, "0");
	}

	// The ROM's gender-ratio bytes (macros/data.asm: percent * $ff / 100).
	var GENDER_RATIO = { "f12.5": 31, f25: 63, f50: 127, f75: 191 };
	var GENDER_ODDS = { f0: "Always male", f100: "Always female", unknown: "No gender", "f12.5": "12.5% female",
		f25: "25% female", f50: "50% female", f75: "75% female" };

	/**
	 * "m", "f" or "" for a Pokemon, as Crystal's GetGender reads it: the Attack
	 * and Speed DVs against the species' ratio. dvs is [atk, def, spe, spc];
	 * without them only a one-gender species has an answer.
	 */
	function gender(key, dvs) {
		var s = HC.db.speciesBy.get(key);
		var g = s ? s.gender : "";
		if (g === "f0") {
			return "m";
		}
		if (g === "f100") {
			return "f";
		}
		var ratio = GENDER_RATIO[g];
		if (ratio == null || !Array.isArray(dvs) || dvs.length < 4) {
			return "";
		}
		var b = (Number(dvs[0]) & 15) << 4 | (Number(dvs[2]) & 15);
		return ratio < b ? "m" : "f";
	}

	// The sign to print beside a name. None when the name carries it already
	// (Nidoran♂, Oddish♀ and the other gendered species).
	function genderSign(key, dvs) {
		var g = gender(key, dvs);
		return !g || /[♂♀]/.test(species(key)) ? "" : g === "m" ? "♂" : "♀";
	}

	// The same as markup: `cls` adds a placement class (a tile's corner).
	function genderMark(key, dvs, cls) {
		var sign = genderSign(key, dvs);
		return sign ? "<span class=\"gen " + (sign === "♂" ? "gen-m" : "gen-f") + (cls ? " " + cls : "") + "\" title=\"" +
			(sign === "♂" ? "Male" : "Female") + "\">" + sign + "</span>" : "";
	}

	// A species' gender odds in words, for a Pokemon whose DVs are not known.
	function genderOdds(key) {
		var s = HC.db.speciesBy.get(key);
		return s && GENDER_ODDS[s.gender] ? GENDER_ODDS[s.gender] : "";
	}

	// A trainer by the name the game prints, without the class: its `short`
	// name, else its label if
	// it has one, else the last word of its key that is not a number
	// ("executive-m-petrel-1" is Petrel).
	function shortTrainer(t) {
		if (t && t.short) {
			return t.short;
		}
		if (t && t.label) {
			return t.label;
		}
		var words = String(t && t.key || "").split("-").filter(function (w) { return w && !/^\d+$/.test(w); });
		return words.length ? title(words[words.length - 1]) : trainer(t);
	}

	// A tag battle by both its enemies: "Petrel & Ariana". tag is HC.db.tagOf().
	function tagName(tag) {
		return tag ? shortTrainer(tag.e1) + " & " + shortTrainer(tag.e2) : "";
	}

	// A tag partner's name as the game prints it: "H", "Silver".
	function allyName(who) {
		var ally = typeof who !== "string" ? who : (HC.db.partnersBy ? HC.db.partnersBy.get(who) : null);
		return ally ? ally.label || title(String(ally.key).replace(/^partner-/, "")) : "";
	}

	HC.fmt = { title: title, species: species, move: move, item: item, place: place,
		trainer: trainer, shortTrainer: shortTrainer, tagName: tagName, partner: allyName,
		leg: leg, pct: pct, money: money, prize: prize, prizeTotal: prizeTotal, dex: dex,
		gender: gender, genderSign: genderSign, genderMark: genderMark, genderOdds: genderOdds };
})(window.HC);
