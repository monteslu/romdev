# PlayStation 2 checks

- **Black frame.** Build an unchanged `ps2/prism` first. Capture a later frame with `frame({op:"stepAndShot",frames:90,inline:true})`. Preserve the GS setup, framebuffer addresses, GIF transfers and vertical blank wait when replacing the game loop.
- **Unresponsive controls.** Start from the supplied PADMAN path. Test the D-pad with `input({op:"press",button:"right",frames:15})` and take another screenshot. A serve or restart needs a release before a second press.
- **Silent play.** Keep the SPU2 voice setup and sample uploads. Check the sound on an actual pickup or collision with `frame({op:"video",frames:180,path:"/absolute/game.mp4"})`.
- **Link errors.** Build the project directory with romdev. Preserve the freestanding entry point and the included runtime header. This starter exports a homebrew ELF for Play! and does not include a retail disc SDK.
