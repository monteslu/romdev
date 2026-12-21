# Assets guide: art, tiles, audio and cross-platform moves

romdev converts art and audio into platform-native data in the server. Host art and audio tools (LibreSprite/Aseprite, GIMP, Tiled, Audacity, a tracker, ImageMagick) are fine for producing source PNGs, `.ase`, `.tmj`, `.wav` or `.vgm` files; romdev imports and packs them. Read this with `platform({op:'doc', platform:'guide', name:'assets'})`.

## Pass paths, not bytes

The server runs on the same machine and shares the filesystem. Every tool that takes large binary input accepts a path; prefer it over base64. A 256 KB SNES ROM rebuilt 20 times is about 7 MB of base64 in your context; a path costs about 60 bytes.

- `loadMedia({platform, path})` instead of `base64`.
- `build({output:'rom', sourcePath, binaryIncludePaths, includePaths, outputPath})`, or `build({output:'project', path})` for a whole directory.
- `frame({op:'screenshot', path})`; add `scale:0.5` for a cheap "did it change?" check (not for reading text), or `crop:{x,y,w,h}` for a native-resolution strip of a HUD.
- `tiles({op:'png', source:'path', outputPath})` renders a ROM file's tiles to a sheet.

## Images to tiles

- `encodeArt({stage:'quantize'})` maps a PNG onto the platform palette; `stage:'tiles'` packs native tile bytes (`tileOrder:'sprite'` for column-major multi-cell sprite order on Genesis and Lynx); `stage:'tilemap'` packs a full screen; `stage:'crop'` and `stage:'validate'` crop and check. `encodeArt({stage:'tiles'})` checks the input against the platform's master palette (+-8 per channel) and reports out-of-gamut colours in `warnings[]`.
- `palette({source:'platformMaster', platform, format})`: `"png"` is a swatch sheet for remap dithering, `"lospec"` returns `{name, author, colors}` for LibreSprite or lospec.com, `"hex"` one `#RRGGBB` per line. `palette({source:'lospec'})` imports a Lospec palette. `palette({source:'live'})` reads the running game's palette.

### Fox Hollow, a rotating 3D adventure

For a 3D adventure, fork Fox Hollow with `examples({op:"fork",example:"nes/3d",name:"Fox Hollow",path:"/absolute/new-game"})`. Replace `nes` with any of the 18 Ridge platform IDs. Run `build` with the returned `testGameplay` to check camera movement. Read `controls` and `goal` for the port’s rules. Edit `sourceFile` for gameplay and keep the bank data alongside it. The three rounds share a landscape. The NES version has a three-hit bat boss. Smaller machines use simpler guardians.

### Ridge, a playable rotating landscape

```js
const game = await encodeArt({
  stage:"scene3d", sceneMode:"ridge", intent:"homebrew",
  platform:"genesis", outputDir:"/absolute/new-ridge"
})
await loadMedia(game.loadMedia)
await frame({op:"stepAndShot",frames:250,inline:true})
```

Choose a fresh absolute directory. Omit `path` and `views`. The goal is to collect seven amber crystals. The fox can jump up slopes, wade through the river and pass behind trees. Read `game.controls` before sending input. `game.stepFrames` gives the walking interval and `game.framesPerView` gives the interval between camera changes while holding turn.

| Platform | Cartridge and display method | Views | Frames per view | Frames per step |
|---|---|---:|---:|---:|
| `nes` | MMC5 extended attributes and CHR tile pool | 60 | 4 | 8 |
| `snes` | Super FX interpolates positions, DMA fills alternating tilemaps | 60 | 3 | 16 |
| `atari2600` | 3F banks and a scanline-timed TIA playfield | 28 | 9 | 16 |
| `atari7800` | SOUPER RAM and MARIA display lists | 30 | 8 | 16 |
| `gbc` | MBC5 and alternating Color VRAM banks | 64 | 4 | 8 |
| `c64` | EasyFlash and two VIC-II screen pages | 60 | 3 | 8 |
| `genesis` | Stock 68000 and VDP DMA, four palettes | 64 | 5 | 8 |
| `pce` | HuCard banks and alternating VDC tilemaps | 60 | 3 | 8 |
| `gb` | Monochrome LCD with shared and view-specific tiles | 64 | 5 | 8 |
| `gba` | Mode 4 and a ROM atlas | 128 | 2 | 8 |
| `sms` | VDP Mode 4 and Sega mapper | 128 | 2 | 8 |
| `gg` | VDP Mode 4 with Game Gear palette | 128 | 2 | 8 |
| `msx` | MSX1 name tables and shared patterns | 60 | 4 | 8 |
| `msx2` | MSX2 programmable palette and view-specific patterns | 60 | 4 | 8 |
| `amiga` | Planar graphics on floppy | 32 | 8 | 16 |
| `mac` | Monochrome Macintosh | 40 | 8 | 8 |
| `maccolor` | Indexed color Macintosh II | 48 | 6 | 6 |
| `gametank` | Flash banks and blitter | 96 | 2 | 8 |
| `lynx` | Cartridge streams and Suzy sprites | 48 | 5 | 10 |
| `atari5200` | Super Cart with 60 banked views | 60 | 3 | 8 |

