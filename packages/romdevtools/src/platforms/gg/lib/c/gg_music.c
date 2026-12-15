/* gg_music.c - Game Gear SN76489 PSG music driver.
 *
 * Plays a hand-authored note table on a dedicated PSG channel, one note
 * per frame-tick. Companion to gg_sfx (which keeps ch 0 free for
 * fire-and-forget sound effects and ch 3 for noise - we own ch 1/2).
 *
 * Protocol recap (port $7F, write-only):
 *   Tone latch: bit7=1, bits6-5=channel, bit4=0, bits3-0=freq_low
 *   Tone data : bit7=0, bits5-0=freq_high
 *   Vol  latch: bit7=1, bits6-5=channel, bit4=1, bits3-0=attenuation
 *
 * Attenuation: 0=loudest, 15=silent (2 dB steps).
 *
 * Song table format (see gg_music.h music_note_t):
 *   - .note = 10-bit PSG divider (0 = rest), .dur = frame count
 *   - sentinel row {0, 0} marks end-of-song
 *
 * The note table IS the song - no compression, no compiler - you can
 * read the melody right in this file. Add or edit songs by appending
 * a music_note_t[] array and bass line and bumping music_song_count.
 */

#include "gg_music.h"
#include "gg_hw.h"

#define MUSIC_CHANNEL 2  /* PSG ch 2 - ch 0 reserved for gg_sfx */
#define MUSIC_VOLUME  5  /* attenuation; lower = louder, 3 ≈ -6 dB */

static void psg_write(uint8_t b) {
  PORT_H_COUNTER = b;            /* port $7F = PSG write port */
}

static void psg_set_tone(uint8_t ch, uint16_t freq) {
  /* Two-byte latch+data for tone frequency. */
  psg_write((uint8_t)(0x80 | (ch << 5) | (freq & 0x0F)));
  psg_write((uint8_t)((freq >> 4) & 0x3F));
}

static void psg_set_attn(uint8_t ch, uint8_t attn) {
  psg_write((uint8_t)(0x90 | (ch << 5) | (attn & 0x0F)));
}

/* shmup */
static const music_note_t song0[] = {
  {127,11}, {  0,11}, {170,11}, {  0,11}, {143,11}, {  0,11}, {127,11}, {  0,11},
  {214,11}, {170,11}, {143,11}, {  0,11}, {170,11}, {  0,11}, {214,11}, {  0,11},
  {160,11}, {  0,11}, {214,11}, {127,11}, {  0,11}, {214,11}, {  0,11}, {160,11},
  {143,11}, {  0,11}, {191,11}, {  0,11}, {143,11}, {113,11}, {  0,11}, {191,11},
  {127,11}, {  0,11}, {214,11}, {170,11}, {  0,11}, {143,11}, {127,11}, {  0,11},
  {143,11}, {  0,11}, {170,11}, {214,11}, {127,11}, {  0,11}, {214,11}, {170,11},
  {160,11}, {  0,11}, {127,11}, {214,11}, {127,11}, {  0,11}, {143,11}, {214,11},
  {113,11}, {  0,11}, {143,11}, {170,11}, {  0,11}, {  0,11}, {113,11}, {127,11},
  { 0, 0 }
};
static const uint16_t bass0[] = { 509, 855, 640, 570, 509, 855, 640, 679 };

/* racing */
static const music_note_t song1[] = {
  {170,10}, {113,10}, {  0,10}, {170,10}, {113,10}, {127,10}, {  0,10}, {143,10},
  {191,10}, {  0,10}, {113,10}, {  0,10}, {143,10}, {  0,10}, {143,10}, {113,10},
  {170,10}, {113,10}, {  0,10}, {170,10}, {191,10}, {170,10}, {  0,10}, {113,10},
  {127,10}, {  0,10}, {160,10}, {  0,10}, {191,10}, {  0,10}, {191,10}, {127,10},
  {170,10}, {  0,10}, {143,10}, {170,10}, {113,10}, {127,10}, {  0,10}, {143,10},
  {113,10}, {  0,10}, {191,10}, {143,10}, {  0,10}, {143,10}, {127,10}, {113,10},
  {127,10}, {  0,10}, {214,10}, {170,10}, {  0,10}, {127,10}, {  0,10}, {143,10},
  {170,10}, {  0,10}, {214,10}, {  0,10}, {143,10}, {  0,10}, {191,10}, {170,10},
  { 0, 0 }
};
static const uint16_t bass1[] = { 679, 570, 679, 762, 679, 570, 509, 855 };

