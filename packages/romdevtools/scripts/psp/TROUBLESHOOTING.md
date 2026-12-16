# PSP checks

- **Build succeeds but rendering fails.** The build and export steps can run without graphics. Playing the ELF requires a GPU on the romdev server. Test an unchanged `psp/racing` on that server to separate rendering setup from a source edit.
- **Slanted or discoloured image.** The display is 480×272, but Sunset Rush uses a stride of 512 pixels and ABGR colors. Preserve the stride in every row calculation.
- **Paddle will not serve.** Press Cross with `input({op:"press",button:"b",frames:3})`. Release the button and step a few frames before another serve. The button mask is the second word in the controller record.
- **Missing music.** Preserve the channel reservation and signed 16-bit mono PCM buffers. Inspect a recording with audio using `frame({op:"video",frames:180,path:"/absolute/test.mp4"})`.