For `msx2` choose `platform:"msx", ridgeVariant:"msx2"`. For `maccolor` choose `platform:"mac", ridgeVariant:"maccolor"`. All other rows take the platform ID directly. Pass the returned load arguments unchanged to select the correct MSX machine. Keep `ridge.banks` with the source when present. The project builder attaches it to the linked program. Allow 1600 frames for Amiga boot, 300 for MSX, 250 for C64, 200 for GameTank and 150 for the others.

Customize the surface with `terrain:{heightMap:[[1,2,3],[3,1,2],[2,2,1]],relief:1,channel:1}`. Give 2–32 rows of equal width (2–32 columns), with heights from 0 to 5. The generator interpolates the grid over the playable square, cuts the waterways, calculates lighting and collision heights and checks that all seven gems are reachable. The seed shifts the river. Keep `.ridge/terrain.json` to repeat the bake.

The 2600 cartridge displays the nearest remaining crystal using its second player sprite. Its camera tracks vertically.

The generator projects a height field from each camera angle. It bakes lighting, terrain tiles and visibility samples. The cartridge handles movement, collision, camera selection, sprites and sound. Expect some popping at tree edges because occlusion is sampled in bands. The timing above was measured in romdev emulation. Hardware timing is unverified.

- For gameplay changes, edit the exported native source and call `build(game.build)`. Load the returned `outputPath` to test the revision.
- For a new landscape, edit `.ridge/orchard.js` in the exported project. Keep the spawn and all seven crystals on reachable cells. The projection tables have fixed capacities. Change the fox model in `.ridge/art.js`, or edit the platform templates inside `.ridge`.
- For SNES and Genesis, tune river coverage in `.ridge/shore.js` and reflections in `.ridge/orchard.js`. The SNES generator chooses one of six shoreline palettes in `.ridge/snes.js`. Edit the SPC700 score in `.ridge/snes-music.js` or the Genesis FM arrangement in `.ridge/genesis.c`.
- From the exported directory run `node .ridge/bake.js ../new-project` to regenerate native source and assets into a fresh folder. Then call `build({...game.build,path:"/absolute/new-project"})`. Keep the original generator folder for further edits. Rebaking uses the templates inside `.ridge`, so edits made only to the top-level native files stay in the original project.
- For an arbitrary static GLB use the walk mode described below or the NES turntable.

### Reef Rush water racing

