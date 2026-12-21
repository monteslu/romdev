#define COMPACT_HUD
#define POWER_HEIGHT 2
#define SPRAY_COUNT 18
#define WAKE_STEP 5
#define MAP_STEP 5
// Quotients used in the projection fit a single 68000 DIVS.
long __divsi3(long numerator, long denominator) {
  __asm__("divs.w %1,%0" : "+d"(numerator) : "d"((short)denominator));
  return (short)numerator;
}
void *memcpy(void *dst, const void *src, unsigned long len) {
  volatile unsigned char *out = dst;
  const unsigned char *in = src;
  while (len--)
    *out++ = *in++;
  return dst;
}
unsigned long __mulsi3(unsigned long a, unsigned long b) {
  // The low 32 bits need two cross terms and one full word product.
  unsigned long result = (unsigned short)a;
  unsigned long cross = a >> 16, other = b >> 16;
  __asm__("mulu.w %1,%0" : "+d"(result) : "d"((unsigned short)b));
  __asm__("mulu.w %1,%0" : "+d"(cross) : "d"((unsigned short)b));
  __asm__("mulu.w %1,%0" : "+d"(other) : "d"((unsigned short)a));
  result += (cross + other) << 16;
  return result;
}

#ifdef PLANAR
static unsigned char coastDepth[40];
#else
#define coastDepth (back + 76800UL)
#endif
