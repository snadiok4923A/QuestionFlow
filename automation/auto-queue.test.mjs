// Mocked-browser regression checks for the automatic ChatGPT turn flow.
// These fixtures never contact ChatGPT; they load the real content script.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

const source = readFileSync(new URL('../extension/content/chatgpt.js', import.meta.url), 'utf8')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function makeWorld(url) {
  const dom = new JSDOM(
    `<!doctype html><html><body>
      <div id="prompt-textarea" class="ProseMirror" contenteditable="true"></div>
      <button data-testid="send-button" aria-label="Send prompt">Send</button>
      <div id="turns"></div>
    </body></html>`,
    { url, runScripts: 'outside-only', pretendToBeVisual: true },
  )
  const { window } = dom
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    configurable: true,
    get() { return this.textContent },
    set(value) { this.textContent = String(value) },
  })
  window.Element.prototype.getBoundingClientRect = function () {
    return { width: 100, height: 20, top: 0, left: 0, right: 100, bottom: 20, x: 0, y: 0, toJSON() {} }
  }
  let listener = null
  window.chrome = { runtime: { onMessage: { addListener(fn) { listener = fn } } } }
  vm.runInContext(source, dom.getInternalVMContext())
  assert.equal(typeof listener, 'function', 'content script must register a message listener')
  return {
    dom,
    window,
    go(url) { dom.reconfigure({ url }) },
    call(message) {
      return new Promise((resolve) => {
        const returned = listener(message, {}, resolve)
        if (returned !== true) resolve(null)
      })
    },
    composer() { return window.document.getElementById('prompt-textarea') },
  }
}

function turn(world, role, id, withFinishedControl = false) {
  const article = world.window.document.createElement('article')
  article.setAttribute('data-testid', 'conversation-turn-' + id)
  const message = world.window.document.createElement('div')
  message.setAttribute('data-message-author-role', role)
  message.setAttribute('data-message-id', id)
  message.textContent = role + ' message ' + id
  article.appendChild(message)
  if (withFinishedControl) {
    const copy = world.window.document.createElement('button')
    copy.setAttribute('data-testid', 'copy-turn-action-button')
    copy.setAttribute('aria-label', 'Copy')
    copy.textContent = 'Copy'
    article.appendChild(copy)
  }
  world.window.document.getElementById('turns').appendChild(article)
  return article
}

function stopButton(world, present) {
  const doc = world.window.document
  const existing = doc.querySelector('[data-testid="stop-button"]')
  if (!present) { existing?.remove(); return }
  if (existing) return existing
  const button = doc.createElement('button')
  button.setAttribute('data-testid', 'stop-button')
  button.setAttribute('aria-label', 'Stop generating')
  button.textContent = 'Stop'
  doc.body.appendChild(button)
  return button
}

async function waitState(world, token, wanted, timeoutMs = 7000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    last = await world.call({ type: 'QF_AUTO_STATUS', payload: { token } })
    if (last && last.state === wanted) return last
    await sleep(120)
  }
  throw new Error('timed out waiting for ' + wanted + '; last=' + JSON.stringify(last))
}

function submit(world, payload) {
  return world.call({ type: 'QF_AUTO_SUBMIT', payload })
}

// Simulates ChatGPT: the user turn and Stop appear, the composer clears.
// The address may update before or after the answer.
async function sendTurn(world, { userId, url }) {
  turn(world, 'user', userId)
  stopButton(world, true)
  world.composer().textContent = ''
  if (url) world.go(url)
}

function finishTurn(world, assistantId) {
  stopButton(world, false)
  turn(world, 'assistant', assistantId, true)
}

// 1. Normal new-chat initialization: "/" receives the conversation address.
{
  const world = makeWorld('https://chatgpt.com/')
  const first = await submit(world, { runId: 'run-1', token: 't1', sessionId: 's1', questionId: 'q1', prompt: 'Question one' })
  assert.equal(first.ok, true, 'first submission is accepted')
  await sendTurn(world, { userId: 'u1', url: 'https://chatgpt.com/c/new-1' })
  await sleep(400)
  assert.equal((await world.call({ type: 'QF_AUTO_STATUS', payload: { token: 't1' } })).state, 'generating')
  finishTurn(world, 'a1')
  const done = await waitState(world, 't1', 'completed')
  assert.equal(done.error, undefined, 'normal initialization must not fail')

  // 2. Queue progression: the next question is accepted in the same conversation.
  const second = await submit(world, { runId: 'run-1', token: 't2', sessionId: 's1', questionId: 'q2', prompt: 'Question two' })
  assert.equal(second.ok, true, 'the next question is accepted after completion')
  await sendTurn(world, { userId: 'u2' })
  await sleep(400)
  finishTurn(world, 'a2')
  await waitState(world, 't2', 'completed')

  // 3. Duplicate prevention: the same question is never submitted twice.
  const repeat = await submit(world, { runId: 'run-1', token: 't3', sessionId: 's1', questionId: 'q1', prompt: 'Question one' })
  assert.equal(repeat.ok, false)
  assert.equal(repeat.error, 'question-already-submitted-check-chat')
}

