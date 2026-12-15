#pragma once
#include "gs/GSH_Null.h"
#include "gs/GsPixelFormats.h"
#include <algorithm>
#include <cstdint>

// Play! decodes GIF packets into GS register writes. Keep its PSMCT32 image
// transfer path and rasterize a small subset of context 1 into that same RAM.
// The probe displays base 0 at either 128x96 or 320x240. No GL required.
class SoftwareGs final : public CGSH_Null {
  struct Vertex {
    int x, y; // GS 12.4 coordinates after subtraction of XYOFFSET
    uint32 color;
    int u, v; // 10.4 fixed UV
  };
  using Buffer = CGsPixelFormats::CPixelIndexorPSMCT32;
  Vertex vertices[3]{};
  unsigned count = 0;
  int x0 = 0, y0 = 0, x1 = 0, y1 = 0;

  static int64_t edge(Vertex a, Vertex b, int x, int y) {
    return int64_t(b.x-a.x)*(y-a.y) - int64_t(b.y-a.y)*(x-a.x);
  }
  static bool inclusive(Vertex a, Vertex b) {
    return a.y > b.y || (a.y == b.y && a.x < b.x);
  }
  static bool inside(int64_t e, bool closed) {
    return e > 0 || (e == 0 && closed);
  }
  void sprite(Buffer& fb, Vertex a, Vertex b) {
    int left = std::max(x0, (std::min(a.x,b.x)+7)>>4);
    int top = std::max(y0, (std::min(a.y,b.y)+7)>>4);
    int right = std::min(x1, (std::max(a.x,b.x)+7)>>4);
    int bottom = std::min(y1, (std::max(a.y,b.y)+7)>>4);
    for(int y=top; y<bottom; ++y)
      for(int x=left; x<right; ++x) fb.SetPixel(x,y,b.color);
  }
  void triangle(Buffer& fb, Vertex a, Vertex b, Vertex c, unsigned mode) {
    const bool smooth = mode & 8, textured = mode & 16;
    auto tex = m_nReg[GS_REG_TEX0_1];
    unsigned tw = (tex>>26)&15, th = (tex>>30)&15, stride = (tex>>14)&63;
    // Nearest, repeat, fixed UV and MODULATE in PSMCT32 only.
    if (textured && (!(mode&256) || !stride || tw>10 || th>10 ||
                     ((tex>>20)&63) || ((tex>>35)&3) || (m_nReg[GS_REG_CLAMP_1]&15))) return;
    Buffer image(GetRam(), (tex&16383)*256, stride);
    int64_t area = edge(a,b,c.x,c.y);
    if (!area) return;
    if (area < 0) { std::swap(a,b); area = -area; }
    int left = std::max(x0, std::min({a.x,b.x,c.x})>>4);
    int top = std::max(y0, std::min({a.y,b.y,c.y})>>4);
    int right = std::min(x1, (std::max({a.x,b.x,c.x})+15)>>4);
    int bottom = std::min(y1, (std::max({a.y,b.y,c.y})+15)>>4);
    bool inA = inclusive(b,c), inB = inclusive(c,a), inC = inclusive(a,b);
    for(int y=top; y<bottom; ++y) {
      auto u = edge(b,c,left*16+8,y*16+8);
      auto v = edge(c,a,left*16+8,y*16+8);
      for(int x=left; x<right; ++x, u+=16*(b.y-c.y), v+=16*(c.y-a.y)) {
        auto w = area-u-v;
        if (!inside(u,inA) || !inside(v,inB) || !inside(w,inC)) continue;
        uint32 color = c.color;
        if(smooth) {
          color = 0;
          for(int s=0; s<32; s+=8) {
            int64_t weighted = u*((a.color>>s)&255) + v*((b.color>>s)&255) + w*((c.color>>s)&255);
            color |= uint32((weighted + area/2)/area) << s;
          }
        }
        if (textured) {
          auto tx = ((u*a.u + v*b.u + w*c.u) / area >> 4) & ((1u<<tw)-1);
          auto ty = ((u*a.v + v*b.v + w*c.v) / area >> 4) & ((1u<<th)-1);
          uint32 sample = image.GetPixel(tx,ty);
          uint32 modulated = color & 0xFF000000;
          for(int s=0; s<24; s+=8) {
            unsigned channel = (((sample>>s)&255) * ((color>>s)&255)) >> 7;
            modulated |= std::min(channel,255u) << s;
          }
          color = modulated;
        }
        fb.SetPixel(x,y,color);
      }
    }
  }

  void WriteRegisterImpl(uint8 reg, uint64 value) override {
    CGSHandler::WriteRegisterImpl(reg,value);
    if (reg == GS_REG_PRIM) count = 0;
    if (reg != GS_REG_XYZ2 && reg != GS_REG_XYZ3) return;
    unsigned prim = m_nReg[GS_REG_PRIM] & 7;
    if (prim != 3 && prim != 6) return;
    auto xy = m_nReg[GS_REG_XYOFFSET_1];
    int x = int(value & 65535) - int(xy & 65535);
    int y = int((value>>16) & 65535) - int((xy>>32) & 65535);
    auto uv = m_nReg[GS_REG_UV];
    vertices[count++] = {x, y, uint32(m_nReg[GS_REG_RGBAQ]), int(uv&16383), int((uv>>16)&16383)};
    if (count < (prim == 3 ? 3u : 2u)) return;
    count = 0;
    if (reg != GS_REG_XYZ2) return;

    auto mode = m_nReg[(m_nReg[GS_REG_PRMODECONT]&1) ? GS_REG_PRIM : GS_REG_PRMODE];
    if (mode & 0x260) return; // context 2, fogged or alpha blended
    if (prim == 6 && (mode&16)) return;
    auto frame = m_nReg[GS_REG_FRAME_1];
    if ((frame & 0x1FF) || ((frame>>24)&63) || (frame>>32)) return;
    unsigned stride = (frame>>16) & 63;
    if (stride != 5 && stride != 2) return;
    width = stride*64;
    auto rect = m_nReg[GS_REG_SCISSOR_1];
    x0 = rect & 2047;
    x1 = std::min<int>(width, int((rect>>16)&2047)+1);
    y0 = (rect>>32) & 2047;
    y1 = std::min<int>(height(), int((rect>>48)&2047)+1);
    Buffer fb(GetRam(),0,stride);
    if (prim == 6) sprite(fb, vertices[0], vertices[1]);
    else triangle(fb, vertices[0], vertices[1], vertices[2], mode);
  }
public:
  unsigned width = 128;
  unsigned height() const { return width*3/4; }
};
