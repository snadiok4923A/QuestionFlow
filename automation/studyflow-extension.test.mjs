// StudyFlow unified extension checks: shared handshake, site gating, message
// routing and QuestionFlow -> ThoughtFlow chapter-note relay. Mocked tabs and
// page; no browser or network is used.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

const ext = new URL('../../Thought_Flow2/chrome-extension/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('manifest.json', ext), 'utf8'))
const qfBridgeSource = readFileSync(new URL('content/site-bridge.js', ext), 'utf8')
const tfBridgeSource = readFileSync(new URL('content/thoughtflow-bridge.js', ext), 'utf8')
const qfBackgroundSource = readFileSync(new URL('qf-background.js', ext), 'utf8')

// 1. One StudyFlow identity with both website feature sets.
{
  assert.equal(manifest.name, 'StudyFlow')
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
  assert.ok(manifest.key, 'stable Chrome extension ID key')
  assert.ok(manifest.host_permissions.includes('https://snadiok4923a.github.io/QuestionFlow/*'))
  assert.ok(manifest.host_permissions.includes('https://snadiok4923a.github.io/Thought_Flow2/*'))
  assert.ok(manifest.host_permissions.includes('http://localhost/*'))
  const scripts = manifest.content_scripts.flatMap((s) => s.js)
  for (const file of ['content/thoughtflow-bridge.js', 'content/site-bridge.js', 'content/qf-chatgpt.js']) {
    assert.ok(scripts.includes(file), file)
  }
  const chat = manifest.content_scripts.find((s) => s.js.includes('content/qf-chatgpt.js'))
  assert.ok(chat.matches.includes('https://chatgpt.com/*'))
  const firefox = JSON.parse(readFileSync(new URL('manifest.firefox.json', ext), 'utf8'))
  assert.equal(firefox.name, 'StudyFlow')
  assert.equal(firefox.version, manifest.version)
  assert.equal(firefox.browser_specific_settings.gecko.id, 'studyflow@studyflow.local')
  assert.ok(firefox.background.scripts.includes('qf-background.js'))
}

// 2. QF bridge answers the common handshake and keeps protocol v2 on QuestionFlow only.
async function qfWorld(url, version = '2.0.0') {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url, runScripts: 'outside-only', pretendToBeVisual: true,
  })
  const { window } = dom
  const sent = []
  window.chrome = {
    runtime: {
      id: 'studyflow-id',
      getManifest: () => ({ name: 'StudyFlow', version }),
      async sendMessage(message) { sent.push(message); return { ok: true } },
      onMessage: { addListener() {}, removeListener() {} },
    },
  }
  const page = []
  window.addEventListener('message', (event) => {
    if (event.data && typeof event.data.source === 'string') page.push(event.data)
  })
  vm.runInContext(qfBridgeSource, dom.getInternalVMContext())
  await new Promise((r) => setTimeout(r, 20))
  return { window, sent, page }
}

