// Copyright 2026 The flyx Authors. SPDX-License-Identifier: Apache-2.0
#include "core/exec/vela_repeated_system.h"
#include "core/interfaces/vela_prefill.h"
#include <thread>
#ifdef NDEBUG
#error Assertions must be enabled for this test.
#endif
#include <cassert>
#include <climits>
#include <cstdio>
#include <random>
using flyx::vela::repeated_system;

int main(){
  using flyx::vela::compatible;
  using flyx::vela::RestoredPass;
  using flyx::vela::restored_rows;
  assert(compatible(448, 512));
  assert(compatible(512, 1535));
  assert(!compatible(448, 511));
  assert(!compatible(32, 512));
  assert(!compatible(449, 512));
  assert(!compatible(448, 1536));
  assert(!compatible(INT_MAX, 512));
  assert(!compatible(448, INT_MIN));
  assert(restored_rows == 0);
  {
    const RestoredPass outer(96);
    assert(restored_rows == 96);
    try {
      const RestoredPass inner(160);
      assert(restored_rows == 160);
      throw 1;
    } catch (int) {}
    assert(restored_rows == 96);
    std::thread other([] {
      assert(restored_rows == 0);
      const RestoredPass short_pass(72);
      assert(restored_rows == 72);
    });
    other.join();
    assert(restored_rows == 96);
  }
  assert(restored_rows == 0);
  std::mt19937 rng(80121);
  std::vector<int32_t> prompt(554, 53), previous(611, 53);
  assert(repeated_system(32, 443, 0, 544, prompt, previous) == 416);
  assert(repeated_system(32, 443, 417, 544, prompt, previous) == 0);
  assert(repeated_system(32, INT_MAX, 0, INT_MAX, prompt, previous) == 0);
  assert(repeated_system(0, 443, 0, 544, prompt, previous) == 0);
  assert(repeated_system(32, -1, 0, 544, prompt, previous) == 0);
  assert(repeated_system(32, 443, 0, 443, prompt, previous) == 0);
  assert(repeated_system(32, 443, 0, 554, prompt, previous) == 0);
  previous[442]=7;
  assert(repeated_system(32, 443, 0, 544, prompt, previous) == 0);
  previous[442]=53; previous[443]=7;
  assert(repeated_system(32, 443, 0, 544, prompt, previous) == 416);
  int hits=0;
  for(int n=0;n<250000;++n) {
    const int size=1+rng()%2048,align=1<<(rng()%8);
    const int sys=int(rng()%(size+100))-50,floor=int(rng()%(size+1));
    const int cut=(1+rng()%(size/align+2))*align;
    prompt.assign(size,55);
    previous.assign(rng()%(size*2),55);
    if((n&1)&&!previous.empty())previous[rng()%previous.size()]=77;
    const int at=repeated_system(align,sys,floor,cut,prompt,previous);
    int expected=0;
    for(int k=2*align;k<=sys;k+=align)expected=k;
    if(align==1||cut>=size||cut-expected<align||sys>=cut||expected*2<size||floor>expected||
       sys<=0||sys>int(previous.size())||!std::equal(prompt.begin(),prompt.begin()+sys,previous.begin()))
      expected=0;
    assert(at==expected);
    if(at) {
      assert(at%align==0&&at<=sys&&at>=floor&&cut-at>=align&&2*at>=size);
      ++hits;
    }
  }
  std::printf("250000 layouts checked, %d qualifying\n",hits);
  assert(hits>1000);
}

