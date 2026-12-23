import {parse} from 'acorn'
import {posix} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {casesFrom} from './request-examples.mjs'
import {directExamples} from './journey.mjs'

// A suggestion is an editable Try message, never a test-suite result.
// Parse a user-selected file or its matching test. No imports, setup or tests run.
const testFile=/(?:\.(?:test|spec)\.m?[jt]s$|(?:^|\/)__tests__\/[^/]+\.m?[jt]s$)/
const pathSyntax=/^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/
const names=new Set(['test','it','describe','expect','assert'])
const runners=new Set(['vitest','@jest/globals','node:test'])
const assertions=new Set(['node:assert','node:assert/strict','assert','assert/strict'])
const simple=(n,code)=>n?.type==='Identifier'&&n.name===code
const call=n=>n?.type==='CallExpression'&&!n.optional
const member=n=>n?.type==='MemberExpression'&&!n.computed&&!n.optional
const invalid=()=>{throw Error('Not a simple example')}

// Check conventional sibling paths first. For a module below src, also
// consider the same relative folder under test and tests in that package.
// Permission checks and the named-import parser still decide what can be used.
function candidatesFor(file){
  const dir=posix.dirname(file),name=posix.basename(file,posix.extname(file))
  const paths=[]
  const extensions=new Set([posix.extname(file),'.js','.mjs','.ts','.mts'])
  for(const ext of extensions){
    for(const pattern of [name+'.test',name+'.spec','__tests__/'+name,'__tests__/'+name+'.test','__tests__/'+name+'.spec'])
      paths.push(posix.join(dir,pattern+ext))
  }
  const parts=dir.split('/'),src=parts.lastIndexOf('src')
  if(src>=0){
    for(const where of ['test','tests'])for(const kind of ['test','spec'])for(const ext of extensions){
      const folder=parts.slice()
      folder[src]=where
      paths.push([...folder,name+'.'+kind+ext].join('/'))
    }
  }
  return paths.filter(path=>path.length<=200)
}

// Stop on ambiguity. A file name is only a hint. The import still has to
// resolve to the requested module, and the workspace authorizes every read.
export function nearbyTest(file,has){
  if(typeof file!=='string'||file.length>160||!pathSyntax.test(file)||!/[.]m?[jt]s$/.test(file)||
    /(?:^|\/)(?:__tests__|private|appdata|node_modules)\/|[.]d[.]m?ts$/i.test(file)||testFile.test(file))return
  const hits=candidatesFor(file).filter(has)
  if(hits.length===1)return hits[0]
}

export function editorExamples(file,content,workspace){
  try{
    if(testFile.test(file))return testExamples(file,content,name=>workspace.has(name))
    const drafts=new Set(workspace.changes().map(item=>item.path))
    const has=name=>drafts.has(name)||!!workspace.indexStamp(name)
    const path=nearbyTest(file,has)
    if(!path)return []
    const test=workspace.editorSnapshot(path)
    return testExamples(path,test.content,has)
      .filter(group=>group.file===file)
      .map(group=>({...group,testPath:path}))
  }catch{return []} // A test that cannot be read must never prevent opening the editor.
}

function literal(n,d=0){
  if(!n||d>=10)invalid()
  if(n.type==='Literal'&&!n.regex&&!n.bigint)return n.value
  if(n.type==='UnaryExpression'&&n.operator==='-'&&n.argument.type==='Literal'&&
    typeof n.argument.value==='number')return -n.argument.value
  if(n.type==='ArrayExpression')return n.elements.map(item=>literal(item,d+1))
  if(n.type==='ObjectExpression'){
    const out={}
    for(const entry of n.properties){
      if(entry.type!=='Property'||entry.computed||entry.shorthand||entry.method||entry.kind!=='init')invalid()
      const key=entry.key.type==='Identifier'?entry.key.name:entry.key.value
      if(typeof key!=='string'||key==='__proto__'||Object.hasOwn(out,key))invalid()
      out[key]=literal(entry.value,d+1)
    }
    return out
  }
  invalid()
}

function localTarget(path,spec,has){
  if(!/^(?:\.\/|(?:\.\.\/)+)[\w./-]+$/.test(spec)||spec.length>180)return
  const p=posix.join(posix.dirname(path),spec)
  if(p===path||!pathSyntax.test(p)||p.length>160||/(?:^|\/)node_modules\/|\.d\.m?ts$/.test(p)||testFile.test(p))return
  const choices=/\.m?[jt]s$/.test(p)?[p]:!posix.extname(p)?['js','ts','mjs','mts'].map(ext=>p+'.'+ext):[]
  const found=choices.filter(name=>name.length<=160&&name!==path&&!testFile.test(name)&&has(name))
  return found.length===1?found[0]:undefined
}

