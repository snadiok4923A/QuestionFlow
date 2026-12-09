import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = readFileSync(new URL('../extension/content/chatgpt.js',import.meta.url),'utf8')
const ctx = vm.createContext({chrome:{runtime:{onMessage:{addListener(){}}}}})
vm.runInContext(source,ctx)
const gate = ctx.createCompletionGate
const good = {busy:false,userAdded:true,assistantAdded:true,finishedControl:true,ready:true}
const observe = (g,now,patch={}) => g({...good,now,...patch}).state

let g = gate(0)
assert.equal(observe(g,100),'waiting','an idle composer alone is not completion')
assert.equal(observe(g,15000),'failed','generation start required')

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

g = gate(0)
observe(g,100,{busy:true})
assert.equal(observe(g,3000,{finishedControl:false}),'generating')
assert.equal(observe(g,9000,{ready:false}),'generating')
assert.equal(observe(g,10000,{userAdded:false}),'generating')
console.log('PASS: conservative completion gate regression checks')
