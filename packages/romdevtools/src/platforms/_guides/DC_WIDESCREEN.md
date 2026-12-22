# Dreamcast 16:9 camera and HUD trials

Use `cheats({op:"widescreen", platform:"dreamcast", path, outputDir, plan})` or save those arguments as JSON and run `npx romdevtools widescreen request.json`. The [camera guide](WIDESCREEN.md) describes discovery and visual checks.

## Replay a disc with a RAM edit

For `action:"trial"` with `livePatch`, pass the original CHD as path. Flycast boots the same disc in separate original and edited workers on a graphics-capable host. The CHD stays unchanged. This path uses Flycast's own disc reader. The optional external chdman reader applies only to static executable lookup with `disc:true, chd:true`. Omit both flags for replay.

Find the projection in a paused gameplay session using live scan, memory inspection and controlled zoom changes. All livePatch offsets are aligned byte offsets in the 16 MiB `system_ram` region. For example, SH-4 address `0x8C123450` maps to offset `0x123450`. Never reuse a CHD sector offset or an executable file offset as a RAM offset.

The following example assumes you already confirmed an X projection scale of 320 at that illustrative offset. Replace the offset, original value, timing and inputs with your observations.

```json
{
  "action": "trial",
  "frames": 600,
  "checkpoints": [480, 600],
  "repeatBaseline": true,
  "livePatch": {
    "startFrame": 450,
    "targets": [{"offset": 1193040, "kind": "xScale", "value": 320}]
  },
  "options": {"anamorphic": true}
}
```

- Use a new output directory per trial. The report's sourceHash covers the whole CHD. A static scan on the boot file hashes only the executable. Pin subsequent trials to the CHD hash.
- startFrame is 1-based. Select a point after the camera initializes and before the first capture. The worker validates every selected float before writing. It rejects changed values other than the edited value or an exact reset to the original.
- Use 1–16 non-overlapping little-endian float32 fields. For a 4:3 source, xScale and inverseAspect multiply by 0.75. An aspect field multiplies by 4/3. Keep the vertical term intact. An X scale of 320 becomes 240. A screen center of 320 is a different field.
- Each candidate capture records `after.live.active` and cumulative camera `writes`. A single write may persist for the full trial. Repeated writes indicate the game resets a field. A RAM change alone does not prove a camera change.

## Correct a matching SH-4 sprite renderer

If the scene widens but a timer or portrait stretches, identify its drawing function and inspect its arguments. The optional `livePatch.hud` hook targets one specific calling convention. It requires plan.sourceHash and three integer properties inside hud.

| Property | Meaning |
| --- | --- |
| installFrame | Install before the renderer first executes, after its code loads and no later than startFrame. Installing after a JIT has compiled the function can leave the old code active. |
| entry | Four-byte-aligned RAM offset of the sprite function. Its first 12 bytes must match `86 2f 22 4f 84 7f f3 63 78 73 42 23`. |
| scratch | Four-byte-aligned RAM offset of 88 consecutive unused zero bytes. Verify that overlays, DMA and game allocations leave this region unused. |

The entry must receive a writable descriptor through r4. Confirm that +4 is float32 screen X in a 640-wide raster and +16 is float32 horizontal scale. The function must complete its coordinate reads before returning. A matching prologue alone does not establish those conditions.

The hook redirects calls through a short SH-4 routine that temporarily replaces X with `80 + 0.75 × X` and horizontal scale with `0.75 × scale`. It executes the displaced instructions, calls the original renderer and restores both fields on return. It leaves Y and height alone. The worker checks the entry and scratch bytes at installation and on subsequent frames. Candidate captures report `after.live.hudInstalled`. This patch affects every draw using that function, potentially including menus and cutscenes.

## Decide whether the change worked

Check repeatBaseline and reject unstable frames. Use matched controls to navigate into gameplay, steer and move. Compare the original against the corrected view at equal display height. Inspect both sides for new scenery and the top and bottom for lost detail. Probe separate detailed HUD elements such as a timer, score and gear indicator. Use strict verification with expected color probes in both side strips. Use per-frame probes when scenery changes. Inspect compare.html for missing sprites, clipping, stretched backgrounds and text. A successful report applies only to the tested revision, inputs and checkpoints. The live trial produces no patched disc.