function imports(body,path,has){
  const targets=new Map(),checks=new Map()
  let reads=0
  for(const s of body){
    if(s.type!=='ImportDeclaration')continue
    const spec=s.source.value
    if(!s.specifiers.length||s.attributes?.length)invalid()
    if(runners.has(spec)){
      for(const binding of s.specifiers){
        const id=binding.local.name
        const direct=spec==='node:test'&&id==='test'&&binding.type==='ImportDefaultSpecifier'
        if(!direct&&(!simple(binding.imported,id)||!names.has(id)||id==='assert'))invalid()
      }
      continue
    }
    if(assertions.has(spec)){
      for(const binding of s.specifiers){
        const id=binding.local.name
        if(id==='assert'&&['ImportNamespaceSpecifier','ImportDefaultSpecifier'].includes(binding.type))
          checks.set('assert',spec.endsWith('/strict')?'strict':'normal')
        else if(['strictEqual','deepStrictEqual'].includes(binding.imported?.name)&&!names.has(id))
          checks.set(id,binding.imported.name)
        else invalid()
      }
      continue
    }
    if(++reads>8)invalid()
    const file=localTarget(path,spec,has)
    for(const binding of s.specifiers){
      const local=binding.local.name,fn=binding.imported?.name
      if(names.has(local))invalid()
      if(file&&fn&&fn!=='default'&&/^[a-zA-Z_$][\w$]{0,62}$/.test(fn))
        targets.set(local,{file,fn})
    }
  }
  return {targets,checks,nodeTest:body.some(s=>s.type==='ImportDeclaration'&&s.source.value==='node:test')}
}

function assertion(expr,{targets,checks},resolve=n=>n){
  if(!call(expr))return
  const callee=expr.callee
  let actual,expected,strict=false
  if(member(callee)&&call(callee.object)&&simple(callee.object.callee,'expect')&&
      callee.object.arguments.length===1&&expr.arguments.length===1&&
      ['toBe','toEqual','toStrictEqual'].includes(callee.property.name)){
    actual=callee.object.arguments[0]
    expected=expr.arguments[0]
    strict=callee.property.name==='toBe'
  }else if(expr.arguments.length===2){
    let kind=callee.type==='Identifier'?checks.get(callee.name):undefined
    if(member(callee)&&simple(callee.object,'assert')&&checks.has('assert')){
      kind=callee.property.name
      if(checks.get('assert')==='strict')kind=({equal:'strictEqual',deepEqual:'deepStrictEqual'})[kind]||kind
    }
    if(!['strictEqual','deepStrictEqual'].includes(kind))return
    strict=kind==='strictEqual'
    ;[actual,expected]=expr.arguments
  }
  actual=resolve(actual)
  if(!call(actual)||actual.callee.type!=='Identifier')return
  const binding=targets.get(actual.callee.name)
  if(!binding||actual.arguments.length>12)return
  const value=literal(resolve(expected))
  if(strict&&value!==null&&typeof value==='object')return
  const args=actual.arguments.map(n=>literal(resolve(n)))
  return {...binding,args,expected:value,line:expr.loc.start.line}
}

// A fixture can describe exactly one direct assertion. Resolve values,
// never names of functions or matchers. No aliases, property reads or setup.
const exampleText=c=>c.fn+'('+JSON.stringify(c.args).slice(1,-1)+') → '+JSON.stringify(c.expected)
function fixture(statements,scope,params=[],args=[]){
  if(params.length!==args.length||params.length>12||!statements.length||statements.length>13)return
  const values=new Map(),used=new Set()
  const declare=(id,expr)=>{
    if(id?.type!=='Identifier'||names.has(id.name)||values.has(id.name)||
       scope.targets.has(id.name)||scope.checks.has(id.name))invalid()
    values.set(id.name,expr)
  }
  for(const [i,p] of params.entries()){
    literal(args[i])
    declare(p,args[i])
  }
  const lookup=n=>{
    if(n?.type!=='Identifier'||!values.has(n.name))return n
    // Reusing an array or object in both the call and the expectation can
    // depend on mutation or reference identity. Do not copy it by value.
    const expr=values.get(n.name)
    if(used.has(n.name)&&['ObjectExpression','ArrayExpression','CallExpression'].includes(expr.type))invalid()
    used.add(n.name)
    return expr
  }
  let callCount=0
  for(const stmt of statements.slice(0,-1)){
    if(stmt.type!=='VariableDeclaration'||stmt.kind!=='const'||stmt.declarations.length!==1)return
    const [{id,init}]=stmt.declarations
    if(call(init)){
      if(++callCount>1||init.callee.type!=='Identifier'||!scope.targets.has(init.callee.name))return
      // Only earlier constants may be arguments of a saved call.
      for(const arg of init.arguments)literal(arg.type==='Identifier'?values.get(arg.name):arg)
    }else literal(init)
    declare(id,init)
  }
  const last=statements.at(-1)
  if(last.type&&last.type!=='ExpressionStatement')return
  const sample=assertion(last.expression,scope,lookup)
  if(!sample||used.size!==values.size)return
  // Leave very long fixtures out just as we do for other unsupported tests.
  const text=exampleText(sample)
  if(text.length<=1200&&isDeepStrictEqual(casesFrom(text),[{fn:sample.fn,args:sample.args,expected:sample.expected}]))return sample
}

