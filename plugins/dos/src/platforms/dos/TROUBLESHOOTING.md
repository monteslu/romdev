# DOS troubleshooting

- Missing include files usually mean the build used sourcePath instead of the project folder. Use path with the folder, specify entry if needed and check project-relative spelling in %include or incbin. Move arbitrary binary formats into assets/.
- A DOSBox prompt can mean the executable exited or needs files the single-program drive lacks. Start with the supplied example and check the output after 30 frames.
- For text read with interrupt 16h, BIOS queues key presses. Use an IRQ1 handler for held movement and release. Repeated polling of an empty blocking keyboard function stalls game logic.
- A .COM file with missing data often has the wrong origin or DS points to video memory. Check org 100h and restore DS after blitting.
- Rebuild or reload for a clean machine. This adapter has no save states. Files the program creates in C: disappear on a new machine.
