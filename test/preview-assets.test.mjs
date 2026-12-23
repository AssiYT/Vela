import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {previewAssets} from '../ui/preview-assets.js'

const page='pages/home.html'
function source(files){
  const read=[]
  const api=previewAssets(new Set(Object.keys(files)),name=>{
    assert.ok(Object.hasOwn(files,name),'Unexpected file lookup')
    read.push(name)
    return files[name]
  })
  return {...api,read}
}
test('Only listed, normalized local paths can enter the file loader',()=>{
  const svg='art/One Icon.svg'
  const {local,load,read}=source({[svg]:'<svg/>','icons.svg':'','pages/t.css':''})
  for(const name of ['../art/One%20Icon.svg?v=3#small','/art/One Icon.svg','../art/./One Icon.svg','../art/../../art/One Icon.svg']){
    if(name.includes('/../../'))assert.equal(local(name,page),null)
    else assert.equal(local(name,page),svg)
  }
  assert.equal(local('t.css',page),'pages/t.css')
  for(const s of ['../../icons.svg','../%2e%2e/icons.svg','file:///icons.svg','https://preview.invalid/icons.svg',
    '//host.invalid/icons.svg','data:text/plain,icons.svg','../art%2FOne%20Icon.svg','../art%5COne%20Icon.svg',
    'art\\One Icon.svg','/icons.svg%00','%','./missing.svg','?query','#sprite'])assert.equal(local(s,page),null)
  assert.throws(()=>load('missing.css'),/Missing local/)
  assert.deepEqual(read,[])
})
test('Nested local imports retain their own URL bases and cascade order',async()=>{
  const {styles,read}=source({
    'css/app.css':'/*abc*/ @import url("tokens/colors.css");p{color:var(--ink)}',
    'css/tokens/colors.css':'@charset "UTF-8"; :root{--ink:blue}div{background:url(../../art.svg#dot)}',
    'art.svg':'<svg width="4"/>'
  })
  const result=await styles('@import "../css/app.css?v=1" screen;div{color:red}',page)
  assert.match(result,/@media screen/)
  assert.ok(result.indexOf('--ink:blue')<result.indexOf('var(--ink)'))
  assert.ok(result.indexOf('var(--ink)')<result.indexOf('red'))
  assert.match(result,/url\("data:image\/svg\+xml;[^"]+#dot"\)/)
  assert.deepEqual(read,['css/app.css','css/tokens/colors.css','art.svg'])
})
test('Comments, missing assets and remote imports never trigger a read',async()=>{
  const {styles,read}=source({'base.css':'p{color:red}'})
  const css='/*@import "/base.css";*/ @import "https://example.invalid/css";@import "//example.invalid/theme.css";@import "missing.css";p{color:blue}'
  assert.match(await styles(css,page),/color:blue/)
  assert.deepEqual(read,[])
})
test('Reused imports remain ordered and a cycle ends at its back-edge',async()=>{
  const {styles,read}=source({'a.css':'@import "b.css";A{}','b.css':'@import "a.css";B{}'})
  assert.equal(await styles('@import "/a.css";@import "/b.css";',page),'B{}A{}A{}B{}')
  assert.deepEqual(read,['a.css','b.css'])
})
test('Quoted SVG names with spaces work without changing unrelated or incomplete URLs',async()=>{
  const {styles,read}=source({'pages/My icon.svg':'<svg/>'})
  const tail=';color:red;mask:url(#local);background:url(  missing.png  );border-image:url('+' '.repeat(40000)
  const out=await styles('background:url( "My icon.svg" )'+tail,page,null)
  assert.ok(out.startsWith('background:url("data:image/svg+xml;'))
  assert.ok(out.endsWith(tail))
  assert.deepEqual(read,['pages/My icon.svg'])
})
test('Style termination is escaped and data-URL text is encoded',async()=>{
  const {styles}=source({'x.css':'/* </STYLE> */ body{background:url(shape.svg)}','shape.svg':'<svg id="a"/> '})
  const result=await styles('@import "/x.css";',page)
  assert.doesNotMatch(result,/<\/style/i)
  assert.ok(result.includes('%3Csvg'))
})
test('Repeated imports, unique paths, aggregate CSS and image allocations are bounded',async()=>{
  const repeated=source({'a.css':'a{}'})
  await assert.rejects(repeated.styles('@import "/a.css";'.repeat(49),page),/Too many CSS imports/)
  const all=source(Object.fromEntries(Array.from({length:49},(_,i)=>[i+'.css','a{}'])))
  for(let i=0;i<48;i++)await all.load(i+'.css')
  assert.throws(()=>all.load('48.css'),/too many dependencies/)
  const large=source({'huge.css':'.x{}'.repeat(90000)})
  await assert.rejects(large.styles('@import "/huge.css";'.repeat(3),page),/CSS imports exceed/)
  const size=source({'huge.svg':'x'.repeat(524289)})
  await assert.rejects(size.svgUrl('/huge.svg',page),/too large/)
  const images=source({'big.svg':'x'.repeat(524288)})
  await assert.rejects(images.styles('p{'+('background:url(/big.svg);'.repeat(8))+'}',page),/images exceed/)
})