{
  const { window, sent, page } = await qfWorld('https://snadiok4923a.github.io/QuestionFlow/')
  const root = window.document.documentElement
  assert.equal(root.getAttribute('data-questionflow-extension'), 'ready')
  assert.equal(root.getAttribute('data-questionflow-protocol'), '2')
  assert.equal(root.getAttribute('data-companion-extension'), 'ready')
  assert.equal(root.getAttribute('data-companion-protocol'), '1')
  assert.equal(root.getAttribute('data-companion-version'), '2.0.0')
  assert.ok(page.some((m) => m.source === 'questionflow:ready' && m.version === '2.0.0'))

  window.dispatchEvent(new window.MessageEvent('message', {
    data: { source: 'companion-probe', nonce: 'n1', site: 'questionflow', protocol: 1 },
    origin: window.location.origin, source: window,
  }))
  await new Promise((r) => setTimeout(r, 20))
  const reply = page.find((m) => m.source === 'companion-status' && m.nonce === 'n1')
  assert.ok(reply, 'QF bridge answers companion-probe')
  assert.equal(reply.site, 'questionflow')
  assert.equal(reply.version, '2.0.0')
  assert.equal(reply.protocol, 1)
  assert.equal(reply.capabilities.notes, true)

  // New actions reach the background with the QF_ prefix.
  const bridgeId = root.getAttribute('data-questionflow-bridge-id')
  const ask = (id, action, payload) => window.dispatchEvent(new window.MessageEvent('message', {
    data: { source: 'questionflow:v2:request', protocol: 2, bridgeId, id, action, payload },
    origin: window.location.origin, source: window,
  }))
  ask('r1', 'notes-status')
  ask('r2', 'auto-answer', { token: 't', sessionId: 's', questionId: 'q' })
  ask('r3', 'notes-list-chapters')
  await new Promise((r) => setTimeout(r, 30))
  assert.ok(sent.some((m) => m.type === 'QF_NOTES_STATUS'))
  assert.ok(sent.some((m) => m.type === 'QF_READ_ANSWER'))
  assert.ok(sent.some((m) => m.type === 'QF_NOTES_LIST'))
}

{
  // Localhost development URL is also recognized.
  const { window } = await qfWorld('http://localhost:5173/QuestionFlow/')
  assert.equal(window.document.documentElement.getAttribute('data-questionflow-extension'), 'ready')
}
{
  // ThoughtFlow origin does not get QuestionFlow markers.
  const { window, page } = await qfWorld('http://localhost:5173/Thought_Flow2/')
  assert.equal(window.document.documentElement.getAttribute('data-questionflow-extension'), null)
  assert.equal(page.length, 0)
}

// 3. ThoughtFlow bridge answers companion-probe and relays chapter notes both ways.
async function tfWorld(url, version = '2.0.0') {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url, runScripts: 'outside-only', pretendToBeVisual: true,
  })
  const { window } = dom
  let runtimeListener = null
  window.chrome = {
    runtime: {
      id: 'studyflow-id',
      getManifest: () => ({ name: 'StudyFlow', version }),
      onMessage: { addListener(fn) { runtimeListener = fn }, removeListener() {} },
      sendMessage() {},
    },
  }
  const page = []
  window.addEventListener('message', (event) => {
    if (event.data && typeof event.data.source === 'string') page.push(event.data)
  })
  vm.runInContext(tfBridgeSource, dom.getInternalVMContext())
  await new Promise((r) => setTimeout(r, 20))
  return { window, page, runtime: () => runtimeListener }
}

{
  const { window, page, runtime } = await tfWorld('https://snadiok4923a.github.io/Thought_Flow2/')
  const root = window.document.documentElement
  assert.equal(root.getAttribute('data-thoughtflow-bridge'), 'ready')
  assert.equal(root.getAttribute('data-companion-extension'), 'ready')
  assert.equal(root.getAttribute('data-companion-version'), '2.0.0')

  window.dispatchEvent(new window.MessageEvent('message', {
    data: { source: 'companion-probe', nonce: 'n2', site: 'thoughtflow', protocol: 1 },
    origin: window.location.origin, source: window,
  }))
  await new Promise((r) => setTimeout(r, 20))
  const reply = page.find((m) => m.source === 'companion-status' && m.nonce === 'n2')
  assert.ok(reply, 'TF bridge answers companion-probe')
  assert.equal(reply.site, 'thoughtflow')
  assert.equal(reply.capabilities.capture, true)
  assert.equal(reply.capabilities.notes, true)

  // A note delivery from the background reaches the page and its ack returns.
  let ack = null
  const keep = runtime()(
    { type: 'TF_NOTES_DELIVER', requestId: 'nd1', payload: { protocol: 1, chapterKey: 'c1' } },
    {},
    (result) => { ack = result },
  )
  assert.equal(keep, true, 'port stays open for the page ack')
  await new Promise((r) => setTimeout(r, 20))
  const forward = page.find((m) => m.source === 'questionflow-notes-deliver' && m.requestId === 'nd1')
  assert.ok(forward, 'delivery forwarded to the ThoughtFlow page')
  assert.equal(forward.payload.chapterKey, 'c1')
  window.dispatchEvent(new window.MessageEvent('message', {
    data: {
      source: 'questionflow-notes-ack', requestId: 'nd1',
      result: { received: true, ok: true, action: 'chapter-created', chapterKey: 'c1', nodeId: 'n1', entryCount: 1 },
    },
    origin: window.location.origin, source: window,
  }))
  assert.equal(ack.ok, true)
  assert.equal(ack.action, 'chapter-created')
  assert.equal(ack.nodeId, 'n1')
}
{
  // The ThoughtFlow bridge is silent on the QuestionFlow site.
  const { window, page } = await tfWorld('http://127.0.0.1:5173/QuestionFlow/')
  assert.equal(window.document.documentElement.getAttribute('data-thoughtflow-bridge'), null)
  assert.equal(page.length, 0)
}

