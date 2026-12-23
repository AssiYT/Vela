// Vela dense kernel admission tests. SPDX-License-Identifier: Apache-2.0
#include "backends/cuda/kernels/vela_dense.h"

#include <array>
#include <climits>
#include <cstdint>
#include <cstdio>

int main() {
  using namespace vela_dense;
  static_assert(enabled("1") && !enabled(nullptr) && !enabled("") && !enabled("0") && !enabled("10") &&
                !enabled(" 1") && !enabled("1 "));
  static_assert(eligible(16, 16, 1024, false) && !eligible(15, 16, 1024, false));
  constexpr std::array<int, 12> widths{1, 16, 48, 5120, 6144, 10240, 12288, 17408,
                                        34816, 248320, INT_MAX - 15, INT_MAX};
  constexpr std::array<int, 11> inners{1, 256, 512, 1024, 5120, 6144, 17408, 34816,
                                        131072, INT_MAX - 1023, INT_MAX};
  constexpr std::array<int, 10> offsets{-1025,-1024,-17,-16,-1,0,1,16,17,1024};
  int count = 0;
  for (int n : widths) for (int k : inners) for (int a : offsets) for (int b : offsets) {
    const int64_t N = int64_t(n) + a, K = int64_t(k) + b;
    if (N > INT_MAX || K > INT_MAX) continue;
    for (int r = -1; r <= 18; ++r) for (bool add : {false,true}) {
      const bool full = r == 16 && !add && N >= 16 && N == (N / 16) * 16 &&
                        K >= 1024 && K == (K / (4 * 256)) * (4 * 256);
      if (eligible(r, int(N), int(K), add) != full) return 1;
      ++count;
    }
  }
  std::printf("dense16 admission checks passed (%d)\n", count);
}