Use the same target table and variant settings as Ridge. Choose `sceneMode:"sprint"` to generate a playable [Reef Rush](https://github.com/monteslu/retro-3d-jetski) project. Omit `path`, `terrain` and `views`. Use the returned `game.controls` and `game.goal` for your build.

```js
const game = await encodeArt({
  stage:"scene3d", sceneMode:"sprint", platform:"nes",
  intent:"homebrew", outputDir:"/absolute/new-race"
})
await loadMedia(game.loadMedia)
```

GBA, Amiga and both Macs run Crater Atoll. Race five opponents across a course with 29 buoys and 11 ramps. Edit `.sprint/atoll.json` for the layout and `.sprint/race.h` for handling, projected banks and landings. The camera rises on takeoff, and banks can hide parts of a rival.

The other builds run Breakwater Bay. Edit `.sprint/bay.js` for the course and `.sprint/channel.js` for the shore. SNES uses Mode 1. It and Genesis move the ocean under the HUD during a jump.

On NES, hold A or Up for throttle, steer with Left and Right, and use Select to switch chase height. Center the ski on the red ramps. Pass nine gates per lap for three laps. The camera rises on takeoff. The 72 course views have three elevations and share 12 water phases.

After editing a generator, run `node .sprint/bake.js ../new-course` from the project directory, then call `build({...game.build,path:"/absolute/new-course"})`.

Carry any generated `sprint.banks` file with the native project. The project builder combines it with the fixed code bank. Load the returned `outputPath` after a rebuild.

### Camera and inspection

Ridge rises over the valley during a turn, with a smaller arc on Atari 2600. On wider maps the projection gives the center more space and compresses the edges. Check pickups near the perimeter as well as the starting view when editing terrain. On NES Ridge, Select switches between 60 orbit angles and three overhead views. B cycles the current set. The compiler samples nine points per sprite cell to decide how much of the fox the terrain hides.

NES walk accepts a static GLB or the default island. Set `tileBudget` to an integer from 1 to 16128 (default 16128). Compare `exactPatterns` with `patterns` to measure the reduction. If the unique tiles fit, they stay intact. Otherwise the compiler merges similar tiles, giving more weight to frequently used patterns. Smaller budgets can blur edges.

For NES walk, Ridge and Sprint, open `game.inspector` in a browser. The offline file embeds the original exported ROM. Step through background maps, click a tile to highlight reuse and inspect the stored visibility data. The viewer approximates the palette and omits live sprites. Use romdev to playtest the actual cartridge. Rebuilding edited source leaves the original inspector unchanged.

### Forward flight

Sky Estuary uses a fixed forward camera with lateral steering. The NES stores MMC5 tile choices for 504 views. The 128 KiB Atari 2600 build switches 3F banks of timed playfield data and reuses 168 views three times per zone. These are different adaptations inspired by [Benj Edwards’ BX3D](https://www.bxfoundry.com/bx3d/).

```js
const game = await encodeArt({
  stage:"scene3d", sceneMode:"flight", platform:"nes",
  intent:"homebrew", outputDir:"/absolute/new-flight",
  cameraPath:[-30,22,-15,30],
  terrain:{seed:17, channel:0.97, relief:1.2}
})
await loadMedia(game.loadMedia)
```

Omit the last two options for the original course. Set 4–12 evenly spaced lateral offsets from −48 to 48. The curve wraps smoothly. Use an integer seed from 1 to 2147483646, a channel width multiplier from 0.85 to 1.05 and a relief multiplier from 0 to 1.4. A new route needs playtesting. Steering, fuel, shots and collision run on the console. Fly over green tanks and destroy gates to survive all three zones.

Edit the game code and call `build(game.build)`. To change terrain, edit `.flight/course.json` and run `node .flight/bake.mjs ../another-flight` from the project. Build the new folder with romdev.

### Interactive Utah teapot

```js
const spin = await encodeArt({
  stage:"scene3d", sceneMode:"turntable", intent:"homebrew",
  platform:"nes", outputDir:"/absolute/new-teapot"
})
await loadMedia(spin.loadMedia)
```

Use a new directory. Read `spin.controls` for each system's rotation, elevation and color controls. The compiler bakes shaded views into cartridge data. Each console selects views at runtime. The project contains the ROM, source, assets, license and `scene.json`. Pass `spin.build` to `build` to reassemble after edits.

| Platform | Views per turn | Elevations |
|---|---:|---:|
| `nes`, `c64` | 192 | 5 |
| `gbc`, `genesis` | 128 | 5 |
| `snes` | 120 | 5 |
| `atari7800` (SOUPER) | 120 | 3 |
| `pce` | 136 | 3 |

Only NES turntables accept a custom static GLB via `path` or a `views` override of 8, 16, 32 or 192. The renderer shades the mesh with a single glaze and ignores textures. On PC Engine the screen briefly blanks during elevation changes. The included teapot uses [Three.js control points](https://github.com/mrdoob/three.js/blob/r180/examples/jsm/geometries/TeapotGeometry.js).

### Orbiting cartridge scenes from static GLB

```js
const scene = await encodeArt({
  stage:"scene3d", intent:"homebrew", platform:"nes",
  path:"/absolute/headland.glb", views:32, outputDir:"/absolute/headland"
})
await loadMedia(scene.loadMedia)
await frame({op:"stepAndShot",frames:60,inline:true})
// Edit the exported main.s or main.asm, then rebuild.
await build({...scene.build,output:"run",frames:60,inline:true})
```

Use a fresh output directory. Omit path for the built-in Tideglass island. Choose 8, 16 or 32 evenly spaced views. For Atari 7800 omit views or set it to 8. Move relative to the camera and find all three lights. On NES, GBC and SNES use the D-pad, A/B to turn, and Start to reset. On 7800 use the joystick and two fire buttons to turn. Press both together to reset. On C64 use joystick port 2, hold fire with left or right to turn and fire with down to reset. In romdev the joystick is player 1 and fire is `b`.

| Platform | Cartridge and files | How the view changes |
|---|---|---|
| `nes` | MMC5, scene.nes, main.s | Extended attributes and a common CHR pool. One blank frame per turn step. |
| `gbc` | MBC5, scene.gbc, main.asm | Each ROM bank holds one view. DMA fills a hidden page across both VRAM banks, then switches the tile map and sprite positions together. |
| `snes` | Super FX, scene.sfc, main.asm | A 4bpp background streams into the hidden half of VRAM. The GSU calculates the player's sprite tile index and origin. |
| `atari7800` | SuperGame, scene.a78, main.s | Each of eight 16 KiB banks holds a 160A background and projection data. MARIA reads each zone directly from the selected bank. |
| `c64` | EasyFlash, scene.crt, main.s | A 16 KiB window selects the bitmap, colors and tables. VIC-II alternates between two bitmap banks. |

Pass the returned `build` object back to romdev after editing. Each project includes scene.json with the camera count, start and three goal cells, and controls. The GBC and C64 exports pack views in scene.bin. SNES uses view0.bin onward and walk.bin. The three double-buffered versions change angle every six display frames during continuous turns. All five interpolate movement over six frames. Tested in the bundled emulator cores only.

Export a static Y-up glTF 2.0 binary with an embedded buffer, triangle meshes and flat baseColorFactor materials. Keep under 16 MiB and 20,000 triangles. Textures, vertex colors, transparency and animation do not drive rendering. Simplify highly overlapping meshes. The renderer uses an orthographic orbit and four color families. NES and GBC pick one palette per tile. SNES uses a shared 16-color background palette and C64 limits each multicolor cell to three inks plus the backdrop. Use a connected ground plane with room to walk. Only the highest surface at each cell is sampled, so bridges and caves need custom logic.

The NES output contains scene.nes, main.s, scene-mmc5.cfg, tiles.chr, scene.bin and scene.json. Each view occupies 8192 bytes of scene.bin. The first two 1024-byte pages hold the nametable and MMC5 extended attributes. The next five pages hold screen X, feet Y, scale, hidden pixel count and walk height for each 32 by 32 grid cell in row order. Height 255 blocks movement. The last page is reserved. The pilot has 16 sizes and hides in eight-pixel rows. Turning uses forced blanking while the new view is copied.

### Full-screen pictures (splash, title, cutscene): use `encodeArt({stage:'tilemap'})`

Do not hand-roll a PNG-to-tile loop. The usual failure is right shapes, wrong colours and vertical striping: raw RGB values instead of palette indices, or wrong bit packing. Supported: nes, snes, genesis, sms, gg, gb, gbc, c64.

1. Size the source to the screen: Genesis 320x224, NES/SNES 256x224, SMS 256x192, GB 160x144, C64 320x200.
2. Quantize to the platform palette: `encodeArt({stage:'quantize'})`, or with a host tool against `palette({source:'platformMaster', platform, format:'png', outputPath:'/proj/art/pal.png'})`.
3. `encodeArt({stage:'tilemap', platform, pngPath, outputDir})` writes `chr.bin` (deduped tiles), `nametable.bin`, `palette.bin` and `preview.png`. The preview is rendered from the exported data: if it is right, the in-game result will be.
4. Upload `chr.bin` to VRAM, `palette.bin` to CRAM/CGRAM, `nametable.bin` to the BG plane. The response `note` gives sizes and destinations per platform.

Genesis: 4bpp tiles (32 bytes each), 40x28 cells, up to 4 palette lines of 16 colours; the encoder bin-packs colours across lines and picks a line per 8x8 cell. Name-table entries are 16-bit big-endian; set Plane A to 64 cells wide. `genesis.warnings[]` flags any cell needing more than 16 colours. NES: at most 256 unique tiles per pattern table, so busy art warns.

Platforms without a tilemap (Atari 2600 races the beam; the 7800 uses display lists) get an error with the reason; they need hand-authored per-scanline data.

## Editor formats: `importArt`

- `importArt({from:'aseprite', path, platform, outputDir})`: `.ase` (LibreSprite, Aseprite). Deduped `tile_bytes`, named `tiles[sliceName] = {tile_indices, width_tiles, height_tiles}`, and `tags[name] = {from, to, delays_ms[]}` animations. Indexed files keep the artist's palette; RGBA falls back to the platform master palette.
- `importArt({from:'tiled', path, platform, outputDir})`: Tiled `.tmj` (export JSON, not `.tmx`). Per-layer `data`, an `empty_mask` so "no tile" differs from tile 0, and `object_layers[name]` with named placements and properties.
- `importArt({from:'gif', path, platform, outputDir, frame_indices?})`: frames and delays from any GIF. GIF disposal is not applied; export with "Disposal: Replace".
- `importArt({from:'texturepacker', pngPath, manifestPath, platform, outputDir})`: TexturePacker-style PNG plus JSON (LibreSprite's "Export Sprite Sheet" JSON-Hash), with `meta.frameTags` animation groups.
- `importArt({from:'rom'})` pulls tiles out of a ROM; `emit` picks raw, C, ca65 or rgbasm output.

A worked example from palette to ROM is in the package at `examples/art-first-workflow/README.md`.

## Lifting a character from a game: meta-sprite capture

Rectangular tile regions (`tiles({op:'png', source:'path'})`, `encodeArt({stage:'crop'})`, `importArt({from:'rom'})`) are the wrong model for a character built from several hardware sprites, each with its own position, size, tile, palette, flips and priority. Multi-cell tile order differs per platform (Genesis is column-major; SNES large OBJ and NES/GB 8x16 have their own orders). Supported on genesis, snes, nes, gb, gbc, sms, gg (not C64, whose sprites are 24x21 bitmaps).

1. `loadMedia`, then step or press to a frame with the character fully on screen (not a menu; with no sprites up, captures are empty).
2. `sprites({op:'group', platform})` clusters on-screen OAM/SAT entries into objects, largest first. Pick a group's `slots`.
3. `sprites({op:'capture', platform, slots:[...] /* or rect */, name, emit:'both', outputDir})` writes `tiles.bin`, `palette.bin`/`.json`, `layout.json`, `preview.png` (rendered from the exported data) and a platform-idiomatic `<name>.h`, keeping hardware tile order.
4. Check `preview.png`; re-check any time with `sprites({op:'render', tilesPath, layoutPath})`.
5. Include `<name>.h` (Genesis: an SGDK draw helper; NES/GB: a shadow-OAM cell table; SNES: oamSet pieces; SMS: SAT cells), or get it later with `sprites({op:'emitC'})`.

`sprites({op:'preview'})` does step 2 plus a thumbnail and a ready capture call per group. `sprites({op:'extractScreenshot'})` is the lossy fallback when capture cannot be used: it crops a screenshot and flood-fills the background away.

## Moving a game between platforms

1. Study the source: `loadMedia({platform: A, path})`, `recordSession`, `disasm({target:'rom'})`.
2. Rip art: `tiles({op:'png', source:'path', platform: A, path})`.
3. Re-encode: `encodeArt({stage:'tiles', platform: B, pngPath})` in B's tile format and depth.
4. Write the target game: `build({output:'run', platform: B, source})`.
5. Inject converted art with `romPatch({op:'writeMany'})` where needed.

The tile codec handles 4 bit layouts by 4 depths. NES to GB is byte-exact at 2bpp; going up in depth (NES to SNES) gains palette room; going down (Genesis to GB) quantizes automatically. For a whole-ROM recompile instead of a remake, see the recompile guide.

## Audio

`encodeAudio({target})` converts audio to each platform's format:

- `brr`: raw 16-bit PCM to SNES BRR samples (the SPC700's only sample format), from `pcmPath`; `loop` sets the loop bit.
- `spc`: a note/duration `song` to the bundled SNES apu_blob driver's row table.
- `xgm2pcm`: Genesis sample SFX from a WAV (8-bit signed mono, 13.3 kHz or 6.65 kHz with `halfRate`, 256-padded) plus a 256-aligned C array for `XGM2_playPCM`.
- `xgm2`: Genesis music: a `.vgm`/`.vgz` compiled to an XGM2 blob plus a C array for `XGM2_play()` (a JS port of SGDK's xgm2tool; no Java). `system:'ntsc'|'pal'` forces timing.
- `maxmod`: GBA music: a tracker module (`.xm`, `.mod`, `.it`, `.s3m`) to a Maxmod soundbank (a JS port of mmutil, byte-identical to it).
- `famitone`: NES music: a FamiTracker text export to FamiTone2 ca65 data.
- `gg`, `sms`, `c64`, `lynx`, `atari7800`, `gb`, `gbc`: a note/duration `song` to that platform's bundled-driver note table (gb and gbc take multi-channel hUGEDriver songs).
- `sync32`: a note/duration `song` (up to 8 voices) to event tables for a game's own software synth. `sync32pcm`: a WAV to s16 mono samples at a ring-dividing rate.

Each target's exact input and output parameters are in the `encodeAudio` tool description. For where to get music in the first place (MIDI, trackers, transcription), read `platform({op:'doc', platform:'guide', name:'music'})`.

SNES sound is a separate SPC700 build (`platform:"spc700"`, then `.incbin` and the $2140-$2143 handshake); see the snes mental model.
