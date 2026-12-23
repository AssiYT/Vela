import {projectTarget} from './project-target.mjs'

// A target guides creation. It never grants access to a path or runs a program.
const formats={
  windows:['Windows app','Use an offline index.html or React entry. Vela packages it with its Windows host. Do not write a binary.'],
  browser:['Browser app','Keep the front end self-contained for offline browser export unless a service was requested.'],
  notebook:['Jupyter notebook','Create a .ipynb edit. For a new notebook use {"path":"experiment.ipynb","cells":[{"markdown":"Question and assumptions"},{"code":"# Python source"}]} instead of content. Include runnable code, units where relevant, input checks, a baseline or sanity check and limitations. Seed randomness. Use real inputs when supplied. Never fabricate results or claim execution.'],
  python:['Python','.py source, a runnable entry point and a small check. Prefer the standard library.'],
  node:['Node.js','Use a runnable JS or TypeScript entry point with its matching module format.'],
  rust:['Rust','Use Rust source and include Cargo.toml for a new executable project.'],
  go:['Go','Provide Go source and a module file when required.'],
  r:['R','Use an .R script. State assumptions, seed randomness and check the data.'],
  powershell:['PowerShell','Use .ps1 source with safe defaults.'],
  cpp:['C++','Write C++ source and document the build command.'],
  csharp:['C#','Provide C# source and project metadata for a new application.'],
  java:['Java','Match the .java filename to its public class.'],
  csv:['CSV','Preserve delimiters, escaping and column counts.'],
  sql:['SQL','Use the requested dialect.'],
  svg:['SVG','Write a standalone .svg file.'],
  markdown:['Markdown','Write a .md file.'],
  json:['JSON','Write strict JSON with no comments.']
}
const notebookFile=p=>/\.ipynb$/i.test(p)
export function creationPlan(prose,paths){
  if(paths.size>16||[...paths].some(p=>!/\.(?:csv|tsv|json|txt|md)$/i.test(p)))return
  const kind=projectTarget(prose)
  if(!kind)return
  const [label,guide]=formats[kind]
  const app=['browser','windows'].includes(kind)
  if(paths.size&&kind!=='notebook'&&kind!=='python'&&kind!=='r')return
  return {kind,app,hint:'\nLikely deliverable: '+label+'. '+guide+' Respect explicit user choices. '+(app?'':'Keep the requested format. Do not wrap it in a web page. Give concise usage steps in summary.')}
}

export function previewFormat(turns){
  for(let i=turns.length-1;i>=0;i--){
    const t=turns[i]
    if(t.error||t.undone||t.sample||!t.touched?.length||t.route==='chat')continue
    const target=projectTarget(t.prompt)
    if(target==='windows'||target==='browser')return target
  }
  return 'windows'
}

const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const text=x=>typeof x==='string'||Array.isArray(x)&&x.every(s=>typeof s==='string')
export function notebookIssue(source,{fresh=false}={}){
  let n
  try{n=JSON.parse(source.replace(/^\uFEFF/,''))}catch{return 'Invalid notebook JSON.'}
  if(n?.nbformat!==4||!Number.isInteger(n.nbformat_minor)||n.nbformat_minor<0||!record(n.metadata)||!Array.isArray(n.cells))
    return 'Expected a version 4 Jupyter notebook with metadata and cells.'
  const ids=new Set()
  let runnable=false
  for(const [i,c] of n.cells.entries()){
    if(!['code','markdown','raw'].includes(c?.cell_type)||!record(c.metadata)||!text(c.source))
      return 'Invalid cell '+(i+1)+'. Check cell_type, metadata and source.'
    if(n.nbformat_minor>=5){
      if(typeof c.id!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(c.id)||ids.has(c.id))return 'Missing, invalid or duplicate notebook cell ID.'
      ids.add(c.id)
    }
    if(c.cell_type!=='code')continue
    if(!Array.isArray(c.outputs)||!(c.execution_count===null||Number.isSafeInteger(c.execution_count)&&c.execution_count>=0))
      return 'Invalid code cell outputs or execution_count.'
    if(fresh&&(c.execution_count!==null||c.outputs.length))return 'New notebooks must have empty outputs and null execution_count.'
    if([c.source].flat().join('').split('\n').some(line=>/^\s*[^#\s]/.test(line)))runnable=true
  }
  if(fresh&&!runnable)return 'Include at least one nonempty code cell.'
}

// Convert a compact response into ordinary text edits BEFORE planBatch so
// createOnly, read-before-rewrite, size limits and review still apply.
export function planDeliverable(obj,plan,paths){
  if(!Array.isArray(obj.edits))return
  // A standalone page is a common wrong answer to a request for a script.
  // Leave multi-file projects free to mix HTML templates and source code.
  if(plan&&!plan.app&&obj.more!==true&&obj.edits.length&&
    obj.edits.every(e=>/\.(?:html?|css)$/i.test(e?.path))&&!paths.size&&plan.kind!=='notebook')
    throw Error('Expected '+formats[plan.kind][0]+'. Return the requested source or data file, not just a web page.')
  const notebook=plan?.kind==='notebook'
  if(notebook&&obj.more!==true&&![...paths].some(notebookFile)&&!obj.edits.some(e=>notebookFile(e?.path)))
    throw Error('Expected a .ipynb notebook. Return a notebook edit with cells instead of a web page.')
  for(const edit of obj.edits){
    if(!edit||typeof edit.path!=='string')continue
    if(edit.cells!==undefined){
      if(!notebook||!notebookFile(edit.path)||paths.has(edit.path)||Object.keys(edit).some(k=>!['path','cells'].includes(k))||
         !Array.isArray(edit.cells)||edit.cells.length>128)throw Error('Use cells only for a new .ipynb file.')
      const cells=edit.cells.map((row,i)=>{
        const kind=record(row)&&Object.keys(row)[0]
        if(!['markdown','code'].includes(kind)||Object.keys(row).length!==1||typeof row[kind]!=='string')
          throw Error('Each cell must have just one markdown or code string.')
        return {id:'cell-'+(i+1),cell_type:kind,metadata:{},source:row[kind],
          ...(kind==='code'?{execution_count:null,outputs:[]}:{})}
      })
      edit.content=JSON.stringify({nbformat:4,nbformat_minor:5,metadata:{kernelspec:{name:'python3',language:'python',display_name:'Python 3'}},cells},null,2)+'\n'
      delete edit.cells
    }
    if(notebookFile(edit.path)&&!paths.has(edit.path)&&typeof edit.content==='string'){
      const issue=notebookIssue(edit.content,{fresh:true})
      if(issue)throw Error(issue)
    }
  }
}
