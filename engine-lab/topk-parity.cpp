// Standalone check against llama.cpp b12986's small-k std::partial_sort.
// In an x64 MSVC developer prompt, from the patched source tree, run
// cl /nologo /std:c++17 /O2 /EHsc /DNDEBUG /Icommon /Iinclude /Iggml/include path\to\topk-parity.cpp
// topk-parity.exe
// No llama.cpp library, weights or GPU are needed.

#include "vela-compact-topk.h"

#include <cstdio>
#include <cstring>
#include <limits>
#include <random>
#include <stdexcept>

#if VELA_COMPACT_TOPK_SUPPORTED
namespace {

void check(bool condition, const char * message) {
    if (!condition) {
        throw std::runtime_error(message);
    }
}

void test_settings() {
    common_params_sampling p;
    using vela_compact_topk::eligible;
    check(eligible(p), "default sampler chain");
    p.backend_sampling = true;
    check(!eligible(p), "backend sampling");
    p.backend_sampling = false;
    p.n_probs = 3;
    check(!eligible(p), "requested probabilities");
    p.n_probs = 0;
    p.mirostat = 1;
    check(!eligible(p), "mirostat");
    p.mirostat = 0;
    p.ignore_eos = true;
    check(!eligible(p), "ignore eos");
    p.ignore_eos = false;
    p.logit_bias.push_back({2, 1.0f});
    check(!eligible(p), "logit bias");
    p.logit_bias.clear();
    p.penalty_repeat = 1.1f;
    check(!eligible(p), "repeat penalty");
    p.penalty_repeat = 1.0f;
    p.penalty_freq = 0.1f;
    check(!eligible(p), "frequency penalty");
    p.penalty_freq = 0.0f;
    p.penalty_present = 0.1f;
    check(!eligible(p), "presence penalty");
    p.penalty_present = 0.0f;
    p.dry_multiplier = 0.1f;
    check(!eligible(p), "dry");
    p.dry_multiplier = 0.0f;
    p.top_n_sigma = 1.0f;
    check(!eligible(p), "top-n sigma");
    p.top_n_sigma = -1.0f;
    p.samplers = {COMMON_SAMPLER_TYPE_TOP_P, COMMON_SAMPLER_TYPE_TOP_K};
    check(!eligible(p), "top-p before top-k");
    p.samplers.clear();
    check(!eligible(p), "missing top-k");
    p.samplers = {COMMON_SAMPLER_TYPE_TOP_K, COMMON_SAMPLER_TYPE_TOP_P};
    check(eligible(p), "top-k before top-p");
}

void test_fallbacks() {
    using vela_compact_topk::prepare;
    const int n = 65539;
    std::vector<float> logits(n);
    std::vector<llama_token_data> cur;
    check(!prepare(cur, nullptr, n, 40), "null input");
    check(!prepare(cur, logits.data(), n, 0), "k disabled");
    check(!prepare(cur, logits.data(), n, -1), "negative k");
    check(!prepare(cur, logits.data(), n, 129), "large k");
    check(!prepare(cur, logits.data(), 65535, 40), "small vocabulary");
    for (int i : {0, 2047, 2048, 2051, 65535, 65536, 65538}) {
        for (float value : {std::numeric_limits<float>::quiet_NaN(), std::numeric_limits<float>::infinity(),
                            -std::numeric_limits<float>::infinity()}) {
            logits[i] = value;
            check(!prepare(cur, logits.data(), n, 40), "nonfinite input");
        }
        logits[i] = 0;
    }
    check(prepare(cur, logits.data(), n, 40), "reuse after fallback");
    check(cur.size() == 2048, "all-tied tail should be omitted");
}

// Match the sampler's raw-pointer overload and strict comparison. Comparing
// just the selected set or just the logits would miss reordered ties.
void sort_top(std::vector<llama_token_data> & row, int k) {
    auto * first = row.data();
    std::partial_sort(first, first + k, first + row.size(),
            [](const llama_token_data & a, const llama_token_data & b) { return a.logit > b.logit; });
}

int test_order() {
    std::mt19937 rng(12345);
    std::vector<llama_token_data> stock, compact;
    int passed = 0;
    for (int n : {65536, 65537, 65538, 65539, 248320}) {
        stock.resize(n);
        std::vector<float> storage(n + 1);
        float * logits = storage.data() + 1; // deliberately offset from the SIMD alignment
        for (int variant = 0; variant < 12; ++variant) {
            for (int i = 0; i < n; ++i) {
                switch (variant) {
                    case 0: logits[i] = 1.0f; break;
                    case 1: logits[i] = i % 2 ? -0.0f : 0.0f; break;
                    case 2: logits[i] = float(i); break;
                    case 3: logits[i] = float(-i); break;
                    case 4: logits[i] = i >= n - 3 ? 5.0f : 1.0f; break;
                    case 5: logits[i] = i % 97 == 0 ? 1.0f : -1.0f; break;
                    case 6: logits[i] = float(rng() % 16); break;
                    case 7: logits[i] = float(rng() % 4096) - 2048.0f; break;
                    case 8: logits[i] = i < 2048 ? -4.0f : float(rng() % 101); break;
                    case 9: logits[i] = i % 2048 == 2047 ? std::numeric_limits<float>::max() :
                                           std::numeric_limits<float>::lowest(); break;
                    default: logits[i] = std::uniform_real_distribution<float>(-25.0f, 25.0f)(rng);
                }
            }
            for (int k : {1, 2, 10, 40, 127, 128}) {
                for (int i = 0; i < n; ++i) {
                    stock[i] = {i, logits[i], 0.0f};
                }
                check(vela_compact_topk::prepare(compact, logits, n, k), "unexpected fallback");
                check(compact.size() >= size_t(k) && compact.size() <= stock.size(), "invalid size");
                sort_top(stock, k);
                sort_top(compact, k);
                for (int rank = 0; rank < k; ++rank) {
                    const auto & a = stock[rank];
                    const auto & b = compact[rank];
                    if (a.id != b.id || std::memcmp(&a.logit, &b.logit, sizeof(float)) ||
                            std::memcmp(&a.p, &b.p, sizeof(float))) {
                        std::fprintf(stderr, "n=%d variant=%d k=%d rank=%d stock=%d compact=%d\n",
                                n, variant, k, rank, a.id, b.id);
                        throw std::runtime_error("ordered candidates differ");
                    }
                }
                ++passed;
            }
        }
    }
    return passed;
}

} // namespace
#endif

int main() {
#if VELA_COMPACT_TOPK_SUPPORTED
    try {
        test_settings();
        test_fallbacks();
        std::printf("PASS: sampler settings, fallback cases and %d ordered top-k comparisons.\n", test_order());
        return 0;
    } catch (const std::exception & e) {
        std::fprintf(stderr, "FAIL: %s\n", e.what());
        return 1;
    }
#else
    std::fprintf(stderr, "SKIP: compact top-k disabled for this compiler, STL or FP mode.\n");
    return 2;
#endif
}
