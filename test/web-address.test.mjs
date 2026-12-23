import {test} from 'node:test'
import assert from 'node:assert/strict'
import {webSession} from '../server/web.mjs'
import {handleSourceFollowup} from '../server/citations.mjs'

const root='https://docs.example.org/'
const a=root+'reference?v=4&lang=en', b=root+'reference?v=5'
const method=root+'map()', article=root+'C_(language)', nested=root+'fn(x(y))'

test('public URLs retain balanced parentheses and version parameters in requests and source receipts',async()=>{
  for(const [prompt,urls] of [
    ['Compare '+a+' with '+b,[a,b]],
    ['Compare [previous]('+a+') with [current]('+b+').',[a,b]],
    ['Read '+article,[article]],
    ['Read ('+article+').',[article]],
    ['[method]('+method+')',[method]],
    ['[nested]('+nested+').',[nested]],
    ['Read '+article+'#intro',[article]]
  ]){
    const sent=[],tools=[]
    const session=webSession(prompt,'on',{read:async url=>{
      sent.push(url)
      return {url,title:'Reference',text:'Excerpt.'}
    }})
    assert.deepEqual(session.first,{open:urls[0]},prompt)
    for (const url of urls){
      const request=session.prepare({open:url})
      const {sources}=await request.run()
      tools.push({name:request.name,status:'done',sources})
    }
    assert.deepEqual(sent,urls)
    const citation=handleSourceFollowup('Sources?',{turns:[{prompt,answer:'Done.',tools}]})
    for(const url of urls)assert.ok(citation.includes('<'+url+'>'))
    assert.throws(()=>session.prepare({open:urls[0].slice(0,-1)}))
    assert.throws(()=>session.prepare({open:root+'reference?v=6'}))
  }
})

test('multiple URLs cannot bypass code, private URL or nested redirect guards',()=>{
  for(const prompt of [
    'value = '+a+' and '+b,'Compare '+a+' and field='+b,'const src="'+a+'"; '+b,
    'curl '+a+' '+b,'fetch("'+a+'"); '+b,root+'?target='+b,
    root+'?token=SECRET and '+b,'\x60\x60\x60js\n'+a+' '+b+'\n\x60\x60\x60',
    '<fit-check>'+a+' '+b+'</fit-check>','> '+a+' '+b
  ]){
    const session=webSession(prompt,'on')
    assert.equal(session.first,null,prompt)
    for(const url of [a,b])assert.throws(()=>session.prepare({open:url}))
  }
})

test('ordinary Markdown labels and API paths are distinct from commands before a link',()=>{
  for(const name of ['fetch','curl','wget','import','export','const','function']){
    const url=root+'api/'+name
    for (const prompt of ['Read ['+name+']('+url+')', 'Read [MDN '+name+'()]('+url+')']) {
      assert.deepEqual(webSession(prompt,'on').first,{open:url})
    }
    const pair=webSession('Compare '+url+' with '+a,'on')
    assert.deepEqual(pair.first,{open:url})
    assert.equal(pair.prepare({open:a}).detail,a)
    for(const prompt of [name+' '+url,name+'("'+url+'")','curl ['+name+']('+url+')','value='+url+' '+a]){
      assert.equal(webSession(prompt,'on').first,null,prompt)
    }
  }
})
