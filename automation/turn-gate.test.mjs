import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = readFileSync(new URL('../../Thought_Flow2/chrome-extension/content/qf-chatgpt.js',import.meta.url),'utf8')
const ctx = vm.createContext({chrome:{runtime:{onMessage:{addListener(){}}}}})
vm.runInContext(source,ctx)
const gate = ctx.createCompletionGate
const good = {busy:false,userAdded:true,assistantAdded:true,finishedControl:true,ready:true}
const observe = (g,now,patch={}) => g({...good,now,...patch}).state

let g = gate(0)
assert.equal(observe(g,100),'waiting','an idle composer alone is not completion')
assert.equal(observe(g,4000),'waiting','a finished turn still needs its settle window')
assert.equal(observe(g,6000),'completed','a turn that finished before the first poll is completion')

g = gate(0)
assert.equal(observe(g,100,{assistantAdded:false}),'waiting')
assert.equal(observe(g,20000,{assistantAdded:false}),'waiting','a slow start is not a failure yet')
assert.equal(observe(g,45000,{assistantAdded:false}),'failed','generation start required when no answer appears')

g = gate(0)
assert.equal(observe(g,100,{busy:true}),'generating')
assert.equal(observe(g,200),'generating')
assert.equal(observe(g,1999),'generating')
assert.equal(observe(g,2000),'completed')

g = gate(0)
observe(g,100,{busy:true})
observe(g,200)
observe(g,1000,{busy:true})
observe(g,1200)
assert.equal(observe(g,2400),'generating','resumed generation resets settling')
assert.equal(observe(g,3000),'completed')

g = gate(0)
observe(g,100,{busy:true})
assert.equal(observe(g,200,{error:'manual-stop'}),'failed')
assert.equal(observe(g,3000),'failed','failure remains terminal')

g = gate(0)
observe(g,100,{busy:true})
assert.equal(observe(g,100000,{assistantAdded:false}),'generating')
assert.equal(observe(g,600000),'failed','missing completion times out')

// The composer is not a completion condition. A placeholder or draft in it must
// not keep a visibly finished answer in Processing.
g = gate(0)
observe(g,100,{busy:true})
assert.equal(observe(g,3000,{ready:false}),'generating','settle window still applies')
assert.equal(observe(g,5000,{ready:false}),'completed','a non-empty composer does not block completion')

// The reply looks finished but its action bar never appears: fail quickly and
// name the missing condition instead of waiting for the ten-minute timeout.
g = gate(0)
observe(g,100,{busy:true})
const stalled = g({...good,now:200,finishedControl:false})
assert.equal(stalled.state,'generating')
assert.equal(stalled.missing,'response-action-buttons')
const failed = g({...good,now:122000,finishedControl:false})
assert.equal(failed.state,'failed','an idle page with a missing condition must not wait forever')
assert.match(failed.error,/completion-stalled/)
assert.match(failed.error,/response-action-buttons/)

// A long answer is legitimate: no stall while Stop is still visible.
g = gate(0)
observe(g,100,{busy:true})
assert.equal(observe(g,200000,{busy:true}),'generating','a long answer is not a stall')
assert.equal(observe(g,201000,{userAdded:false}),'generating')

// The missing-condition detail changes while the conditions change.
g = gate(0)
assert.equal(g({...good,now:100,userAdded:false}).missing,'own-question-turn')
assert.equal(g({...good,now:200,userAdded:false,assistantAdded:false}).missing,'own-question-turn,assistant-reply')

console.log('PASS: conservative completion gate regression checks')
