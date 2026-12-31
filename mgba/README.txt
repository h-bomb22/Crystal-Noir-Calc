Crystal Noir Live Link
======================

This script connects the game you are playing in mGBA (0.10 or newer) to
the calc running on this computer (started with the "Start Calc" file in the folder above).
Your party, PC boxes and battles show up in the calc as you play.

WHAT IT CAN AND CAN'T DO
------------------------
* It listens on this computer only (127.0.0.1), never your network or the
  internet, and it never opens a connection of its own.
* It answers only the calc: a page served from this computer
  (http://localhost:<port> or http://127.0.0.1:<port>).
  A website on the internet gets nothing, and cannot change your game. Any
  other page you serve from this computer at the same time could reach it,
  so close other local web servers while it is loaded if that worries you.
* It reads noir_bridge.cfg next to it, if there is one. It never writes a
  file and never runs a program.
* The calc's HEAL, EDGE and status buttons write to your party when you
  press them. Nothing else changes your game. To turn them off, make a file
  called noir_bridge.cfg next to the script with the line
      commands = off
  and load the script again.
* Your browser may ask once whether the calc may reach devices on your
  network. That is this link to mGBA on your own computer; allow it.

NOT TESTED ON THE REAL GAME YET
-------------------------------
The script reads the game's memory at fixed addresses. They are Pokemon
Crystal's own, which Crystal Noir's save files match (party, badges and the
PC box layout are where emi's calc finds them in a .sav). The battle
addresses could not be checked against the ROM. If the calc shows the wrong
Pokemon, or nothing, in a battle:
* put the game's symbol file next to the script, named noir_bridge.sym.
  Every address the script uses is then taken from it by name. The tab in
  mGBA says when it is in use.
* which starter you picked is not read from the game; set it on the calc's
  Settings page.
* EDGE (one exp short of a level) is off: data.json has no growth rates.

Once the script is loaded, mGBA's Scripting window gets a "Crystal Noir" tab
with the link's status and these same steps.


QUICK START: WINDOWS
--------------------
1. Open Crystal Noir in mGBA.
2. Tools > Scripting. In that window: File > Load script, and pick the
   script in this folder. Leave the Scripting window open while you play.
3. Tools > Settings > Interface: set "When inactive" and "When minimized"
   to anything but Pause.
4. Start the calc ("Start Calc (Windows).bat" in the folder above) and go to
   the Calc tab. Press TURN ON in the
   LIVE strip if it is not on yet. It connects within a few seconds.


QUICK START: MAC
----------------
1. Open Crystal Noir in mGBA.
2. Tools > Scripting. In that window: File > Load script, and pick the
   script in this folder. Leave the Scripting window open while you play.
3. mGBA > Settings > Interface: set "When inactive" and "When minimized"
   to anything but Pause.
4. Turn off App Nap for mGBA once. macOS slows down apps you are not
   looking at, and a slowed mGBA can't keep the link up. In Terminal, run:
       defaults write com.endrift.mgba-qt NSAppSleepDisabled -bool YES
   then quit and reopen mGBA.
5. Start the calc ("Start Calc (Mac or Linux).command" in the folder above)
   and press TURN ON on the Calc tab.


WHILE YOU PLAY
--------------
* Your party and boxes sync by themselves, including deposits and
  withdrawals. PULL PARTY and PULL BOXES force a fresh read.
* Your box plan in the calc stays as you arrange it. The live link updates
  each Pokemon's level, moves and HP without moving it.
* mGBA pauses while its own menus or dialogs are open, and so does the link.


IF IT WON'T CONNECT
-------------------
* The Crystal Noir tab says "Port 31124 is busy": the script is loaded
  twice, in this mGBA or another one. Reset scripting and load it once. If
  you just closed a copy, wait a few seconds; it keeps retrying.
* The calc says your script is out of date, or the Box fills with copies of
  one Pokemon: an older script is loaded. Load this one, then press
  PULL BOXES.
* Not connected: mGBA is paused, "When inactive" or "When minimized" is still
  Pause, or (Mac) App Nap is on. The calc reconnects by itself as soon as
  mGBA answers again.
* Sound stutters and the link drops: in mGBA's Audio/Video settings, turn
  "Sync to audio" off.
* Need another port? Put the line  port = 31125  in noir_bridge.cfg next to
  this script, then type the same number on the calc's Settings page.
* The script's tab says requests were REFUSED: a page that is not the calc
  tried to reach it, and got nothing. Opening index.html straight from the
  folder (file://) is refused too: start the calc with the launcher instead.

This script matches the game build this calc was published with.