// 4. The new-chat address can arrive after the answer settles. This used to
//    reject the next question with conversation-changed.
{
  const world = makeWorld('https://chatgpt.com/')
  await submit(world, { runId: 'run-late', token: 'l1', sessionId: 's2', questionId: 'q1', prompt: 'First' })
  await sendTurn(world, { userId: 'lu1' })
  await sleep(400)
  finishTurn(world, 'la1')
  await waitState(world, 'l1', 'completed')
  world.go('https://chatgpt.com/c/late-1')
  await sleep(400)
  const next = await submit(world, { runId: 'run-late', token: 'l2', sessionId: 's2', questionId: 'q2', prompt: 'Second' })
  assert.equal(next.ok, true, 'a late conversation address must not look like a switch')
}

// 5. A blank new-chat screen can keep an older conversation address in the bar.
{
  const world = makeWorld('https://chatgpt.com/c/old-1')
  const first = await submit(world, { runId: 'run-old', token: 'o1', sessionId: 's3', questionId: 'q1', prompt: 'Question' })
  assert.equal(first.ok, true)
  await sendTurn(world, { userId: 'ou1', url: 'https://chatgpt.com/c/new-2' })
  await sleep(400)
  finishTurn(world, 'oa1')
  const done = await waitState(world, 'o1', 'completed')
  assert.equal(done.error, undefined, 'starting a new chat from an old address is not a switch')
}

// 6. A real switch removes our turn and must stop the run.
{
  const world = makeWorld('https://chatgpt.com/')
  await submit(world, { runId: 'run-switch', token: 's1', sessionId: 's4', questionId: 'q1', prompt: 'Question' })
  await sendTurn(world, { userId: 'su1', url: 'https://chatgpt.com/c/switch-a' })
  await sleep(400)
  // The user opens another conversation: our turn is gone.
  world.window.document.getElementById('turns').replaceChildren()
  world.go('https://chatgpt.com/c/switch-b')
  turn(world, 'user', 'other-u')
  const failed = await waitState(world, 's1', 'failed')
  assert.equal(failed.error, 'conversation-changed', 'a genuine switch is still rejected')
}

// 7. Interrupted generation must not be treated as completion.
{
  const world = makeWorld('https://chatgpt.com/')
  await submit(world, { runId: 'run-cut', token: 'c1', sessionId: 's5', questionId: 'q1', prompt: 'Question' })
  await sendTurn(world, { userId: 'cu1', url: 'https://chatgpt.com/c/cut-1' })
  await sleep(400)
  stopButton(world, false) // generation stopped, no finished controls
  await sleep(2600)
  const state = await world.call({ type: 'QF_AUTO_STATUS', payload: { token: 'c1' } })
  assert.equal(state.state, 'generating', 'missing finished controls must not complete the turn')
}

// 8. ChatGPT re-assigns the message id after the server acknowledgement.
//    That is a re-key, not a switch.
{
  const world = makeWorld('https://chatgpt.com/')
  await submit(world, { runId: 'run-rekey', token: 'r1', sessionId: 's6', questionId: 'q1', prompt: 'Question one' })
  await sendTurn(world, { userId: 'ru1', url: 'https://chatgpt.com/c/rekey-1' })
  await sleep(300)
  world.window.document
    .querySelector('[data-message-author-role="user"]')
    .setAttribute('data-message-id', 'ru1-server')
  await sleep(400)
  assert.equal(
    (await world.call({ type: 'QF_AUTO_STATUS', payload: { token: 'r1' } })).state,
    'generating',
    'a re-keyed message must not look like a switch',
  )
  finishTurn(world, 'ra1')
  const done = await waitState(world, 'r1', 'completed')
  assert.equal(done.error, undefined)
}

