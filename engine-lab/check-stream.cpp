// Vela prefill policy host tests. SPDX-License-Identifier: Apache-2.0
#include "core/interfaces/vela_profile.h"

#include <climits>
#include <cstdio>

int main(int argc, char** argv) {
  using namespace flyx::vela;
  if (argc != 2 || stage_prefill_weights() != (argv[1][0] == '1')) return 1;
  static_assert(!stage_trim(true, true, true, INT_MAX));
  static_assert(!stage_trim(true, true, true, INT_MIN));
  for (int rows = -1; rows <= 40960; ++rows) {
    for (unsigned flags = 0; flags < 8; ++flags) {
      bool use = stage_trim((flags & 1) != 0, (flags & 2) != 0, (flags & 4) != 0, rows);
      if (use != (flags == 7 && rows > 127 && rows < 1025)) return 2;
    }
  }
  std::printf("stage admission checks passed, switch %s\n", stage_prefill_weights() ? "on" : "off");
}
