/*
 * What data.json does not say. Everything here is keyed by NAME (or by ROM
 * move id), never by position, so it keeps working when data.json is replaced
 * with one that adds, removes or reorders entries. Anything data.json names
 * that is not listed here still loads; Settings > Data check says what was
 * left without extra detail.
 */
(function (root) {
	"use strict";

	root.CN_SUPPLEMENT = {
		game: "Crystal Noir",
		credit: "camplaysoboe",

		// The three starters, in the words the rival notes use ("if player picked Snivy").
		starters: ["snivy", "tepig", "oshawott"],

		// Display names the plain "Title Case" rule gets wrong.
		speciesNames: {
			"mr-mime": "Mr. Mime", "farfetchd": "Farfetch'd", "darmanitan-zen": "Darmanitan (Zen)"
		},
		moveNames: {
			"thunderpunch": "ThunderPunch", "solarbeam": "SolarBeam", "dynamicpunch": "DynamicPunch",
			"extremespeed": "ExtremeSpeed", "poisonpowder": "PoisonPowder", "thundershock": "ThunderShock",
			"ancientpower": "AncientPower", "dragonbreath": "DragonBreath", "bubblebeam": "BubbleBeam",
			"doubleslap": "DoubleSlap", "sonicboom": "SonicBoom", "selfdestruct": "Selfdestruct",
			"smokescreen": "SmokeScreen", "softboiled": "Softboiled", "vicegrip": "ViceGrip",
			"hi-jump-kick": "Hi Jump Kick", "mud-slap": "Mud-Slap", "lock-on": "Lock-On", "double-edge": "Double-Edge"
		},
		itemNames: {
			"psncureberry": "PSNCureBerry", "przcureberry": "PRZCureBerry", "miracleberry": "MiracleBerry",
			"mysteryberry": "MysteryBerry", "twistedspoon": "TwistedSpoon", "nevermeltice": "NeverMeltIce",
			"blackglasses": "BlackGlasses", "silverpowder": "SilverPowder", "brightpowder": "BrightPowder",
			"kings-rock": "King's Rock", "blackbelt": "Black Belt", "tinymushroom": "TinyMushroom",
			"secretpotion": "SecretPotion", "squirtbottle": "SquirtBottle", "ss-ticket": "S.S. Ticket",
			"expn-pass": "EXPN Card", "moomoo-milk": "Moomoo Milk"
		},
		// Trainer class words, as the start of a trainer's name.
		trainerClasses: {
			"birdkeeper": "Bird Keeper", "bug-catcher": "Bug Catcher", "picknicker": "Picnicker",
			"gruntm": "Grunt", "gruntf": "Grunt", "cooltrainerm": "Cooltrainer", "cooltrainerf": "Cooltrainer",
			"pokefanm": "Pokefan", "pokefanf": "Pokefan", "swimmerm": "Swimmer", "swimmerf": "Swimmer",
			"executivem": "Executive", "executivef": "Executive", "supernerd": "Super Nerd",
			"elite-four": "Elite Four", "firebreather": "Firebreather", "pokemaniac": "Pokemaniac",
			"blackbelt": "Blackbelt", "n": "N"
		},

		// Types in ROM order. `special` is the Gen 2 category of the whole type.
		// "curse" is the ??? type (Future Sight, Psywave): typeless damage.
		types: [
			["normal", false], ["fighting", false], ["flying", false], ["poison", false], ["ground", false],
			["rock", false], ["bug", false], ["ghost", false], ["steel", false], ["curse", false],
			["fire", true], ["water", true], ["grass", true], ["electric", true], ["psychic", true],
			["ice", true], ["dragon", true], ["dark", true]
		],
		// Moves the game treats as another type than data.json lists.
		moveTypes: { "future-sight": "curse" },

		// Gym badges: how many you need before each boost applies to your side.
		badges: {
			stat: { atk: 1, spe: 3, def: 6, spa: 7, spd: 7 },
			types: { flying: 1, normal: 2, bug: 3, dark: 4, fighting: 5, ground: 6, ice: 7, dragon: 8,
				electric: 9, psychic: 10, poison: 11, grass: 12, rock: 13, water: 14, fire: 15, steel: 16 }
		},

		// Engine tables (pokecrystal data/battle).
		rules: {
			stages: [[25, 100], [28, 100], [33, 100], [40, 100], [50, 100], [66, 100], [1, 1], [15, 10], [2, 1], [25, 10], [3, 1], [35, 10], [4, 1]],
			crit: [17, 32, 64, 85, 128, 128, 128],
			flail: [[1, 200], [4, 150], [9, 100], [16, 80], [32, 40], [48, 20]],
			magnitude: [[13, 10, 4], [38, 30, 5], [89, 50, 6], [166, 70, 7], [217, 90, 8], [242, 110, 9], [255, 150, 10]],
			weather: [["rain", "water", 15], ["rain", "fire", 5], ["sun", "fire", 15], ["sun", "water", 5], ["rain", "EFFECT_SOLARBEAM", 5]]
		},

		// Held items whose effect data.json gives only as text: [effect, param].
		heldEffects: {
			"leftovers": ["HELD_LEFTOVERS", 16],
			"quick-claw": ["HELD_QUICK_CLAW", 60],
			"scope-lens": ["HELD_CRITICAL_UP", 1],
			"kings-rock": ["HELD_FLINCH", 30],
			"focus-band": ["HELD_FOCUS_BAND", 30],
			"brightpowder": ["HELD_BRIGHTPOWDER", 20],
			"berry": ["HELD_BERRY", 10],
			"berry-juice": ["HELD_BERRY", 20],
			"gold-berry": ["HELD_BERRY", 30],
			"moomoo-milk": ["HELD_BERRY", 50],
			"psncureberry": ["HELD_HEAL_POISON", 0],
			"przcureberry": ["HELD_HEAL_PARALYZE", 0],
			"mint-berry": ["HELD_HEAL_SLEEP", 0],
			"ice-berry": ["HELD_HEAL_BURN", 0],
			"burnt-berry": ["HELD_HEAL_FREEZE", 0],
			"bitter-berry": ["HELD_HEAL_CONFUSION", 0],
			"miracleberry": ["HELD_HEAL_STATUS", 0],
			"mysteryberry": ["HELD_RESTORE_PP", 5],
			"berserk-gene": ["HELD_BERSERK", 2],
			"amulet-coin": ["HELD_AMULET_COIN", 0],
			"smoke-ball": ["HELD_ESCAPE", 0],
			"stick": ["HELD_SPECIES_CRIT", 2],
			"lucky-punch": ["HELD_SPECIES_CRIT", 2]
		},
		// The one species each crit item works for.
		critSpecies: { "stick": ["farfetchd"], "lucky-punch": ["audino"] },
		// Items that are a pocket of their own on the Items page.
		keyItems: ["ss-ticket", "rainbow-wing", "old-rod", "good-rod", "super-rod", "coin-case", "bicycle",
			"squirtbottle", "radio-card", "clear-bell", "basement-key", "secretpotion", "red-scale",
			"machine-part", "expn-pass", "pass"],

		// A move's effect follows the vanilla move with the same ROM id unless its
		// text in data.json says otherwise. Each rule: the text to look for, the
		// effect it means, and the vanilla effects that already mean it.
		effectRules: [
			{ re: "normal move|normal critical hit rate", effect: "EFFECT_NORMAL_HIT", ok: [] },
			{ re: "recoil", effect: "EFFECT_RECOIL_HIT", ok: ["EFFECT_RECOIL_HIT"] },
			{ re: "always hits", effect: "EFFECT_ALWAYS_HIT", ok: ["EFFECT_ALWAYS_HIT"] },
			{ re: "chance to burn", effect: "EFFECT_BURN_HIT", ok: ["EFFECT_BURN_HIT", "EFFECT_SACRED_FIRE", "EFFECT_FLAME_WHEEL", "EFFECT_TRI_ATTACK"] },
			{ re: "to freeze", effect: "EFFECT_FREEZE_HIT", ok: ["EFFECT_FREEZE_HIT", "EFFECT_TRI_ATTACK"] },
			{ re: "to confuse the opponent", effect: "EFFECT_CONFUSE_HIT", ok: ["EFFECT_CONFUSE_HIT"] },
			{ re: "chance to lower opponent's speed", effect: "EFFECT_SPEED_DOWN_HIT", ok: ["EFFECT_SPEED_DOWN_HIT"] }
		],
		// Vanilla effects that only make sense with their own vanilla text; a move
		// that no longer says so becomes a plain hit.
		effectNeedsText: {
			"EFFECT_RAMPAGE": "2-3 turns",
			"EFFECT_FURY_CUTTER": "doubl",
			"EFFECT_SKY_ATTACK": "charg",
			"EFFECT_RETURN": "happiness|friendship",
			"EFFECT_FRUSTRATION": "happiness|friendship"
		},
		priority: { "EFFECT_PROTECT": 2, "EFFECT_ENDURE": 2, "EFFECT_PRIORITY_HIT": 1,
			"EFFECT_FORCE_SWITCH": -1, "EFFECT_COUNTER": -1, "EFFECT_MIRROR_COAT": -1 },

		// The run, split by the fight that ends each part. `trainer` is the start
		// of that trainer's name in data.json; `id` is the badges held while
		// playing the part. A trainer belongs to the first part whose boss comes
		// at or after it.
		legs: [
			{ key: "skyla", id: 0, label: "Skyla", place: "Violet", color: "#6f9bd8", trainer: "leader-skyla" },
			{ key: "cheren", id: 1, label: "Cheren", place: "Azalea", color: "#b9b18a", trainer: "leader-cheren" },
			{ key: "burgh", id: 2, label: "Burgh", place: "Goldenrod", color: "#8fae2c", trainer: "leader-burgh" },
			{ key: "karen", id: 3, label: "Karen", place: "Ecruteak", color: "#7a6a8c", trainer: "leader-karen" },
			{ key: "marshal", id: 4, label: "Marshal", place: "Cianwood", color: "#c8643c", trainer: "leader-marshal" },
			{ key: "clay", id: 5, label: "Clay", place: "Olivine", color: "#c9a04a", trainer: "leader-clay" },
			{ key: "brycen", id: 6, label: "Brycen", place: "Mahogany", color: "#69bfd6", trainer: "leader-brycen" },
			{ key: "drayden", id: 7, label: "Drayden", place: "Blackthorn", color: "#6a5fd0", trainer: "leader-drayden" },
			{ key: "league", id: 8, label: "League", place: "Indigo", color: "#d33a3c", trainer: "champion-" },
			{ key: "kanto", id: 9, label: "Kanto", place: "Kanto", color: "#4a8d64", trainer: null }
		],
		// The part each map place first opens in. A place not listed (a new one)
		// goes with the last part.
		placeLegs: {
			skyla: ["new-bark-town", "route-29", "cherrygrove-city", "route-30", "route-31", "violet-city",
				"sprout-tower", "route-46", "dark-cave"],
			cheren: ["route-32", "ruins-of-alph", "union-cave", "route-33", "azalea-town", "slowpoke-well"],
			burgh: ["ilex-forest", "route-34", "goldenrod-city", "radio-tower"],
			karen: ["route-35", "national-park", "route-36", "route-37", "ecruteak-city", "burned-tower", "tin-tower"],
			marshal: ["route-38", "route-39", "olivine-city", "lighthouse", "battle-tower", "route-40",
				"whirl-islands", "route-41", "cianwood-city"],
			clay: [],
			brycen: ["route-42", "mt-mortar", "mahogany-town", "route-43", "lake-of-rage"],
			drayden: ["route-44", "ice-path", "blackthorn-city", "dragons-den"],
			league: ["route-45", "route-27", "tohjo-falls", "route-26", "victory-road", "route-23", "indigo-plateau",
				"route-22", "route-28", "silver-cave", "fast-ship"]
		},

		// Trainer areas whose map place has another name.
		areaPlaces: {
			"elite-4": "indigo-plateau", "rocket-hideout": "mahogany-town", "olivine-lighthouse": "lighthouse",
			"whirl-island": "whirl-islands", "goldenrod-entrance": "goldenrod-city"
		},

		// Trainer notes ("meta" in data.json) the calc acts on. First match wins
		// within each group; the note is always shown in full as well.
		notes: {
			rain: "perma rain",
			sun: "perma sun",
			spikes: "\\bspikes\\b",
			starter: "if player picked (\\w+)",
			gauntletStart: "start( of)? gauntlet|^gauntlet$|optional gauntlet",
			gauntletEnd: "end( of)? gauntlet"
		},

		// The town map is two 20x18 tile screens; data.json puts Kanto to the
		// right of Johto on one grid, overlapping it by the width of the frame.
		// A piece reaching past column `johtoWidth` is on the Kanto screen.
		map: { johtoWidth: 18, kantoShift: 19 }
	};
})(typeof window !== "undefined" ? window : globalThis);
