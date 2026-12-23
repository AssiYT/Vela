import test from 'node:test'
import assert from 'node:assert/strict'
import data from '../docs/checks-051.json' with {type:'json'}

test('distracting timer searches preserve both parts of the short exchange',()=>{
  const patterns=[/grav|mass|planet|spacetime|orbit|attract/i,/rain|light|wave|color|colour|refrac|droplet/i,
    /bread|dough|yeast|ferment|gas|sugar|microb/i,/sound|noise|vacu|space|hear|particle|astronaut/i]
  assert.equal(data.topic.length,16)
  for(const cap of [12288,24576])for(const [i,pattern] of patterns.entries()){
    const pair=data.topic.filter(d=>d.cap===cap&&d.i===i)
    assert.deepEqual(pair.map(d=>d.version).sort(),['new','old'])
    for(const row of pair){
      assert.ok(row.tries[0].compacted)
      assert.equal(row.tries[0].paired,row.version==='new')
      assert.equal(pattern.test(row.result),row.version==='new')
      if(row.version==='new')assert.doesNotMatch(row.result,/timer|shortcut|reset|pause/i)
    }
  }
})

test('recorded phone and desktop checks finish the same steps in both orders',()=>{
  assert.equal(data.repeat.length,25)
  for(const row of data.repeat){
    assert.ok(row.n>=2&&row.n<=24)
    assert.deepEqual(row.serial.data,[{count:row.n},{count:row.n}])
    assert.deepEqual(row.parallel.data,row.serial.data)
  }
  for(const [key,median,sum] of [['serial',655,15975],['parallel',327,8119]]){
    const times=data.repeat.map(row=>row[key].ms).sort((a,b)=>a-b)
    assert.equal(times[12],median)
    assert.equal(times.reduce((s,n)=>s+n,0),sum)
  }
})

test('each recorded startup has a matched copy with an injected, detected exception',()=>{
  const pairs=new Map()
  assert.equal(data.startup.length,160)
  for(const row of data.startup){
    const key=row.tag+' / '+row.task
    if(!pairs.has(key))pairs.set(key,[])
    pairs.get(key).push(row.mutated)
    assert.deepEqual(row.result,row.mutated?{count:0,reason:'uncaught'}:{count:0})
  }
  assert.equal(pairs.size,80)
  for(const flags of pairs.values())assert.deepEqual(flags.sort(),[false,true])
})

