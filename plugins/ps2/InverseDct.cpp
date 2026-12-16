// SPDX-License-Identifier: MIT
// Direct inverse transform of an orthonormal 8x8 cosine basis. This build
// replaces the Framework MPEG reference implementation. The software GS
// examples do not decode MPEG video, so prefer a small implementation.
#include <algorithm>
#include <cmath>
#include "idct/IEEE1180.h"

namespace IDCT {
CIEEE1180::CIEEE1180() {
  for (unsigned x = 0; x < 8; ++x) {
    m_nC[x][0] = std::sqrt(1.0 / 8);
    for (unsigned u = 1; u < 8; ++u)
      m_nC[x][u] = std::cos((2 * x + 1) * u * std::acos(-1.0) / 16) / 2;
  }
}
CIEEE1180::~CIEEE1180() = default;

CInterface* CIEEE1180::GetInstance() {
  static CIEEE1180 decoder;
  return &decoder;
}

void CIEEE1180::Transform(const int16* coeff, int16* output) {
  int16 block[64];
  for (unsigned p = 0; p < 64; ++p) {
    double value = 0;
    for (unsigned f = 0; f < 64; ++f)
      value += coeff[f] * m_nC[p % 8][f % 8] * m_nC[p / 8][f / 8];
    block[p] = static_cast<int16>(std::clamp(std::floor(value + 0.5), -256.0, 255.0));
  }
  std::copy_n(block, 64, output);
}
}
