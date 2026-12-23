# romdev_game_codes

The bundled game-code / cheat database for
[romdev](https://github.com/monteslu/romdev), split into its own package so the
main `romdevtools` package stays small and the database can grow and version
independently.

It is a **data package** - no runtime logic of its own beyond a tiny lazy
loader. `romdevtools` depends on it, resolves it at run time and reads one
platform's index at a time (never the whole database into memory). It backs
romdevtools' `cheats({op:'lookup'})`.

## What's inside

`index/<platform>.json` - one compact `name → entries` map per platform. Each
entry is `{ desc, code, parts }` where `code` is the raw RetroArch cheat code
(applied to the core verbatim) and `parts` is the decoded address/value/kind for
inspection.

Platforms are limited to those romdev supports **and** that the
RetroArch/RetroDECK community cheats tree actually carries:

| Platform | id |
|---|---|
| NES | `nes` |
| Game Boy / Color | `gb`, `gbc` |
| Game Boy Advance | `gba` |
| SNES | `snes` |
| Sega Genesis / Mega Drive | `genesis` |
| Sega Master System | `sms` |
| Sega Game Gear | `gg` |
| Atari 2600 / 7800 | `atari2600`, `atari7800` |
| Atari Lynx | `lynx` |
| PC Engine / TurboGrafx-16 | `pce` |
| MSX | `msx` |

(C64 has no entry: the community cheats tree ships no Commodore-64 cheat folder.
Raw `ADDR:VAL` pokes made with `cheats({op:'make'})` still work on C64 in
romdev.)

## API

```js
import { loadPlatformIndex, hasPlatform, listPlatforms, indexDir } from "romdev_game_codes";

if (hasPlatform("genesis")) {
  const idx = await loadPlatformIndex("genesis"); // { platform, source, gameCount, games }
}
listPlatforms(); // ["atari2600","atari7800","gb","gba",...]
```

## Attribution and changes

The JavaScript loader is [MIT licensed](LICENSE). The index adapts the
[libretro-database cheat collection](https://github.com/libretro/libretro-database/tree/master/cht)
by Libretro and its contributors, offered under
[CC BY-SA 4.0](https://github.com/libretro/libretro-database/blob/master/LICENSE).
Romdev distributes the adapted collection under the [same terms](LICENSE-DATA).
Individual submissions come from multiple sources and may lack separate provenance.

Romdev filters platforms, normalizes titles, parses descriptions and code groups,
decodes address and value fields where possible and converts the results to JSON.
See `packages/romdevtools/scripts/build-cheat-index.mjs` in the romdev repository.
