import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {historicalPromptHash} from '../bench/historical-retry.mjs'

test('offline replay reconstructs exact previous diagnostics and still rejects other changes',()=>{
  const hash=m=>createHash('sha256').update(JSON.stringify(m)).digest('hex')
  const msg=content=>({role:'user',content})
  const retry=detail=>msg('Tool or format error: '+detail+'\nCorrect it and return one JSON object.')
  const old=retry('Return a single valid JSON object. Escape strings correctly and keep edits short.')
  const current=retry('Return a single valid JSON object. Escape strings correctly. Omit optional checks and examples from the retry. Keep edits short.')
  const before=msg('Task'),expected=hash([before,old])
  const transcript=[before,current]
  assert.equal(historicalPromptHash(transcript,expected),expected)
  assert.equal(historicalPromptHash(transcript,hash(transcript)),hash(transcript))
  assert.notEqual(historicalPromptHash([msg('Other task'),current],expected),expected)
  assert.notEqual(historicalPromptHash([before,msg(current.content+'.')],expected),expected)
  assert.notEqual(historicalPromptHash([before,msg('Content '+current.content)],hash([before,msg('Content '+old.content)])),hash([before,msg('Content '+old.content)]))
})