// 4. qf-background routes QF_ messages, accepts localhost + production QF URLs,
//    rejects other origins and relays notes to the ThoughtFlow tab.
function backgroundWorld() {
  const listeners = []
  const calls = []
  const chatTab = { id: 2, url: 'https://chatgpt.com/c/1', title: 'ChatGPT', lastAccessed: 20 }
  const tfTab = { id: 3, url: 'https://snadiok4923a.github.io/Thought_Flow2/', lastAccessed: 10 }
  const qfTabLocal = { id: 1, url: 'http://127.0.0.1:5173/QuestionFlow/', lastAccessed: 15 }
  const qfTabProd = { id: 4, url: 'https://snadiok4923a.github.io/QuestionFlow/', lastAccessed: 30 }
  const ctx = {
    URL, Date, Math, JSON, Map, Set, Promise, Object, Array, Number, String, Boolean, Error,
    setTimeout, clearTimeout,
    console,
    findThoughtFlowTab: async () => tfTab,
    ensureThoughtFlowBridge: async () => ({ ok: true }),
    sendToTabWithTimeout: async (tabId, message) => {
      calls.push({ kind: 'tab', tabId, message })
      if (message.type === 'TF_NOTES_PING') return { received: true, ok: true, hasBoard: true, boardTitle: 'Bio' }
      if (message.type === 'TF_NOTES_LIST') return { received: true, ok: true, nodes: [{ id: 'node-1', title: 'Chapter 1', parentId: null }] }
      return { received: true, ok: true, action: 'appended', chapterKey: message.payload?.chapterKey, nodeId: 'node-9', entryCount: 2 }
    },
    chrome: {
      runtime: {
        getManifest: () => ({ name: 'StudyFlow', version: '2.0.0' }),
        onMessage: { addListener(fn) { listeners.push(fn) } },
        onInstalled: { addListener() {} },
        onStartup: { addListener() {} },
      },
      tabs: {
        async query({ url }) {
          if (url && url.some((p) => p.includes('chatgpt'))) return [chatTab]
          return [qfTabLocal, qfTabProd, tfTab]
        },
        async sendMessage(tabId, message) {
          calls.push({ kind: 'send', tabId, message })
          if (message.type === 'QF_PING') return { ok: true, composer: true, stopControl: false }
          if (message.type === 'QF_SITE_PING_V2') return { ok: true, protocol: 2 }
          if (message.type === 'QF_AUTO_STATUS' || message.type === 'QF_READ_ANSWER') return { ok: true, state: 'completed', text: 'answer' }
          if (message.type === 'QF_SITE_STATE') return { ok: true }
          return { ok: true }
        },
        async update() {},
      },
      windows: { async update() {} },
      action: { setBadgeBackgroundColor() {}, setBadgeText() {} },
      storage: {
        session: { async get() { return {} }, async set() {} },
        local: { async get() { return {} }, async set() {} },
      },
      scripting: { async executeScript() {} },
    },
  }
  ctx.globalThis = ctx
  vm.runInNewContext(qfBackgroundSource, ctx)
  assert.equal(listeners.length, 1, 'one QF message listener registered')
  const send = (message, sender) => new Promise((resolve) => {
    const keep = listeners[0](message, sender, resolve)
    assert.equal(keep, true, message.type + ' keeps the port open')
  })
  return { send, calls, chatTab }
}