function table(unit,scope){
  if(!call(unit.callee)||unit.callee.arguments.length!==1||!member(unit.callee.callee))return
  const {object,property}=unit.callee.callee
  if(!simple(property,'each')||!['it','test'].some(id=>simple(object,id))||scope.nodeTest)return
  const list=unit.callee.arguments[0]
  if(list.type!=='ArrayExpression'||!list.elements.length||list.elements.length>48)return
  return list.elements
}

function collect(nodes,scope,rows,depth=0,classFile){
  if(depth>8)invalid()
  for(const statement of nodes){
    if(statement.type==='EmptyStatement'||statement.type==='ImportDeclaration'||statement.directive)continue
    const unit=statement.expression
    if(!call(unit))invalid()
    if(['xtest','xit','xdescribe'].some(id=>simple(unit.callee,id)))continue
    if(member(unit.callee)&&simple(unit.callee.property,'skip')&&
      ['describe','test','it'].some(id=>simple(unit.callee.object,id)))continue
    const each=table(unit,scope)
    if(!each&&(unit.callee.type!=='Identifier'||!['describe','test','it'].includes(unit.callee.name)))invalid()
    const [label,body]=unit.arguments
    if(unit.arguments.length!==2||label.type!=='Literal'||typeof label.value!=='string'||
      !['ArrowFunctionExpression','FunctionExpression'].includes(body.type)||body.async||body.generator||
      (!each&&body.params.length)||body.id)invalid()
    const statements=body.body.type==='BlockStatement'?body.body.body:[{expression:body.body}]
    if(simple(unit.callee,'describe'))collect(statements,scope,rows,depth+1,classFile)
    else {
      const batch=[]
      try{
        if(classFile){
          if(!each){
            const row=sequence(statements,scope,classFile)
            if(row)batch.push(row)
          }
        }else if(each){
          // An ambiguous row invalidates the table, including malformed rows
          // after a valid prefix. Object tables and tagged templates abstain.
          for(const row of each){
            if(row?.type!=='ArrayExpression'||!row.elements.length)invalid()
            const sample=fixture(statements,scope,body.params,row.elements)
            if(!sample)invalid()
            batch.push({...sample,line:row.loc.start.line})
          }
        }else if(statements.some(s=>s.type==='VariableDeclaration')){
          const sample=fixture(statements,scope)
          if(!sample)continue
          batch.push(sample)
        }else{
          for(const stmt of statements){
            if(stmt.type&&stmt.type!=='ExpressionStatement')invalid()
            const sample=assertion(stmt.expression,scope)
            if(!sample)invalid()
            batch.push(sample)
          }
        }
      }catch{continue}
      rows.push(...batch)
      if(rows.length>48)invalid()
    }
  }
}

