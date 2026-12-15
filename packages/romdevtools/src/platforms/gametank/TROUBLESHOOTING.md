# GameTank example troubleshooting

## Static during startup

The shooter and platformer upload pixel art to GRAM before presenting their first complete page. Give them about 175 emulator frames before checking the title. Press Start after the title has settled. The examples ignore the first 12 game ticks of input so a held restart cannot skip a screen.

## Missing rectangles or a flickering edge

Check widths and heights before changing colors. A box of size 128 on either axis vanishes. Use 127 or split the operation. Clip signed coordinates before passing them to the unsigned drawing API. Finish queued draws with gt_present() so the IRQ can drain the queue before the page swap.

If a line flickers near the top, call queue_clear_border after drawing the world. Draw any HUD text in the border after that clear. The HUD font uses a separate queued box for each lit pixel, so keep long strings on menus.

## Sound hangs on a note

Define GT_MELODY as sixteen note numbers and GT_TEMPO as the ticks between notes minus one, before including gt_sound.h. Use a pitched note on each bar boundary (indices 0, 4, 8 and 12) for the bass. Call gt_music_tick once for every presented page, including menus. It advances the sequencer, fades effects and flushes parameters to the ACP.

## A copied example fails to link

Build the fork directory to include the SDK assembly, audio firmware and linker configuration. Copying only main.c omits these dependencies. Keep the linker map within the single 32 KiB cartridge bank.
