# Atari 5200 troubleshooting

- **Missing include** — Keep both `arcade.inc` and `scenery.inc` beside the forked source. For inline builds provide these as text includes. Supply base64 data in binaryIncludes for `.incbin`.
- **Blank display** — Step through startup before checking a screenshot. Check the footer and reset address, then the ANTIC display list pointer and DMA enable at $D400. The kernel expands the backdrop before enabling DMA.
- **Picture wraps halfway down** — ANTIC wraps its scan address within 4 KiB. Reload it at the split and skip the unused RAM between the two halves when drawing.
- **Game appears paused** — The kernel waits for the first movement or A. Use A for the primary trigger. Release it between separate presses. POKEY needs a POTGO write each poll.
- **Unexpected reset while switching banks** — Copy the switch and read routine to RAM before selecting another bank. Avoid reads, including instruction fetches, in the bank control region until you need to change banks again.
