// Resolve uniqueness on logical lines. Map the span back without rewriting
// any newline outside the edit, including when a match starts on a newline.
export function exactEdit(source,find,replace) {
  const hasCRLF=source.includes('\r\n')
  const mixed=hasCRLF && /(^|[^\r])\n/.test(source)
  let eol=hasCRLF && !mixed ? '\r\n' : '\n'
  const text=mixed ? source.replaceAll('\r\n','\n') : source
  const needle=find.replace(/\r?\n/g,eol)
  let start=text.indexOf(needle)
  if (start<0 || start!==text.lastIndexOf(needle)) return {error:start<0?'no match':'multiple matches'}
  let end=start+needle.length
  if (mixed) {
    for(let i=source.indexOf('\r\n'); i>=0 && i<end; i=source.indexOf('\r\n',i+2)) {
      if(i<start)start++
      end++
    }
    // Preserve the line endings of corresponding lines. Added lines use the
    // last local ending, or the previous one when editing the final line.
    let next=source.indexOf('\n',start)
    if(next<0)next=source.lastIndexOf('\n')
    replace=replace.replace(/\r?\n/g,()=>{
      if(next>=0){
        eol=source[next-1]==='\r'?'\r\n':'\n'
        next=next<start ? -1 : source.indexOf('\n',next+1)
        if(next>=end)next=-1
      }
      return eol
    })
  } else replace=replace.replace(/\r?\n/g,eol)
  return {content:source.slice(0,start)+replace+source.slice(end)}
}

