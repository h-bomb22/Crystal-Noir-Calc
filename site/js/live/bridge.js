/*
 * The live link to mGBA (mgba/noir_bridge.lua, beside the site folder).
 *
 * The Lua script serves GET requests on 127.0.0.1:<port>. Once a second this
 * asks /ping; the answer says whether anything changed:
 *   state_sig  party or battle changed: read /state      (script v3+)
 *   box_sig    PC boxes changed: read /boxes
 *   seq        a trainer was beaten: read /events
 *   frag_seq   something fainted: read /frags (frag_boot, v15: which load of
 *              the script those seqs belong to)
 * v17 returns changed snapshots with the ping. Older scripts keep separate
 * reads. A missing signature means the state must be read on every tick.
 *
 * Commands: heal, edge (one exp short of the next level) and status. Every
 * one re-reads /state first, because slots and levels move between polls,
 * and every one reports its result in one line. They write to the game, so
 * the script can turn them off with "commands = off" in noir_bridge.cfg (on
 * by default in both copies); /ping says which.
 *
 * Every request carries X-Noir-Bridge: 1. The script answers nothing
 * without it, which is what stops another website's link or image from
 * firing a command (v7; see the request gate in noir_bridge.lua).
 *
 * Console: heal(), edgeparty(), psn(slot), tox(), brn(), frz(), par(), clearstatus().
 */