// 9. The virtualised message list unmounts the sent turn while the answer streams.
{
  const world = makeWorld('https://chatgpt.com/')
  await submit(world, { runId: 'run-scroll', token: 'v1', sessionId: 's7', questionId: 'q1', prompt: 'Question one' })
  await sendTurn(world, { userId: 'vu1', url: 'https://chatgpt.com/c/scroll-1' })
  await sleep(300)
  world.window.document.querySelector('[data-message-author-role="user"]').parentElement.remove()
  finishTurn(world, 'va1')
  const done = await waitState(world, 'v1', 'completed')
  assert.equal(done.error, undefined, 'a virtualised user turn must not break completion')
}

// 10. Three consecutive questions complete with no manual step.
{
  const world = makeWorld('https://chatgpt.com/')
  for (const index of [1, 2, 3]) {
    const accepted = await submit(world, {
      runId: 'run-three', token: 't3-' + index, sessionId: 's8', questionId: 'q' + index, prompt: 'Question ' + index,
    })
    assert.equal(accepted.ok, true, 'question ' + index + ' is accepted')
    await sendTurn(world, { userId: 'u3-' + index, url: index === 1 ? 'https://chatgpt.com/c/three-1' : undefined })
    await sleep(200)
    finishTurn(world, 'a3-' + index)
    await waitState(world, 't3-' + index, 'completed')
  }
}

// 11. A repeated request for the same live question resumes that turn.
{
  const world = makeWorld('https://chatgpt.com/')
  await submit(world, { runId: 'run-reattach', token: 'x1', sessionId: 's9', questionId: 'q1', prompt: 'Question' })
  await sendTurn(world, { userId: 'xu1', url: 'https://chatgpt.com/c/reattach-1' })
  await sleep(300)
  const again = await submit(world, { runId: 'run-reattach', token: 'x2', sessionId: 's9', questionId: 'q1', prompt: 'Question' })
  assert.equal(again.ok, true, 'a repeated request must re-attach, not fail')
  assert.equal(again.reattached, true)
  assert.equal(again.token, 'x1')
  finishTurn(world, 'xa1')
  await waitState(world, 'x1', 'completed')
}

// 12. Duplicate protection can be cleared only by an explicit reset.
{
  const world = makeWorld('https://chatgpt.com/')
  await submit(world, { runId: 'run-release', token: 'd1', sessionId: 's10', questionId: 'q1', prompt: 'Question' })
  await sendTurn(world, { userId: 'du1', url: 'https://chatgpt.com/c/done-1' })
  await sleep(200)
  finishTurn(world, 'da1')
  await waitState(world, 'd1', 'completed')
  const blocked = await submit(world, { runId: 'run-release', token: 'd2', sessionId: 's10', questionId: 'q1', prompt: 'Question' })
  assert.equal(blocked.error, 'question-already-submitted-check-chat')
  const released = await world.call({ type: 'QF_AUTO_RELEASE', payload: { sessionId: 's10', questionId: 'q1' } })
  assert.equal(released.ok, true)
  const retried = await submit(world, { runId: 'run-release', token: 'd3', sessionId: 's10', questionId: 'q1', prompt: 'Question' })
  assert.equal(retried.ok, true, 'a confirmed reset may submit the question again')
}

// 13. A question that never left the page is not locked by the duplicate guard.
{
  const world = makeWorld('https://chatgpt.com/')
  world.window.document.querySelector('[data-testid="send-button"]').remove()
  const failed = await submit(world, { runId: 'run-nosend', token: 'n1', sessionId: 's11', questionId: 'q1', prompt: 'Question' })
  assert.equal(failed.state, 'failed')
  assert.match(String(failed.error), /send-control-not-found/)
  assert.equal(world.composer().textContent, '', 'the insertion is taken back so a retry can start clean')
  const button = world.window.document.createElement('button')
  button.setAttribute('data-testid', 'send-button')
  button.setAttribute('aria-label', 'Send prompt')
  button.textContent = 'Send'
  world.window.document.body.appendChild(button)
  const retried = await submit(world, { runId: 'run-nosend', token: 'n2', sessionId: 's11', questionId: 'q1', prompt: 'Question' })
  assert.equal(retried.ok, true, 'a question that was never sent may be retried')
}

console.log('PASS: mocked ChatGPT fixtures — initialization, late address, switch, completion, duplicate, progression, interruption, re-key, virtualisation, three questions, re-attach, release')
process.exit(0)
