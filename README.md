# Crystal Noir Calc

A damage calculator and guide for the Pokemon Crystal Noir ROM hack. It runs
on your own computer, with nothing to install on Windows. Game data by
camplaysoboe.

This is not the game: there is no ROM or patch here.

- **Calc:** damage, crits and KO chances for every trainer fight, with the odds
  of each move the trainer AI might pick.
- **Trainers, Dex, Map, Items:** every team, Pokemon, wild encounter and item.
- **Box and Frags:** plan a team of six for each fight and count your KOs.
- **Live link (optional):** reads your party and battles from mGBA. Not yet
  tested on the real Crystal Noir ROM.

## Download

1. On [this page](https://github.com/h-bomb22/Crystal-Noir-Calc), click the
   green **Code** button, then **Download ZIP**.
2. Extract the zip (on Windows: right-click it, **Extract All**). The calc does
   not work from inside the zip.
3. Start it as below.

To update later, download it again. What you saved stays in your browser as
long as you use the same browser and port. **Settings** can also back it up.

## Run it

**Windows:** double-click `Start Calc (Windows).bat`. A window opens and your
browser goes to http://localhost:8124. Keep that window open while you use the
calc; close it to stop. If Windows warns you about the file, click **More info**,
then **Run anyway**.

**Mac or Linux:** needs Python 3. In Terminal, in this folder:

```
sh "Start Calc (Mac or Linux).command"
```

(or `chmod +x "Start Calc (Mac or Linux).command"` once, then double-click it).

**Port 8124 busy?** Pass another port:
`"Start Calc (Windows).bat" -Port 8125` or `python3 tools/serve.py 8125`.

Use the launcher rather than opening `site/index.html` straight from the
folder: the calc reads its game data with a web request, which a `file://`
page is not allowed to make.

Everything the calc saves (your box plan, settings) stays in your browser, for
the address you opened it at.

## Updating the game data

All of the game's data is one file: **`site/data/data.json`**. It is the
game's data file exactly as its creator publishes it (the format of emi's
calculators), and the calc never changes it. To update the calc for a new
version of the game:

1. Replace `site/data/data.json` with the new file.
2. Reload the calc.
3. Open **Settings > Data check**. It lists how much was read and anything the
   new file names that the calc could not place.

That is all for changed teams, moves, stats, items, encounters and map notes.
Three things may need a little more:

- **New Pokemon** need pictures. With Node installed, run
  `node tools/fetch-sprites.mjs`: it downloads only the ones that are missing.
  Until then they show without a picture, and the Data check says which.
- **A brand new move** (one with no `index`) works as a plain attack or status
  move, with its text shown. If it should behave like an existing kind of
  move for the damage calc or the AI, its text in data.json decides: see
  `effectRules` in `site/data/supplement.js`.
- **Renamed gym leaders, new starters, new kinds of trainer notes**: these are
  matched by name in `site/data/supplement.js` (`legs`, `starters`, `notes`).

`node tools/check-data.mjs` prints the same check from the command line, and
`node tools/check-data.mjs some/other/data.json` checks a file before you put
it in place.

### What data.json does not have

The calc gets these from `site/data/supplement.js` and the generated tables
beside it, all keyed by name or by ROM number, never by position, so they keep
working when entries are added, removed or reordered:

- what each move does (`move-effects.js`, from vanilla Crystal by move number,
  corrected by the move's own text in data.json),
- held items whose effect data.json gives only as text,
- badge boosts, the run's splits, and which map place opens in which split,
- the trainer AI's rules (`ai-doc.js` is the written form of `js/engine/ai.js`).

data.json has no catch rates, growth rates, trainer pictures or level caps, so
the calc has no catch odds and no exp-to-level tools.

## Trainer AI

Every trainer scores its moves with four layers (Basic, Aggressive, Smart,
Status), as described in
[emi's write-up of the Crystal Kaizo+ AI](https://emi.dev/blog/crystal-kaizo-plus-ai/).
The Calc tab shows the odds of each move, each layer's part in its score, the
Pokemon that comes in after a knockout and the chance of a mid-turn switch.

**Move smearing**, the bug in Aggressive that scores a move as if it were an
earlier one, is modelled and shown: under AI DETAILS a move is tagged
`SEEN AS <move>` when the AI is reading another move in its slot, and `SMEAR`
when that changed its score. The Trainer AI tab explains it.

`node tools/test-ai.mjs` checks the engine against the write-up's worked
examples.

## Live link with mGBA

`mgba/noir_bridge.lua` connects mGBA 0.10 or newer to the calc. See
`mgba/README.txt` for the steps, and for what to do if it reads the wrong
things: its memory addresses are Pokemon Crystal's own and have not been
tested against the Crystal Noir ROM.

## What is in this repository

| Path | What it is |
| --- | --- |
| `site/` | The whole calc: a static website, plain HTML, CSS and JavaScript. No build step. |
| `site/data/data.json` | The game data. Replace it to update the calc. |
| `site/data/supplement.js` | What data.json does not say, keyed by name. |
| `site/data/move-effects.js`, `item-ids.js` | Vanilla Crystal tables, generated by `tools/gen-move-effects.mjs`. |
| `site/data/ai-doc.js` | The text of the Trainer AI page. |
| `site/js/data/translate.js` | Turns data.json into the calc's own shape on every load. |
| `site/js/engine/` | Damage, stats, speed, KO odds and trainer AI maths (Gen 2). |
| `site/js/pages/` | One file per page (calc, trainers, dex, map, items, settings...). |
| `site/images/pokemon`, `items`, `map` | Sprites, item icons and town maps. |
| `site/_headers` | Security headers. The local launchers send them too. |
| `mgba/` | The mGBA live-link script and its instructions. |
| `tools/` | The local web servers the launchers start, and the Node scripts above. |

## Copyright and licences

The calc's code is MIT licensed, copyright 2026 H-Bomb (see `LICENSE`). The
game data, pictures and fonts are not covered by that licence; see `NOTICE`.
Crystal Noir's game data is by camplaysoboe. Pokemon names, data and pictures
belong to Nintendo, Game Freak and The Pokemon Company. This is a fan tool and
is not affiliated with them.
