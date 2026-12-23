// Tasks created only after the release binary was frozen. References and tests
// never enter the workspaces passed to the agent.
import {pathToFileURL} from 'node:url'
import {strict as assert} from 'node:assert'
import {evaluate} from './projects.mjs'
import {Workspace} from '../server/workspace.mjs'
import {check} from '../server/checks.mjs'
const modules=await Promise.all(["contacts","history","expenses","waitlist","subtitles","gallery","color","reorder","outline"].map(id=>import('./fresh/'+id+'.mjs')))
export const tasks=modules.map(m=>m.default)
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  for(const entry of modules){
    const fixture=entry.default
    const stage=files=>evaluate({tasks:[fixture],Workspace,check,runAgent:async({workspace})=>{
      workspace.stageBatch(Object.entries(files).map(([path,content])=>({path,content})))
    }}).then(([row])=>row)
    const good=await stage(entry.reference)
    const bad=await stage(Object.fromEntries(Object.entries(fixture.files).map(([k,v])=>[k,v+'\n// Unchanged implementation\n'])))
    console.log(fixture.task,good.detail,'| starter',bad.detail)
    assert.equal(good.passed,true,fixture.task+' reference failed')
    assert.equal(bad.passed,false,fixture.task+' starter already passes')
  }
}

