/*
 * The calc's state: both sides, the field, your party and box. Pages and the
 * live link write here; anything that draws from it listens with on().
 * Saved to this browser on every change.
 */
(function (HC) {
	"use strict";

	var listeners = [];

	// The last four moves a species knows by this level, as the game gives them.
	function levelMoves(key, level) {
		var s = HC.db.speciesBy && HC.db.speciesBy.get(key);
		var known = [];
		(s ? s.learn : []).forEach(function (r) {
			if (r[0] <= level && known.indexOf(r[1]) < 0) {
				known.push(r[1]);
			}
		});
		return known.slice(-4).concat(["", "", "", ""]).slice(0, 4);
	}

	// Before the data is in there is nothing to name; ready() fills it.
	function firstSpecies(n) {
		var db = HC.db || {};
		if (!db.species || !db.species.length) {
			return "";
		}
		var starter = n === 0 && db.starters && db.starters[0];
		return starter && db.speciesBy.get(starter) ? starter : db.species[Math.min(n, db.species.length - 1)].key;
	}

	function blankSide(side) {
		var species = side === "player" ? firstSpecies(0) : firstSpecies(1);
		return {
			side: side, species: species, level: 5,
			dvs: [15, 15, 15, 15], item: "", moves: levelMoves(species, 5), status: "none",
			hp: null, gameHp: null, stages: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 }, flags: {}
		};
	}

	// Items that raise a stat one stage the moment their holder is sent out,
	// then are eaten (HandleSwitchInItems, engine/battle/core.asm). Both sides.
	var ENTRY_ITEMS = { "berserk-gene": "atk" };
	var ENTRY_STAGES = { "berserk-gene": 2 };

	function clampStage(v) {
		return Math.max(-6, Math.min(6, v));
	}

	/**
	 * Apply a held switch-in item to a side, or take its boost back off when
	 * the item is changed away. `side.entryUsed` names the item whose boost is
	 * in the stages, so the boost is counted once.
	 */
	function entryItem(side, previous) {
		side.stages = Object.assign({ atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 }, side.stages);
		if (previous && side.entryUsed === previous && ENTRY_ITEMS[previous]) {
			var was = ENTRY_ITEMS[previous];
			side.stages[was] = clampStage((side.stages[was] || 0) - (ENTRY_STAGES[previous] || 1));
			side.entryUsed = null;
		}
		var stat = ENTRY_ITEMS[side.item];
		if (stat && side.entryUsed !== side.item) {
			side.stages[stat] = clampStage((side.stages[stat] || 0) + (ENTRY_STAGES[side.item] || 1));
			side.entryUsed = side.item;
		}
	}

	// A saved side from an older build (or a half-written one) can miss
	// fields or hold the wrong shape; keep what is usable, fill in the rest.
	function savedSide(side, raw) {
		var blank = blankSide(side);
		var s = Object.assign({}, blank, raw && typeof raw === "object" ? raw : {});
		s.dvs = Array.isArray(s.dvs) ? s.dvs.concat([15, 15, 15, 15]).slice(0, 4) : blank.dvs;
		s.dvs = s.dvs.map(function (d) { return Number(d) >= 0 && Number(d) <= 15 ? Number(d) : 15; });
		s.moves = Array.isArray(s.moves) ? s.moves.concat(["", "", "", ""]).slice(0, 4) : blank.moves;
		s.moves = s.moves.map(function (m) { return typeof m === "string" ? m : ""; });
		s.species = typeof s.species === "string" ? s.species : blank.species;
		s.status = typeof s.status === "string" ? s.status : "none";
		s.item = typeof s.item === "string" ? s.item : "";
		s.stages = Object.assign({}, blank.stages, s.stages && typeof s.stages === "object" ? s.stages : {});
		Object.keys(s.stages).forEach(function (k) { s.stages[k] = clampStage(Number(s.stages[k]) | 0); });
		s.flags = s.flags && typeof s.flags === "object" ? s.flags : {};
		if (!validTransform(s.transform)) {
			delete s.transform;
		}
		return s;
	}

	var BATTLE_STATS = ["atk", "def", "spe", "spa", "spd"];

	function validTransform(t) {
		return !!(t && typeof t === "object" && typeof t.species === "string" && HC.db.speciesBy &&
			HC.db.speciesBy.get(t.species) && Array.isArray(t.dvs) && Array.isArray(t.types) &&
			t.party && t.battle && t.stages && t.from && Array.isArray(t.from.moves));
	}

	function sameStages(a, b) {
		return ["atk", "def", "spa", "spd", "spe", "acc", "eva"].every(function (k) {
			return (Number((a || {})[k]) || 0) === (Number((b || {})[k]) || 0);
		});
	}

	function savedObj(v) {
		return v && typeof v === "object" && !Array.isArray(v) ? v : {};
	}

	// Whether each side has moved since it came in (wEnemyTurnsTaken and
	// wPlayerTurnsTaken). Never saved: a reload starts on turn 1, and a save
	// from an older build that kept them loses them here.
	var TURN_FLAGS = ["enemyFirstTurn", "playerFirstTurn"];

	function withoutTurns(ctx) {
		var out = Object.assign({}, savedObj(ctx));
		TURN_FLAGS.forEach(function (k) { delete out[k]; });
		return out;
	}

	var saved = savedObj(HC.store.get("calc", null));
	var savedField = savedObj(saved.field);
	var state = {
		player: savedSide("player", saved.player),
		enemy: savedSide("enemy", saved.enemy),
		field: Object.assign({ weather: "none" }, savedField, { player: savedObj(savedField.player), enemy: savedObj(savedField.enemy) }),
		badges: Number(saved.badges) >= 0 ? Number(saved.badges) : 0,
		trainer: typeof saved.trainer === "string" ? saved.trainer : "",
		// The fight you had picked when a wild battle took over the calc. The
		// live link puts it back when that battle ends (live/bridge.js).
		queued: typeof saved.queued === "string" ? saved.queued : "",
		enemyIndex: Number(saved.enemyIndex) >= 0 ? Number(saved.enemyIndex) : 0,
		aiCtx: withoutTurns(saved.aiCtx),
		wild: saved.wild && typeof saved.wild === "object" ? saved.wild : null,
		party: Array.isArray(HC.store.get("party")) ? HC.store.get("party") : [],
		box: Array.isArray(HC.store.get("box")) ? HC.store.get("box") : [],
		// A tag battle: {<enemy key>: index, partner: index}, the Pokemon each
		// foe and your partner has out. Null outside a tag battle.
		tagField: saved.tagField && typeof saved.tagField === "object" && !Array.isArray(saved.tagField) ? saved.tagField : null,
		// Your own Pokemon as it was when you put a partner's Pokemon on your
		// side, so one click brings it back. Null when there is none.
		tagMine: saved.tagMine && typeof saved.tagMine === "object" ? savedSide("player", saved.tagMine) : null,
		live: null
	};
	if (state.tagMine) {
		delete state.tagMine.ally;
	}

	function save() {
		HC.store.set("calc", {
			player: state.player, enemy: state.enemy, field: state.field, badges: state.badges,
			trainer: state.trainer, queued: state.queued, enemyIndex: state.enemyIndex, aiCtx: withoutTurns(state.aiCtx), wild: state.wild,
			tagField: state.tagField, tagMine: state.tagMine
		});
		HC.store.set("party", state.party);
		HC.store.set("box", state.box);
	}

	function emit(what) {
		save();
		listeners.forEach(function (fn) {
			try {
				fn(what);
			} catch (e) {
				if (window.console) {
					console.error(e);
				}
			}
		});
	}

	function on(fn) {
		listeners.push(fn);
	}

	/**
	 * Whether your badge boosts apply to a tag partner's Pokemon. They do in
	 * the ROM: TagSendOutPartner runs InitBattleMon, which calls
	 * BadgeStatBoosts, and that only checks wLinkMode. If the ROM stops
	 * boosting partners, this is the one line to flip.
	 */
	function allyBadges() {
		return true;
	}

	// A side as the engine wants it.
	function mon(sideKey, dvs) {
		return monOf(state[sideKey], sideKey, dvs);
	}

	/**
	 * Any side object (a savedSide shape) as the engine wants it, on the
	 * player's or the enemy's side. A Pokemon on the player's side gets your
	 * badge boosts, a tag partner's too (the ROM's InitBattleMon runs
	 * BadgeStatBoosts for it; see allyBadges above).
	 */
	function monOf(s, sideKey, dvs) {
		if (!s || !HC.db.speciesBy.get(s.species)) {
			return null;
		}
		var dv = dvs || (Array.isArray(s.dvs) ? s.dvs : [15, 15, 15, 15]).map(Number);
		var boosted = sideKey === "player" && (!s.ally || allyBadges());
		var own = HC.mon({
			species: s.species, level: Number(s.level) || 1, dvs: dv, item: s.item || null,
			status: s.status || "none", hp: s.hp == null || s.hp === "" ? null : Number(s.hp), stages: s.stages || {},
			side: sideKey, badges: boosted ? Number(state.badges) || 0 : 0, flags: s.flags || {}
		});
		return validTransform(s.transform) ? transformed(own, s, sideKey) : own;
	}

	/**
	 * A side that used Transform (BattleCommand_Transform): it takes the
	 * target's species, types, moves, DVs, stats and stat stages as they were at
	 * that moment, and keeps its own level, HP, item and status. While its
	 * stages are the ones it copied, its stats are the target's in-battle stats
	 * (wPlayerStats, badge boosts and all); a stage changed since is worked out
	 * from the copied stats, as CalcEnemyStats would.
	 */
	function transformed(own, s, sideKey) {
		var t = s.transform;
		var m = HC.mon({
			species: t.species, level: own.level, dvs: t.dvs.map(Number), item: s.item || null,
			status: s.status, stages: s.stages, side: sideKey, badges: 0, flags: s.flags, moves: s.moves
		});
		m.types = t.types.slice();
		m.party = Object.assign({}, m.party, t.party, { hp: own.party.hp });
		m.maxHp = own.maxHp;
		m.hp = own.hp;
		m.battle = sameStages(s.stages, t.stages) ? Object.assign({}, t.battle) : HC.stats.battle(m);
		// Exp comes from the base exp loaded when it was sent out: its own.
		m.baseSpecies = own.species;
		m.transformedFrom = own.key;
		return m;
	}

	// What Transform takes from the Pokemon p. keep is what REVERT puts back.
	function transformOf(p, keep) {
		var party = {};
		BATTLE_STATS.forEach(function (k) { party[k] = p.party[k]; });
		return {
			species: p.key, dvs: p.dvs.slice(), types: p.types.slice(), party: party,
			battle: Object.assign({}, p.battle), stages: Object.assign({}, p.stages), from: keep
		};
	}

	/**
	 * The enemy uses Transform on your Pokemon as it is now. What it copies is
	 * kept, so picking another of yours afterwards leaves it as it was.
	 */
	function transformEnemy() {
		var p = mon("player");
		var e = state.enemy;
		if (!p || !HC.db.speciesBy.get(e.species)) {
			return;
		}
		var keep = e.transform ? e.transform.from : { moves: e.moves.slice(), stages: Object.assign({}, e.stages) };
		e.transform = transformOf(p, keep);
		e.moves = state.player.moves.slice(0, 4);
		e.stages = Object.assign({}, p.stages);
		emit("enemy");
	}

	// Back to its own self: the moves and stages it had before it transformed.
	function untransformEnemy() {
		var e = state.enemy;
		if (!e.transform) {
			return;
		}
		e.moves = e.transform.from.moves.slice(0, 4);
		e.stages = Object.assign({}, e.transform.from.stages);
		delete e.transform;
		emit("enemy");
	}

	function field() {
		return {
			weather: state.field.weather,
			sides: { player: state.field.player || {}, enemy: state.field.enemy || {} }
		};
	}

	// What the AI knows about your Pokemon that goes when it leaves the field.
	var PLAYER_VOLATILE = ["playerSubstitute", "playerConfused", "playerToxic", "playerAttracted",
		"playerEncored", "playerTrapped", "playerUnderground", "playerFlying", "playerCharging",
		"playerBound", "playerCursed", "playerNightmare", "playerMinimized", "playerDisabledMove"];

	// A new fight: nothing the AI context held carries over. Call before
	// setEnemyFromTrainer when a trainer is picked, even the same one again.
	function resetAi() {
		state.aiCtx = {};
	}

	// Another of the enemy's Pokemon came in: it has not moved yet, and its
	// last-Pokemon flag is worked out from the team again. Yours stay as set.
	function newEnemy() {
		state.aiCtx = Object.assign({}, state.aiCtx, { enemyFirstTurn: true });
		delete state.aiCtx.enemyLastMon;
	}

	// ------------------------------------------------------------ tag battles

	function tagOf(key) {
		return key && HC.db.tagOf ? HC.db.tagOf(key) : null;
	}

	// Both keys are halves of one tag battle.
	function sameTag(a, b) {
		var x = tagOf(a);
		var y = tagOf(b);
		return !!(x && y && x.lead.key === y.lead.key);
	}

	// A tag battle starts with each foe's and the partner's first Pokemon out.
	function freshTagField(tag) {
		// The partner's Pokemon already on your side is the one it has out.
		var a = state.player.ally;
		var f = { partner: a && tag.partner && a.key === tag.partner.key ? Number(a.i) || 0 : 0 };
		f[tag.e1.key] = 0;
		f[tag.e2.key] = 0;
		return f;
	}

	/**
	 * Out of a tag battle: if a partner's Pokemon is on your side, your own
	 * comes back (the one you had, else your lead, else a blank side).
	 */
	function leaveTag() {
		if (state.player.ally) {
			if (state.tagMine) {
				state.player = savedSide("player", state.tagMine);
				delete state.player.ally;
			} else if ((state.party || [])[0]) {
				setPlayerSide(state.party[0]);
			} else {
				state.player = blankSide("player");
			}
		}
		state.tagMine = null;
		state.tagField = null;
	}

	// Load a trainer's Pokemon into the enemy side.
	//
	// The other foe of the same tag battle is the same battle: the field, your
	// side and the AI context stay, and tagField remembers which Pokemon the
	// foe you leave has out. opts.restart starts a tag battle over (every
	// first Pokemon out), as picking it in the trainer bar does.
	function setEnemyFromTrainer(key, index, opts) {
		var t = HC.db.trainersBy.get(key);
		if (!t || !t.team.length) {
			return;
		}
		var i = Math.max(0, Math.min(index || 0, t.team.length - 1));
		var m = t.team[i];
		var tag = tagOf(key);
		var inTag = !!tag && (state.trainer === key || sameTag(state.trainer, key));
		var fresh = state.trainer !== key && !inTag;
		if (tag) {
			if (fresh || !state.tagField || (opts && opts.restart)) {
				state.tagField = freshTagField(tag);
			} else if (state.trainer && state.trainer !== key && tagOf(state.trainer)) {
				state.tagField[state.trainer] = state.enemyIndex;
			}
			state.tagField[key] = i;
			// Another tag battle's partner has no place here.
			if (state.player.ally && (!tag.partner || state.player.ally.key !== tag.partner.key)) {
				leaveTag();
				state.tagField = freshTagField(tag);
				state.tagField[key] = i;
			}
		} else if (fresh || state.tagField) {
			leaveTag();
		}
		state.wild = null;
		state.trainer = key;
		state.enemyIndex = i;
		state.enemy = Object.assign(blankSide("enemy"), {
			species: m.species, level: m.level, dvs: m.dvs || [15, 15, 15, 15], item: m.item || "",
			moves: (m.moves.concat(["", "", "", ""])).slice(0, 4)
		});
		entryItem(state.enemy, null);
		if (!fresh) {
			emit("enemy");   // another Pokemon of the same fight: keep the field as set
			return;
		}
		// What is on the field when the fight starts:
		// screens and Safeguard go up for the enemy, the hazards land on you.
		// The data says "sandstorm"; the engine's weather is "sand". A tag
		// battle's field is set up from its lead (enemy 1).
		var eff = (tag ? tag.lead.effects : t.effects) || {};
		var has = function (f) { return (eff.flags || []).indexOf(f) >= 0; };
		state.field.weather = eff.weather === "sandstorm" ? "sand" : eff.weather || "none";
		state.field.enemy = {
			reflect: has("reflect"), lightScreen: has("light-screen"),
			safeguard: has("safeguard")
		};
		// Your side starts the fight clean too: last fight's Reflect does not
		// carry over. Hazards are whatever this fight lays on you.
		state.field.player = {
			spikes: has("spikes"), leechSeed: has("leech-seed"), perish: has("perish-song")
		};
		emit("enemy");
	}

	/**
	 * Load a wild Pokemon into the enemy side, with the table it came from
	 * (see HC.wild). It knows what the game gives it, the last four moves by
	 * level, and starts at DV 15: its DVs are random, so the calc reads the
	 * worst case and shows the spread beside it. PREV and NEXT still step from
	 * the last fight you had up.
	 *
	 * @param {object} w {place, id, time}
	 */
	function setEnemyWild(w, species, level) {
		var from = state.trainer || (state.wild && state.wild.from) || "";
		var sure = ((HC.db.speciesBy.get(species) || {}).held || []).find(function (h) { return h[1] >= 1; });
		leaveTag();
		state.wild = Object.assign({}, w, { from: from });
		state.trainer = "";
		state.enemyIndex = 0;
		resetAi();
		state.enemy = Object.assign(blankSide("enemy"), {
			species: species, level: level, item: sure ? sure[0] : "", moves: levelMoves(species, level)
		});
		state.field.weather = "none";
		state.field.enemy = {};
		state.field.player = {};
		emit("enemy");
	}

	// The player side from a party or box entry, or a tag partner's team
	// Pokemon with `ally: {key, i}` (which partner, which of its Pokemon).
	function setPlayerSide(entry) {
		state.player = Object.assign(blankSide("player"), {
			species: entry.species, level: entry.level, dvs: entry.dvs || [15, 15, 15, 15],
			item: entry.item || "", moves: (entry.moves || []).concat(["", "", "", ""]).slice(0, 4),
			status: entry.status || "none", hp: entry.hp == null ? null : entry.hp,
			// The HP the game reported, which the damage colours follow.
			gameHp: entry.hp == null ? null : entry.hp
		});
		if (entry.ally && typeof entry.ally === "object" && typeof entry.ally.key === "string") {
			state.player.ally = { key: entry.ally.key, i: Number(entry.ally.i) || 0 };
		}
		entryItem(state.player, null);
	}

	// Load one of your Pokemon (a party or box entry) into the player side,
	// or a tag partner's Pokemon (entry.ally set). A savedSide (tagMine) works
	// too: it has the same fields.
	function setPlayer(entry) {
		setPlayerSide(entry);
		// It came in fresh: it has not moved, and nothing done to the last one sticks.
		var ctx = Object.assign({}, state.aiCtx, { playerFirstTurn: true });
		delete ctx.playerLastMove;
		PLAYER_VOLATILE.forEach(function (k) { delete ctx[k]; });
		state.aiCtx = ctx;
		emit("player");
	}

	/**
	 * Put a partner's Pokemon on your side: partner key p.key, team slot i.
	 * Your own Pokemon is kept in tagMine first (unless a partner's is already
	 * in), so allyBack() brings it back.
	 */
	function setAlly(p, i) {
		var m = p && p.team && p.team[i];
		if (!m) {
			return;
		}
		if (!state.player.ally) {
			state.tagMine = savedSide("player", state.player);
		}
		if (state.tagField) {
			state.tagField.partner = i;
		}
		setPlayer({ species: m.species, level: m.level, moves: m.moves, item: m.item, dvs: m.dvs, ally: { key: p.key, i: i } });
	}

	// Your own Pokemon back on your side, as it was when a partner's came in.
	function allyBack() {
		if (!state.tagMine) {
			return;
		}
		var mine = savedSide("player", state.tagMine);
		delete mine.ally;
		state.tagMine = null;
		state.player = mine;
		var ctx = Object.assign({}, state.aiCtx, { playerFirstTurn: true });
		delete ctx.playerLastMove;
		PLAYER_VOLATILE.forEach(function (k) { delete ctx[k]; });
		state.aiCtx = ctx;
		emit("player");
	}

	HC.state = state;
	HC.state.on = on;
	HC.state.emit = emit;
	HC.state.mon = mon;
	HC.state.monOf = monOf;
	HC.state.allyBadges = allyBadges;
	HC.state.sameTag = sameTag;
	HC.state.leaveTag = leaveTag;
	HC.state.setAlly = setAlly;
	HC.state.allyBack = allyBack;
	HC.state.fieldFor = field;
	HC.state.setEnemyFromTrainer = setEnemyFromTrainer;
	HC.state.setEnemyWild = setEnemyWild;
	HC.state.setPlayer = setPlayer;
	HC.state.transformEnemy = transformEnemy;
	HC.state.transformOf = transformOf;
	HC.state.untransformEnemy = untransformEnemy;
	HC.state.resetAi = resetAi;
	HC.state.newEnemy = newEnemy;
	HC.state.blankSide = blankSide;
	HC.state.savedSide = savedSide;
	HC.state.levelMoves = levelMoves;
	HC.state.entryItem = entryItem;
	HC.state.ENTRY_ITEMS = ENTRY_ITEMS;

	// Once the data is in: a side saved with no moves gets its level-up moves.
	// A saved tag battle is checked against the data too.
	HC.state.ready = function () {
		if (state.trainer && !HC.db.trainersBy.get(state.trainer)) {
			state.trainer = "";
		}
		var known = function (m) { return m && HC.db.speciesBy.get(m.species); };
		state.party = state.party.filter(known);
		state.box = state.box.filter(known);
		["player", "enemy"].forEach(function (k) {
			var side = state[k];
			// A save from another data.json can name a Pokemon this one lacks.
			if (!HC.db.speciesBy.get(side.species)) {
				state[k] = side = blankSide(k);
			}
			side.moves = side.moves.map(function (m) { return HC.db.movesBy.get(m) ? m : ""; });
			if (side.item && !HC.db.itemsBy.get(side.item)) {
				side.item = "";
			}
			if (!side.moves.some(Boolean)) {
				side.moves = levelMoves(side.species, Number(side.level) || 1);
			}
		});
		var tag = tagOf(state.trainer);
		var ally = state.player.ally;
		if (ally && (typeof ally !== "object" || !tag || !tag.partner || ally.key !== tag.partner.key ||
			!(HC.db.partnersBy && HC.db.partnersBy.get(ally.key)))) {
			// The partner is gone from the data, or this is no tag battle: yours back.
			if (state.tagMine) {
				state.player = savedSide("player", state.tagMine);
			}
			delete state.player.ally;
			state.tagMine = null;
		}
		if (tag && !state.tagField) {
			// Saved before tag battles: the fight as it was, the others' first out.
			state.tagField = freshTagField(tag);
			state.tagField[state.trainer] = state.enemyIndex;
		} else if (!tag) {
			state.tagField = null;
			if (!state.player.ally) {
				state.tagMine = null;
			}
		}
	};
})(window.HC);