(function (HC) {
	"use strict";

	var DEFAULT_PORT = 31124;
	var WANT_VERSION = 17;       // the noir_bridge.lua this site ships with (v17: changed snapshots in the ping)
	var MIN_BOX_VERSION = 2;     // older scripts read PC boxes wrong
	var DOWN_AFTER_MS = 6000;    // silence before the link counts as down
	var STATE_EVERY_MS = 10000;  // re-read /state this often even with no change
	var TICK_MS = 1000;
	var RETRY_MAX_MS = 30000;    // slowest retry while mGBA does not answer
	var BOX_RETRIES = 15;

	var live = {
		// The fights seen this session, by the game's own class:id numbers.
		fightOf: {},
		connected: false,
		version: 0,
		commands: true,
		patch: "",
		lastOk: 0,
		inflight: 0,
		stateSig: undefined,
		stateAt: 0,
		boxSig: undefined,
		boxesLoading: false,
		seq: HC.store.get("vs-cursor", 0),
		fragsLoading: false,
		snapshot: HC.store.get("live-last", null),
		note: "",
		noteBad: false,
		busy: {},
		listeners: [],
		timer: null,
		misses: 0,         // pings in a row with no answer while not connected
		retryAt: 0         // no ping before this time (ms) while not connected
	};

	function port() {
		var p = parseInt(HC.store.setting("livePort"), 10);
		return p > 0 && p < 65536 ? p : DEFAULT_PORT;
	}

	function enabled() {
		return HC.store.setting("live") === true;
	}

	function changed() {
		live.listeners.forEach(function (fn) { fn(live); });
	}

	function say(msg, bad) {
		live.note = msg;
		live.noteBad = !!bad;
		live.noteAt = new Date();
		changed();
	}

	// ------------------------------------------------------------ transport

	function request(path, params, onOk, onFail) {
		var q = Object.keys(params || {}).map(function (k) {
			return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]);
		});
		// 127.0.0.1, not localhost: the script binds IPv4 loopback only.
		var url = "http://127.0.0.1:" + port() + path + (q.length ? "?" + q.join("&") : "");
		var xhr = new XMLHttpRequest();
		var settled = false;
		xhr.timeout = 3000;
		live.inflight++;
		function done() {
			if (!settled) {
				settled = true;
				live.inflight = Math.max(0, live.inflight - 1);
			}
		}
		function fail(why) {
			done();
			silence();
			if (onFail) {
				onFail(why);
			}
		}
		xhr.onload = function () {
			done();
			var j = null;
			try {
				j = JSON.parse(xhr.responseText);
			} catch (e) {
				j = null;
			}
			if (!j) {
				fail("bad answer");
				return;
			}
			heard();
			if (j.busy === true) {
				live.busyPc = j.pc;
				if (onFail) {
					onFail("busy");
				}
				return;
			}
			if (j.ok === false) {
				if (j.commands_off) {
					live.commands = false;
				}
				say(j.commands_off ? COMMANDS_OFF : j.tag_battle ? TAG_REFUSED : j.error || "The game did not accept that.", true);
				if (onFail) {
					onFail(j.error);
				}
				return;
			}
			if (onOk) {
				onOk(j);
			}
		};
		xhr.onerror = function () { fail("no answer"); };
		xhr.ontimeout = function () { fail("timed out"); };
		xhr.onabort = function () { fail("aborted"); };
		xhr.open("GET", url);
		xhr.setRequestHeader("X-Noir-Bridge", "1");
		xhr.send();
	}

	function heard() {
		live.lastOk = Date.now();
		live.misses = 0;
		live.retryAt = 0;
		if (!live.connected) {
			live.connected = true;
			changed();
		}
	}

	// A slow frame can drop one request; the link is only down after a few
	// seconds of nothing at all, so it never flickers.
	function silence() {
		if (live.connected && Date.now() - live.lastOk >= DOWN_AFTER_MS) {
			live.connected = false;
			say("Lost the link to mGBA. Your last party is kept.", true);
		}
	}

	// ------------------------------------------------------------ decoding

	// Bits 0-2 are the sleep counter (constants/battle_constants.asm).
	function statusName(b, toxic) {
		if (b & 0x07) {
			return "slp";
		}
		if (b & 0x08) {
			return toxic ? "tox" : "psn";
		}
		if (b & 0x10) {
			return "brn";
		}
		if (b & 0x20) {
			return "frz";
		}
		if (b & 0x40) {
			return "prz";
		}
		return "none";
	}

	var WEATHER = ["none", "rain", "sun", "sand", "rain", "sun", "sand"];
	var SCREEN = { spikes: 0x01, safeguard: 0x04, lightScreen: 0x08, reflect: 0x10 };

	function screens(b) {
		var out = {};
		Object.keys(SCREEN).forEach(function (k) { out[k] = !!(b & SCREEN[k]); });
		return out;
	}

	/**
	 * Battle conditions from wPlayerSubStatus1..5 / wEnemySubStatus1..5, as
	 * {byte index, bit} (constants/battle_constants.asm). Scripts before v5
	 * send none, and then the calc keeps what was set by hand.
	 */
	var SUB = {
		identified: [0, 3], perish: [0, 4], inLove: [0, 7],
		charged: [2, 4], underground: [2, 5], flying: [2, 6], confused: [2, 7],
		focusEnergy: [3, 2], substitute: [3, 4], leechSeed: [3, 7],
		toxic: [4, 0], encored: [4, 4], cantRun: [4, 7]
	};

	function sub(bytes) {
		if (!Array.isArray(bytes) || bytes.length < 5) {
			return null;
		}
		var out = {};
		Object.keys(SUB).forEach(function (k) {
			out[k] = !!(bytes[SUB[k][0]] & (1 << SUB[k][1]));
		});
		return out;
	}

	// The AI flags the game does not send: set by hand on the calc page, and
	// dropped by apply() when the fight or the enemy Pokemon changes.
	var HAND_SET = ["playerLastMove", "enemyLastMon", "playerLastMon"];

	/**
	 * What the game says is happening mid-fight, written over the calc's
	 * field, both sides' flags and the AI context: seeded, Perish Song, the
	 * AI's view of you (Substitute, confused, in love, Encored, trapped, dug
	 * in, flying, charging) and whose first turn it is.
	 */
	function applyConditions(b) {
		var me = sub(b.player_substatus);
		var it = sub(b.enemy_substatus);
		if (me) {
			HC.state.field.player.leechSeed = me.leechSeed;
			HC.state.field.player.perish = me.perish;
			HC.state.player.flags = { identified: me.identified, focusEnergy: me.focusEnergy,
				underground: me.underground, flying: me.flying };
		}
		if (it) {
			HC.state.field.enemy.leechSeed = it.leechSeed;
			HC.state.field.enemy.perish = it.perish;
			HC.state.enemy.flags = { identified: it.identified, focusEnergy: it.focusEnergy,
				substitute: it.substitute, underground: it.underground, flying: it.flying };
		}
		var ctx = Object.assign({}, HC.state.aiCtx || {});
		if (me) {
			ctx.playerSubstitute = me.substitute;
			ctx.playerConfused = me.confused;
			ctx.playerToxic = me.toxic;
			ctx.playerAttracted = me.inLove;
			ctx.playerEncored = me.encored;
			ctx.playerTrapped = me.cantRun;
			ctx.playerUnderground = me.underground;
			ctx.playerFlying = me.flying;
			ctx.playerCharging = me.charged;
		}
		if (Array.isArray(b.turns) && b.turns.length === 2) {
			ctx.playerFirstTurn = (b.turns[0] | 0) === 0;
			ctx.enemyFirstTurn = (b.turns[1] | 0) === 0;
		}
		HC.state.aiCtx = ctx;
	}

	// A party or box mon from the script, in the calc's words. Null for an egg
	// or a species this data does not have. A party egg carries its real
	// species, so the script's egg flag (v6) is what drops it.
	function toMon(m) {
		var s = HC.db.speciesByIdx.get(m.species);
		if (!s || m.egg) {
			return null;
		}
		var item = HC.db.items.find(function (i) { return i.id === m.item; });
		var place = HC.db.placesById.get(m.caught);
		var d = m.dvs || {};
		return {
			species: s.key, level: m.level, item: item ? item.key : "",
			moves: (m.moves || []).map(function (id) {
				var mv = HC.db.movesById.get(id);
				return mv ? mv.key : "";
			}).filter(Boolean),
			dvs: Array.isArray(m.dvs) ? m.dvs : [d.atk, d.def, d.spe, d.spc != null ? d.spc : d.spa].map(function (x) {
				return x == null ? 15 : x;
			}),
			hp: m.hp, maxhp: m.maxhp, status: statusName(m.status || 0), slot: m.slot,
			nickname: m.nickname || "", caught: place ? place.key : "", caughtId: m.caught,
			otId: m.ot_id == null ? null : m.ot_id, caughtLevel: m.caught_level == null ? null : m.caught_level
		};
	}

	// The split a live record was made in, to tell apart two fights that load
	// one ROM party. A win is filed before the gauntlet flag is set, so the
	// gauntlet's own fights still read as the gauntlet.
	function legKey(badges, gauntletDone) {
		var leg = badges != null && HC.run && HC.run.legFor ? HC.run.legFor(badges, !!gauntletDone) : null;
		return leg ? leg.key : null;
	}

	// "normal", "hardcore", "rando" or "both", from /state's mode (v14).
	function gameModeOf(s) {
		var m = s && s.mode;
		if (!m) {
			return "normal";
		}
		return m.hardcore && m.rando ? "both" : m.hardcore ? "hardcore" : m.rando ? "rando" : "normal";
	}

	// ------------------------------------------------------------ tag battles (v16)
	//
	// A 2v2 tag battle comes with battle.tag: the four slots (0 you, 1 your
	// partner, 2 enemy 1, 3 enemy 2), every one of the four parties and which
	// foe you face. The top level stays a 1v1 read (your Pokemon against the
	// foe you face, the trainer always enemy 1), so the party never flips to
	// your partner's and the fight never flips between the two foes.

	// The calc's keys for the battle: {e1, e2, partner}, or null when this data
	// does not list it as a tag battle (then it is followed like any fight).
	function tagKeys(T, s) {
		if (!T || !T.enemy1 || !T.enemy2) {
			return null;
		}
		var lead = HC.db.trainerAt(T.enemy1.class, T.enemy1.id, legKey(s.badges, s.gauntlet_done));
		var info = lead && lead.tag;
		if (!info || !Array.isArray(info.enemies) || info.enemies.length !== 2) {
			return null;
		}
		var two = HC.db.trainersBy.get(info.enemies[1]);
		if (!HC.db.trainersBy.get(info.enemies[0]) || !two || two.cls !== T.enemy2.class) {
			return null;
		}
		return { e1: info.enemies[0], e2: info.enemies[1], partner: info.partner || "" };
	}

	function slotOf(T, n) {
		return (T.slots || []).filter(function (x) { return x && x.slot === n; })[0] || null;
	}

	function partyRow(rows, i) {
		rows = rows || [];
		return rows.filter(function (r) { return r.slot === i; })[0] || rows[i] || null;
	}

	/**
	 * Your partner's Pokemon chosen on the player side (HC.state.player.ally)
	 * stays chosen: only its HP and status follow the game. It goes back to your
	 * own Pokemon when the one you have out changes. True while it is kept.
	 */
	function keepAlly(tg, b) {
		var T = b.tag;
		var p0 = slotOf(T, 0);
		var id = p0 && p0.present ? p0.party_index + ":" + (p0.mon ? p0.mon.species : "") : live.tagP0;
		var moved = live.tagP0 != null && id !== live.tagP0;
		live.tagP0 = id;
		var ally = HC.state.player && HC.state.player.ally;
		if (ally == null || ally === false || moved) {
			return false;
		}
		var i = typeof ally === "number" ? ally : ally.i != null ? ally.i : ally.index != null ? ally.index : ally.slot;
		var r = partyRow(T.parties && T.parties.partner, i | 0);
		if (r) {
			HC.state.player.hp = r.hp;
			HC.state.player.gameHp = r.hp;
			HC.state.player.status = statusName(r.status || 0);
		}
		return true;
	}

	/**
	 * The enemy side of a tag battle. The foe you face is shown when the battle
	 * starts and whenever its Pokemon changes (a KO or a switch); in between,
	 * a click on the other foe's team is kept. HC.state.tagField says which
	 * Pokemon each trainer has out.
	 */
	function tagEnemy(tg, b) {
		var T = b.tag;
		var tf = Object.assign({}, HC.state.tagField || {});
		[[2, tg.e1], [3, tg.e2], [1, "partner"]].forEach(function (p) {
			var x = slotOf(T, p[0]);
			if (x && x.present && x.party_index != null) {
				tf[p[1]] = x.party_index;
			}
		});
		HC.state.tagField = tf;
		var faced = T.faced === 3 ? 3 : 2;
		var fKey = faced === 3 ? tg.e2 : tg.e1;
		var fs = slotOf(T, faced);
		var fIdx = fs && fs.present ? fs.party_index : (b.cur_enemy_mon | 0);
		var ident = tg.e1 + "|" + fKey + "|" + fIdx + "|" + (fs && fs.mon ? fs.mon.species : "");
		var ours = HC.state.trainer === tg.e1 || HC.state.trainer === tg.e2;
		live.tagFacedChanged = live.tagFaced !== ident;
		if (!ours || live.tagFacedChanged) {
			HC.state.trainer = fKey;
			HC.state.enemyIndex = fIdx;
		}
		live.tagFaced = ident;
		HC.state.queued = "";
		HC.state.wild = null;
		var key = HC.state.trainer;
		var t = HC.db.trainersBy.get(key);
		var idx = Math.max(0, Math.min(HC.state.enemyIndex | 0, t.team.length - 1));
		HC.state.enemyIndex = idx;
		var known = t.team[idx];
		var on = slotOf(T, key === tg.e1 ? 2 : 3);
		var row = partyRow(key === tg.e1 ? T.parties && T.parties.enemy1 : T.parties && T.parties.enemy2, idx);
		var e;
		if (on && on.present && on.party_index === idx && on.mon && HC.db.speciesByIdx.get(on.mon.species)) {
			// Out on the field: the game's battle copy (stages, status, HP).
			e = Object.assign(HC.state.blankSide("enemy"), {
				species: HC.db.speciesByIdx.get(on.mon.species).key, level: on.mon.level,
				dvs: known.dvs || [15, 15, 15, 15], item: known.item || "",
				moves: (on.mon.moves || []).map(function (id) {
					var mv = HC.db.movesById.get(id);
					return mv ? mv.key : "";
				}).concat(["", "", "", ""]).slice(0, 4),
				status: statusName(on.mon.status), hp: on.mon.hp, gameHp: on.mon.hp,
				stages: on.stages ? Object.assign(stages([]), on.stages) : stages([])
			});
		} else {
			// In the back (or fainted): the data's Pokemon with the game's HP.
			e = Object.assign(HC.state.blankSide("enemy"), {
				species: known.species, level: known.level, dvs: known.dvs || [15, 15, 15, 15],
				item: known.item || "", moves: known.moves.concat(["", "", "", ""]).slice(0, 4)
			});
			if (row) {
				e.hp = row.hp;
				e.gameHp = row.hp;
				e.status = statusName(row.status || 0);
			}
			if (HC.state.entryItem) {
				HC.state.entryItem(e, null);
			}
		}
		HC.state.enemy = e;
	}

	// The top-level conditions are the faced foe's. Looking at the other foe's
	// Pokemon on the field, its own come from its slot.
	function tagFlags(tg, b) {
		var T = b.tag;
		var n = HC.state.trainer === tg.e1 ? 2 : 3;
		var sl = slotOf(T, n);
		if (n === (T.faced === 3 ? 3 : 2)) {
			return;
		}
		var it = sl && sl.present && sl.party_index === HC.state.enemyIndex ? sub(sl.substatus) : null;
		HC.state.enemy.flags = it ? { identified: it.identified, focusEnergy: it.focusEnergy,
			substitute: it.substitute, underground: it.underground, flying: it.flying } : {};
		HC.state.field.enemy = Object.assign({}, HC.state.field.enemy, {
			leechSeed: it ? it.leechSeed : false, perish: it ? it.perish : false });
	}

	// battle.tag of a fresh read, or null.
	function tagNow() {
		var s = live.snapshot;
		var T = s && s.battle && s.battle.tag;
		if (!T || !live.connected || !live.stateAt || Date.now() - live.stateAt > 2 * STATE_EVERY_MS) {
			return null;
		}
		return T;
	}

	// The live rows ({slot, species, level, hp, maxhp, status}) of one party of
	// the tag battle on now, by the calc's key: enemy 1, enemy 2 or the partner.
	function tagParty(key) {
		var T = tagNow();
		var k = live.tagKeys;
		if (!T || !k || !T.parties || !key) {
			return null;
		}
		var rows = key === k.e1 ? T.parties.enemy1 : key === k.e2 ? T.parties.enemy2 :
			key === k.partner ? T.parties.partner : null;
		return Array.isArray(rows) ? rows : null;
	}

	function apply(s) {
		live.snapshot = s;
		live.stateAt = Date.now();
		HC.store.set("live-last", s);
		// Only the tab that reads KOs keeps the sheet on the save: two tabs
		// rewriting the log each from its own copy is how KOs went missing.
		if (HC.frags && fragReader() && HC.frags.follow(s) && document.body.getAttribute("data-page") === "frags") {
			HC.router.refresh();
		}
		// What was up before this read: a new fight or a new enemy Pokemon
		// drops the AI flags that were set by hand (applyConditions).
		var wasTrainer = HC.state.trainer;
		var wasIndex = HC.state.enemyIndex;
		var party = (s.party || []).map(toMon).filter(Boolean);
		HC.state.party = party;
		// The Pokedex's caught list: the game's dupes clause goes by it (v6).
		HC.state.dexCaught = Array.isArray(s.dex_caught) ? s.dex_caught : null;
		if (s.badges != null) {
			HC.state.badges = s.badges;
		}
		// v14: the save's game mode. A script without it is a save from before
		// modes, which is Normal.
		HC.state.gameMode = gameModeOf(s);
		HC.state.nuzlocke = s.nuzlocke && Array.isArray(s.nuzlocke.used) ? {
			// The rules start when Elm's aide gives the POKe BALLS.
			live: s.nuzlocke.live !== false,
			used: s.nuzlocke.used.slice(),
			extraGifts: Array.isArray(s.nuzlocke.extra_gifts) ? s.nuzlocke.extra_gifts.slice() : []
		} : null;
		var b = s.battle;
		// v16: a 2v2 tag battle. Null when it is not one, or when this data does
		// not know it (then it is followed like any other fight).
		var tg = b && b.tag ? tagKeys(b.tag, s) : null;
		live.tagKeys = tg;
		if (b && b.player && b.enemy && settled(b)) {
			var cur = party.find(function (p) { return p.slot === b.cur_party_mon; }) || party[0];
			if (tg && keepAlly(tg, b)) {
				cur = null;   // your pick of a partner Pokemon stays; keepAlly updated its HP
			}
			if (cur) {
				var me = Object.assign({}, cur, { hp: b.player.hp, status: statusName(b.player.status, b.player_substatus5 & 1) });
				HC.state.player = Object.assign(HC.state.blankSide("player"), {
					species: me.species, level: me.level, dvs: me.dvs, item: me.item,
					moves: me.moves.concat(["", "", "", ""]).slice(0, 4), status: me.status, hp: me.hp, gameHp: me.hp,
					stages: stages(b.player_stages)
				});
			}
			var foe = HC.db.speciesByIdx.get(b.enemy.species);
			if (foe) {
				// data.json has no trainer numbers, so the fight is recognised by its team.
				var t = b.mode === 2 ? HC.run.trainerOfParty(b.enemy_party) : null;
				if (t) {
					live.fightOf[b.trainer_class + ":" + b.trainer_id] = t.key;
				}
				var known = t && t.team[b.cur_enemy_mon];
				// A near match can hold another Pokemon in this slot; its item is not this one's.
				var row = (b.enemy_party || [])[b.cur_enemy_mon];
				var inSlot = row && HC.db.speciesByIdx.get(row.species);
				if (known && inSlot && inSlot.key !== known.species) {
					known = null;
				}
				// A wild battle (or a fight the calc does not list) keeps the
				// fight you had picked, to put back when it ends. A pick made
				// during it becomes the one kept. A listed fight replaces it.
				if (!t && HC.state.trainer) {
					HC.state.queued = HC.state.trainer;
				} else if (t) {
					HC.state.queued = "";
				}
				HC.state.trainer = t ? t.key : "";
				HC.state.wild = t ? null : HC.state.wild;
				HC.state.enemyIndex = b.cur_enemy_mon || 0;
				var wasEnemy = HC.state.trainer === wasTrainer && HC.state.enemyIndex === wasIndex ? HC.state.enemy : null;
				HC.state.enemy = Object.assign(HC.state.blankSide("enemy"), {
					species: foe.key, level: b.enemy.level,
					dvs: known && known.dvs ? known.dvs : [15, 15, 15, 15],
					item: known ? known.item || "" : "",
					moves: (b.enemy.moves || []).map(function (id) {
						var mv = HC.db.movesById.get(id);
						return mv ? mv.key : "";
					}).concat(["", "", "", ""]).slice(0, 4),
					status: statusName(b.enemy.status), hp: b.enemy.hp, gameHp: b.enemy.hp, stages: stages(b.enemy_stages)
				});
				if (Array.isArray(b.enemy_substatus) && (b.enemy_substatus[4] & 8)) {
					asTransformed(HC.state.enemy, b, party, known, wasEnemy);
				}
				// Beta 1.2.3: a live wild Pokemon's DVs stay hidden. The script
				// never sends them; the calc shows its HP as the game has it and
				// spreads damage over every DV (calc.js liveWild).
				if (!t) {
					HC.state.enemy.liveWild = true;
					HC.state.enemy.gameMaxHp = b.enemy.maxhp > 0 ? b.enemy.maxhp : null;
				}
			}
			HC.state.field.weather = WEATHER[b.weather] || "none";
			// The game sends the screens and, from script v5, every battle
			// condition; an older script leaves Leech Seed and Perish Song as set.
			HC.state.field.player = Object.assign({}, HC.state.field.player, screens(b.player_screens));
			HC.state.field.enemy = Object.assign({}, HC.state.field.enemy, screens(b.enemy_screens));
			// The two foes of one tag battle are one fight: looking from one to the
			// other is not a new fight. A new Pokemon of either still is.
			var sameFight = HC.state.trainer === wasTrainer ||
				(tg && [tg.e1, tg.e2].indexOf(wasTrainer) >= 0 && [tg.e1, tg.e2].indexOf(HC.state.trainer) >= 0);
			var newMon = tg ? live.tagFacedChanged : HC.state.enemyIndex !== wasIndex;
			if (!live.inBattle || !sameFight || newMon) {
				HC.state.aiCtx = Object.assign({}, HC.state.aiCtx);
				HAND_SET.forEach(function (k) { delete HC.state.aiCtx[k]; });
			}
			applyConditions(b);
			if (tg) {
				tagFlags(tg, b);
			}
			live.inBattle = true;
		} else if (!b) {
			// A fight just ended: whatever comes next starts with nobody having
			// moved and no hand-set flags. Only on that change, so a TURN chip
			// clicked while planning out of battle stays as clicked.
			if (live.inBattle) {
				HC.state.aiCtx = Object.assign({}, HC.state.aiCtx, { enemyFirstTurn: true, playerFirstTurn: true });
				HAND_SET.forEach(function (k) { delete HC.state.aiCtx[k]; });
			}
			live.inBattle = false;
			live.tagFaced = null;
			live.tagP0 = null;
			if (HC.state.queued) {
				var back = HC.state.queued;
				HC.state.queued = "";
				HC.state.setEnemyFromTrainer(back, 0);
			}
		}
		HC.state.emit("live");
		changed();
	}

	/**
	 * The enemy has used Transform (SUBSTATUS_TRANSFORMED, bit 3 of
	 * wEnemySubStatus5). wEnemyMon then holds the species, moves and types it
	 * copied, but it is still its own Pokemon: its level, HP and item are its
	 * own, and Metal Powder still works. So the side becomes what it really is
	 * (the trainer's party slot; a wild one is a Ditto) with a transform on it.
	 * What it copied is kept from the read before while it is the same copy,
	 * so switching your Pokemon leaves it alone; failing that it is worked out
	 * from the Pokemon of yours it now looks like.
	 */
	function asTransformed(side, b, party, known, was) {
		var slot = b.mode === 2 ? (b.enemy_party || [])[b.cur_enemy_mon | 0] : null;
		var real = slot && HC.db.speciesByIdx.get(slot.species);
		var own = real ? real.key : known && known.species ? known.species : "ditto";
		var copy = side.species;
		if (own === copy || !HC.db.speciesBy.get(own)) {
			return;
		}
		var t = was && was.transform && was.species === own && was.transform.species === copy ? was.transform : null;
		if (!t) {
			var src = [HC.state.player].concat(party).find(function (p) { return p && p.species === copy; });
			if (!src) {
				return;
			}
			var p = HC.mon({
				species: src.species, level: Number(src.level) || 1, dvs: (src.dvs || [15, 15, 15, 15]).map(Number),
				side: "player", badges: Number(HC.state.badges) || 0, stages: side.stages
			});
			var moves = (known && Array.isArray(known.moves) ? known.moves : ["transform"]).concat(["", "", "", ""]).slice(0, 4);
			t = HC.state.transformOf(p, { moves: moves, stages: HC.state.blankSide("enemy").stages });
		}
		side.species = own;
		side.transform = t;
	}

	// The Pokedex and nickname screens draw over the battle's RAM after a catch,
	// and a script before v11 sends those bytes as stat stages. A stage out of
	// range means this read is not a battle, so nothing in it is used.
	function settled(b) {
		return [b.player_stages, b.enemy_stages].every(function (a) {
			return (a || []).every(function (v) { return v >= -6 && v <= 6; });
		});
	}

	// The script sends stages in ROM order: atk, def, spe, spa, spd, acc, eva.
	function stages(a) {
		a = a || [];
		return { atk: a[0] | 0, def: a[1] | 0, spe: a[2] | 0, spa: a[3] | 0, spd: a[4] | 0, acc: a[5] | 0, eva: a[6] | 0 };
	}

	function readState(done, sig) {
		request("/state", {}, function (s) {
			apply(s);
			live.stateSig = sig;
			if (done) {
				done(true, s);
			}
		}, function () {
			if (done) {
				done(false);
			}
		});
	}

	// ------------------------------------------------------------ boxes

	function applyBoxes(j, sig, done) {
		if (!Array.isArray(j.boxes) || (j.num_boxes | 0) < 1 || (j.num_boxes | 0) > 16) {
			say("Ignored a bad PC box read. Reload the script in mGBA.", true);
			return done && done(false);
		}
		var mons = [];
		j.boxes.forEach(function (b) {
			(b.mons || []).forEach(function (e) {
				var m = e && e.mon && e.mon.species !== 0xfffe ? toMon(e.mon) : null;
				if (m) {
					m.dead = e.dead === true;   // v14, Hardcore: died, then boxed
				}
				if (m) {
					m.box = b.box;
					mons.push(m);
				}
			});
		});
		live.boxSig = sig;
		HC.state.box = mons;
		HC.state.emit("box");
		say(j.no_save ? "No save yet, so no PC boxes to read." :
			"Read " + mons.length + " Pokemon from the PC.", false);
		if (done) {
			done(true);
		}
	}

	function readBoxes(done, tries) {
		tries = tries || 0;
		if (live.boxesLoading && !tries) {
			return;
		}
		live.boxesLoading = true;
		var sig = live.latestBoxSig;
		request("/boxes", {}, function (j) {
			live.boxesLoading = false;
			applyBoxes(j, sig, done);
		}, function (why) {
			// The script can also drop a new connection unanswered; that passes too.
			if ((why === "busy" || why === "no answer") && tries < BOX_RETRIES) {
				setTimeout(function () { readBoxes(done, tries + 1); }, 400);
				return;
			}
			live.boxesLoading = false;
			if (why === "busy") {
				// Where the game was: enough to tell which screen never goes idle.
				say("The game is busy, so the PC was not read. Try again after this scene." +
					(live.busyPc == null ? "" : " (at " + live.busyPc.toString(16).toUpperCase() + ")"), true);
			}
			if (done) {
				done(false);
			}
		});
	}

	// ------------------------------------------------------------ records

	// A win deleted from the history is not read again: reading starts at the
	// saved cursor, which only goes back to 0 when the script restarts (tick()).
	function readEvents() {
		var recordKey = HC.history.key;
		live.seq = Math.max(live.seq, HC.store.get("vs-cursor", 0));
		request("/events", { since: live.seq }, function (j) {
			live.seq = j.seq;
			HC.store.set("vs-cursor", live.seq);
			var records = HC.store.get("vs-records", []);
			var seen = new Set(records.map(recordKey));
			var added = 0;
			(j.events || []).forEach(function (ev) {
				var t = HC.db.trainersBy.get(live.fightOf[ev.trainer_class + ":" + ev.trainer_id]);
				var names = (ev.pokemon || []).map(function (id) {
					var s = HC.db.speciesByIdx.get(id);
					return s ? s.key : null;
				}).filter(Boolean);
				var rec = { trainer: t ? t.key : "", runner: HC.store.setting("runnerName") || "you",
					patch: live.patch || "", pokemon: names, class: ev.trainer_class,
					trainer_id: ev.trainer_id, badges: ev.badges, level_cap: ev.level_cap, at: Date.now() };
				if (names.length && !seen.has(recordKey(rec))) {
					seen.add(recordKey(rec));
					records.push(rec);
					added++;
				}
			});
			HC.store.set("vs-records", records);
			if (added) {
				say("Recorded " + added + " win" + (added === 1 ? "" : "s") + ".", false);
				HC.state.emit("history");
			}
		});
	}

	// KO records go into a log the frag sheet reads. Nothing is counted twice
	// and nothing is skipped:
	//
	//   * The script numbers its KOs 1, 2, 3... from every load, and (v15) says
	//     which load in frag_boot. frag-cursor is the last seq read and
	//     frag-boot the load it belongs to. A new load is read from its first KO;
	//     the old "a lower seq means it restarted, skip its buffer" threw away
	//     every KO made before the calc reconnected.
	//   * Each logged KO keeps its load and seq, and one already in the log is
	//     not added again.
	//   * One tab reads (fragReader). With the calc open twice, both tabs read
	//     every KO, the log held each one twice, and HC.frags.tidy took the
	//     second copy of a fight for the fight redone after a reset - deleting
	//     all but about one KO a fight.
	//   * One read at a time, and none whose cursor another read has moved.
	//
	// A fight redone after a reset still replaces the first try (HC.frags.tidy).
	function readFrags(pingBoot, restart) {
		if (live.fragsLoading) {
			return;
		}
		var boot = HC.store.get("frag-boot", null);
		var cursor = HC.store.get("frag-cursor", 0);
		var newLoad = restart || pingBoot !== boot;
		var since = newLoad ? 0 : cursor;
		live.fragsLoading = true;
		request("/frags", { since: since }, function (j) {
			live.fragsLoading = false;
			// Another tab read these while this request was out.
			if (HC.store.get("frag-boot", null) !== boot || HC.store.get("frag-cursor", 0) !== cursor) {
				return;
			}
			var jBoot = j.frag_boot != null ? j.frag_boot : null;
			// The script was reloaded between the ping and this read: the next
			// ping starts over from the new load.
			if (jBoot !== pingBoot || !Array.isArray(j.frags) || !Number.isInteger(j.frag_seq) || j.frag_seq < since) {
				return;
			}
			var log = HC.store.get("frag-log", []);
			var have = new Set();
			log.forEach(function (e) {
				if (e.boot != null && e.fseq != null) {
					have.add(e.boot + ":" + e.fseq);
				}
			});
			// Which save these came from, so a KO from the next run cannot take
			// anything off this run's sheet before the sheet changes over.
			// Only a state read from this visit, and a recent one, says which save
			// is in the game; otherwise follow() tags them once it knows.
			var fresh = live.snapshot && live.stateAt && Date.now() - live.stateAt <= STATE_EVERY_MS;
			var save = fresh && HC.frags ? HC.frags.saveOf(live.snapshot) : null;
			var added = 0;
			(j.frags || []).forEach(function (f) {
				if (f.seq <= since || (jBoot !== null && have.has(jBoot + ":" + f.seq))) {
					return;
				}
				var killer = HC.db.speciesByIdx.get(f.killer_species);
				var victim = HC.db.speciesByIdx.get(f.victim_species);
				var place = HC.db.placesById.get(f.killer_caught);
				var t = HC.db.trainersBy.get(live.fightOf[f.trainer_class + ":" + f.trainer_id]);
				var entry = { killer: killer ? killer.key : "", nickname: f.killer_nickname || "",
					caught: place ? place.key : "", victim: victim ? victim.key : "", level: f.victim_level,
					badges: f.badges, played: f.played == null ? null : f.played,
					slot: f.enemy_slot == null ? null : f.enemy_slot,
					gauntletDone: f.gauntlet_done == null ? null : !!f.gauntlet_done,
					wild: !!f.wild, trainer: t ? t.key : "", save: save, at: Date.now(),
					boot: jBoot, fseq: f.seq };
				if (f.tag) {
					var lead = HC.db.trainerAt(f.fight_class, f.fight_id, leg);
					entry.fight = lead ? lead.key : entry.trainer;
					if (f.partner) {
						entry.partner = lead && lead.tag && lead.tag.partner ? lead.tag.partner : "partner";
						entry.nickname = "";
						entry.caught = "";
					}
				}
				log.push(entry);
				added++;
			});
			HC.store.set("frag-boot", jBoot);
			HC.store.set("frag-cursor", j.frag_seq);
			// A reset or an older save and the fight again: only the last try counts.
			// Nothing comes off until the sheet is on the save these came from.
			var kept = HC.frags && save && save === HC.store.get("frag-save", null) ? HC.frags.tidy(log) : log;
			HC.store.set("frag-log", kept);
			// The sheet's buttons point into the log by place, so redraw it.
			if ((added || kept.length !== log.length) && document.body.getAttribute("data-page") === "frags") {
				HC.router.refresh();
			}
			if (added) {
				say("Logged " + added + " KO" + (added === 1 ? "" : "s") + ".", false);
			}
		}, function () {
			live.fragsLoading = false;
		});
	}

	// Only one tab reads KOs and keeps the sheet on the save. The reader holds
	// a lease in localStorage (outside the store, so it is seen at once) and
	// renews it every tick; a tab that stops ticking - closed, or a hidden tab
	// slowed to a tick a minute - lets it lapse, and the next tab takes over.
	// The tab on screen always takes it, so the sheet being looked at is the
	// one reading; any other tab showing the sheet redraws when the log changes.
	var FRAG_LEASE_KEY = "noir-site/frag-reader";
	var FRAG_LEASE_MS = 5000;
	var TAB_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);

	function fragReader() {
		var ls = null;
		try {
			ls = window.localStorage;
		} catch (e) {
			ls = null;
		}
		if (!ls) {
			return true;
		}
		try {
			var now = Date.now();
			var cur = JSON.parse(ls.getItem(FRAG_LEASE_KEY) || "null");
			var onScreen = typeof document !== "undefined" && document.visibilityState === "visible";
			if (cur && cur.tab !== TAB_ID && cur.until > now && !(onScreen && !cur.onScreen)) {
				return false;
			}
			ls.setItem(FRAG_LEASE_KEY, JSON.stringify({ tab: TAB_ID, until: now + FRAG_LEASE_MS, onScreen: onScreen }));
			return true;
		} catch (e2) {
			return true;
		}
	}

	function dropFragLease() {
		try {
			var cur = JSON.parse(window.localStorage.getItem(FRAG_LEASE_KEY) || "null");
			if (cur && cur.tab === TAB_ID) {
				window.localStorage.removeItem(FRAG_LEASE_KEY);
			}
		} catch (e) {
			// nothing to give back
		}
	}

	// ------------------------------------------------------------ the tick

	function tick() {
		if (!enabled()) {
			probe();
			return;
		}
		if (live.inflight > 0) {
			return;
		}
		// With mGBA closed every ping fails, and the browser logs each one as
		// a red error the page cannot hide. So while not connected, wait 2, 4,
		// 8... up to 30 s between tries; wake() tries at once when you come back.
		if (!live.connected && Date.now() < live.retryAt) {
			return;
		}
		// -1 requests a fresh snapshot. Older scripts ignore these parameters.
		var params = {};
		if (HC.store.setting("liveAutoSync") !== false) {
			params.state_since = live.connected && live.stateSig != null &&
				Date.now() - live.stateAt < STATE_EVERY_MS ? live.stateSig : -1;
		}
		if (!live.boxesLoading) {
			params.boxes_since = live.boxSig == null ? -1 : live.boxSig;
		}
		request("/ping", params, function (j) {
			live.version = j.bridge_version | 0;
			live.commands = j.commands !== false;
			if (j.patch && live.patch && j.patch !== live.patch) {
				live.boxSig = undefined;
				live.stateSig = undefined;
			}
			live.patch = j.patch || live.patch;
			if (live.version < WANT_VERSION && !live.toldOld) {
				live.toldOld = true;
				say("Your script is older than this site. It still works, but the new noir_bridge.lua (see Settings) syncs battle changes in fewer requests.", true);
			}
			if (params.state_since != null && HC.store.setting("liveAutoSync") !== false) {
				if (j.state && j.state.ok && Array.isArray(j.state.party)) {
					apply(j.state);
					live.stateSig = j.state_sig;
				} else if (live.version < 17 && (j.state_sig == null || j.state_sig !== params.state_since)) {
					readState(null, j.state_sig);
				}
			}
			if (j.num_boxes != null && live.version >= MIN_BOX_VERSION) {
				live.latestBoxSig = j.box_sig;
				if (j.pc_boxes && j.pc_boxes.ok && !live.boxesLoading) {
					applyBoxes(j.pc_boxes, j.box_sig);
				} else if (live.version < 17 && j.box_sig !== live.boxSig && !live.boxesLoading) {
					setTimeout(readBoxes, 600);
				}
			}
			if (j.seq < live.seq) {
				live.seq = 0;   // the script restarted; records are matched by content
				HC.store.set("vs-cursor", 0);
			}
			if (j.seq !== live.seq) {
				setTimeout(readEvents, 300);
			}
			if (j.frag_seq != null && fragReader()) {
				var fragBoot = j.frag_boot != null ? j.frag_boot : null;
				var cursor = HC.store.get("frag-cursor", 0);
				// Before v15 a falling sequence is the only sign of a restart.
				// Read its buffered KOs from zero, committing the new cursor only
				// after /frags succeeds, even if mGBA pauses after this ping.
				var restart = fragBoot === null && j.frag_seq < cursor;
				if (fragBoot !== HC.store.get("frag-boot", null) || j.frag_seq !== cursor) {
					setTimeout(function () {
						if (HC.store.get("frag-cursor", 0) === cursor) {
							readFrags(fragBoot, restart);
						}
					}, 500);
				}
			}
		}, function () {
			if (!live.connected) {
				live.misses++;
				live.retryAt = Date.now() + Math.min(RETRY_MAX_MS, TICK_MS * Math.pow(2, live.misses));
			}
		});
	}

	// Try now, not at the next backed-off retry: the player just turned Live
	// on or came back from the emulator, which is when a script was loaded.
	function wake() {
		live.retryAt = 0;
		tick();
	}

	// Until Live has been switched on or off here, look for a running script
	// every ten seconds and turn Live on when one answers. Local calc only: on
	// the public site every visitor would reach for 127.0.0.1 unasked, and
	// browsers may ask them about "devices on your network" for it. There,
	// nothing is tried until the player presses TURN ON.
	var probeTicks = 0;
	function probe() {
		if (!HC.local || HC.store.setting("liveChosen") || probeTicks++ % 10) {
			return;
		}
		request("/ping", {}, function (j) {
			if (j.bridge === "noir-mgba-bridge" && !HC.store.setting("liveChosen")) {
				HC.store.setting("live", true);
				say("Connected to mGBA. Live is on.", false);
				tick();
			}
		});
	}

	function choose(on) {
		HC.store.setting("liveChosen", true);
		HC.store.setting("live", !!on);
		if (!on) {
			live.connected = false;
		}
		say(on ? "Live is on." : "Live is off.", false);
		if (on) {
			wake();
		}
	}

	function ready() {
		if (!enabled()) {
			say("Turn Live on first.", true);
			return false;
		}
		if (!live.connected) {
			say("Not connected. Load the script in mGBA and keep the game running.", true);
			return false;
		}
		return true;
	}

	var COMMANDS_OFF = "Practice commands are off. Put the line commands = on in a file named " +
		"noir_bridge.cfg next to the script, then load the script again.";
	var TAG_REFUSED = "The game refuses edits during a tag battle. Heal, edge or set a status after it.";

	// Heal, edge and status write to the game: ready, and the script allows it.
	function commandReady() {
		if (!ready()) {
			return false;
		}
		if (!live.commands) {
			say(COMMANDS_OFF, true);
			return false;
		}
		// v16: your party moves between WRAM banks all through a tag battle,
		// so the script refuses edits until it is over (and says so if asked).
		if (tagNow()) {
			say(TAG_REFUSED, true);
			return false;
		}
		return true;
	}

	// ------------------------------------------------------------ commands

	function heal(done) {
		if (!commandReady()) {
			return done && done(false);
		}
		readState(function (ok, s) {
			if (!ok) {
				return done && done(false);
			}
			// The script cannot know base PP; it adds each move's PP Ups itself.
			var pp = [];
			for (var slot = 0; slot < 6; slot++) {
				var m = s.party[slot];
				for (var j = 0; j < 4; j++) {
					var mv = m ? HC.db.movesById.get(m.moves[j]) : null;
					pp.push(mv && mv.pp ? mv.pp : 0);
				}
			}
			request("/heal", { pp: pp.join(",") }, function (r) {
				say("Healed " + r.healed + " Pokemon.", false);
				readState();
				if (done) {
					done(true);
				}
			}, function () {
				if (done) {
					done(false);
				}
			});
		});
	}

	// One exp point short of the next level, from the growth tables.
	function edge(done) {
		if (!commandReady()) {
			return done && done(false);
		}
		readState(function (ok, s) {
			if (!ok) {
				return done && done(false);
			}
			var targets = [];
			s.party.forEach(function (m) {
				var sp = HC.db.speciesByIdx.get(m.species);
				var table = sp && sp.growth && HC.db.growth[sp.growth];
				if (!table || m.level >= 100) {
					return;
				}
				var next = table[m.level + 1];
				if (next > 0) {
					targets.push(m.slot + ":" + (next - 1));
				}
			});
			if (!targets.length) {
				say("EDGE needs growth rates, which data.json does not have.", true);
				return done && done(false);
			}
			request("/edge", { targets: targets.join(",") }, function (r) {
				say((r.slots || targets).length + " Pokemon are one exp from a level.", false);
				readState();
				if (done) {
					done(true);
				}
			}, function () {
				if (done) {
					done(false);
				}
			});
		});
	}

	// Sleep is left out: it is a turn counter, not a flag.
	function status(kind, slot, done) {
		if (!commandReady()) {
			return done && done(false);
		}
		var params = { set: kind };
		if (slot != null) {
			params.slot = slot;
		}
		request("/status", params, function (r) {
			var where = "slot " + (r.slot + 1);
			if (kind === "tox" && !r.toxic_applied) {
				say("Set poison on " + where + ". Bad poison only exists in battle.", true);
			} else {
				say(kind === "none" ? "Cleared " + where + "." : "Set " + kind.toUpperCase() + " on " + where + ".", false);
			}
			readState();
			if (done) {
				done(true);
			}
		}, function () {
			if (done) {
				done(false);
			}
		});
	}

	function sync(done) {
		if (!ready()) {
			return done && done(false);
		}
		readState(function (ok, s) {
			if (ok) {
				say("Synced " + (s.party || []).length + " Pokemon" + (s.battle ? ", in battle." : "."), false);
			}
			if (done) {
				done(ok);
			}
		});
	}

	function boxes(done) {
		if (!ready()) {
			return done && done(false);
		}
		live.boxSig = undefined;
		readBoxes(done);
	}

	// One press at a time per action; a stuck request still ends.
	function run(name, arg, done) {
		var key = name + (arg != null ? ":" + arg : "");
		if (live.busy[key]) {
			return;
		}
		live.busy[key] = true;
		changed();
		var finished = false;
		function end(ok) {
			if (finished) {
				return;
			}
			finished = true;
			delete live.busy[key];
			changed();
			if (done) {
				done(ok);
			}
		}
		setTimeout(function () { end(false); }, 8000);
		var acts = { sync: sync, heal: heal, edge: edge, boxes: boxes };
		if (name === "status") {
			var p = String(arg).split("@");
			status(p[0], p[1] === "" || p[1] == null ? null : Number(p[1]), end);
		} else if (acts[name]) {
			acts[name](end);
		} else {
			end(false);
		}
	}

	function start() {
		if (live.timer) {
			return;
		}
		live.timer = setInterval(tick, TICK_MS);
		tick();
		// Coming back from the emulator is when a script was most likely just
		// loaded, and a hidden tab's timers are slowed, so look at once.
		window.addEventListener("focus", wake);
		window.addEventListener("pagehide", dropFragLease);
		// Another tab logged KOs: a frag sheet on screen here shows them.
		var redraw = null;
		window.addEventListener("storage", function (e) {
			if (e.key !== HC.store.KEY || document.body.getAttribute("data-page") !== "frags" || redraw) {
				return;
			}
			redraw = setTimeout(function () {
				redraw = null;
				HC.router.refresh();
			}, 300);
		});
		document.addEventListener("visibilitychange", function () {
			if (document.visibilityState === "visible") {
				wake();
			}
		});
	}

	// Typed names that work from the browser console.
	window.heal = function () { run("heal"); };
	window.edgeparty = function () { run("edge"); };
	["psn", "tox", "brn", "frz", "par"].forEach(function (k) {
		window[k] = function (slot) { run("status", k + "@" + (slot == null ? "" : slot)); };
	});
	window.clearstatus = function (slot) { run("status", "none@" + (slot == null ? "" : slot)); };

	HC.live = {
		DEFAULT_PORT: DEFAULT_PORT,
		state: live, start: start, tick: tick, choose: choose, run: run, enabled: enabled, port: port,
		on: function (fn) { live.listeners.push(fn); }, statusName: statusName, toMon: toMon, apply: apply,
		readFrags: readFrags, fragReader: fragReader,
		// v16 tag battles: the raw battle.tag of a fresh read, and one party's live rows by key.
		tag: tagNow, tagParty: tagParty, TAG_REFUSED: TAG_REFUSED,
		WANT_VERSION: WANT_VERSION, COMMANDS_OFF: COMMANDS_OFF,
		// The public build sets this to the script players get: {share, sha256}.
		file: null
	};
})(window.HC);