/* platformer */
static const music_note_t song2[] = {
  {170,13}, {143,13}, {  0,13}, {127,13}, {  0,13}, {143,13}, {170,13}, {191,13},
  {214,13}, {127,13}, {  0,13}, {214,13}, {  0,13}, {170,13}, {  0,13}, {143,13},
  {113,13}, {191,13}, {  0,13}, {143,13}, {  0,13}, {113,13}, {127,13}, {143,13},
  {127,13}, {214,13}, {  0,13}, {160,13}, {  0,13}, {127,13}, {  0,13}, {  0,13},
  {170,13}, {143,13}, {  0,13}, {127,13}, {  0,13}, {143,13}, {170,13}, {191,13},
  {160,13}, {127,13}, {  0,13}, {214,13}, {  0,13}, {127,13}, {  0,13}, {160,13},
  {143,13}, {191,13}, {  0,13}, {113,13}, {143,13}, {191,13}, {  0,13}, {113,13},
  {127,13}, {  0,13}, {170,13}, {  0,13}, {214,13}, {  0,13}, {191,13}, {170,13},
  { 0, 0 }
};
static const uint16_t bass2[] = { 855, 509, 570, 640, 855, 640, 570, 509 };

static const uint16_t * const bass_lines[] = { bass0, bass1, bass2 };
static const uint16_t *bass;
static const music_song_t songs[] = {
  { song0, 1 }, { song1, 1 }, { song2, 1 }
};
const uint8_t music_song_count = 3;

/* ── Engine state ─────────────────────────────────────────────────── */
static const music_note_t *cur_song;
static uint8_t cur_song_loop;
static uint16_t cur_pos;
static uint8_t cur_remaining;  /* frames left on the current row */
static uint8_t playing;

void music_init(void) {
  cur_song = 0;
  cur_song_loop = 0;
  cur_pos = 0;
  cur_remaining = 0;
  playing = 0;
  psg_set_attn(1, 0x0F);
  /* Silence the music channel up front. */
  psg_set_attn(MUSIC_CHANNEL, 0x0F);
}

static void start_row(void) {
  uint16_t note = cur_song[cur_pos].note;
  uint8_t dur  = cur_song[cur_pos].dur;
  if (dur == 0) {
    /* End sentinel. */
    if (cur_song_loop) {
      cur_pos = 0;
      note = cur_song[0].note;
      dur  = cur_song[0].dur;
      if (dur == 0) {
        /* Empty song - bail. */
        music_stop();
        return;
      }
    } else {
      music_stop();
      return;
    }
  }
  if (note == NOTE_REST) {
    psg_set_attn(MUSIC_CHANNEL, 0x0F);  /* silent rest */
  } else {
    psg_set_tone(MUSIC_CHANNEL, note);
    psg_set_attn(MUSIC_CHANNEL, MUSIC_VOLUME);
  }
  /* Accompany eight bars of eight notes. Guard against a longer
   * replacement melody reading past the eight stored bass roots. */
  if (!(cur_pos & 1) || (cur_pos & 7) == 3) {
    uint16_t n = bass[(cur_pos >> 3) & 7];
    if ((cur_pos & 7) == 3) n >>= 1;
    psg_set_tone(1, n);
    psg_set_attn(1, 7);
  }
  cur_remaining = dur;
}

void music_play(uint8_t song_idx) {
  if (song_idx >= music_song_count) return;
  bass = bass_lines[song_idx];
  cur_song = songs[song_idx].notes;
  cur_song_loop = songs[song_idx].loop;
  cur_pos = 0;
  playing = 1;
  start_row();
}

void music_stop(void) {
  playing = 0;
  psg_set_attn(1, 0x0F);
  psg_set_attn(MUSIC_CHANNEL, 0x0F);
}

void music_update(void) {
  if (!playing) return;
  if (cur_remaining == 0) return;  /* defensive */
  cur_remaining--;
  if (cur_remaining == 4 && cur_song[cur_pos].note != NOTE_REST) psg_set_attn(2, 11);
  if (cur_remaining == 1) psg_set_attn(2, 15);
  if (cur_remaining == 0) {
    cur_pos++;
    start_row();
  }
}