// A class test is a sequence of values, instance operations and one
// final expectation. Never compile a test expression as JavaScript.
const reserved=new Set(['constructor','prototype','__proto__','caller','arguments','call','bind','apply','then'])
const word=s=>typeof s==='string'&&/^[a-zA-Z_$][\w$]{0,62}$/.test(s)&&!reserved.has(s)
function atom(n){
  const value=literal(n),text=JSON.stringify(value)
  if(text.length>600||!isDeepStrictEqual(value,JSON.parse(text)))invalid()
  JSON.stringify(value,(_,v)=>{
    if(typeof v==='number'&&Number.isInteger(v)&&!Number.isSafeInteger(v))invalid()
    return v
  })
  return value
}
function sequence(statements,scope,file){
  if(!statements.length||statements.length>12)return
  const locals=new Map(),used=new Set(),ops=[],code=[]
  let size=0,fn
  function compile(n,depth=0){
    if(!n||depth>8||++size>72)invalid()
    const expr=node=>compile(node,depth+1)
    if(n.type==='Identifier'){
      const ref=locals.get(n.name)
      if(!ref)invalid()
      used.add(n.name)
      return {data:['ref',ref.i],text:'v'+ref.i,linked:ref.linked}
    }
    if(n.type==='NewExpression'||call(n)){
      if(n.arguments.length>12)invalid()
      const args=n.arguments.map(expr)
      const tail='('+args.map(a=>a.text).join(',')+')'
      const values=args.map(a=>a.data),c=n.callee
      if(n.type==='NewExpression'){
        const target=c.type==='Identifier'&&scope.targets.get(c.name)
        if(!target||target.file!==file||!word(target.fn)||/^v\d+$/.test(target.fn)||fn&&fn!==target.fn)invalid()
        fn=target.fn
        return {data:['new',values],text:'new '+fn+tail,linked:true}
      }
      if(!member(c)||!word(c.property.name))invalid()
      const base=expr(c.object),key=c.property.name
      if(!base.linked)invalid()
      return {data:['method',base.data,key,values],text:base.text+'.'+key+tail,linked:true}
    }
    if(member(n)&&word(n.property.name)){
      const base=expr(n.object),key=n.property.name
      if(!base.linked)invalid()
      return {data:['get',base.data,key],text:base.text+'.'+key,linked:true}
    }
    const value=atom(n)
    return {data:['lit',value],text:JSON.stringify(value),linked:false}
  }
  const last=statements.at(-1),q=last.expression
  if(last.type&&last.type!=='ExpressionStatement'||!call(q)||q.arguments.length!==1||
    !member(q.callee)||!['toBe','toEqual','toStrictEqual'].includes(q.callee.property.name))return
  const expect=q.callee.object
  if(!call(expect)||!simple(expect.callee,'expect')||expect.arguments.length!==1)return
  const want=q.arguments[0],expectedName=want.type==='Identifier'?want.name:undefined
  let expected=expectedName?undefined:atom(want)
  for(const s of statements.slice(0,-1)){
    if(s.type==='VariableDeclaration'&&s.kind==='const'&&s.declarations.length===1){
      const [{id,init}]=s.declarations
      if(id.type!=='Identifier'||!word(id.name)||names.has(id.name)||scope.targets.has(id.name)||
        scope.checks.has(id.name)||locals.has(id.name)||init?.type==='Identifier')return
      // Expected-only fixtures are not operations. Leave them out of the
      // numbering so equivalent scenarios can be checked for contradictions.
      if(id.name===expectedName){
        if(expected!==undefined)return
        expected=atom(init)
        continue
      }
      const value=compile(init),i=ops.length
      locals.set(id.name,{i,linked:value.linked})
      ops.push(value.data)
      code.push('const v'+i+' = '+value.text)
    }else if(s.type==='ExpressionStatement'&&call(s.expression)&&member(s.expression.callee)){
      const value=compile(s.expression)
      ops.push(value.data)
      code.push(value.text)
    }else return
  }
  const actual=compile(expect.arguments[0])
  if(!fn||!actual.linked||expected===undefined)return
  if(locals.size!==used.size||expected!==null&&typeof expected==='object'&&q.callee.property.name==='toBe')return
  ops.push(actual.data)
  code.push(actual.text)
  const expression=code.join('; ')
  if(Buffer.byteLength(expression+' → '+JSON.stringify(expected))>900)return
  return {fn,line:q.loc.start.line,ops,expected,expression}
}

export function testExamples(path,text,has,classFile){
  if(typeof path!=='string'||!testFile.test(path)||!pathSyntax.test(path)||path.length>200||
    typeof text!=='string'||Buffer.byteLength(text)>49152)return []
  try{
    const {body}=parse(text,{sourceType:'module',ecmaVersion:'latest',locations:true})
    const rows=[],groups=new Map()
    collect(body,imports(body,path,has),rows,0,classFile)
    if(classFile)return rows
    for(const {file,fn,args,expected,line} of rows){
      const key=file+'#'+fn
      const group=groups.get(key)??{file,fn,lines:[],examples:[]}
      if(group.examples.some(c=>isDeepStrictEqual(c.args,args)&&!isDeepStrictEqual(c.expected,expected)))return []
      group.lines.push(line)
      group.examples.push({fn,args,expected})
      groups.set(key,group)
    }
    const result=[]
    for(const {file,fn,lines:at,examples:all} of groups.values())for(let i=0;i<all.length;i+=6){
      const lines=at.slice(i,i+6),examples=all.slice(i,i+6)
      const request=examples.map(exampleText).join('\n')
      const prompt='Try: '+file+'\n'+request
      // Validate the round trip, including exact values, number precision,
      // conflicting examples, and the same length limits as a typed check.
      if(directExamples(prompt,'auto')?.file!==file||!isDeepStrictEqual(casesFrom(request),examples))return []
      result.push({file,fn,lines,prompt})
    }
    return result
  }catch{return []}
}
