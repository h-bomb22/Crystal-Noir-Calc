/*
 * The Trainer AI page, the "how the AI picks it" box on every move page and
 * the AI entries in the search all read this. It is the written form of
 * js/engine/ai.js; the rules are those documented for Crystal Kaizo+ at
 * https://emi.dev/blog/crystal-kaizo-plus-ai/ by Emily Ploszaj (Emi).
 *
 * A rule is [text, score change, chance]. "You" is the player, "it" the AI.
 */
(function (root) {
	"use strict";

	function rules(list) {
		return list.map(function (r) {
			if (typeof r === "string") {
				return r;
			}
			var d = r[1];
			var word = d >= 10 ? "dismissed" : d > 0 ? "discouraged" : "encouraged";
			return { text: r[0], delta: d, chance: r[2] || "", word: word };
		});
	}

	function handler(title, effects, list) {
		return { title: title, effects: effects, moves: [], rules: rules(list) };
	}

	root.CN_AI_DOC = {
		source: "https://emi.dev/blog/crystal-kaizo-plus-ai/",
		base_score: 20,
		unusable_score: 80,
		engine: {
			status_only_effects: ["EFFECT_POISON", "EFFECT_TOXIC", "EFFECT_PARALYZE", "EFFECT_SLEEP"],
			redundant_effects: ["EFFECT_DREAM_EATER", "EFFECT_NIGHTMARE", "EFFECT_SNORE", "EFFECT_SLEEP_TALK", "EFFECT_HEAL",
				"EFFECT_MORNING_SUN", "EFFECT_SYNTHESIS", "EFFECT_MOONLIGHT", "EFFECT_SANDSTORM", "EFFECT_RAIN_DANCE",
				"EFFECT_SUNNY_DAY", "EFFECT_LIGHT_SCREEN", "EFFECT_REFLECT", "EFFECT_SAFEGUARD", "EFFECT_MIST",
				"EFFECT_FOCUS_ENERGY", "EFFECT_TRANSFORM", "EFFECT_SUBSTITUTE", "EFFECT_LEECH_SEED", "EFFECT_DISABLE",
				"EFFECT_ENCORE", "EFFECT_MEAN_LOOK", "EFFECT_SPIKES", "EFFECT_FORESIGHT", "EFFECT_PERISH_SONG",
				"EFFECT_ATTRACT", "EFFECT_TELEPORT", "EFFECT_SWAGGER", "EFFECT_FUTURE_SIGHT"],
			reckless_effects: ["EFFECT_SELFDESTRUCT", "EFFECT_DESTINY_BOND"]
		},
		layers: [
			{
				name: "Basic",
				summary: "Throws out a move that would do nothing right now.",
				rules: rules([
					["A move whose effect is already in place, or cannot happen: a healing move at full HP, weather that is already up, a screen or Safeguard that is already up, Dream Eater or Nightmare on a target that is awake, Snore or Sleep Talk while awake, a second Leech Seed, Spikes, Mean Look, Encore, Disable, Foresight, Attract or Perish Song, Swagger on a confused target, Teleport.", 10],
					["A move that only poisons, paralyzes or puts to sleep, when you already have a status or your Safeguard is up.", 10],
					{ text: "A move with no PP left, or a Disabled one, is set to 80 after every layer has run. No layer can reach 80 on its own, so it is never picked while another move can be.", delta: "unusable" }
				])
			},
			{
				name: "Status",
				summary: "Throws out a move you are immune to. It checks the move's type and nothing else.",
				rules: rules([
					["PoisonPowder, Poison Gas or Toxic into a Poison type.", 10],
					["Leech Seed into a Grass type.", 10],
					["Any attack, and any poison, paralysis or sleep move, of a type you are immune to. This is wrong for the sleep moves: Hypnosis is thrown out against a Dark type and Sing and Lovely Kiss against a Ghost type, though all three would land.", 10],
					["With your Substitute up: every poison, paralysis, sleep and confusion move, Leech Seed, and every move that only lowers a stat.", 10]
				])
			},
			{
				name: "Aggressive",
				summary: "Likes a knockout, then pushes down every attack that is not its strongest. This is where move smearing happens.",
				rules: rules([
					"It rolls damage for each of its attacks: the normal damage formula with a random roll, never a critical hit. A two-hit move is counted at double power, a 2-5 hit move at triple power and Magnitude at 70 power.",
					["A roll that would knock you out, with a 100% accurate move.", -2],
					["A roll that would knock you out, with a 75% to 99% accurate move.", -1],
					"A knockout roll with a move under 75% accuracy still counts as a knockout, but earns nothing.",
					"The strongest move is the one with the highest roll. On a tie the later slot wins. Selfdestruct and Explosion are never the strongest.",
					"If two or more moves rolled a knockout, it stops here.",
					["Otherwise: every attack that is not the strongest, except Selfdestruct, Explosion and Destiny Bond.", 2]
				])
			},
			{
				name: "Move smearing",
				summary: "A bug in Aggressive's last step. It is real, it changes what the AI uses, and the Calc shows it.",
				rules: rules([
					"The last step walks the four move slots with three counters: the slot number, the score to change, and a pointer to the move it is reading. The first two always step forward. The pointer only steps forward when the move is NOT discouraged.",
					"So after the first discouraged move, the pointer is one behind, and every slot after it is judged as if it held an earlier move. The move is smeared down the list.",
					"The strongest move's slot is never discouraged, and it does step the pointer, which is how the list can catch up again.",
					"A status move below a weak attack is read as that attack and is discouraged like one: +2 it should never get.",
					"An attack can be read as a status move above it, and escapes the +2 it should get. It then ties with the strongest move at 20 and is used half the time.",
					"Four attacks come out right by luck: every slot is read as the first weak attack, which is an attack, so each is discouraged as it should be.",
					"In the Calc, AI DETAILS tags a move SEEN AS when the AI is reading another move in its slot, and SMEAR when that changed its score."
				])
			},
			{
				name: "Boom",
				summary: "Smart's rule for Selfdestruct and Explosion.",
				rules: rules([
					["It is on its last Pokemon and you are not.", 10],
					["Any of its moves rolled a knockout in Aggressive, Selfdestruct and Explosion included. So when Explosion would knock you out, it is thrown out for that very reason.", 10],
					["It is at full HP.", 10, "90%"],
					["It is above half HP, but not full.", 10, "75%"],
					["It is above half HP and none of the above threw it out.", -2],
					"At half HP or less it is left alone: no penalty, no bonus.",
					"Each time Boom throws one out, Aggressive runs a second time with fresh damage rolls, this time not counting Selfdestruct or Explosion as knockouts. Its changes are added on top. The Calc lists them as Boom Aggressive."
				])
			}
		],
		handlers: [
			handler("Sleep moves", ["EFFECT_SLEEP"], [["It also knows Dream Eater or Nightmare.", -2, "50%"]]),
			handler("Dream Eater", ["EFFECT_DREAM_EATER"], [["Always (Basic has already thrown it out if you are awake).", -3, "90%"]]),
			handler("Mirror Move", ["EFFECT_MIRROR_MOVE"], [
				["You have not used a move yet and it is faster.", 10],
				["Your last move is one of the useful moves.", -1, "50%"],
				["...and it is faster than you.", -1, "90%"]]),
			handler("Double Team and Minimize", ["EFFECT_EVASION_UP"], [
				["Its evasion cannot go higher.", 10],
				["It is at full HP (always if you are badly poisoned).", -2, "70%"],
				["It is above half HP but not full.", -2, "23%"],
				["It is between a quarter and half HP.", 2, "48%"],
				["It is at a quarter HP or less.", 2],
				["Then, if it was not encouraged: you are badly poisoned.", -2, "69%"],
				["...or you are seeded.", -1, "50%"],
				["...or you are mid Rollout or Fury Cutter and its evasion is not above your accuracy.", -2],
				["...otherwise.", 1]]),
			handler("Flash, Sand-Attack, SmokeScreen, Kinesis", ["EFFECT_ACCURACY_DOWN"], [
				"The same routine as Double Team, but the HP it reads is yours: full means you are at full HP and it is above half.",
				["You are at full HP and it is above half.", -2, "70%"],
				["You are at a quarter HP or less.", 2],
				["Then, if it was not encouraged: you are badly poisoned.", -2, "69%"],
				["...or you are seeded.", -1, "50%"],
				["...otherwise.", 1]]),
			handler("Swift, Faint Attack, Vital Throw", ["EFFECT_ALWAYS_HIT"], [["Its accuracy is at -3 or lower, or your evasion at +3 or higher.", -2, "80%"]]),
			handler("Haze", ["EFFECT_RESET_STATS"], [
				["One of its stats is below -2, or one of yours above +2.", -1, "85%"],
				["Otherwise.", 1]]),
			handler("Bide", ["EFFECT_BIDE"], [["It is not at full HP.", 1, "90%"]]),
			handler("Roar and Whirlwind", ["EFFECT_FORCE_SWITCH"], [["Its matchup score against you is below 10.", -1]]),
			handler("Healing moves", ["EFFECT_HEAL", "EFFECT_MORNING_SUN", "EFFECT_SYNTHESIS", "EFFECT_MOONLIGHT"], [
				["It is above half HP.", 1],
				["It is below a quarter HP.", -2, "90%"]]),
			handler("Toxic and Leech Seed", ["EFFECT_TOXIC", "EFFECT_LEECH_SEED"], [["You are below half HP.", 1]]),
			handler("Reflect and Light Screen", ["EFFECT_REFLECT", "EFFECT_LIGHT_SCREEN"], [["It is not at full HP.", 1, "50%"]]),
			handler("One-hit KO moves", ["EFFECT_OHKO"], [
				["Its level is lower than yours.", 10],
				["You are below half HP.", 1]]),
			handler("Razor Wind", ["EFFECT_RAZOR_WIND"], [
				["Your Pokemon knows Protect or Detect.", 6],
				["It is confused.", 1, "20%"]]),
			handler("Super Fang", ["EFFECT_SUPER_FANG"], [["You are below a quarter HP.", 1]]),
			handler("Bind, Wrap, Fire Spin, Whirlpool, Clamp", ["EFFECT_TRAP_TARGET"], [
				["You are not wrapped yet, and it is its first turn out or you are badly poisoned, in love, in a Nightmare, identified or mid Rollout.", -2, "50%"],
				["Otherwise.", 1, "50%"]]),
			handler("Confusion moves", ["EFFECT_CONFUSE"], [
				["You are below half HP.", 1, "90%"],
				["You are below a quarter HP, on top of that.", 1]]),
			handler("Amnesia", ["EFFECT_SP_DEF_UP_2"], [
				["It is below half HP, or its Special Defense is already at +4.", 1],
				["Its Special Defense is at +1 or lower and one of your types is a special type.", -2, "80%"]]),
			handler("Paralysis moves", ["EFFECT_PARALYZE"], [
				["You are at a quarter HP or less.", 1],
				["It is not faster than you and is above a quarter HP.", -2, "80%"]]),
			handler("Icy Wind, Bubble, BubbleBeam, Constrict", ["EFFECT_SPEED_DOWN_HIT"], [["It is your Pokemon's first turn out, you are faster, and it is above a quarter HP.", -2, "90%"]]),
			handler("Substitute", ["EFFECT_SUBSTITUTE"], [["It is below half HP.", 10]]),
			handler("Hyper Beam", ["EFFECT_HYPER_BEAM"], [
				["It is below a quarter HP.", -1, "50%"],
				["It is above half HP.", 1, "42.5%"],
				["It is above half HP.", 2, "42.5%"]]),
			handler("Rage", ["EFFECT_RAGE"], [["It is below half HP.", 1]]),
			handler("Mimic", ["EFFECT_MIMIC"], [
				["You have not used a move yet and it is faster.", 10],
				["You have not used a move yet and it is slower.", 1],
				["Your last move is super effective on it.", -1, "50%"],
				["Your last move is neutral on it and is one of the useful moves.", -1, "50%"],
				["Your last move is neutral on it and is not one of them.", 1]]),
			handler("Disable", ["EFFECT_DISABLE"], [
				["It is not faster than you.", 1, "92%"],
				["Your last move is one of the useful moves.", -1, "60%"],
				["Your last move is a status move that is not.", 1, "92%"]]),
			handler("Counter and Mirror Coat", ["EFFECT_COUNTER", "EFFECT_MIRROR_COAT"], [
				"Counter counts the physical attacks you have shown it, Mirror Coat the special ones.",
				["You have shown it none.", 1],
				["You have shown it three or more.", -1, "60%"],
				["You have shown it one or two and your last move was one of them.", -1, "60%"]]),
			handler("Encore", ["EFFECT_ENCORE"], [
				["You are faster than it.", 3],
				["You have not used a move yet.", 10],
				["Your last move is a status move or a super effective attack, and is on the Encore list.", -2, "72%"],
				["Your last move is a status move or a super effective attack, and is not on it.", 3],
				["Your last move is any other attack it is not immune to.", -2, "72%"]]),
			handler("Pain Split", ["EFFECT_PAIN_SPLIT"], [["Twice its HP is more than your HP.", 1]]),
			handler("Snore and Sleep Talk", ["EFFECT_SNORE", "EFFECT_SLEEP_TALK"], [
				["It is asleep.", -3],
				["It is awake.", 3]]),
			handler("Conversion2", ["EFFECT_CONVERSION2"], [
				["You have not used a move yet, or your last move is not very effective on it.", 1, "90%"],
				["Your last move is super effective on it.", -1, "50%"]]),
			handler("Lock-On and Mind Reader", ["EFFECT_LOCK_ON"], [
				["It has already locked on. Its other moves of 70% accuracy or less get -2 each.", 10],
				["It is at a quarter HP or less, or at half or less and slower.", 1],
				["Its accuracy is below -2 or your evasion above +2.", -2, "50%"],
				["Its accuracy and your evasion are level, and it has no shaky attack worth aiming.", 1]]),
			handler("Destiny Bond", ["EFFECT_DESTINY_BOND"], [["Always.", -2, "33%"]]),
			handler("Reversal, Flail and Skull Bash", ["EFFECT_REVERSAL", "EFFECT_SKULL_BASH"], [["It is above a quarter HP. This does not beat Aggressive, but it breaks ties.", 1]]),
			handler("Spite", ["EFFECT_SPITE"], [
				["You have not used a move yet and it is faster.", 10],
				["You have not used a move yet and it is slower.", 1, "50%"],
				["Your last move has more than 15 PP.", 1],
				["Your last move has 6 to 15 PP.", 1, "40%"],
				["Your last move has under 6 PP.", -2, "60%"]]),
			handler("Heal Bell", ["EFFECT_HEAL_BELL"], [
				["None of its Pokemon has a status.", 10],
				["The one that is out is frozen or asleep.", -2, "50%"]]),
			handler("Quick Attack, ExtremeSpeed, Mach Punch", ["EFFECT_PRIORITY_HIT"], [
				["You are faster and are in the air or underground.", 10],
				["You are faster and its highest roll knocks you out.", -3]]),
			handler("Thief", ["EFFECT_THIEF"], [["Always. If Thief is also its strongest move, every other attack was discouraged too, so the pick is between those.", 30]]),
			handler("Mean Look and Spider Web", ["EFFECT_MEAN_LOOK"], [
				["It is at half HP or less.", 1],
				["You are on your last Pokemon.", 10],
				["You are badly poisoned, in love, in a Nightmare, identified or mid Rollout.", -3, "80%"],
				["Its matchup score against you is below 11.", 1]]),
			handler("Nightmare", ["EFFECT_NIGHTMARE"], [["Always (Basic has already thrown it out if you are awake).", -1, "50%"]]),
			handler("Flame Wheel", ["EFFECT_FLAME_WHEEL"], [["It is frozen.", -5]]),
			handler("Curse", ["EFFECT_CURSE"], [
				"Used by a Ghost type:",
				["You are already cursed.", 10],
				["You are on your last Pokemon and it is not.", -2, "50%"],
				["It is on its last Pokemon and you are not, or it is at a quarter HP or less.", 4],
				["It is at half HP or less.", 2],
				["It is at full HP and it is not your Pokemon's first turn out.", -2, "50%"],
				"Used by any other type:",
				["It is at half HP or less, or its Attack is at +4 or more.", 1],
				["Your first type is Ghost.", 2],
				["Neither of your types is a special type, and its Attack is below +2.", -2, "80%"]]),
			handler("Protect and Detect", ["EFFECT_PROTECT"], [
				["It used Protect or Endure last turn, or it has locked on.", 3, "92%"],
				["...and the rest of the time.", 1, "8%"],
				["You are charging a move, mid Rollout or Fury Cutter, badly poisoned, seeded or cursed.", -1, "80%"],
				["Otherwise.", 2, "92%"]]),
			handler("Foresight", ["EFFECT_FORESIGHT"], [
				["Its accuracy is below -2, your evasion above +2, or you are a Ghost type.", -2, "60%"],
				["Otherwise.", 1, "92%"]]),
			handler("Perish Song", ["EFFECT_PERISH_SONG"], [
				["It is on its last Pokemon.", 5],
				["You cannot switch (Mean Look).", -1, "50%"],
				["Its matchup score against you is 10 or more.", 10, "50%"]]),
			handler("Sandstorm", ["EFFECT_SANDSTORM"], [
				["You are a Rock, Ground or Steel type.", 2],
				["You are at half HP or less.", 1],
				["Otherwise.", -1, "50%"]]),
			handler("Rain Dance", ["EFFECT_RAIN_DANCE"], [
				["You are a Water type.", 3],
				["You are a Fire type above half HP, and it is the first turn out for either Pokemon.", -2],
				["You are neither, and at half HP or less, or it has no move that rain helps.", 3],
				["You are neither, and it has a move that rain helps.", -1, "50%"]]),
			handler("Sunny Day", ["EFFECT_SUNNY_DAY"], [
				["You are a Fire type.", 3],
				["You are a Water type above half HP, and it is the first turn out for either Pokemon.", -2],
				["You are neither, and at half HP or less, or it has no move that sun helps.", 3],
				["You are neither, and it has a move that sun helps.", -1, "50%"]]),
			handler("Endure", ["EFFECT_ENDURE"], [
				["It used Protect or Endure last turn, or it is at full HP.", 2],
				["It is above a quarter HP.", 1],
				["It is at a quarter or less and knows Reversal or Flail.", -3, "80%"],
				["It is at a quarter or less and does not.", -2, "50%"]]),
			handler("Rollout and Fury Cutter", ["EFFECT_ROLLOUT", "EFFECT_FURY_CUTTER"], [
				["It is paralyzed or confused, at a quarter HP or less, its accuracy is lowered or your evasion is raised.", 1, "80%"],
				["Otherwise.", -2, "80%"]]),
			handler("Swagger and Attract", ["EFFECT_SWAGGER", "EFFECT_ATTRACT"], [
				["It is your Pokemon's first turn out.", -1, "80%"],
				["Otherwise.", 1, "80%"]]),
			handler("Safeguard", ["EFFECT_SAFEGUARD"], [["You are below half HP.", 1, "80%"]]),
			handler("Baton Pass", ["EFFECT_BATON_PASS"], [["Its matchup score against you is 10 or more.", 1]]),
			handler("Pursuit", ["EFFECT_PURSUIT"], [
				["You are at a quarter HP or less.", -2, "50%"],
				["Otherwise.", 1, "80%"]]),
			handler("Rapid Spin", ["EFFECT_RAPID_SPIN"], [["It is wrapped, seeded, or has Spikes on its side.", -2, "80%"]]),
			handler("Belly Drum", ["EFFECT_BELLY_DRUM"], [
				["Its Attack is at +3 or more.", 5],
				["It is at half HP or less.", 6],
				["It is not at full HP.", 1]]),
			handler("Psych Up", ["EFFECT_PSYCH_UP"], [
				["Its stat changes add up to at least as much as yours.", 2],
				["Otherwise, with your accuracy at -1 or better and its evasion at 0 or lower.", -1, "80%"]]),
			handler("Earthquake and Magnitude", ["EFFECT_EARTHQUAKE", "EFFECT_MAGNITUDE"], [["You are underground and it is faster.", -2]]),
			handler("Future Sight", ["EFFECT_FUTURE_SIGHT"], [["You are in the air or underground and it is faster.", -2]]),
			handler("Gust and Twister", ["EFFECT_GUST", "EFFECT_TWISTER"], [["You are in the air and it is faster.", -2]]),
			handler("Stomp", ["EFFECT_STOMP"], [["You have used Minimize.", -1, "80%"]]),
			handler("SolarBeam", ["EFFECT_SOLARBEAM"], [
				["The sun is out.", -2, "80%"],
				["It is raining.", 2, "90%"]]),
			handler("Thunder", ["EFFECT_THUNDER"], [["The sun is out.", 1, "90%"]]),
			handler("Fly and Dig", ["EFFECT_FLY"], [["You are in the air or underground and it is faster.", -3]])
		],
		lists: [
			{ name: "Useful moves", text: "Double-Edge, Sing, Flamethrower, Hydro Pump, Surf, Ice Beam, Blizzard, Hyper Beam, Sleep Powder, Thunderbolt, Thunder, Earthquake, Toxic, Psychic, Hypnosis, Recover, Fire Blast, Softboiled, Super Fang." },
			{ name: "Moves rain helps", text: "Water Gun, Hydro Pump, Surf, BubbleBeam, Thunder, Waterfall, Clamp, Bubble, Crabhammer, Octazooka, Whirlpool." },
			{ name: "Moves sun helps", text: "Fire Punch, Ember, Flamethrower, Fire Spin, Fire Blast, Flame Wheel, Sacred Fire, Morning Sun, SolarBeam." },
			{ name: "Encore list", text: "Swords Dance, Whirlwind, Leer, Roar, Disable, Mist, Leech Seed, Growth, PoisonPowder, String Shot, Meditate, Agility, Teleport, Screech, Haze, Focus Energy, Dream Eater, Poison Gas, Splash, Sharpen, Conversion, Super Fang, Substitute, Triple Kick, Spider Web, Mind Reader, Flame Wheel, Aeroblast, Cotton Spore, Powder Snow." }
		],
		switch: {
			intro: [
				"There are two kinds of switch, and they share no code. After one of its Pokemon faints, the trainer picks who comes in. On any other turn it may switch instead of attacking."
			],
			sections: [
				{
					name: "After a knockout",
					prose: ["Every living Pokemon gets a score from -1 to +1. The highest comes in; on a tie, the first in party order. If every one of them scores -1, the pick is random. The Calc marks the next one with an arrow over its team tile."],
					rules: rules([
						["Any of its moves is a type that is super effective on you. Status moves count: Rain Dance is a Water move.", 1],
						["Either of your types is super effective on it.", -1],
						"Your moves, its HP and its level are never looked at."
					]),
					outro: []
				},
				{
					name: "The matchup score",
					prose: ["How the Pokemon that is out stands against yours. It starts at 10; lower is worse for the AI."],
					rules: rules([
						"If you have shown it any moves: +2 if it is immune to every attack among them, +1 if it resists them all, and -1 for each one that is super effective on it.",
						"If you have shown it none: -1 for each of your types that is super effective on it.",
						"Then its own best attack against you: +1 if super effective, 0 if neutral, -1 if not very effective, -2 if you are immune or it has no attack."
					]),
					outro: ["Tick the moves it has seen under AI DETAILS on the Calc to get the right score."]
				},
				{
					name: "Switching instead of attacking",
					prose: ["With only one Pokemon left it never switches. Otherwise:"],
					rules: rules([
						"Matchup above 10: it stays in.",
						"Your last attack exists and a benched Pokemon is immune to it: if one of those has a super effective attack on you, it comes in 50% of the time when the matchup is below 10 and 20% when it is exactly 10. If one only has a neutral attack, 20% when the matchup is below 10.",
						"Failing that, with the matchup below 10: 20% to switch to the first benched Pokemon that is not hit super effectively (by your last attack, or by your types if you have not attacked) and has a super effective attack on you.",
						"If it has not hurt you for four turns in a row: 50% to the first Pokemon immune to your last attack, otherwise 20% to the first suitable one. This check leaves out the Pokemon before the one that is out instead of the one that is out, so it can switch into itself and waste the turn."
					]),
					outro: [
						"A benched Pokemon is only suitable if it has \"a quarter of its HP\". That check is broken: it was meant to compare HP x 4 with max HP, but shifts a byte the wrong way. Below 256 HP, a Pokemon whose HP is a multiple of 4 fails it even at full health, and any other HP passes even at 1 HP.",
						"When Perish Song is about to knock it out, the AI does try to switch at 80%, but the count drops after the choice is made, so it faints anyway."
					]
				}
			]
		}
	};
})(typeof window !== "undefined" ? window : globalThis);