{
  const world = backgroundWorld()
  const status = await world.send({ type: 'QF_STATUS' }, { url: 'http://127.0.0.1:5173/QuestionFlow/', frameId: 0 })
  assert.equal(status.ok, true)
  assert.equal(status.version, '2.0.0')
  assert.equal(status.chatGptOpen, true)
  assert.equal(status.ready, true)

  const notesStatus = await world.send({ type: 'QF_NOTES_STATUS' }, { url: 'https://snadiok4923a.github.io/QuestionFlow/', frameId: 0 })
  assert.equal(notesStatus.ok, true)
  assert.equal(notesStatus.hasBoard, true)
  const ping = world.calls.find((c) => c.kind === 'tab' && c.message.type === 'TF_NOTES_PING')
  assert.equal(ping.tabId, 3, 'notes go to the ThoughtFlow tab')

  const delivered = await world.send(
    { type: 'QF_NOTES_DELIVER', payload: { protocol: 1, chapterKey: 'c1' } },
    { url: 'https://snadiok4923a.github.io/QuestionFlow/', frameId: 0 },
  )
  assert.equal(delivered.ok, true)
  assert.equal(delivered.action, 'appended')
  assert.equal(delivered.entryCount, 2)
  const relay = world.calls.find((c) => c.kind === 'tab' && c.message.type === 'TF_NOTES_DELIVER')
  assert.equal(relay.tabId, 3)
  assert.equal(relay.message.payload.chapterKey, 'c1')

  const listed = await world.send({ type: 'QF_NOTES_LIST' }, { url: 'https://snadiok4923a.github.io/QuestionFlow/', frameId: 0 })
  assert.equal(listed.ok, true)
  assert.equal(listed.nodes[0].title, 'Chapter 1')
  const listRequest = world.calls.find((c) => c.kind === 'tab' && c.message.type === 'TF_NOTES_LIST')
  assert.equal(listRequest.tabId, 3)

  const answer = await world.send(
    { type: 'QF_READ_ANSWER', payload: { sessionId: 's', questionId: 'q', token: 't' } },
    { url: 'http://localhost:5173/QuestionFlow/', frameId: 0 },
  )
  assert.equal(answer.ok, true)
  assert.equal(answer.text, 'answer')

  const auto = await world.send(
    { type: 'QF_AUTO_SUBMIT', payload: { runId: 'r', token: 't', sessionId: 's', questionId: 'q', prompt: 'hi' } },
    { url: 'http://localhost:5173/QuestionFlow/', frameId: 0 },
  )
  assert.equal(auto.ok, true)
  const submit = world.calls.find((c) => c.kind === 'send' && c.message.type === 'QF_AUTO_SUBMIT')
  assert.equal(submit.tabId, 2)

  const rejected = await world.send({ type: 'QF_AUTO_SUBMIT', payload: {} }, { url: 'https://example.com/QuestionFlow/', frameId: 0 })
  assert.equal(rejected.ok, false)
  assert.equal(rejected.error, 'invalid-site-origin')

  const wrongSite = await world.send({ type: 'QF_AUTO_SUBMIT', payload: {} }, { url: 'http://localhost:5173/Thought_Flow2/', frameId: 0 })
  assert.equal(wrongSite.error, 'invalid-site-origin')
}

console.log('PASS: StudyFlow unified extension — identity, shared handshake, site gating, message routing, notes relay')
process.exit(0)
