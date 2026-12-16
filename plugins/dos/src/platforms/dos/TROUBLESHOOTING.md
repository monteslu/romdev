# DOS troubleshooting

- Check the first entry in the build response's issues array. Smaller C reports a filename, line, column and message. NASM includes the filename and line, including errors inside nested includes. A /generated.asm diagnostic refers to the emitted assembly. Check your inline asm and function names. Use the log for errors without a source location.
- To diagnose stuck movement in Comet, hold F1 and the suspected key together for eight frames. A bright lamp means the IRQ handler received the key. Release all keys except F1 and look again. The mouse takes priority when the left button is down. Release the mouse separately with input({op:"pointer",x:100,y:330}).
- Missing include files usually mean the build used sourcePath instead of the project folder. Use path with the folder, specify entry if needed and check project-relative spelling in %include or incbin. Move arbitrary binary formats into assets/.
- A DOSBox prompt can mean the executable exited or needs additional dosFiles entries. Start with the supplied example and check the output after 30 frames.
- For text read with interrupt 16h, BIOS queues key presses. Use an IRQ1 handler for held movement and release. Repeated polling of an empty blocking keyboard function stalls game logic.
- A .COM file with missing data often has the wrong origin or DS points to video memory. Check org 100h and restore DS after blitting.
- Rebuild or reload for a clean machine. This adapter has no save states. Files the program creates in C: disappear on a new machine.
