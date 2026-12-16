/* Two phrases of eighth notes. NTSC timer periods, 0 = rest.
 * Pulse 2 plays a short plucked lead over a triangle bass. Pulse 1
 * and noise are reserved for effects. The runtime sets length-halt,
 * so count frames here and silence each channel explicitly. */
static const uint8_t lead[32] = {
  106,0,84,71,0,84,106,0,119,94,80,0,94,119,0,0,
  126,106,84,0,71,0,63,0,71,84,94,106,119,0,142,0
};
static const uint16_t bass[8] = { 426, 285, 478, 319, 507, 338, 568, 319 };
static uint8_t beat, phase, tone_left, noise_left;
static void cue(uint16_t period, uint8_t volume, uint8_t frames) {
  sound_play_tone(0, period, volume, frames);
  tone_left = frames;
}
static void impact(uint8_t period, uint8_t volume, uint8_t frames) {
  sound_play_noise(period, volume, frames);
  noise_left = frames;
}
static void audio_tick(void) {
  if (tone_left && !--tone_left) *(volatile uint8_t*)0x4000 = 0xB0;
  if (noise_left && !--noise_left) *(volatile uint8_t*)0x400C = 0x30;
  if (!phase) {
    if (lead[beat]) sound_play_tone(1, lead[beat], 5, 4);
    if (!(beat & 3)) sound_play_tone(2, bass[beat >> 2], 0, 12);
    if ((beat & 1) && !noise_left) impact((beat & 2) ? 4 : 1, 2, 2);
    beat = (beat + 1) & 31;
  }
  if (phase == 3) *(volatile uint8_t*)0x4004 = 0x72;
  if (phase == 7) *(volatile uint8_t*)0x4004 = 0x70;
  if (++phase == 11) phase = 0;
}
