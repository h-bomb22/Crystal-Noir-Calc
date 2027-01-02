"""Checks that mgba/noir_bridge.lua reads the PC boxes as they stand in play.

Needs: pip install lupa. Usage: python3 tools/test-bridge.py

The fake cartridge answers the way mGBA does: save memory reads as $FF unless
the game, or the script, has switched it on.
"""
import os
from lupa import LuaRuntime

BRIDGE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "mgba", "noir_bridge.lua")

lua = LuaRuntime()
lua.globals().BRIDGE_SRC = open(BRIDGE, encoding="utf-8").read()
lua.execute(r"""
local sram, mem, on, bank = {}, {}, false, 0
pc, writes = 0x047e, 0
local function view(a, b) return on and (sram[b * 0x2000 + a % 0x2000] or 0xff) or 0xff end
emu = {
	read8 = function(_, a) if a >= 0xa000 and a < 0xc000 then return view(a, bank) end return mem[a] or 0 end,
	write8 = function(_, a, v)
		if a < 0x8000 then writes = writes + 1 end
		if a < 0x2000 then on = v & 15 == 10 elseif a >= 0x4000 and a < 0x6000 then bank = v else mem[a] = v end
	end,
	readRegister = function() return pc end,
	memory = { sram = { read8 = function(_, a) return view(a, a // 0x2000) end } },
}
local sock = setmetatable({}, { __index = function() return function() return 1 end end })
socket = { bind = function() return sock end, ERRORS = { AGAIN = 1 } }
callbacks = { add = function() end }
console = { log = function() end }

-- DelayFrame's wait loop, where Crystal Noir beta 16 has it.
for i, b in ipairs({ 0x76, 0, 0xfa, 0xb3, 0xcf, 0xa7, 0x20, 0xf8, 0xc9 }) do mem[0x047d + i - 1] = b end
local function put(b, a, v) sram[b * 0x2000 + a % 0x2000] = v end
for a = 0xad10, 0xb12f do put(1, a, 0) end
put(1, 0xa008, 99) put(1, 0xad0f, 127)
local function mon(b, entry, species, level)
	local at = 0xa000 + (entry - 1) * 47
	for i = 0, 46 do put(b, at + i, 0) end
	put(b, at, species) put(b, at + 28, level)
end
mon(2, 1, 25, 12) mon(3, 174, 130, 40)
put(1, 0xad10, 1)                              -- box 1, slot 1: database 1
put(1, 0xad10 + 15 * 33 + 19, 174)             -- box 16, slot 20: database 2
put(1, 0xad10 + 15 * 33 + 22, 1 << 3)
put(1, 0xaf20, 7)                              -- the last save: must not be read

NOIR_BRIDGE_TEST = {}
assert(load(BRIDGE_SRC, "@noir_bridge.lua"))()
local boxes = NOIR_BRIDGE_TEST.routes["/boxes"]
function has(s, part) assert(s:find(part, 1, true), "missing " .. part .. " in " .. s) end

local status, body = boxes({})
assert(status == 200, "idle read failed: " .. body)
has(body, '"species":25') has(body, '"level":12') has(body, '"species":130') has(body, '"level":40')
has(body, '"bad_slots":0,"boxes"')
assert(not on, "save memory was left switched on")

pc, writes = 0x2000, 0
assert(boxes({}) == 503 and writes == 0, "touched save memory while the game was busy")
on = true
assert(boxes({}) == 200 and writes == 0 and on, "must only look while the game has save memory open")
""")
print("bridge boxes: passed")
