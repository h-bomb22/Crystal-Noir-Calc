-- Crystal Noir Live Link for mGBA - bridge v18
--
-- Load it in mGBA 0.10 or newer: Tools > Scripting > File > Load script.
--
-- What it does: reads your party, PC boxes and battles from the game running
-- in this mGBA, and hands them to the Crystal Noir calc.
-- Where it listens: 127.0.0.1 port 31124 - this computer only, never your
-- network or the internet. It never opens a connection of its own.
-- Who it answers: the calc on this computer (http://localhost:<port> or
-- http://127.0.0.1:<port>).
-- A request also has to name 127.0.0.1 or localhost and carry the calc's
-- X-Noir-Bridge header, so no other website can read your game or change it.
-- What it writes: the calc's HEAL, EDGE and status buttons write those to your
-- party when you press them. "commands = off" in noir_bridge.cfg next to this
-- file turns them off. It reads noir_bridge.cfg (port, commands) and never
-- writes a file or runs a program.

local BRIDGE_VERSION = 18

local DEFAULT_PORT = 31124

local GATE = {}

GATE.cfg = (function()
	local out = {}
	local okPath, src = pcall(function() return debug.getinfo(1, "S").source end)
	if not (okPath and type(src) == "string" and src:sub(1, 1) == "@") then
		return out
	end
	local cfg = src:sub(2):gsub("[^/\\]*$", "") .. "noir_bridge.cfg"
	local okOpen, fh = pcall(io.open, cfg, "r")
	if not (okOpen and fh) then
		return out
	end
	local n = 0
	for line in fh:lines() do
		n = n + 1
		if n > 100 then break end
		local k, v = line:match("^%s*([%a_]+)%s*=%s*([%w_]+)")
		if k then
			out[k:lower()] = v:lower()
		end
	end
	fh:close()
	return out
end)()

local function configuredPort()
	local function valid(v)
		v = tonumber(v)
		if v and v >= 1024 and v <= 65535 and v == math.floor(v) then
			return v
		end
		return nil
	end
	local okEnv, env = pcall(function() return os.getenv("NOIR_BRIDGE_PORT") end)
	if okEnv and env and env ~= "" then
		if valid(env) then
			return valid(env), "NOIR_BRIDGE_PORT"
		end
		console:log("[Noir] Ignored NOIR_BRIDGE_PORT. Use a number from 1024 to 65535.")
	end
	if GATE.cfg.port then
		if valid(GATE.cfg.port) then
			return valid(GATE.cfg.port), "noir_bridge.cfg"
		end
		console:log("[Noir] Ignored the port in noir_bridge.cfg. Use 1024 to 65535.")
	end
	return DEFAULT_PORT, "default"
end

local PORT, PORT_SOURCE = configuredPort()

GATE.origins = {}
GATE.localOrigins = true
GATE.commandsDefault = true

function GATE.short(err)
	return (tostring(err):gsub("[^%s]*[/\\]([^/\\%s]+%.lua:)", "%1"))
end

GATE.commands = GATE.commandsDefault
if GATE.cfg.commands == "on" or GATE.cfg.commands == "yes" or GATE.cfg.commands == "true" then
	GATE.commands = true
elseif GATE.cfg.commands == "off" or GATE.cfg.commands == "no" or GATE.cfg.commands == "false" then
	GATE.commands = false
end
local POLL_FRAMES = 6
local MAX_EVENTS = 200
local MAX_FRAGS = 1000

local SYM_STAMP = "noir-crystal-layout-1"
local PARTY_STRIDE = 0x30
local MON_TABLE_ENTRIES = 251

-- The PC boxes: 16 boxes of 20 slots. Each box is 0x21 bytes in save bank 1
-- from $ad10: 20 entry numbers, then 3 bytes of
-- flags saying which of the two Pokemon databases each entry is in. The
-- databases are save banks 2 and 3 (file offsets $4000 and $6000), 0x2f
-- bytes a Pokemon. These are the boxes as they stand in play; the copy at
-- $af20, which emi's calc reads from a .sav file, only changes when you save.
local BOX_META_BANK = 1
local BOX_META_BASE = 0xad10
local BOX_STRIDE = 0x21
local BOX_BANKS_OFF = 0x14
local MONS_PER_BOX = 20
local NUM_BOXES = 16
local MONDB_ENTRIES = 174
local SAVEMON_LEN = 47
local POKEDB_PHYSICAL_BANK = { [0] = 2, [1] = 3 }
local POKEDB_BASE = 0xa000
local NUM_POKEMON = 251
-- Crystal's two save check bytes (file offsets $2008 and $2d0f).
local SAVE_CHECK = { { bank = 1, addr = 0xa008, value = 99 }, { bank = 1, addr = 0xad0f, value = 127 } }

-- Where the game keeps things in memory. These are Pokemon Crystal's own
-- addresses, which Crystal Noir's save file layout matches. If a build of
-- the game moves them, put its symbol file next to this script as
-- noir_bridge.sym: every name below that the file has is taken from it.
local SYM = {

	wPartyCount = { bank = 1, addr = 0xdcd7 },
	wPartySpecies = { bank = 1, addr = 0xdcd8 },
	wPartyMon1 = { bank = 1, addr = 0xdcdf },
	wPartyMon2 = { bank = 1, addr = 0xdd0f },
	wPartyMon1Nickname = { bank = 1, addr = 0xde41 },
	wPartyMon1OT = { bank = 1, addr = 0xddff },

	wPlayerName = { bank = 1, addr = 0xd47d },
	wPlayerID = { bank = 1, addr = 0xd47b },
	wGameTimeHours = { bank = 1, addr = 0xd4c4 },
	wMoney = { bank = 1, addr = 0xd84e },
	wJohtoBadges = { bank = 1, addr = 0xd857 },
	wKantoBadges = { bank = 1, addr = 0xd858 },
	wEventFlags = { bank = 1, addr = 0xda72 },
	wPokedexCaught = { bank = 1, addr = 0xde99 },

	wBattleMode = { bank = 1, addr = 0xd22d },
	wBattleType = { bank = 1, addr = 0xd230 },
	wBattleResult = { bank = 1, addr = 0xd0ee },
	wOtherTrainerClass = { bank = 1, addr = 0xd22f },
	wOtherTrainerID = { bank = 1, addr = 0xd231 },
	wCurBattleMon = { bank = 1, addr = 0xd0d4 },
	wCurOTMon = { bank = 0, addr = 0xc663 },
	wBattleParticipantsNotFainted = { bank = 0, addr = 0xc664 },
	wBattleMon = { bank = 0, addr = 0xc62c },
	wEnemyMon = { bank = 1, addr = 0xd206 },
	wOTPartyCount = { bank = 1, addr = 0xd280 },
	wOTPartySpecies = { bank = 1, addr = 0xd281 },
	wOTPartyMon1 = { bank = 1, addr = 0xd288 },
	wPlayerStatLevels = { bank = 0, addr = 0xc6cc },
	wEnemyStatLevels = { bank = 0, addr = 0xc6d4 },
	wPlayerSubStatus1 = { bank = 0, addr = 0xc668 },
	wPlayerSubStatus5 = { bank = 0, addr = 0xc66c },
	wEnemySubStatus1 = { bank = 0, addr = 0xc66d },
	wPlayerToxicCount = { bank = 0, addr = 0xc674 },
	wPlayerPerishCount = { bank = 0, addr = 0xc677 },
	wEnemyPerishCount = { bank = 0, addr = 0xc67f },
	wBattleWeather = { bank = 0, addr = 0xc70a },
	wPlayerScreens = { bank = 0, addr = 0xc6ff },
	wEnemyScreens = { bank = 0, addr = 0xc700 },
	wPlayerTurnsTaken = { bank = 0, addr = 0xc6dd },
	wEnemyTurnsTaken = { bank = 0, addr = 0xc6dc },
}

-- noir_bridge.sym, if it is there: lines of "BB:AAAA Name" as rgbds writes
-- them. Other spellings pokecrystal has used for a name are tried too.
GATE.symFile = (function()
	local alias = {
		wPartyMon1Nickname = { "wPartyMonNicknames", "wPartyMonNickname", "wPartyMon1Nickname" },
		wPartyMon1OT = { "wPartyMonOTs", "wPartyMonOT", "wPartyMon1OT" },
	}
	local okPath, src = pcall(function() return debug.getinfo(1, "S").source end)
	if not (okPath and type(src) == "string" and src:sub(1, 1) == "@") then
		return false
	end
	local okOpen, fh = pcall(io.open, src:sub(2):gsub("[^/\\]*$", "") .. "noir_bridge.sym", "r")
	if not (okOpen and fh) then
		return false
	end
	local found = {}
	for line in fh:lines() do
		local bank, addr, name = line:match("^%s*(%x%x):(%x%x%x%x)%s+([%w_%.]+)")
		if name then
			found[name] = { bank = tonumber(bank, 16), addr = tonumber(addr, 16) }
		end
	end
	fh:close()
	local n = 0
	for key in pairs(SYM) do
		for _, name in ipairs(alias[key] or { key }) do
			local hit = found[name]
			if hit and hit.addr >= 0xc000 and hit.addr <= 0xdfff then
				SYM[key] = { bank = hit.addr >= 0xd000 and hit.bank or 0, addr = hit.addr }
				n = n + 1
				break
			end
		end
	end
	GATE.symCount = n
	return n > 0
end)()

local MON_SPECIES   = 0x00
local MON_ITEM      = 0x01
local MON_MOVES     = 0x02
local MON_ID        = 0x06
local MON_EXP       = 0x08
local MON_DVS       = 0x15
local MON_PP        = 0x17
local MON_HAPPINESS = 0x1b
local MON_CAUGHTLEVEL = 0x1d
local MON_CAUGHTLOC = 0x1e
local MON_LEVEL     = 0x1f
local MON_STATUS    = 0x20
local MON_HP        = 0x22
local MON_MAXHP     = 0x24
local MON_ATK       = 0x26

local BAT_SPECIES = 0x00
local BAT_ITEM    = 0x01
local BAT_MOVES   = 0x02
local BAT_DVS     = 0x06
local BAT_PP      = 0x08
local BAT_LEVEL   = 0x0d
local BAT_STATUS  = 0x0e
local BAT_HP      = 0x10
local BAT_MAXHP   = 0x12
local BAT_TYPE1   = 0x1e

local ST_PSN = 0x08
local ST_BRN = 0x10
local ST_FRZ = 0x20
local ST_PAR = 0x40
local SUBSTATUS_TOXIC = 0x01

local STATUS_BITS = {
	psn = ST_PSN, brn = ST_BRN, frz = ST_FRZ, par = ST_PAR,
	tox = ST_PSN,
	none = 0, clear = 0,
}

local SVBK = 0xff70
local PARTY_LENGTH = 6
local NAME_LENGTH = 11

local function withBank(bank, fn)
	local raw = emu:read8(SVBK)
	local cur = raw & 0x07
	if cur == 0 then cur = 1 end
	local swap = bank > 0 and bank ~= cur
	if swap then emu:write8(SVBK, bank) end
	local ok, res = pcall(fn)
	if swap then emu:write8(SVBK, raw) end
	if not ok then error(res, 0) end
	return res
end

local function readBlock(sym, offset, len)
	local addr = sym.addr + (offset or 0)
	local bank = (addr >= 0xd000) and sym.bank or 0
	return withBank(bank, function()
		local out = {}
		for i = 1, len do
			out[i] = emu:read8(addr + i - 1)
		end
		return out
	end)
end

local function read8(sym, offset)
	return readBlock(sym, offset, 1)[1]
end

local function write8(sym, offset, value)
	local addr = sym.addr + (offset or 0)
	local bank = (addr >= 0xd000) and sym.bank or 0
	withBank(bank, function()
		emu:write8(addr, value & 0xff)
	end)
end

local function be(bytes, at, len)
	local v = 0
	for i = 0, len - 1 do
		v = (v << 8) | bytes[at + i]
	end
	return v
end

-- A species byte is the species number (data.json's "pokedex"). $fe and
-- $ff are an egg and the end of a list.
local function speciesFromHandle(h)
	if h >= 0xfe then
		return 0xff00 + h
	end
	if h == 0 or h > NUM_POKEMON then
		return 0
	end
	return h
end

local CHARMAP = {}
do
	local function fill(from, to, first)
		for i = 0, to - from do
			CHARMAP[from + i] = string.char(first + i)
		end
	end
	fill(0x80, 0x99, string.byte("A"))
	fill(0xa0, 0xb9, string.byte("a"))
	fill(0xf6, 0xff, string.byte("0"))
	CHARMAP[0x7f] = " "
	CHARMAP[0x9a] = "("
	CHARMAP[0x9b] = ")"
	CHARMAP[0x9c] = ":"
	CHARMAP[0x9d] = ";"
	CHARMAP[0x9e] = "["
	CHARMAP[0x9f] = "]"
	CHARMAP[0xe0] = "'"
	CHARMAP[0xe3] = "-"
	CHARMAP[0xe6] = "?"
	CHARMAP[0xe7] = "!"
	CHARMAP[0xe8] = "."
	CHARMAP[0xe9] = "&"

	CHARMAP[0xea] = "\195\169"
	CHARMAP[0xef] = "\226\153\130"
	CHARMAP[0xf3] = "/"
	CHARMAP[0xf4] = ","
	CHARMAP[0xf5] = "\226\153\128"

	local contractions = { "'d", "'l", "'m", "'r", "'s", "'t", "'v" }
	for i, s in ipairs(contractions) do
		CHARMAP[0xd0 + i - 1] = s
	end
end

local function decodeName(bytes)
	local out = {}
	for i = 1, #bytes do
		local b = bytes[i]
		if b == 0x50 or b == 0x00 then
			break
		end
		out[#out + 1] = CHARMAP[b] or ""
	end
	return (table.concat(out):gsub("%s+$", ""))
end

local BOX_CHAR_UNMAP = { [0x46] = 0x7f, [0x47] = 0x50, [0x48] = 0x00 }

local function decodeBoxName(bytes)
	local plain = {}
	for i = 1, #bytes do
		local b = bytes[i] & 0x7f
		plain[i] = BOX_CHAR_UNMAP[b] or (b | 0x80)
	end
	return decodeName(plain)
end

local function jint(n)
	return string.format("%d", math.floor(n or 0))
end

local function jstr(s)
	local out = tostring(s):gsub('[%c"\\]', function(c)
		if c == '"' then return '\\"' end
		if c == "\\" then return "\\\\" end
		if c == "\n" then return "\\n" end
		if c == "\r" then return "\\r" end
		if c == "\t" then return "\\t" end
		return string.format("\\u%04x", string.byte(c))
	end)
	return '"' .. out .. '"'
end

local function jbool(v)
	return v and "true" or "false"
end

local function jarr(items)
	return "[" .. table.concat(items, ",") .. "]"
end

local function jobj(pairs_)
	local parts = {}
	for _, kv in ipairs(pairs_) do
		parts[#parts + 1] = jstr(kv[1]) .. ":" .. kv[2]
	end
	return "{" .. table.concat(parts, ",") .. "}"
end

local function jints(list)
	local out = {}
	for i = 1, #list do out[i] = jint(list[i]) end
	return jarr(out)
end

local function partyCount()
	local n = read8(SYM.wPartyCount)
	if n > PARTY_LENGTH then return 0 end
	return n
end

local function readPartyMon(slot)
	local sym = { bank = SYM.wPartyMon1.bank,
	              addr = SYM.wPartyMon1.addr + slot * PARTY_STRIDE }
	local b = readBlock(sym, 0, PARTY_STRIDE)
	local nick = { bank = SYM.wPartyMon1Nickname.bank,
	               addr = SYM.wPartyMon1Nickname.addr + slot * NAME_LENGTH }
	local ot = { bank = SYM.wPartyMon1OT.bank,
	             addr = SYM.wPartyMon1OT.addr + slot * NAME_LENGTH }

	local moves, pp = {}, {}
	for i = 0, 3 do
		moves[i + 1] = b[1 + MON_MOVES + i]
		pp[i + 1] = b[1 + MON_PP + i]
	end
	local dv1, dv2 = b[1 + MON_DVS], b[1 + MON_DVS + 1]
	local atk = (dv1 >> 4) & 0x0f
	local def = dv1 & 0x0f
	local spe = (dv2 >> 4) & 0x0f
	local spc = dv2 & 0x0f
	local hpdv = ((atk & 1) << 3) | ((def & 1) << 2) | ((spe & 1) << 1) | (spc & 1)

	local stats = {}
	for i = 0, 4 do
		stats[i + 1] = be(b, 1 + MON_ATK + i * 2, 2)
	end

	return jobj({
		{ "slot", jint(slot) },
		{ "species", jint(speciesFromHandle(b[1 + MON_SPECIES])) },
		{ "handle", jint(b[1 + MON_SPECIES]) },
		{ "nickname", jstr(decodeName(readBlock(nick, 0, NAME_LENGTH))) },
		{ "ot", jstr(decodeName(readBlock(ot, 0, NAME_LENGTH))) },
		{ "level", jint(b[1 + MON_LEVEL]) },
		{ "exp", jint(be(b, 1 + MON_EXP, 3)) },
		{ "item", jint(b[1 + MON_ITEM]) },
		{ "moves", jints(moves) },
		{ "pp", jints(pp) },
		{ "dvs", jobj({ { "hp", jint(hpdv) }, { "atk", jint(atk) },
		                { "def", jint(def) }, { "spa", jint(spc) },
		                { "spd", jint(spc) }, { "spe", jint(spe) } }) },
		{ "hp", jint(be(b, 1 + MON_HP, 2)) },
		{ "maxhp", jint(be(b, 1 + MON_MAXHP, 2)) },
		{ "stats", jobj({ { "atk", jint(stats[1]) }, { "def", jint(stats[2]) },
		                  { "spe", jint(stats[3]) }, { "spa", jint(stats[4]) },
		                  { "spd", jint(stats[5]) } }) },
		{ "status", jint(b[1 + MON_STATUS]) },
		{ "happiness", jint(b[1 + MON_HAPPINESS]) },
		{ "caught", jint(b[1 + MON_CAUGHTLOC] & 0x7f) },
		{ "caught_level", jint(b[1 + MON_CAUGHTLEVEL] & 0x3f) },
		{ "ot_id", jint(be(b, 1 + MON_ID, 2)) },

		{ "egg", jbool(read8({ bank = SYM.wPartySpecies.bank, addr = SYM.wPartySpecies.addr + slot }) == 0xfe) },
	})
end

local function dexCaught()
	local bytes = readBlock(SYM.wPokedexCaught, 0, (NUM_POKEMON + 7) // 8)
	local out = {}
	for i = 0, NUM_POKEMON - 1 do
		if (bytes[1 + (i >> 3)] >> (i & 7)) & 1 == 1 then
			out[#out + 1] = i + 1
		end
	end
	return out
end

local function readBattleMon(sym)
	local b = readBlock(sym, 0, 0x20)
	local moves, pp = {}, {}
	for i = 0, 3 do
		moves[i + 1] = b[1 + BAT_MOVES + i]
		pp[i + 1] = b[1 + BAT_PP + i]
	end
	return jobj({
		{ "species", jint(speciesFromHandle(b[1 + BAT_SPECIES])) },
		{ "level", jint(b[1 + BAT_LEVEL]) },
		{ "item", jint(b[1 + BAT_ITEM]) },
		{ "moves", jints(moves) },
		{ "pp", jints(pp) },
		{ "hp", jint(be(b, 1 + BAT_HP, 2)) },
		{ "maxhp", jint(be(b, 1 + BAT_MAXHP, 2)) },
		{ "status", jint(b[1 + BAT_STATUS]) },
		{ "types", jints({ b[1 + BAT_TYPE1], b[1 + BAT_TYPE1 + 1] }) },
	})
end

local function readStages(sym)
	local b = readBlock(sym, 0, 7)
	local out = {}
	for i = 1, 7 do out[i] = b[i] - 7 end
	return jints(out)
end

GATE.battleSettled = function()
	for _, sym in ipairs({ SYM.wPlayerStatLevels, SYM.wEnemyStatLevels }) do
		for _, level in ipairs(readBlock(sym, 0, 7)) do
			if level < 1 or level > 13 then
				return false
			end
		end
	end
	return true
end

local function readBattle()
	local mode = read8(SYM.wBattleMode)
	if mode == 0 or not GATE.battleSettled() then
		return "null", 0
	end
	local otCount = read8(SYM.wOTPartyCount)
	if otCount > PARTY_LENGTH then otCount = 0 end
	local enemyParty = {}
	for i = 0, otCount - 1 do
		local sym = { bank = SYM.wOTPartyMon1.bank,
		              addr = SYM.wOTPartyMon1.addr + i * PARTY_STRIDE }
		local b = readBlock(sym, 0, PARTY_STRIDE)
		enemyParty[#enemyParty + 1] = jobj({
			{ "slot", jint(i) },
			{ "species", jint(speciesFromHandle(b[1 + MON_SPECIES])) },
			{ "level", jint(b[1 + MON_LEVEL]) },
			{ "hp", jint(be(b, 1 + MON_HP, 2)) },
			{ "maxhp", jint(be(b, 1 + MON_MAXHP, 2)) },
			{ "status", jint(b[1 + MON_STATUS]) },
		})
	end
	return jobj({
		{ "mode", jint(mode) },
		{ "type", jint(read8(SYM.wBattleType)) },
		{ "trainer_class", jint(read8(SYM.wOtherTrainerClass)) },
		{ "trainer_id", jint(read8(SYM.wOtherTrainerID)) },
		{ "level_cap", jint(0) },
		{ "enforce_level_cap", jint(0) },
		{ "cur_party_mon", jint(read8(SYM.wCurBattleMon)) },
		{ "cur_enemy_mon", jint(read8(SYM.wCurOTMon)) },
		{ "participants", jint(read8(SYM.wBattleParticipantsNotFainted)) },
		{ "player", readBattleMon(SYM.wBattleMon) },
		{ "enemy", readBattleMon(SYM.wEnemyMon) },
		{ "enemy_party", jarr(enemyParty) },
		{ "player_stages", readStages(SYM.wPlayerStatLevels) },
		{ "enemy_stages", readStages(SYM.wEnemyStatLevels) },
		{ "player_substatus5", jint(read8(SYM.wPlayerSubStatus5)) },

		{ "player_substatus", jints(readBlock(SYM.wPlayerSubStatus1, 0, 5)) },
		{ "enemy_substatus", jints(readBlock(SYM.wEnemySubStatus1, 0, 5)) },
		{ "perish", jints({ read8(SYM.wPlayerPerishCount), read8(SYM.wEnemyPerishCount) }) },
		{ "toxic_count", jint(read8(SYM.wPlayerToxicCount)) },
		{ "weather", jint(read8(SYM.wBattleWeather)) },
		{ "player_screens", jint(read8(SYM.wPlayerScreens)) },
		{ "enemy_screens", jint(read8(SYM.wEnemyScreens)) },
		{ "turns", jints({ read8(SYM.wPlayerTurnsTaken),
		                   read8(SYM.wEnemyTurnsTaken) }) },
	}), mode
end

-- Which starter was picked is an event flag whose number is not known for
-- Crystal Noir; the calc asks you instead (Settings > Starter).
local function starterName()
	return nil
end

local function gauntletDone()
	return false
end

local function badgeCount()
	local n = 0
	local mask = read8(SYM.wJohtoBadges) | (read8(SYM.wKantoBadges) << 8)
	for _ = 1, 16 do
		if mask & 1 == 1 then n = n + 1 end
		mask = mask >> 1
	end
	return n
end

local SRAM_BANK_SIZE = 0x2000
local RAMG = 0x0000
local RAMB = 0x4000
local RAMG_SRAM_ENABLE = 0x0a
local RAMG_SRAM_DISABLE = 0x00

local function sramDomain()
	local okCall, dom = pcall(function()
		return emu.memory and emu.memory.sram
	end)
	if not okCall then
		return nil
	end
	return dom
end

-- mGBA shows save memory only while the game has it switched on, which is
-- rare. The rest of the time the script switches it on itself, which is only
-- safe while the game idles in DelayFrame's wait loop. The loop is found by its
-- code, so a build that moves it still works: halt / nop /
-- ld a, [wVBlankOccurred] / and a / jr nz, halt / ret.
local IDLE_LOOP = { 0x76, 0x00, 0xfa, false, false, 0xa7, 0x20, 0xf8, 0xc9 }
local idleAt, idleRom = nil, nil

local function findIdleLoop()
	for addr = 0x150, 0x3ff0 do
		local hit = true
		for i, want in ipairs(IDLE_LOOP) do
			if want and emu:read8(addr + i - 1) ~= want then
				hit = false
				break
			end
		end
		if hit then
			return addr
		end
	end
	return nil
end

local function cpuIdle()
	local okCall, pc = pcall(function() return emu:readRegister("pc") & 0xffff end)
	if not okCall or type(pc) ~= "number" then
		return false
	end
	GATE.lastPc = pc
	local rom = (emu:read8(0x14e) << 8) | emu:read8(0x14f)
	if rom ~= idleRom then
		idleAt, idleRom = findIdleLoop(), rom
	end
	return idleAt ~= nil and pc >= idleAt and pc < idleAt + #IDLE_LOOP
end

local sramMode = nil
local sramBusBank = nil

local function domainRead(bank, addr)
	return sramDomain():read8(bank * SRAM_BANK_SIZE + (addr - 0xa000))
end

local function readSRAM(bank, addr, len)
	local out = {}
	if sramMode == "domain" then
		local dom = sramDomain()
		local base = bank * SRAM_BANK_SIZE + (addr - 0xa000)
		for i = 1, len do
			out[i] = dom:read8(base + i - 1)
		end
	elseif sramMode == "bus" then
		if sramBusBank ~= bank then
			emu:write8(RAMB, bank)
			sramBusBank = bank
		end
		for i = 1, len do
			out[i] = emu:read8(addr + i - 1)
		end
	else
		error("readSRAM outside withSRAM", 0)
	end
	return out
end

local function saveCheckOk()
	for _, c in ipairs(SAVE_CHECK) do
		if readSRAM(c.bank, c.addr, 1)[1] ~= c.value then
			return false
		end
	end
	return true
end

local function withSRAM(fn)
	local dom = sramDomain()
	local open = false
	if dom then
		open = true
		for _, c in ipairs(SAVE_CHECK) do
			if domainRead(c.bank, c.addr) ~= c.value then
				open = false
			end
		end
	end
	if open then
		sramMode = "domain"
	elseif cpuIdle() then
		sramMode = "bus"
		sramBusBank = nil
		emu:write8(RAMG, RAMG_SRAM_ENABLE)
	else
		return false, "busy"
	end
	local okCall, res = pcall(function()

		if not saveCheckOk() and partyCount() == 0 then
			return nil
		end
		return fn()
	end)
	if sramMode == "bus" then
		emu:write8(RAMG, RAMG_SRAM_DISABLE)
	end
	sramMode, sramBusBank = nil, nil
	if not okCall then
		error(res, 0)
	end
	if res == nil then
		return false, "nosave"
	end
	return true, res
end

local lastBoxSig = nil
local frameTick = 0
local calcSeenFrame = nil

local function boxSignature()
	local okRead, sig = withSRAM(function()
		local b = readSRAM(BOX_META_BANK, BOX_META_BASE, NUM_BOXES * BOX_STRIDE)
		local h = 0
		for i = 1, #b do
			h = (h * 31 + b[i]) & 0x3fffffff
		end
		return h
	end)
	if okRead then
		lastBoxSig = sig
	elseif sig == "nosave" then
		lastBoxSig = 0
	end
	return lastBoxSig
end

local SM_SPECIES    = 0
local SM_ITEM       = 1
local SM_MOVES      = 2
local SM_ID         = 6
local SM_EXP        = 8
local SM_DVS        = 21
local SM_HAPPINESS  = 24
local SM_CAUGHTLEVEL = 26
local SM_CAUGHTLOC  = 27
local SM_LEVEL      = 28
local SM_NICKNAME   = 30
local SM_OT         = 40

local SM_SPECIES_HIGH_F = 7
local SM_IS_EGG_F       = 5

local function readBoxMeta(box)
	local b = readSRAM(BOX_META_BANK, BOX_META_BASE + (box - 1) * BOX_STRIDE, BOX_STRIDE)
	local out = {}
	for slot = 1, MONS_PER_BOX do
		local entry = b[slot]
		local bit = 0
		if entry ~= 0 then
			local byteIdx = (slot - 1) >> 3
			local mask = 1 << ((slot - 1) & 7)
			bit = (b[BOX_BANKS_OFF + byteIdx + 1] & mask) ~= 0 and 1 or 0
		end
		out[slot] = { entry = entry, bank = bit }
	end
	return out
end

local function readBoxMon(entry, bankFlag)
	if entry == 0 then
		return nil, nil
	end

	if entry > MONDB_ENTRIES then
		return nil, "entry"
	end
	local bank = POKEDB_PHYSICAL_BANK[bankFlag]
	local b = readSRAM(bank, POKEDB_BASE + (entry - 1) * SAVEMON_LEN, SAVEMON_LEN)
	local species
	-- An egg is marked in the byte after the level.
	local egg = b[SM_LEVEL + 2] == 0xfd
	if egg then
		species = 0xfffe
	else
		species = b[SM_SPECIES + 1]
		if species < 1 or species > NUM_POKEMON then
			return nil, "species"
		end
	end
	local level = b[SM_LEVEL + 1]
	if not egg and (level < 1 or level > 100) then
		return nil, "level"
	end
	local moves = {}
	for i = 0, 3 do
		moves[i + 1] = b[SM_MOVES + 1 + i]
	end
	local dv1, dv2 = b[SM_DVS + 1], b[SM_DVS + 2]
	local atk = (dv1 >> 4) & 0x0f
	local def = dv1 & 0x0f
	local spe = (dv2 >> 4) & 0x0f
	local spc = dv2 & 0x0f
	local hpdv = ((atk & 1) << 3) | ((def & 1) << 2) | ((spe & 1) << 1) | (spc & 1)
	local nick = {}
	for i = 1, 10 do nick[i] = b[SM_NICKNAME + i] end
	local ot = {}
	for i = 1, 7 do ot[i] = b[SM_OT + i] end
	return jobj({
		{ "species", jint(species) },
		{ "nickname", jstr(decodeBoxName(nick)) },
		{ "ot", jstr(decodeBoxName(ot)) },
		{ "level", jint(level) },
		{ "item", jint(b[SM_ITEM + 1]) },
		{ "moves", jints(moves) },
		{ "dvs", jobj({ { "hp", jint(hpdv) }, { "atk", jint(atk) },
		                { "def", jint(def) }, { "spa", jint(spc) },
		                { "spd", jint(spc) }, { "spe", jint(spe) } }) },
		{ "happiness", jint(b[SM_HAPPINESS + 1]) },
		{ "caught", jint(b[SM_CAUGHTLOC + 1] & 0x7f) },
		{ "caught_level", jint(b[SM_CAUGHTLEVEL + 1] & 0x3f) },
		{ "ot_id", jint((b[SM_ID + 1] << 8) | b[SM_ID + 2]) },
	}), nil
end

local function readBox(box, seen)
	local meta = readBoxMeta(box)
	local mons, bad = {}, 0
	for slot = 1, MONS_PER_BOX do
		local m = meta[slot]
		local key = m.bank * 256 + m.entry
		if m.entry ~= 0 and seen[key] then
			bad = bad + 1
		else
			local mon, why = readBoxMon(m.entry, m.bank)
			if mon then
				seen[key] = true
				mons[#mons + 1] = jobj({ { "slot", jint(slot - 1) }, { "mon", mon } })
			elseif why then
				bad = bad + 1
			end
		end
	end
	return jobj({ { "box", jint(box) }, { "mons", jarr(mons) }, { "bad_slots", jint(bad) } }), bad
end

local function partyMonSym(slot)
	return { bank = SYM.wPartyMon1.bank,
	         addr = SYM.wPartyMon1.addr + slot * PARTY_STRIDE }
end

local function activeSlot()
	if read8(SYM.wBattleMode) == 0 then
		return nil
	end
	return read8(SYM.wCurBattleMon)
end

local function setStatus(slot, key)
	local bits = STATUS_BITS[key]
	if bits == nil then
		return nil, "unknown status '" .. tostring(key) .. "'"
	end
	local n = partyCount()
	if slot < 0 or slot >= n then
		return nil, "slot out of range"
	end
	write8(partyMonSym(slot), MON_STATUS, bits)

	local active = activeSlot()
	if active == slot then
		write8(SYM.wBattleMon, BAT_STATUS, bits)

		local sub = read8(SYM.wPlayerSubStatus5)
		if key == "tox" then
			write8(SYM.wPlayerSubStatus5, 0, sub | SUBSTATUS_TOXIC)
			write8(SYM.wPlayerToxicCount, 0, 0)
		else
			write8(SYM.wPlayerSubStatus5, 0, sub & (~SUBSTATUS_TOXIC & 0xff))
			write8(SYM.wPlayerToxicCount, 0, 0)
		end
	end
	return true
end

local function healParty(basePP)
	local n = partyCount()
	local active = activeSlot()
	local healed = 0
	for slot = 0, n - 1 do
		local sym = partyMonSym(slot)
		local b = readBlock(sym, 0, PARTY_STRIDE)
		local maxhp = be(b, 1 + MON_MAXHP, 2)

		local hp = be(b, 1 + MON_HP, 2)
		if active == slot then
			hp = be(readBlock(SYM.wBattleMon, BAT_HP, 2), 1, 2)
		end
		if hp > 0 then
			healed = healed + 1
			write8(sym, MON_HP, (maxhp >> 8) & 0xff)
			write8(sym, MON_HP + 1, maxhp & 0xff)
			write8(sym, MON_STATUS, 0)
			for m = 0, 3 do
				local base = basePP and basePP[slot * 4 + m + 1]
				if base and base > 0 and b[1 + MON_MOVES + m] ~= 0 then
					local stored = b[1 + MON_PP + m]
					local ups = (stored >> 6) & 0x03
					local full = base + (base // 5) * ups
					if full > 63 then full = 63 end
					write8(sym, MON_PP + m, (ups << 6) | full)
				end
			end
			if active == slot then
				write8(SYM.wBattleMon, BAT_HP, (maxhp >> 8) & 0xff)
				write8(SYM.wBattleMon, BAT_HP + 1, maxhp & 0xff)
				write8(SYM.wBattleMon, BAT_STATUS, 0)
				for m = 0, 3 do
					local base = basePP and basePP[slot * 4 + m + 1]
					if base and base > 0 then
						local stored = read8(SYM.wBattleMon, BAT_PP + m)
						local ups = (stored >> 6) & 0x03
						local full = base + (base // 5) * ups
						if full > 63 then full = 63 end
						write8(SYM.wBattleMon, BAT_PP + m, (ups << 6) | full)
					end
				end
				local sub = read8(SYM.wPlayerSubStatus5)
				write8(SYM.wPlayerSubStatus5, 0, sub & (~SUBSTATUS_TOXIC & 0xff))
				write8(SYM.wPlayerToxicCount, 0, 0)
			end
		end
	end
	return healed
end

local function setExp(slot, value)
	local n = partyCount()
	if slot < 0 or slot >= n then
		return nil, "slot out of range"
	end
	if value < 0 then value = 0 end
	if value > 0xffffff then value = 0xffffff end
	local sym = partyMonSym(slot)
	write8(sym, MON_EXP, (value >> 16) & 0xff)
	write8(sym, MON_EXP + 1, (value >> 8) & 0xff)
	write8(sym, MON_EXP + 2, value & 0xff)
	return true
end

local events = {}
local eventSeq = 0
local fight = nil
local lastMode = 0

local function pushEvent(rec)
	eventSeq = eventSeq + 1
	rec.seq = eventSeq
	events[#events + 1] = rec
	while #events > MAX_EVENTS do
		table.remove(events, 1)
	end
end

local function noteSendOut(slot)
	if not fight or slot == nil or slot >= PARTY_LENGTH then
		return
	end
	local order = fight.order
	if order[#order] == slot then
		return
	end

	for _, s in ipairs(order) do
		if s == slot then return end
	end
	order[#order + 1] = slot
	local sym = partyMonSym(slot)
	fight.species[#fight.species + 1] =
		speciesFromHandle(read8(sym, MON_SPECIES))
end

local function beginFight()
	fight = {
		trainer_class = read8(SYM.wOtherTrainerClass),
		trainer_id = read8(SYM.wOtherTrainerID),
		level_cap = 0,
		enforce_level_cap = 0,
		badges = badgeCount(),
		order = {},
		species = {},
	}
	noteSendOut(read8(SYM.wCurBattleMon))
end

local function endFight()
	if not fight then
		return
	end
	local raw = read8(SYM.wBattleResult)
	local result = raw & 0x3f

	if result == 0 and #fight.species > 0 then
		fight.result = result
		fight.participants = read8(SYM.wBattleParticipantsNotFainted)
		pushEvent(fight)
	end
	fight = nil
end

local koWatch = nil
local frags = {}
local fragSeq = 0

GATE.played = function()
	local t = readBlock(SYM.wGameTimeHours, 0, 4)
	return be(t, 1, 2) * 3600 + t[3] * 60 + t[4]
end

-- Which load of this script the KO seqs belong to (v15). Picked once: the
-- wall clock when the Lua has one, mixed with Lua 5.4's randomly seeded
-- generator, so two loads in the same second still differ. Kept in GATE: no
-- new locals (the file is near Lua's 200-local limit).
do
	local okClock, t = pcall(function() return os.time() end)
	local okRand, r = pcall(function() return math.random(1, 0xfffff) end)
	GATE.fragBoot = (((okClock and t) or 0) % 0x7ff) * 0x100000 + ((okRand and r) or 1)
end

local function pushFrag(rec)
	fragSeq = fragSeq + 1
	rec.seq = fragSeq
	frags[#frags + 1] = rec
	while #frags > MAX_FRAGS do
		table.remove(frags, 1)
	end
end

local function killerIdentity(slot)
	if slot == nil or slot >= PARTY_LENGTH or slot >= partyCount() then
		return nil
	end
	local sym = partyMonSym(slot)
	local nick = { bank = SYM.wPartyMon1Nickname.bank,
	               addr = SYM.wPartyMon1Nickname.addr + slot * NAME_LENGTH }
	return {
		slot = slot,
		species = speciesFromHandle(read8(sym, MON_SPECIES)),
		nickname = decodeName(readBlock(nick, 0, NAME_LENGTH)),
		caught = read8(sym, MON_CAUGHTLOC) & 0x7f,
	}
end

local function watchKos(mode)

	local idx = (mode == 2) and read8(SYM.wCurOTMon) or 0
	local b = readBlock(SYM.wEnemyMon, 0, 0x20)
	local hp = be(b, 1 + BAT_HP, 2)
	local species = speciesFromHandle(b[1 + BAT_SPECIES])

	if not koWatch or koWatch.idx ~= idx or koWatch.species ~= species then
		koWatch = { idx = idx, species = species, hp = hp, armed = hp > 0 }
		return
	end

	if koWatch.armed and koWatch.hp > 0 and hp == 0 then
		local killer = killerIdentity(read8(SYM.wCurBattleMon))
		if not killer then
			-- wCurBattleMon read past the party on this poll: try again on the next.
			return
		end
		pushFrag({
			killer_slot = killer.slot,
			killer_species = killer.species,
			killer_nickname = killer.nickname,
			killer_caught = killer.caught,
			victim_species = species,
			victim_level = b[1 + BAT_LEVEL],
			enemy_slot = idx,
			badges = badgeCount(),
			played = GATE.played(),
			gauntlet_done = gauntletDone(),

			wild = mode ~= 2,
			trainer_class = mode == 2 and read8(SYM.wOtherTrainerClass) or 0,
			trainer_id = mode == 2 and read8(SYM.wOtherTrainerID) or 0,
		})
		koWatch.armed = false
	end

	koWatch.hp = hp
	if hp > 0 then
		koWatch.armed = true
	end
end

local function encodeFrag(rec)
	return jobj({
		{ "seq", jint(rec.seq) },
		{ "killer_slot", jint(rec.killer_slot) },
		{ "killer_species", jint(rec.killer_species) },
		{ "killer_nickname", jstr(rec.killer_nickname) },
		{ "killer_caught", jint(rec.killer_caught) },
		{ "victim_species", jint(rec.victim_species) },
		{ "victim_level", jint(rec.victim_level) },
		{ "enemy_slot", jint(rec.enemy_slot) },
		{ "badges", jint(rec.badges) },
		{ "played", jint(rec.played) },
		{ "gauntlet_done", jbool(rec.gauntlet_done) },
		{ "wild", jbool(rec.wild) },
		{ "trainer_class", jint(rec.trainer_class) },
		{ "trainer_id", jint(rec.trainer_id) },
	})
end

local function onFrame()
	frameTick = frameTick + 1
	if frameTick % POLL_FRAMES ~= 0 then
		return
	end
	local ok, mode = pcall(read8, SYM.wBattleMode)
	if not ok then
		return
	end

	if mode == 2 and lastMode ~= 2 then
		pcall(beginFight)
	elseif mode ~= 2 and lastMode == 2 then
		pcall(endFight)
	elseif mode == 2 and fight then
		pcall(function() noteSendOut(read8(SYM.wCurBattleMon)) end)
	end

	if mode ~= 0 then
		pcall(watchKos, mode)
	else
		koWatch = nil
	end
	lastMode = mode
end

local function encodeEvent(rec)
	return jobj({
		{ "seq", jint(rec.seq) },
		{ "trainer_class", jint(rec.trainer_class) },
		{ "trainer_id", jint(rec.trainer_id) },
		{ "level_cap", jint(rec.level_cap) },
		{ "badges", jint(rec.badges) },
		{ "pokemon", jints(rec.species) },
		{ "slots", jints(rec.order) },
		{ "participants", jint(rec.participants or 0) },
	})
end

local function romIdentity()
	local title = {}
	for i = 0x134, 0x142 do
		local c = emu:read8(i)
		if c == 0 then break end
		if c >= 0x20 and c < 0x7f then
			title[#title + 1] = string.char(c)
		end
	end
	local checksum = (emu:read8(0x14e) << 8) | emu:read8(0x14f)
	return table.concat(title), emu:read8(0x14c), checksum
end

local function parseQuery(qs)
	local out, n = {}, 0
	for k, v in string.gmatch(qs or "", "([^&=?]+)=([^&]*)") do
		n = n + 1
		if n > 16 then break end
		if k:match("^[%w_]+$") and #k <= 16 then
			out[k] = (v:gsub("%%(%x%x)", function(h)
				return string.char(tonumber(h, 16))
			end))
		end
	end
	return out
end

local function int(v, lo, hi)
	v = tonumber(v)
	if v == nil or v ~= math.floor(v) or v < lo or v > hi then
		return nil
	end
	return math.tointeger(v) or v
end

local function numberList(s, most, lo, hi)
	local out = {}
	if not s then return nil end
	for tok in string.gmatch(s, "[^,]+") do
		local v = int(tok, lo, hi)
		if v == nil or #out >= most then
			return nil
		end
		out[#out + 1] = v
	end
	return out
end

local function ok(body)
	return 200, body
end

local function bad(msg)
	return 400, jobj({ { "ok", jbool(false) }, { "error", jstr(msg) } })
end

local routes = {}

local function stateSignature()
	local h = 0
	local function mix(bytes)
		for i = 1, #bytes do
			h = (h * 31 + bytes[i]) & 0x3fffffff
		end
	end
	local n = partyCount()
	mix({ n, read8(SYM.wJohtoBadges), read8(SYM.wKantoBadges), read8(SYM.wBattleMode) })
	if n > 0 then
		mix(readBlock(SYM.wPartyMon1, 0, n * PARTY_STRIDE))
		mix(readBlock(SYM.wPartySpecies, 0, n))
	end
	mix(readBlock(SYM.wPokedexCaught, 0, (NUM_POKEMON + 7) // 8))
	if read8(SYM.wBattleMode) ~= 0 then
		mix(readBlock(SYM.wBattleMon, 0, 0x20))
		mix(readBlock(SYM.wEnemyMon, 0, 0x20))
		mix(readBlock(SYM.wPlayerStatLevels, 0, 7))
		mix(readBlock(SYM.wEnemyStatLevels, 0, 7))
		mix({ read8(SYM.wBattleWeather), read8(SYM.wPlayerScreens), read8(SYM.wEnemyScreens),
		      read8(SYM.wCurBattleMon), read8(SYM.wCurOTMon), read8(SYM.wOtherTrainerClass),
		      read8(SYM.wOtherTrainerID) })
		mix(readBlock(SYM.wPlayerSubStatus1, 0, 5))
		mix(readBlock(SYM.wEnemySubStatus1, 0, 5))
		mix({ read8(SYM.wPlayerTurnsTaken), read8(SYM.wEnemyTurnsTaken),
		      read8(SYM.wPlayerToxicCount), read8(SYM.wPlayerPerishCount),
		      read8(SYM.wEnemyPerishCount) })
	end
	return h
end

routes["/ping"] = function(q)
	local title, version, checksum = romIdentity()
	local fields = {
		{ "ok", jbool(true) },
		{ "bridge", jstr("noir-mgba-bridge") },
		{ "port", jint(PORT) },
		{ "commands", jbool(GATE.commands) },
		{ "sym_stamp", jstr(SYM_STAMP) },
		{ "table_entries", jint(MON_TABLE_ENTRIES) },
		{ "rom", jstr(title) },
		{ "patch", jstr(string.format("%s-v%d-%04x", title, version, checksum)) },
		{ "party_count", jint(partyCount()) },
		{ "seq", jint(eventSeq) },
		{ "frag_seq", jint(fragSeq) },
		{ "frag_boot", jint(GATE.fragBoot) },
		{ "num_boxes", jint(NUM_BOXES) },
		{ "mons_per_box", jint(MONS_PER_BOX) },
		{ "bridge_version", jint(BRIDGE_VERSION) },
	}
	local sig = boxSignature()
	if sig then
		fields[#fields + 1] = { "box_sig", jint(sig) }
	end
	local okSig, stateSig = pcall(stateSignature)
	if okSig then
		fields[#fields + 1] = { "state_sig", jint(stateSig) }
	end
	-- A failed read must not hide the KO counters or mark the snapshot as
	-- delivered. The calc keeps asking with its last successful signature.
	local function changed(param, sig, key, path)
		if not q or not q[param] or (sig and tonumber(q[param]) == sig) then
			return
		end
		local success, status, body = pcall(routes[path], {})
		if success and status == 200 then
			fields[#fields + 1] = { key, body }
		end
	end
	changed("state_since", okSig and stateSig, "state", "/state")
	if sig then
		changed("boxes_since", sig, "pc_boxes", "/boxes")
	end
	return ok(jobj(fields))
end

routes["/state"] = function()
	local n = partyCount()
	local party = {}
	for slot = 0, n - 1 do
		party[#party + 1] = readPartyMon(slot)
	end
	local battle = readBattle()
	local money = readBlock(SYM.wMoney, 0, 3)
	local id = readBlock(SYM.wPlayerID, 0, 2)
	return ok(jobj({
		{ "ok", jbool(true) },
		{ "patch", jstr(select(1, romIdentity())) },
		{ "party", jarr(party) },
		{ "badges", jint(badgeCount()) },
		{ "played", jint(GATE.played()) },
		{ "gauntlet_done", jbool(gauntletDone()) },
		{ "starter", jstr(starterName() or "") },
		{ "money", jint(be(money, 1, 3)) },
		{ "player", jobj({
			{ "name", jstr(decodeName(readBlock(SYM.wPlayerName, 0, NAME_LENGTH))) },
			{ "id", jint(be(id, 1, 2)) },
		}) },
		{ "battle", battle },
		{ "dex_caught", jints(dexCaught()) },
		{ "seq", jint(eventSeq) },
	}))
end

routes["/boxes"] = function(q)
	local boxes, badTotal = {}, 0
	local seen = {}
	local only = nil
	if q.box then
		only = tonumber(q.box)
		if not only or only < 1 or only > NUM_BOXES then
			return bad("box must be 1.." .. NUM_BOXES)
		end
	end
	local okRead, why = withSRAM(function()
		for n = (only or 1), (only or NUM_BOXES) do
			local json, badCount = readBox(n, seen)
			boxes[#boxes + 1] = json
			badTotal = badTotal + badCount
		end
		return true
	end)
	if not okRead and why == "busy" then

		return 503, jobj({ { "ok", jbool(false) }, { "busy", jbool(true) }, { "pc", jint(GATE.lastPc or 0) },
			{ "error", jstr("the game is using its save memory; retrying") } })
	end
	return ok(jobj({
		{ "ok", jbool(true) },
		{ "no_save", jbool(not okRead and why == "nosave") },
		{ "bridge_version", jint(BRIDGE_VERSION) },
		{ "num_boxes", jint(NUM_BOXES) },
		{ "mons_per_box", jint(MONS_PER_BOX) },
		{ "bad_slots", jint(badTotal) },
		{ "boxes", jarr(boxes) },
	}))
end

GATE.commandRoutes = { ["/heal"] = true, ["/status"] = true, ["/edge"] = true }

GATE.maxExp = 1640000

routes["/heal"] = function(q)
	local pp = nil
	if q.pp then
		pp = numberList(q.pp, 24, 0, 63)
		if not pp then
			return bad("pp must be up to 24 numbers from 0 to 63")
		end
	end
	local healed = healParty(pp)
	return ok(jobj({ { "ok", jbool(true) }, { "healed", jint(healed) } }))
end

routes["/status"] = function(q)
	local key = (q.set or "none"):lower()
	if STATUS_BITS[key] == nil then
		return bad("unknown status")
	end
	local slot = nil
	if q.slot ~= nil and q.slot ~= "" then
		slot = int(q.slot, 0, 5)
		if slot == nil then
			return bad("slot must be 0 to 5")
		end
	end
	if slot == nil then
		slot = activeSlot() or 0
	end
	local done, err = setStatus(slot, key)
	if not done then
		return bad(err)
	end
	local inBattle = activeSlot() ~= nil
	return ok(jobj({
		{ "ok", jbool(true) },
		{ "slot", jint(slot) },
		{ "set", jstr(key) },

		{ "toxic_applied", jbool(key == "tox" and inBattle) },
	}))
end

routes["/edge"] = function(q)
	if not q.targets then
		return bad("missing targets=slot:exp,slot:exp")
	end
	local targets = {}
	for tok in string.gmatch(q.targets, "[^,]+") do
		local slot, value = tok:match("^(%d+):(%d+)$")
		slot, value = int(slot, 0, 5), int(value, 0, GATE.maxExp)
		if slot == nil or value == nil or #targets >= 6 then
			return bad("targets must be up to 6 slot:exp pairs, slot 0 to 5")
		end
		targets[#targets + 1] = { slot, value }
	end
	local applied = {}
	for _, t in ipairs(targets) do
		if setExp(t[1], t[2]) then
			applied[#applied + 1] = t[1]
		end
	end
	return ok(jobj({ { "ok", jbool(true) }, { "slots", jints(applied) } }))
end

routes["/events"] = function(q)
	local since = int(q.since, 0, 0x7fffffff) or 0
	local out = {}
	for _, rec in ipairs(events) do
		if rec.seq > since then
			out[#out + 1] = encodeEvent(rec)
		end
	end
	return ok(jobj({
		{ "ok", jbool(true) },
		{ "seq", jint(eventSeq) },
		{ "events", jarr(out) },
	}))
end

routes["/frags"] = function(q)
	local since = int(q.since, 0, 0x7fffffff) or 0
	local out = {}
	for _, rec in ipairs(frags) do
		if rec.seq > since then
			out[#out + 1] = encodeFrag(rec)
		end
	end
	return ok(jobj({
		{ "ok", jbool(true) },
		{ "frag_seq", jint(fragSeq) },
		{ "frag_boot", jint(GATE.fragBoot) },
		{ "frags", jarr(out) },
	}))
end

local function handle(path, query)
	calcSeenFrame = frameTick
	local fn = rawget(routes, path)
	if not fn then
		return 404, jobj({ { "ok", jbool(false) }, { "error", jstr("no such endpoint") } })
	end
	if GATE.commandRoutes[path] and not GATE.commands then
		return 403, jobj({ { "ok", jbool(false) }, { "commands_off", jbool(true) },
			{ "error", jstr("Practice commands are off. Put commands = on in noir_bridge.cfg next to the script and reload it.") } })
	end
	local okCall, status, body = pcall(fn, parseQuery(query))
	if not okCall then

		console:log("[Noir] A request to " .. path .. " failed: " .. GATE.short(status))
		return 500, jobj({ { "ok", jbool(false) }, { "error", jstr("the script hit an error; see mGBA's scripting window") } })
	end
	return status, body
end

local STATUS_TEXT = { [200] = "OK", [204] = "No Content", [400] = "Bad Request", [403] = "Forbidden",
                      [404] = "Not Found", [405] = "Method Not Allowed", [500] = "Internal Server Error",
                      [503] = "Service Unavailable" }

function GATE.parseHeaders(head)
	local out, n = {}, 0
	for line in head:gmatch("\r\n([^\r\n]*)") do
		if line == "" then break end
		n = n + 1
		if n > 64 then return nil end
		local k, v = line:match("^([%w%-]+):%s*(.-)%s*$")
		if not k then return nil end
		k = k:lower()
		if out[k] ~= nil and (k == "host" or k == "origin") then return nil end
		out[k] = v
	end
	return out
end

function GATE.localOrigin(o)
	return o:match("^http://127%.0%.0%.1:%d+$") ~= nil or o:match("^http://localhost:%d+$") ~= nil
end

function GATE.originAllowed(o)
	return GATE.origins[o] == true or (GATE.localOrigins and GATE.localOrigin(o))
end

function GATE.admit(method, h)
	local host = (h.host or ""):lower()
	if host ~= "127.0.0.1:" .. PORT and host ~= "localhost:" .. PORT then
		return nil, "wrong host"
	end
	local origin = h.origin
	if origin == nil then
		if not GATE.localOrigins then
			return nil, "no origin"
		end
	elseif not GATE.originAllowed(origin) then
		return nil, "origin not allowed"
	end
	if method == "GET" and h["x-noir-bridge"] ~= "1" then
		return nil, "missing X-Noir-Bridge"
	end
	return origin or ""
end

local AGAIN_ERRORS = {}
do
	pcall(function()
		local named = socket.ERRORS and socket.ERRORS.AGAIN
		if named then
			AGAIN_ERRORS[named] = true
		end
	end)
	pcall(function()
		local code = C and C.SOCKERR and C.SOCKERR.AGAIN
		if code then
			AGAIN_ERRORS["error#" .. code] = true
		end
	end)
end

local function isAgain(err)
	return err ~= nil and AGAIN_ERRORS[err] == true
end

local function flushClient(c)
	while c.out and #c.out > 0 do
		local n, err = c.sock:send(c.out)
		if not n then
			if not isAgain(err) then
				c.out = nil
				c.dead = true
			end
			return
		end
		if n <= 0 then
			return
		end
		c.out = c.out:sub(n + 1)
	end
end

local function respond(c, status, body, origin)
	local lines = {
		"HTTP/1.1 " .. status .. " " .. (STATUS_TEXT[status] or "OK"),
		"Content-Type: application/json; charset=utf-8",
		"X-Content-Type-Options: nosniff",
		"Cache-Control: no-store",
	}
	if origin and origin ~= "" then
		lines[#lines + 1] = "Access-Control-Allow-Origin: " .. origin
		lines[#lines + 1] = "Vary: Origin"
	end
	lines[#lines + 1] = "Content-Length: " .. #body
	lines[#lines + 1] = "Connection: close"
	lines[#lines + 1] = ""
	lines[#lines + 1] = ""
	c.out = table.concat(lines, "\r\n") .. body
	flushClient(c)
end

GATE.refused = 0

function GATE.refuse(c, status, why)
	GATE.refused = GATE.refused + 1
	respond(c, status, jobj({ { "ok", jbool(false) }, { "error", jstr(why) } }), nil)
end

local server = nil
local clients = {}
local nextClientId = 1

local function dropClient(id)
	local c = clients[id]
	if not c then return end
	clients[id] = nil
	pcall(function() c.sock:close() end)
end

local CLIENT_MAX_FRAMES = 1800
local CLIENT_MAX_SECONDS = 15
local function wallClock()
	local okCall, t = pcall(function() return os.time() end)
	return okCall and t or nil
end

local function sweepClients()
	local now = wallClock()
	for id, c in pairs(clients) do
		c.age = (c.age or 0) + 1
		if c.out and #c.out > 0 then
			flushClient(c)
		end
		local pending = c.out and #c.out > 0
		local tooOld = c.age > CLIENT_MAX_FRAMES or
			(now and c.born and now - c.born > CLIENT_MAX_SECONDS)
		if c.dead or (c.done and not pending) or tooOld then
			dropClient(id)
		end
	end
end

local function onClientData(id)
	local c = clients[id]
	if not c then return end
	while true do
		local chunk, err = c.sock:receive(2048)
		if not chunk or #chunk == 0 then

			if err and not isAgain(err) then
				dropClient(id)
			end
			break
		end
		c.buf = c.buf .. chunk

		local headEnd = c.buf:find("\r\n\r\n", 1, true)
		if headEnd then
			local head = c.buf:sub(1, headEnd + 1)
			local line = head:match("^(.-)\r\n") or ""
			local method, target = line:match("^(%u+) (%S+) HTTP/1%.[01]$")
			local h = method and GATE.parseHeaders(head)
			local origin, why = nil, "bad request"
			if h then
				origin, why = GATE.admit(method, h)
			end
			if not h then
				GATE.refuse(c, 400, "bad request")
			elseif not origin then
				GATE.refuse(c, 403, why)
			elseif method == "OPTIONS" then

				local want = (h["access-control-request-method"] or ""):upper()
				local asks = (h["access-control-request-headers"] or ""):lower():gsub("%s", "")
				if origin == "" or want ~= "GET" or (asks ~= "" and asks ~= "x-noir-bridge") then
					GATE.refuse(c, 403, "preflight not allowed")
				else
					local lines = {
						"HTTP/1.1 204 No Content",
						"Access-Control-Allow-Origin: " .. origin,
						"Vary: Origin",
						"Access-Control-Allow-Methods: GET",
						"Access-Control-Allow-Headers: X-Noir-Bridge",
						"Access-Control-Max-Age: 600",
					}

					if h["access-control-request-private-network"] == "true" then
						lines[#lines + 1] = "Access-Control-Allow-Private-Network: true"
					end
					lines[#lines + 1] = "Content-Length: 0"
					lines[#lines + 1] = "Connection: close"
					lines[#lines + 1] = ""
					lines[#lines + 1] = ""
					c.out = table.concat(lines, "\r\n")
					flushClient(c)
				end
			elseif method ~= "GET" then
				GATE.refuse(c, 405, "only GET is supported")
			elseif #target > 1024 then
				GATE.refuse(c, 400, "request too long")
			else
				local path, query = target:match("^([^?]*)%??(.*)$")
				local status, body = handle(path, query)
				respond(c, status, body, origin)
			end

			c.done = true
			return
		end
		if #c.buf > 8192 then
			dropClient(id)
			return
		end
	end
end

local MAX_ACCEPT_PER_FRAME = 16

GATE.maxClients = 32
local protect

function GATE.clientCount()
	local n = 0
	for _ in pairs(clients) do n = n + 1 end
	return n
end

local function onAccept()
	for _ = 1, MAX_ACCEPT_PER_FRAME do
		local sock = server and server:accept()
		if not sock then return end
		if GATE.clientCount() >= GATE.maxClients then
			pcall(function() sock:close() end)
			return
		end
		local id = nextClientId
		nextClientId = nextClientId + 1
		clients[id] = { sock = sock, buf = "", born = wallClock() }
		sock:add("received", protect("request", function() onClientData(id) end))
		sock:add("error", protect("request", function() dropClient(id) end))
	end
end

local BIND_ADDRESS = "127.0.0.1"
local boundTo = BIND_ADDRESS

local function tryBind(address, port)
	local okCall, sock, err = pcall(socket.bind, address, port)
	if not okCall then
		return nil, sock
	end
	return sock, err
end

local function bindServer(port)
	local s, err = tryBind(BIND_ADDRESS, port)
	if s then
		boundTo = BIND_ADDRESS
		return s
	end
	return nil, err
end

local reported = {}

function protect(what, fn)
	return function(...)
		local okCall, err = pcall(fn, ...)
		if not okCall and not reported[what] then
			reported[what] = true
			console:log("[Noir] Recovered from a hiccup in the " .. what ..
				" handler and kept going (" .. GATE.short(err) .. "). Shown once.")
		end
	end
end

local function checkBanking()
	local raw = emu:read8(SVBK)
	emu:write8(SVBK, 2)
	local got = emu:read8(SVBK) & 0x07
	emu:write8(SVBK, raw)
	return got == 2
end

local LISTEN_BACKLOG = 32
local serverDead = false

local function openServer(loud)
	local s, bindErr = bindServer(PORT)
	if not s then
		if loud then
			console:log("[Noir] Port " .. PORT .. " is busy, so another copy may be " ..
				"running (" .. tostring(bindErr) .. "). Retrying every few seconds.")
		end
		return false
	end

	local lok, lerr = s:listen(LISTEN_BACKLOG)
	if not lok then
		if loud then
			console:log("[Noir] Could not open port " .. PORT .. " (" .. tostring(lerr) .. "). Retrying.")
		end
		pcall(function() s:close() end)
		return false
	end
	server = s
	serverDead = false
	server:add("received", protect("accept", onAccept))

	server:add("error", protect("listener", function() serverDead = true end))
	return true
end

local SECOND = 60
local CALC_GONE = 10

local panel = { buf = nil, shown = nil, failure = nil, calcWasHere = false }

do
	local okBuf, buf = pcall(function() return console:createBuffer("Crystal Noir") end)
	if okBuf and buf then
		panel.buf = buf
		pcall(function() buf:setSize(70, 48) end)
	end
end

local HELP = [[

  WHAT IT DOES
    Your party, PC boxes and battles show up in the calc as you
    play. It listens on this computer only (127.0.0.1), never the
    network or the internet, and answers only the calc's own pages.
    Other websites you have open get nothing.

  PRACTICE COMMANDS
    The calc's heal, pre-status and edge buttons write to your
    game when you press them. To turn them off, make a file called
    noir_bridge.cfg next to this script with the line
    commands = off  and load it again.

  QUICK START: WINDOWS
    1. Leave this window open while you play.
    2. In mGBA, open Tools > Settings > Interface. Set
       "When inactive" and "When minimized" to anything but Pause.
    3. Open the calc and go to the Calc tab. Press TURN ON in
       the LIVE strip if it isn't on yet.

  QUICK START: MAC
    1. Leave this window open while you play.
    2. In mGBA, open mGBA > Settings > Interface. Set
       "When inactive" and "When minimized" to anything but Pause.
    3. Turn off App Nap once. In Terminal, run:
       defaults write com.endrift.mgba-qt NSAppSleepDisabled -bool YES
       Then quit and reopen mGBA.
    4. Open the calc and press TURN ON on the Calc tab.

  IF IT WON'T CONNECT
    - mGBA has to be running. A paused game or an open menu
      answers nothing.
    - Load this script once. A second copy can't share the port.
    - The calc says "out of date": load the noir_bridge.lua that
      came with your calc, then press PULL BOXES.
    - Need another port? Make a file called noir_bridge.cfg next
      to this script with the line  port = 31125  and type the
      same number on the calc's Settings page.
]]

local TITLE = [[
+----------------------------------------------------------------+
|                   CRYSTAL NOIR  LIVE LINK                      |
|      Connects the game you're playing to the Noir calc         |
+----------------------------------------------------------------+
]]

function panel.status()
	local lines = {}
	if panel.failure then
		lines[1] = "  STATUS   Stopped. " .. panel.failure
	elseif server and not serverDead then
		lines[1] = "  STATUS   Ready. Listening on " .. boundTo .. ":" .. PORT
	else
		lines[1] = "  STATUS   Port " .. PORT .. " is busy. Trying again every few seconds.\n" ..
			"           Another copy of this script is probably loaded."
	end
	if panel.failure then
		lines[2] = "  CALC     Not available."
	elseif calcSeenFrame == nil then
		lines[2] = "  CALC     Waiting for the calc. Open it and press TURN ON."
	else
		local ago = (frameTick - calcSeenFrame) // SECOND
		if ago < CALC_GONE then
			lines[2] = "  CALC     Connected. Last heard from " .. ago .. "s ago"
		else
			lines[2] = "  CALC     Not heard from the calc for " .. ago .. "s. Is Live on?"
		end
	end
	local okId, title = pcall(romIdentity)
	local game = okId and title or ""
	lines[3] = "  GAME     " .. (game ~= "" and ("ROM title " .. game) or "no ROM title") ..
		(GATE.symFile and "   addresses from noir_bridge.sym" or "") ..
		"   Bridge v" .. BRIDGE_VERSION
	lines[4] = "  COMMANDS " .. (GATE.commands and "On: the calc can heal, set status and edge" or
		"Off (commands = on in noir_bridge.cfg turns them on)")
	if GATE.refused > 0 then
		lines[5] = "  REFUSED  " .. GATE.refused .. " request(s) from pages that are not the calc"
	end
	return table.concat(lines, "\n")
end

function panel.draw()
	local text = TITLE .. "\n" .. panel.status() .. "\n" .. HELP
	if text == panel.shown then
		return
	end
	panel.shown = text
	if panel.buf then
		panel.buf:clear()
		panel.buf:print(text)
	end
end

function panel.fail(why)
	panel.failure = why
	panel.draw()
end

function panel.tick()
	if frameTick % SECOND ~= 0 then
		return
	end
	local here = calcSeenFrame ~= nil and (frameTick - calcSeenFrame) // SECOND < CALC_GONE
	if here and not panel.calcWasHere then
		console:log("[Noir] The calc connected.")
	elseif panel.calcWasHere and not here then
		console:log("[Noir] The calc stopped asking. Turn Live on in the calc to reconnect.")
	end
	panel.calcWasHere = here
	panel.draw()
end

local WATCHDOG_FRAMES = 180
local watchdogTick = 0

local function serverWatchdog()
	watchdogTick = watchdogTick + 1
	if watchdogTick % WATCHDOG_FRAMES ~= 0 then
		return
	end
	if server and not serverDead then
		return
	end
	if server then
		pcall(function() server:close() end)
		server = nil
	end
	if openServer(false) then
		console:log("[Noir] Back online on " .. boundTo .. ":" .. PORT .. ".")
		panel.draw()
	end
end

local function start()
	if GATE.symFile then
		console:log("[Noir] Using " .. GATE.symCount .. " addresses from noir_bridge.sym.")
	end
	if SYM_STAMP == "0-0" then
		console:log("[Noir] Warning: this copy was never set up for a ROM build " ..
			"(its SYM table is unset). Its readings may be wrong.")
	end
	if not checkBanking() then
		console:log("[Noir] Stopped: this doesn't look like a Game Boy Color game. " ..
			"Load Crystal Noir first, then load this script again.")
		panel.fail("Load Crystal Noir first, then load this script again.")
		return
	end

	local listening = openServer(true)
	if not listening then
		serverDead = true
	end
	callbacks:add("frame", protect("frame", onFrame))
	callbacks:add("frame", protect("sweep", sweepClients))
	callbacks:add("frame", protect("watchdog", serverWatchdog))

	console:log("[Noir] Live link v" .. BRIDGE_VERSION .. " " ..
		(listening and ("ready on " .. boundTo .. ":" .. PORT) or ("waiting for port " .. PORT)) ..
		". Help is in the Crystal Noir tab.")
	panel.draw()
	callbacks:add("frame", protect("panel", panel.tick))
end

start()

if NOIR_BRIDGE_TEST then
	NOIR_BRIDGE_TEST.routes = routes
	NOIR_BRIDGE_TEST.handle = handle
	NOIR_BRIDGE_TEST.onAccept = onAccept
	NOIR_BRIDGE_TEST.clients = clients
	NOIR_BRIDGE_TEST.gate = GATE
	NOIR_BRIDGE_TEST.version = BRIDGE_VERSION
end
