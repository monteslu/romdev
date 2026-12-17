# Amiga boot checks

Allow 800 PAL frames from cold boot before checking the starter. A missing Kickstart log can be normal while PUAE falls back to AROS. Read 16 bytes of system_ram at $30000 as big-endian words for marker $F3AA, update counter, ship X, star Y, catches, misses, joystick and fire.

The generated 880 KiB ADF is a raw boot disk. It has no Workbench filesystem. A red boot failure indicates a memory allocation or disk read failure. Use the A500 preset. Larger programs must fit the linker budget including BSS.

PUAE advances its emulation loop to complete a state restore. The test checkpoint resumes one gameplay update ahead of the saved counters. Compare two runs from the same restored checkpoint for replay tests.
