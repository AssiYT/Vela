import {parse} from 'parse5'
import {parse as parseJS} from 'acorn'

// Only consider existing script bodies. Pair inline scripts by their order
// and attributes. A changed document, attribute or stylesheet is never
// included in the replacement.
function scripts(path,text){
  if(/\.(?:m?[jt]s|[jt]sx)$/i.test(path))return [{start:0,text}]
  if(!/\.html?$/i.test(path))return []
  const out=[],stack=[parse(text,{sourceCodeLocationInfo:true})]
  while(stack.length){
    const node=stack.pop()
    for(const child of node.childNodes||[])stack.push(child)
    if(node.tagName!=='script'||node.namespaceURI!=='http://www.w3.org/1999/xhtml')continue
    const a=Object.fromEntries(node.attrs.map(x=>[x.name,x.value]))
    if(Object.hasOwn(a,'src')||a.type&&!/^(?:module|(?:text|application)\/(?:java|ecma)script)$/i.test(a.type))continue
    const begin=node.sourceCodeLocation?.startTag,end=node.sourceCodeLocation?.endTag
    if(!begin||!end)return []
    out.push({start:begin.endOffset,text:text.slice(begin.endOffset,end.startOffset),tag:text.slice(begin.startOffset,begin.endOffset)})
  }
  return out.sort((a,b)=>a.start-b.start)
}

// Locate token edits without evaluating source. Whitespace stays with the
// following token so restoring only one edit keeps unrelated reformatting.
function tokens(s){
  const out=[],re=/\/\/[^\n\r]*|\/\*(?:[^*]|\*(?!\/))*(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\r\n])*(?:"|(?=[\r\n]|\\?$))|'(?:\\[\s\S]|[^'\\\r\n])*(?:'|(?=[\r\n]|\\?$))|[\p{L}\p{M}\d_$]+|===|!==|=>|\?\.|\+\+|--|&&|\|\||\?\?|[!<>=+\-*/%]=|\S/gu
  for(const m of s.matchAll(re)){
    out.push({value:m[0],end:m.index+m[0].length})
    if(out.length>18000)return
  }
  return out
}
function chunks(saved,draft){
  const a=tokens(saved),b=tokens(draft)
  if(!a||!b)return []
  let first=0,i=a.length,j=b.length
  while(first<i&&first<j&&a[first].value===b[first].value)first++
  while(i>first&&j>first&&a[i-1].value===b[j-1].value){i--;j--}
  const width=j-first+1,height=i-first+1
  if(width*height>1000000||Math.abs(i-j)>180)return []
  const table=new Uint16Array(width*height)
  for(let u=1;u<height;u++)for(let v=1;v<width;v++){
    const k=u*width+v
    table[k]=a[first+u-1].value===b[first+v-1].value?table[k-width-1]+1:Math.max(table[k-width],table[k-1])
  }
  const spans=[]
  let right=i,end=j
  const mark=()=>{
    if(right!==i||end!==j)spans.push({i,j,right,end})
  }
  while(i>first||j>first){
    const k=(i-first)*width+j-first
    if(i>first&&j>first&&a[i-1].value===b[j-1].value){
      mark()
      right=--i;end=--j
    }else if(j===first||i>first&&table[k-width]>=table[k-1])i--
    else j--
  }
  mark()
  const at=(list,n)=>n?list[n-1].end:0
  const choice=({i,j,right,end})=>({from:at(b,j),to:at(b,end),insert:saved.slice(at(a,i),at(a,right))})
  // Preserve a whole expression first. A name and its arguments can
  // change together even when punctuation happens to remain identical.
  const groups=[],out=[]
  for(const span of spans.reverse()){
    const last=groups.at(-1)
    if(last&&span.j-last.end<=6&&!/[;{}\r\n]/.test(draft.slice(at(b,last.end),at(b,span.j)))){
      last.right=span.right
      last.end=span.end
    }else groups.push({...span})
  }
  for(const group of groups){
    const row=choice(group)
    const {from,to,insert}=row
    const text=draft.slice(from,to)
    const end=text.search(/\r?\n/)
    // A changed final line and an appended declaration may have no
    // unchanged token separating them. Preserve the declaration.
    if(insert.trim()&&!insert.includes('\n')&&end>0&&text.slice(0,end).trim()){
      out.push({from,to:from+end,insert})
      continue
    }
    out.push(row)
  }
  return out
}

