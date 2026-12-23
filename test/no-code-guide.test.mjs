import {test} from 'node:test'
import assert from 'node:assert/strict'
import {newPageGuide} from '../server/page-qa.mjs'

test('plain-language app requests get working local controls and restart guidance',()=>{
  for(const prompt of [
    'Build a habit tracker', 'Make a personal list app', 'Create a to-do app',
    'I want a weekend organizer', 'I need an inventory tool', 'Design an offline web app for recipes'
  ]){
    const guide=newPageGuide(prompt)
    for(const cue of ['all assets local','keyboard and touch','native form validation',
      'Start empty','unless initial data is requested','Never fake an integration',
      'non-sensitive','localStorage','Restore and validate','unavailable or corrupt']){
      assert.ok(guide.includes(cue),prompt+' lacks '+cue)
    }
  }
})

test('temporary apps keep accessible controls without a durable storage default',()=>{
  for(const instruction of ['in memory only','reset on reload','do not save my entries',
    'session only','without persistence','no localStorage','keep it ephemeral']){
    const guide=newPageGuide('Make a shopping list app, '+instruction)
    assert.match(guide,/keyboard and touch/)
    assert.doesNotMatch(guide,/localStorage|restore and validate/i)
  }
})

test('page guidance stays scoped to local app requests and respects other deliverables',()=>{
  for(const prompt of ['Build a tracker in React', 'Make a Python inventory script',
    'Create inventory.json', 'Write a to-do app tutorial', 'Create a shopping list spreadsheet',
    'Build an online tracker with cloud sync', 'Create a task list API', 'Explain a habit tracker']){
    assert.equal(newPageGuide(prompt),'',prompt)
  }
  const normal=newPageGuide('Build a website with buttons')
  assert.match(normal,/native controls/)
  for(const prompt of ['Create an online inventory website', 'Build a tracker landing page',
    'Make inventory.html with buttons', 'Build a web app using Bootstrap for a task list']){
    assert.equal(newPageGuide(prompt),normal,prompt)
  }
})
