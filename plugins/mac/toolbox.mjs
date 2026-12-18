// C callers use GCC -mshort. Toolbox traps consume a Pascal stack with
// the return slot above the arguments and Boolean in its high byte.
export let header = `#ifndef ROMDEV_MAC_H
#define ROMDEV_MAC_H
typedef unsigned short UInt16;
typedef struct { short top,left,bottom,right; } Rect;
typedef struct { short v,h; } Point;
typedef struct { UInt16 red,green,blue; } RGBColor;
typedef struct { short value; RGBColor rgb; } ColorSpec;
typedef struct {
 unsigned char *baseAddr;
 UInt16 rowBytes;
 Rect bounds;
 short pmVersion,packType;
 long packSize,hRes,vRes;
 short pixelType,pixelSize,cmpCount,cmpSize;
 long planeBytes;
 void **pmTable;
 long pmReserved;
} PixMap, **PixMapHandle;
typedef struct { unsigned char reserved[22]; PixMapHandle gdPMap;
 long gdRefCon; void **gdNextGD; Rect gdRect; } GDevice, **GDHandle;
typedef void *GrafPtr;
typedef unsigned char Pattern[8];
typedef struct {Point pnLoc,pnSize;short pnMode;Pattern pnPat;} PenState;
#define gestaltQuickdrawVersion 0x71642020L
#define gestalt32BitQD 0x0200
#define gdDevType 0
#define srcCopy 0
#define TickCount ticks
#define GetKeys keys
short Gestalt(long,long *);
unsigned long ticks(void);
void keys(unsigned char *);
void chime(void);
#define ROMDEV_DATA ((const unsigned char *)0x100000UL)
`;
export let glue = `.global Gestalt
Gestalt:
 move.l 4(%sp),%d0
 .word 0xa1ad
 move.l 8(%sp),%a1
 move.l %a0,(%a1)
 rts
`;
const calls = [
  ["GetMainDevice", "GDHandle", 0xaa2a, ""],
  ["GetGDevice", "GDHandle", 0xaa32, ""],
  ["SetDepth", "short", 0xaaa2, "GDHandle,short,short,short", 0x0a13],
  ["HasDepth", "short", 0xaaa2, "GDHandle,short,short,short", 0x0a14],
  ["LockPixels", "bool", 0xab1d, "PixMapHandle", 0x40001],
  ["UnlockPixels", "void", 0xab1d, "PixMapHandle", 0x40002],
  ["GetPixBaseAddr", "unsigned char *", 0xab1d, "PixMapHandle", 0x4000f],
  ["SetEntries", "void", 0xaa3f, "short,short,const ColorSpec *"],
  ["GetPort", "void", 0xa874, "GrafPtr *"],
  ["SetPort", "void", 0xa873, "GrafPtr"],
  ["SetRect", "void", 0xa8a7, "Rect *,short,short,short,short"],
  ["OffsetRect", "void", 0xa8a8, "Rect *,short,short"],
  ["InsetRect", "void", 0xa8a9, "Rect *,short,short"],
  ["SectRect", "bool", 0xa8aa, "const Rect *,const Rect *,Rect *"],
  ["UnionRect", "void", 0xa8ab, "const Rect *,const Rect *,Rect *"],
  ["PtInRect", "bool", 0xa8ad, "Point,const Rect *"],
  ["MoveTo", "void", 0xa893, "short,short"],
  ["LineTo", "void", 0xa891, "short,short"],
  ["ClipRect", "void", 0xa87b, "const Rect *"],
  ...["Frame", "Paint", "Erase", "Invert"].map((v, i) => [
    v + "Rect",
    "void",
    0xa8a1 + i,
    "const Rect *",
  ]),
  ["RGBForeColor", "void", 0xaa14, "const RGBColor *"],
  ["RGBBackColor", "void", 0xaa15, "const RGBColor *"],
  ["GetForeColor", "void", 0xaa19, "RGBColor *"],
  ["GetBackColor", "void", 0xaa1a, "RGBColor *"],
  ["SetCPixel", "void", 0xaa16, "short,short,const RGBColor *"],
  ["GetCPixel", "void", 0xaa17, "short,short,RGBColor *"],
  ["Color2Index", "long", 0xaa33, "const RGBColor *"],
  ["Index2Color", "void", 0xaa34, "long,RGBColor *"],
  ["PenSize", "void", 0xa89b, "short,short"],
  ["PenNormal", "void", 0xa89e, ""],
  ["PenPat", "void", 0xa89d, "const Pattern *"],
  ["GetPen", "void", 0xa89a, "Point *"],
  ["GetPenState", "void", 0xa898, "PenState *"],
  ["SetPenState", "void", 0xa899, "const PenState *"],
  ["FillRect", "void", 0xa8a5, "const Rect *,const Pattern *"],
  ["ScrollRect", "void", 0xa8ef, "const Rect *,short,short,void *"],
  ["TextFont", "void", 0xa887, "short"],
  ["TextSize", "void", 0xa88a, "short"],
  ["TextFace", "void", 0xa888, "short"],
  ["DrawChar", "void", 0xa883, "short"],
  ["DrawString", "void", 0xa884, "const unsigned char *"],
  ["StringWidth", "short", 0xa88c, "const unsigned char *"],
  [
    "CopyBits",
    "void",
    0xa8ec,
    "const void *,void *,const Rect *,const Rect *,short,void *",
  ],
];
for (const [name, result, trap, args, selector] of calls) {
  const bytes =
    result === "void" ? 0 : result === "short" || result === "bool" ? 2 : 4;
  header +=
    (result === "bool" ? "short" : result) +
    " " +
    name +
    "(" +
    (args || "void") +
    ");\n";
  const size = bytes === 4 ? "l" : "w";
  glue += ".global " + name + "\n" + name + ":\n";
  if (bytes) glue += " clr." + size + " -(%sp)\n";
  let offset = 4 + bytes;
  for (const type of args ? args.split(",") : []) {
    const word = type === "short";
    glue += " move." + (word ? "w" : "l") + " " + offset + "(%sp),-(%sp)\n";
    offset += word ? 4 : 8;
  }
  if (name === "TextFace")
    glue += " move.w (%sp),%d0\n lsl.w #8,%d0\n move.w %d0,(%sp)\n";
  if (selector) glue += " move.l #" + selector + ",%d0\n";
  glue += " .word 0x" + trap.toString(16) + "\n";
  if (bytes) glue += " move." + size + " (%sp)+,%d0\n";
  if (result === "bool") glue += " lsr.w #8,%d0\n";
  if (bytes === 4 && result !== "long") glue += " move.l %d0,%a0\n";
  glue += " rts\n";
}
header += "#endif\n";
