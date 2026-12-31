/* Display words for keys in the data file. Plain text, no icons. */
(function (HC) {
	"use strict";

	// How a wild Pokemon is met. gen_calc's ENCOUNTER_TYPES must all be here;
	// audit_all.py checks it.
	var methods = {
		"walking": "Grass",
		"surfing": "Surf",
		"old-rod": "Old Rod",
		"good-rod": "Good Rod",
		"super-rod": "Super Rod",
		"headbutt": "Headbutt",
		"rock": "Rock Smash",
		"swarm": "Swarm",
		"bug-catching-contest": "Bug Contest",
		"gift": "Gift",
		"buy": "Buy",
		"trade": "Trade",
		"static": "Static"
	};

	var times = { morning: "Morning", day: "Day", night: "Night" };

	var status = {
		none: "OK", slp: "SLP", psn: "PSN", tox: "TOX", brn: "BRN", frz: "FRZ", prz: "PAR"
	};

	var stats = ["HP", "ATK", "DEF", "SPA", "SPD", "SPE"];

	HC.labels = { methods: methods, times: times, status: status, stats: stats };
})(window.HC);
