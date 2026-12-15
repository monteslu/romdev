# PICO-8 troubleshooting in FAKE-08

## The build succeeds but the cart shows an error

Packaging preserves Lua as text. Inspect the first frame, check the reported line against the __lua__ section and reduce to _draw with cls(1) and print("ok",4,4,7). Restore initialization, update and drawing separately. Keep one cartridge header and one __lua__ marker. Use plain .p8 text for this build path.

## FAKE-08 shows its cart browser

If `build({output:"run"})` reports `stage:"run"` with `check:"fake08CartBrowser"`, or `frame({op:"verify"})` lists that issue, the emulator is showing its menu. Check the Lua for syntax errors and missing functions. For example, PICO-8 has no built-in `tri()`. Use `line()` or `rectfill()` to draw the ship. Rebuild, check the HUD, then move the player and inspect the next frame. A saved image alone cannot confirm gameplay.

## A button does nothing or fires twice

Check `input({op:"layout",platform:"pico8"})`. O is b and X is a. Wait for title input to unlock, hold for several frontend frames, then release explicitly. btnp repeats on long presses. For a hard drop or restart use a rising edge if repeat would be harmful.

## The HUD drifts or art vanishes

Reset camera(), clip(), pal() and palt() at the transition from world to HUD. Draw a colored rectangle under the suspect sprite and check its cell using spr. A black pixel can be transparent. Check for writes to high map rows if the lower sprite sheet changes while playing.

## The same note keeps restarting

Trigger music once on a state change. Call sfx on an event, such as the tick when a jump starts. Check pattern loop flags, channel assignments and volume. A continuously retriggered sound plays only its attack.

## A rebuilt cart loses edits

Keep main.p8 as source and choose a different export path. Directory builds prefer main.p8 over main.lua. Use entry to pick another file. Lua globals reset on reload, so test session records separately from saved data.
