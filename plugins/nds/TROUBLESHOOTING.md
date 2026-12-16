# Nintendo DS checks

- **One black screen.** Capture both displays with `frame({op:"stepAndShot",frames:60,inline:true})`. Check that each engine has a mapped VRAM bank and that direct-color pixels have bit 15 set. Starfall draws the main bitmap at 0x06000000 and the sub bitmap at 0x06200000.
- **Stylus misses the target.** Use coordinates in the lower screen's own 256×192 space. Try `input({op:"pointer",x:80,y:100,left:true})`, step several frames, then send the same point with `left:false`. The y coordinate excludes the upper display.
- **Keys appear reversed.** KEYINPUT is active low. Compare against a fresh fork using held Left for several frames.
- **A custom ARM7 stops sound or touch.** Restore the supplied ARM7 service first. Reintroduce your changes one service at a time and check both displays after each build.