// Pair existing top-level handlers before aligning tokens. Repeated tails
// such as "show()}" in a newly added callback must not swallow a preceding
// correction. Never evaluate project code or a callback in the host.
function anchors(source){
  let body
  try{body=parseJS(source,{ecmaVersion:'latest',sourceType:'module'}).body}
  catch{return}
  const map=new Map()
  for(let n of body){
    if(n.type==='ExportNamedDeclaration'&&n.declaration)n=n.declaration
    let label
    if(n.type==='ExpressionStatement'&&n.expression.type==='AssignmentExpression'){
      const {left}=n.expression
      label=source.slice(left.start,left.end)
    }else if(n.type==='FunctionDeclaration')label=n.id?.name
    else if(n.type==='VariableDeclaration'&&n.declarations.length===1)label=n.declarations[0].id?.name
    if(!label||label.length>160)continue
    const key=n.type+' '+label
    map.set(key,map.has(key)?null:n)
  }
  return map
}
function aligned(saved,draft){
  const a=anchors(saved),b=anchors(draft)
  if(!a||!b||a.size>256||b.size>256)return chunks(saved,draft)
  const out=[],matches=[]
  for(const [key,current] of b){
    const old=a.get(key)
    if(!current||!old)continue
    if(old.start<(matches.at(-1)?.old.end??0))return []
    matches.push({old,current})
  }
  if(!matches.length)return chunks(saved,draft)
  let i=0,j=0
  function range(u,v,independent){
    const left=saved.slice(i,u),right=draft.slice(j,v)
    if(left!==right&&(left.trim()||!independent)){
      for(const row of chunks(left,right)){
        out.push({...row,from:j+row.from,to:j+row.to})
        if(out.length>=32)return
      }
    }
    i=u;j=v
  }
  for(const {old,current} of matches){
    range(old.start,current.start,true)
    if(out.length>=32)return []
    range(old.end,current.end,false)
    if(out.length>=32)return []
  }
  range(saved.length,draft.length,true)
  return out
}

export function earlierFragments(changes,files){
  let bytes=0
  const options=[]
  for(const {path,before,after} of changes){
    if(!before||!after||before===after||!Object.hasOwn(files,path)||files[path]!==after)continue
    if((bytes+=before.length+after.length)>320000)break
    const a=scripts(path,before),b=scripts(path,after)
    if(a.length!==b.length||a.length>24)continue
    for(const [k,s] of b.entries()){
      if(a[k].tag!==s.tag||a[k].text===s.text)continue
      for(const row of aligned(a[k].text,s.text)){
        const {insert}=row,from=s.start+row.from,to=s.start+row.to
        const size=to-from+insert.length
        if(!size||size>240||insert.split('\n').length>5||after.slice(from,to).split('\n').length>5)continue
        const content=after.slice(0,from)+insert+after.slice(to)
        if(content===after||content===before&&changes.length===1)continue
        // Avoid introducing an HTML end tag across the join.
        if(/\.html?$/i.test(path)&&/<\/script\b/i.test(content.slice(s.start,s.start+s.text.length+insert.length-(to-from))))continue
        if(options.some(c=>c.path===path&&c.content===content))continue
        const line=after.slice(0,from).split('\n').length
        options.push({path,content,from,to,insert,line,size})
        if(options.length>=32)return []
      }
    }
  }
  return options.sort((a,b)=>a.size-b.size).slice(0,6)
}

