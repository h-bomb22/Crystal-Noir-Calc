/*
 * Settings: every choice the site remembers, in one place, plus a backup of
 * all saved data (box, notes, frags, fight records and these settings), and
 * the credits. The Live section only shows where the live link is part of
 * the build.
 */
(function (HC) {
	"use strict";
	var esc = HC.dom.esc;

	function tick(id, label, on, help) {
		return "<label class=\"tick\"><input type=\"checkbox\" data-input=\"flag\" data-k=\"" + id + "\"" + (on ? " checked" : "") +
			"> " + esc(label) + "</label>" + (help ? "<p class=\"faint set-help\">" + esc(help) + "</p>" : "");
	}

	function row(label, control, help) {
		return "<div class=\"set-row\"><span class=\"set-label\">" + esc(label) + "</span><span>" + control + "</span>" +
			(help ? "<p class=\"faint set-help\">" + esc(help) + "</p>" : "") + "</div>";
	}

	function text(k, value, max) {
		return "<input type=\"text\" data-input=\"text\" data-k=\"" + k + "\" maxlength=\"" + max + "\" value=\"" + esc(value || "") + "\">";
	}

	function size() {
		try {
			HC.store.flush();
			var raw = window.localStorage.getItem("noir-site/v1") || "";
			return (raw.length / 1024).toFixed(1) + " KB";
		} catch (e) {
			return "unavailable";
		}
	}

	// Who made what the site and the game stand on. Plain text, one line each.
	function credits() {
		return "<section class=\"frame dark set-sec credits\"><p class=\"frame-title\">COPYRIGHT AND ACKNOWLEDGEMENTS</p>" +
			"<p>This calc and guide for Pokemon Crystal Noir is a fan project. Calc copyright 2026 H-Bomb. The site's code is MIT licensed.</p>" +
			"<p><b>Game data:</b> " + esc(HC.db.credit) + ". Every Pokemon, move, item, trainer, encounter and map note on this site " +
			"is read from <code>data/data.json</code>.</p>" +
			"<p><b>Trainer AI:</b> the move and switch rules follow Emily Ploszaj (Emi)'s write-up, " +
			"<a href=\"https://emi.dev/blog/crystal-kaizo-plus-ai/\" target=\"_blank\" rel=\"noopener noreferrer\">Crystal Kaizo+ AI</a>.</p>" +
			"<p><b>Calc:</b> the data format is the one of Emi's emi.dev calculators, which also inspired the UI, " +
			"with Anas Tarawneh (anastarawneh)'s PKCalc.</p>" +
			"<p><b>Engine:</b> the damage formula and move effects follow the pret/pokecrystal disassembly of Pokemon Crystal.</p>" +
			"<p><b>Pictures:</b> Pokemon sprites from Pokemon Black and White, by way of pokemondb.net.</p>" +
			"<p><b>Fonts:</b> Press Start 2P (SIL Open Font License 1.1) and Ubuntu Mono (Ubuntu Font Licence 1.0).</p>" +
			"<p class=\"faint\">Pokemon names, data and pictures belong to Nintendo, Game Freak and The Pokemon Company. " +
			"This site is not affiliated with them.</p></section>";
	}

	// What the calc made of data.json on this load.
	function dataCheck() {
		var r = HC.db.report;
		var c = r.counts;
		var kinds = { pokemon: "Pokemon", move: "Moves", item: "Items", trainer: "Trainers", encounter: "Wild Pokemon", type: "Types" };
		var by = {};
		r.warnings.forEach(function (w) {
			(by[w.kind] = by[w.kind] || []).push(w.text);
		});
		var noPic = HC.db.species.filter(function (s) { return missing[s.key]; }).map(function (s) { return s.name; });
		return "<section class=\"frame dark set-sec\" id=\"data-check\"><p class=\"frame-title\">DATA CHECK</p>" +
			"<p>Read from <code>data/data.json</code>: " + esc(c.pokemon + " Pokemon, " + c.moves + " moves, " + c.items + " items, " +
			c.trainers + " trainers, " + c.areas + " wild areas, " + c.places + " map places") + ".</p>" +
			"<p class=\"dim\">To update the calc for a new version of the game, replace that one file and reload this page. " +
			"Anything the new file names that the calc could not place is listed here.</p>" +
			(r.warnings.length ? Object.keys(by).map(function (k) {
				return "<p><b>" + esc(kinds[k] || HC.fmt.title(k)) + "</b></p><ul class=\"data-notes\">" +
					by[k].map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>";
			}).join("") : "<p class=\"good\">No problems found.</p>") +
			"<p id=\"data-pics\">" + (noPic.length ? "<b>No picture for:</b> " + esc(noPic.join(", ")) +
				". Run <code>node tools/fetch-sprites.mjs</code> in the calc's folder." : "") + "</p></section>";
	}

	// Pokemon whose picture failed to load, filled in by checkPictures().
	var missing = {};
	var checked = false;

	function checkPictures() {
		if (checked) {
			return;
		}
		checked = true;
		var left = HC.db.species.length;
		HC.db.species.forEach(function (s) {
			var img = new Image();
			img.onload = img.onerror = function (ev) {
				if (ev.type === "error") {
					missing[s.key] = true;
				}
				if (--left === 0 && Object.keys(missing).length && location.hash.indexOf("#/settings") === 0) {
					HC.router.refresh();
				}
			};
			img.src = HC.dom.pokemonImg(s.key);
		});
	}

	function render() {
		checkPictures();
		var S = function (k) { return HC.store.setting(k); };
		var file = HC.live && HC.live.file;
		var live = HC.live ? "<section class=\"frame dark set-sec\"><p class=\"frame-title\">LIVE LINK</p>" +
			(file ? row("Script", "<code>mgba/noir_bridge.lua</code> in this download",
				"Load it in mGBA: Tools > Scripting > File > Load script. It listens on this computer only and answers " +
				"only this calc when it runs on this computer (localhost or 127.0.0.1). Check that your copy's SHA-256 is " + esc(file.sha256)) : row("Script", "<code>mgba/noir_bridge.lua</code>",
				"Load it in mGBA: Tools > Scripting > File > Load script.")) +
			row("Commands", "<code>commands = off</code>",
				"Heal, edge and status write to your game when you press them. They are on by default. To turn them off, " +
				"put this line in noir_bridge.cfg next to the script.") +
			row("Port", "<input type=\"number\" min=\"1024\" max=\"65535\" data-input=\"port\" value=\"" + HC.live.port() + "\">",
				"The default is " + HC.live.DEFAULT_PORT + ". To change it, put a file named noir_bridge.cfg next to the script with the line port = " +
				"your number, reload the script in mGBA, then enter the same number here.") +
			tick("live", "Live link on", HC.live.enabled(), "The site looks for mGBA on this computer only. " +
				"Your browser may ask once to let this site reach devices on your network: that is this link to mGBA. " +
				"Nothing from your game leaves this browser.") +
			tick("liveAutoSync", "Sync the calc when the game changes", S("liveAutoSync") !== false,
				"Turn off to keep your own edits while you play.") +
			"</section>" : "";
		return "<h1>Settings</h1><p class=\"dim\">Saved in this browser. Back up to move them to another one.</p>" +
			"<section class=\"frame dark set-sec\"><p class=\"frame-title\">YOU</p>" +
			row("Name", text("runnerName", S("runnerName") || S("noteAuthor"), 30), "Used on fight records and note exports.") +
			row("Starter", HC.trainers.starterSelect(), "Shows only the matching rival fights." + (HC.live ?
				" From the game reads it over the live link and keeps the last one read." : "")) +
			"</section>" +
			"<section class=\"frame dark set-sec\"><p class=\"frame-title\">CALC</p>" +
			tick("aiOdds", "Show AI move odds", S("aiOdds") !== false) +
			row("Badges", "<input type=\"number\" min=\"0\" max=\"16\" data-input=\"badges\" value=\"" + (Number(HC.state.badges) || 0) + "\">",
				"For badge boosts and your split. The live link sets it from the game.") +
			"</section>" +
			"<section class=\"frame dark set-sec\"><p class=\"frame-title\">BOX</p>" +
			row("Layout", "<select data-input=\"boxView\">" + [["game", "Game order"], ["plan", "My plan"]].map(function (o) {
				return "<option value=\"" + o[0] + "\"" + (HC.plan.view() === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
			}).join("") + "</select>", "My plan is saved for each fight: a team of up to six, the rest in your order, and notes. Drag to arrange, or use ARRANGE on a phone. Erase one from the box panel.") +
			"</section>" +
			"<section class=\"frame dark set-sec\"><p class=\"frame-title\">MAP AND FRAGS</p>" +
			row("Map view", "<select data-input=\"mapView\">" + [["split", "By split"], ["only", "Split only"]].map(function (o) {
				return "<option value=\"" + o[0] + "\"" + ((S("mapView") || "split") === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
			}).join("") + "</select>", "By split dims what you cannot reach yet. Split only shows the splits you pick and no others.") +
			tick("dupes", "Dupes clause on place pages", S("dupes") !== false,
				"Strikes out lines you already have and shares their chance among the rest.") +
			tick("fragsWild", "Count wild KOs on the frag sheet", S("fragsWild") === true) +
			tick("fragsHideEmpty", "Hide empty splits on the frag sheet", S("fragsHideEmpty") !== false) +
			"</section>" + live +
			"<section class=\"frame dark set-sec\"><p class=\"frame-title\">SAVED DATA</p>" +
			"<p class=\"dim\">Using " + size() + ". " + wins() + "</p><div class=\"mb-actions\">" +
			"<button class=\"btn quiet\" data-act=\"backup\">BACK UP ALL</button>" +
			"<label class=\"btn quiet file-btn\">RESTORE<input type=\"file\" id=\"set-restore\" accept=\".json,application/json\" data-input=\"restore\"></label>" +
			"<button class=\"btn quiet\" data-act=\"reset\">RESET SETTINGS</button>" +
			(HC.history.all().length ? "<button class=\"btn quiet\" data-act=\"clearhistory\">CLEAR FIGHT HISTORY</button>" : "") +
			"<button class=\"btn quiet danger\" data-act=\"wipe\">ERASE EVERYTHING</button></div>" +
			"<p class=\"faint\" id=\"set-msg\"></p></section>" + dataCheck() + credits();
	}

	// Backups carry the history with everything else.
	function wins() {
		var n = HC.history.all().length;
		return n ? n + " win" + (n === 1 ? "" : "s") + " in your fight history." : "";
	}

	function say(msg) {
		var el = document.getElementById("set-msg");
		if (el) {
			el.textContent = msg;
		}
	}

	var acts = {
		flag: function (el) {
			var k = el.getAttribute("data-k");
			if (k === "live" && HC.live) {
				HC.live.choose(el.checked);
			} else {
				HC.store.setting(k, el.checked);
			}
			say("Saved.");
		},
		// The name signs fight records and notes alike, so one box sets both.
		text: function (el) {
			var k = el.getAttribute("data-k");
			HC.store.setting(k, el.value.trim());
			if (k === "runnerName") {
				HC.store.setting("noteAuthor", el.value.trim());
			}
			say("Saved.");
		},
		badges: function (el) {
			HC.state.badges = Math.max(0, Math.min(16, Number(el.value) || 0));
			HC.state.emit("edit");
			say("Saved.");
		},
		boxView: function (el) { HC.store.setting("boxView", el.value); say("Saved."); },
		starter: function (el) { HC.store.setting("starter", el.value); say("Saved."); },
		mapView: function (el) { HC.store.setting("mapView", el.value); say("Saved."); },
		port: function (el) {
			var p = parseInt(el.value, 10);
			if (p >= 1024 && p < 65536) {
				HC.store.setting("livePort", p);
				say("Saved. Live uses port " + p + " from now on.");
			} else {
				say("Pick a port from 1024 to 65535.");
			}
		},
		backup: function () {
			var doc = { kind: "noir-site-backup", version: 1, exported: new Date().toISOString(), data: HC.store.all() };
			var a = document.createElement("a");
			a.href = URL.createObjectURL(new Blob([JSON.stringify(doc)], { type: "application/json" }));
			a.download = "noir-site-backup.json";
			a.click();
			setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
		},
		restore: function (el) {
			var f = el.files && el.files[0];
			if (!f) {
				return;
			}
			f.text().then(function (t) {
				var doc = JSON.parse(t);
				if (!doc || doc.kind !== "noir-site-backup" || !doc.data) {
					throw new Error("bad");
				}
				// How far the running script has been read stays, or it would
				// resend KOs this backup is older than, and wins you deleted.
				// The KO cursor belongs to one load of the script (frag-boot), so
				// the two stay together.
				doc.data["frag-cursor"] = HC.store.get("frag-cursor", 0);
				doc.data["frag-boot"] = HC.store.get("frag-boot", null);
				doc.data["vs-cursor"] = Math.max(doc.data["vs-cursor"] || 0, HC.store.get("vs-cursor", 0));
				HC.store.replace(doc.data);
				location.reload();
			}).catch(function () { say("That file is not a Crystal Noir calc backup."); });
		},
		reset: function () {
			if (window.confirm("Reset every setting? Your box, notes and frags stay.")) {
				HC.store.set("settings", {});
				HC.router.refresh();
			}
		},
		clearhistory: function () {
			if (window.confirm("Clear your fight history? The teams on trainer pages go with it. Everything else stays.")) {
				HC.history.clear();
				HC.router.refresh();
			}
		},
		wipe: function () {
			if (window.confirm("Erase all saved data in this browser? Back up first if you want to keep it.")) {
				HC.store.replace({});
				location.reload();
			}
		}
	};

	HC.pages.tab({ id: "settings", label: "SETTINGS", href: "#/settings" });
	HC.pages.add({ id: "settings", route: /^\/settings\/?$/, render: render, acts: acts, title: function () { return "Settings"; } });
})(window.HC);
