// Protocol checks for the website bridge content script. The page and the
// extension are both mocked; no network is used.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

const source = readFileSync(new URL('../extension/content/site-bridge.js', import.meta.url), 'utf8')

function makeWorld() {
  const dom = new JSDOM(
    '<!doctype html><html><body><button data-qf-auto-start="true">Auto Start</button></body></html>',
    { url: 'http://127.0.0.1:5173/QuestionFlow/', runScripts: 'outside-only', pretendToBeVisual: true },
  )
  const { window } = dom
  const sent = []
  const page = []
  let failure = null
  try {
    Object.defineProperty(window.crypto, 'randomUUID', { value: () => 'bridge-1', configurable: true })
  } catch {
    window.crypto.randomUUID = () => 'bridge-1'
  }
  window.chrome = {
    runtime: {
      id: 'extension-id',
      getManifest: () => ({ version: '1.1.4' }),
      async sendMessage(message) {
        if (failure) throw new Error(failure)
        sent.push(message)
        if (message.type === 'QF_AUTO_STATUS') return { ok: true, state: 'completed' }
        return { ok: true }
      },
      onMessage: { addListener() {}, removeListener() {} },
    },
  }
  window.addEventListener('message', (event) => {
    if (event.data && typeof event.data.source === 'string' && event.data.source.startsWith('questionflow')) page.push(event.data)
  })
  vm.runInContext(source, dom.getInternalVMContext())
  const bridgeId = window.document.documentElement.getAttribute('data-questionflow-bridge-id')
  assert.ok(bridgeId, 'the bridge announces itself')
  let sequence = 0
  function ask(action, payload) {
    const id = 'req-' + ++sequence
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no response to ' + action)), 3000)
      const listener = (event) => {
        const data = event.data
        if (!data || data.source !== 'questionflow:v2:response' || data.id !== id) return
        window.clearTimeout(timer)
        window.removeEventListener('message', listener)
        resolve(data.data)
      }
      window.addEventListener('message', listener)
      // jsdom's postMessage drops source/origin, so deliver the page message as
      // the bridge would see it in a real tab.
      window.dispatchEvent(new window.MessageEvent('message', {
        data: { source: 'questionflow:v2:request', protocol: 2, bridgeId, id, action, payload },
        origin: window.location.origin,
        source: window,
      }))
    })
  }
  return {
    window,
    sent,
    page,
    ask,
    failOnce(message) { failure = message },
    clearFailure() { failure = null },
    grant: window.createAutoGrant,
    clickAutoStart() {
      window.document.querySelector('[data-qf-auto-start]')
        .dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    },
  }
}

const idle = { runId: 'R1', token: 't1', sessionId: 's1', questionId: 'q1', prompt: 'Question' }

// 1. Status works without an automatic grant.
{
  const world = makeWorld()
  const result = await world.ask('status')
  assert.equal(result.ok, true)
  assert.equal(world.sent.at(-1).type, 'QF_STATUS')
}

// 2. Automatic runs need the user's Auto Start click.
{
  const world = makeWorld()
  const denied = await world.ask('auto-submit', idle)
  assert.equal(denied.ok, false)
  assert.equal(denied.error, 'auto-start-requires-user-click')
  assert.equal(world.sent.filter((m) => m.type === 'QF_AUTO_SUBMIT').length, 0)

  // jsdom never marks an event trusted, so the paper click must not grant a run.
  world.clickAutoStart()
  const stillDenied = await world.ask('auto-submit', idle)
  assert.equal(stillDenied.error, 'auto-start-requires-user-click')
}

// 3. The grant accepts a reconcile status call as well as the first submit,
//    which is what makes "Auto Start after a reload" recover a sent question.
{
  const world = makeWorld()
  const grant = world.grant()
  assert.equal(grant.allow('R1', 1000), false, 'no click, no grant')
  grant.click(2000)
  assert.equal(grant.allow('R1', 6000), true, 'a fresh click grants the run')
  assert.equal(grant.allow('R2', 6000), false, 'the grant is for one run only')
  assert.equal(grant.allow('R1', 90000), true, 'the granted run stays valid')
  const late = world.grant()
  late.click(1000)
  assert.equal(late.allow('R9', 7000), false, 'an expired click does not grant')
  const reconcile = world.grant()
  reconcile.click(1000)
  assert.equal(reconcile.allow('R7', 3000), true, 'status may claim the click first')
  assert.equal(reconcile.run, 'R7')
}

// 4. An invalidated extension context answers immediately and announces the loss.
{
  const world = makeWorld()
  world.failOnce('Extension context invalidated.')
  const result = await world.ask('status')
  assert.equal(result.ok, false)
  assert.match(String(result.error), /Extension context invalidated/)

  const deadline = Date.now() + 1000
  while (Date.now() < deadline && !world.page.some((m) => m.source === 'questionflow:extension-lost')) {
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  assert.equal(world.page.some((m) => m.source === 'questionflow:extension-lost'), true)
}

// 5. An action from a newer page must name the mismatch, not fail silently.
{
  const world = makeWorld()
  const result = await world.ask('auto-unknown', { runId: 'R1' })
  assert.match(String(result.error), /^unknown-action:auto-unknown/)
  assert.equal(result.version, '1.1.4')
}

console.log('PASS: site bridge protocol — status, Auto Start grant, reload reconcile, lost context, unknown action')
process.exit(0)
