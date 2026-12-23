#include "backends/cuda/runtime/paged/vela_dense_startup.h"
#ifdef NDEBUG
#error Assertions must be enabled for the Vela overlap tests.
#endif
#include <cassert>
#include <random>
#include <algorithm>
#include <cstdio>
using namespace flyx::cuda::paged::vela_startup;
int main() {
  std::mt19937_64 rng(761253);
  size_t n = 0;
  for (size_t trial = 0; trial < 40000; ++trial) {
    size_t g = size_t(1) << (rng()%24), f = rng()%64, e = f + 2 + rng()%5500, chunk = 1 + rng()%(e-f-1);
    std::vector<Span> spans={{e*g-1,1}, {f*g,1}, {f*g, (e-f)*g}, {0,0}};
    for (size_t i = 0; i < 20; ++i) {
      size_t o = f*g + rng()%((e-f)*g);
      spans.push_back({o,1+rng()%(e*g-o)});
    }
    std::vector<size_t> w;
    const auto p = plan(f,e,g,chunk,spans,w);
    assert(p.eligible() && w.size()==spans.size());
    size_t reached = 0;
    for (size_t b=f; b<e; b=p.next(b)) {
      size_t r = p.next(b);
      assert(r>b && r<=e && r-b<=chunk);
      ++reached;
      for (size_t j=0; j<spans.size(); ++j) {
        const auto& s=spans[j];
        assert((w[j]<=reached)==(!s.bytes || s.offset+s.bytes<=r*g));
      }
    }
    assert(reached==p.chunks() && w[3]==0);
    n+=spans.size();
    spans.push_back({e*g-1,2});
    assert(!plan(f,e,g,chunk,spans,w).eligible());
  }
  std::vector<size_t> w;
  // A grant failure after the last live span must still be observed.
  const Plan trailing=plan(0,20,256,3,{{3,511},{256,510},{10,255}},w);
  assert(trailing.chunks()==7 && w.size()==3 && *std::max_element(w.begin(),w.end())==1);
  const auto max=(std::numeric_limits<size_t>::max)();
  assert(!plan(2,7,128,2,{{255,2}},w).eligible());
  assert(!plan(0,max,2,2,{{200,2}},w).eligible());
  assert(!plan(0,40,0,2,{{0,1}},w).eligible());
  assert(!plan(0,40,1,0,{{0,1}},w).eligible());
  assert(!plan(0,40,1,40,{{0,1}},w).eligible());
  assert(!plan(0,40,1,10,{{0,0}},w).eligible());
  assert(!plan(0,40,1,10,{{1,max}},w).eligible());
  assert(plan(0,max,1,2,{{max-1,1}},w).eligible());
  assert(w[0]==max/2+1);
  printf("%zu independent slab boundaries verified\n", n);
}
