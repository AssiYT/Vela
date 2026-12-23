"""Exercise the exact loader worker and wait/cleanup code with simulated CUDA operations."""
from pathlib import Path
import subprocess as sp
import sys
src=Path(sys.argv[1]).resolve(strict=True)
out=Path(sys.argv[2]).resolve(strict=True)
text=(src/'backends/cuda/runtime/paged/weight_pack.cpp').read_text(encoding='utf8')
def between(a,b):
 assert text.count(a)==1 and text.count(b)==1, (a,b)
 i=text.index(a)
 return text[i:text.index(b,i)]
thread=between('  struct DenseUploadGuard {','  std::vector<std::pair<int, size_t>> device_packed_tids;')
wait=between('    double dense_wait = 0.0;', '      uint8_t* const dst = pd.slab_bytes == 0')
tail=between('    if (dense_overlap) require_dense(dense_plan.chunks());','    host_wait_s += dense_wait;')
sync=between('  if (access_pipe.worker.joinable()) access_pipe.worker.join();','  sync_s = std::chrono::duration<double>')
assert 'upload_guard.pending = false;' in sync
body=r'''
#include "backends/cuda/runtime/paged/vela_dense_startup.h"
#include <algorithm>
#include <atomic>
#include <cassert>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <mutex>
#include <thread>
#include <utility>
#ifdef NDEBUG
#error Run the loader test with assertions on
#endif
using namespace flyx::cuda::paged::vela_startup;
struct VmmStats { void add(const VmmStats&) {} };
struct Range { size_t first_g,end_g; };
struct Expert {std::vector<Range> deferred_access;};
struct PendingDense {};
struct Runtime {
  Runtime& host_pool(){return *this;}
  int device(){return 0;}
};
#define CK(x) do {int rc=(x);assert(rc==0);} while(0)
enum class FenceStream {kH2DCritical};
std::atomic<int> workers{0},uploads{0},granted{0},drains{0},stageCalls{0},calls{0};
int failAt;
int cudaSetDevice(int){
  struct Counter{ Counter(){++workers;} ~Counter(){--workers;} };
  thread_local Counter guard;
  return 0;
}
struct TransferLanes {
 void sync(FenceStream){
   assert(workers==0);
   if(++drains==1 && (failAt==10||failAt==12))throw 10;
 }
};
struct WeightLoader {
 void sync_staging(){
   assert(workers==0 && drains>0);
   uploads=0;
   if(++stageCalls==1 && (failAt==11||failAt==12))throw 11;
 }
};
struct Table {
 void apply_pinned_arena_access(Range r,VmmStats*){
    assert(workers==1 && granted==int(r.first_g));
    int n=++calls;
    if(n==2 && r.end_g==4){
      // Prove the first slab can have an upload pending before the next grant.
      auto deadline=std::chrono::steady_clock::now()+std::chrono::seconds(3);
      while(!uploads.load()){
        assert(std::chrono::steady_clock::now()<deadline);
        std::this_thread::yield();
      }
    }
    if(failAt==n)throw n;
    granted=int(r.end_g);
 }
};
void exercise(bool overlap, bool trailing) {
  Runtime rt;
  Table tbl;
  VmmStats host_vmm;
  TransferLanes lanes;
  WeightLoader L;
  std::vector<Expert> exp_list;
  std::vector<Range> dense_deferred_access={{0,16}};
  const size_t gran=256;
  std::vector<Span> spans={{0,384},{384,128}};
  if(!trailing)spans.insert(spans.end(),{{512,512},{2046,13},{512,2304},{4071,25}});
  std::vector<PendingDense> dense_list(spans.size());
  std::vector<size_t> wait_for_dense;
  auto dense_plan=plan(0,16,gran,overlap?2:16,spans,wait_for_dense);
  bool dense_overlap=dense_plan.eligible();
  assert(dense_overlap==overlap);
  @WORKER@
  {
    @WAIT@
      auto slot=static_cast<size_t>(&pd-dense_list.data());
      assert(spans[slot].offset+spans[slot].bytes<=size_t(granted.load())*gran);
      ++uploads;
      if(failAt==9||failAt==12)throw failAt;
    }
    @TAIL@
  }
  @SYNC@
}
int main(){
  int count=0;
  for(int j=0;j<20;++j)for(bool trailing:{false,true})for(int failure=0;failure<=12;++failure){
    failAt=failure;
    granted=0;calls=0;drains=0;stageCalls=0;
    int caught=0;
    try{exercise(true,trailing);}catch(int code){caught=code;}
    assert(caught==failure && !uploads && !workers);
    assert(drains==((failure==10||failure==11)?2:1));
    assert(stageCalls==(failure==11?2:1));
    if(!failure)assert(granted==16 && calls==8);
    ++count;
  }
  failAt=0;granted=0;calls=0;drains=0;stageCalls=0;
  exercise(false,false);
  assert(granted==16 && calls==1 && !workers && !uploads && drains==1 && stageCalls==1);
  std::printf("%d scheduling and failure checks plus the serial fallback passed\n",count);
}
'''.replace('@WORKER@',thread).replace('@WAIT@',wait).replace('@TAIL@',tail).replace('@SYNC@',sync)
(out/'mock-loader.cpp').write_bytes(body.encode())
sp.run(['cl','/nologo','/std:c++20','/EHsc','/O2','/I'+str(src),'mock-loader.cpp'],cwd=out,check=True)
sp.run([str(out/'mock-loader.exe')],cwd=out,check=True,timeout=45)
