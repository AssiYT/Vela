function page(name,tools,js,feature,regression,bug){
  const before=`<!doctype html><html lang="en"><meta charset="utf-8"><title>${name}</title>
<style>body{max-width:38rem;margin:3rem auto;font:18px system-ui;color:#203245}
textarea{display:block;width:100%;height:7rem;font:inherit}
button{font:inherit;margin:1rem .5rem 1rem 0}output{display:block;white-space:pre-wrap}</style>
<main><h1>${name}</h1>${tools}</main>
<script>const by=id=>document.getElementById(id)
${js}
</script></html>`
  const good=before.replace(...feature)
  return {name,before,good,bad:good.replace(...regression),bug}
}

export default [
  page('Headline editor',
    '<label>Headline<textarea id="title">Morning light</textarea></label><button id="caps">Uppercase</button><button id="undo">Undo</button><output id="meter"></output>',
    `const title=by('title')
    let previous=title.value
    function count(){by('meter').textContent=title.value.length+' characters'}
    title.oninput=count
    by('caps').onclick=()=>{
      previous=title.value
      title.value=title.value.toUpperCase()
      count()
    }
    by('undo').onclick=()=>{title.value=previous;count()}
    count()`,
    ["+' characters'","+' characters · '+(title.value.match(/\\S+/g)||[]).length+' words'"],
    ['title.value=previous;count()','previous=title.value;count()'],
    'Uppercase the headline then undo. The original capitalization is lost.'),

  page('Pinned notes',
    '<label>New note<textarea id="note">Pick up paint</textarea></label><button id="pin">Pin note</button><button id="remove">Remove newest</button><ul id="notes"><li>Repair shelf</li></ul>',
    `const list=by('notes')
    by('pin').onclick=()=>{
      const text=by('note').value.trim()
      if(!text)return
      const item=document.createElement('li')
      item.textContent=text
      list.prepend(item)
    }
    by('remove').onclick=()=>list.firstElementChild?.remove()`,
    ['list.prepend(item)',"list.prepend(item);by('note').value=''"],
    ['firstElementChild','lastElementChild'],
    'Pin the proposed note and remove newest. The older repair note disappears instead.'),

  page('Story reader',
    '<article id="story"></article><button id="back">Previous</button><button id="next">Next</button><output id="index"></output>',
    `const pages=['The gate opened.','A small bird flew out.','It carried a letter.']
    let i=0
    function show(){
      by('story').textContent=pages[i]
      by('index').textContent='Page '+(i+1)
    }
    by('back').onclick=()=>{i=Math.max(0,i-1);show()}
    by('next').onclick=()=>{i=Math.min(pages.length-1,i+1);show()}
    show()`,
    ['Math.min(pages.length-1,i+1)','(i+1)%pages.length'],
    ['Math.max(0,i-1)','Math.max(0,i-2)'],
    'Advance twice and go back once. Page three skips page two and returns to the start.')
]

