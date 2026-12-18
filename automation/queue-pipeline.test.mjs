// Mocked-browser regression checks for the full automatic question pipeline.
// These fixtures never contact ChatGPT; they load the real content script.
// The fixture models the behaviour that broke the live queue: a provisional
// conversation address, duplicate/hidden turn nodes, a delayed finish, a
// content-script restart and a layout without a Send control.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

const source = readFileSync(new URL('../../Thought_Flow2/chrome-extension/content/qf-chatgpt.js', import.meta.url), 'utf8')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function makeWorld(url, storage = {}) {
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
    const hidden = this.getAttribute && this.getAttribute('data-hidden') === '1'
    const width = hidden ? 0 : 100
    return { width, height: hidden ? 0 : 20, top: 0, left: 0, right: width, bottom: 20, x: 0, y: 0, toJSON() {} }
  }
  let listener = null
  window.chrome = {
    runtime: { onMessage: { addListener(fn) { listener = fn } } },
    storage: {
      local: {
        async get(key) { return Object.prototype.hasOwnProperty.call(storage, key) ? { [key]: storage[key] } : {} },
        async set(values) { Object.assign(storage, values) },
      },
    },
  }
  vm.runInContext(source, dom.getInternalVMContext())
  assert.equal(typeof listener, 'function', 'content script must register a message listener')
  return {
    dom,
    window,
    storage,
    go(next) { dom.reconfigure({ url: next }) },
    call(message) {
      return new Promise((resolve) => {
        const returned = listener(message, {}, resolve)
        if (returned !== true) resolve(null)
      })
    },
    composer() { return window.document.getElementById('prompt-textarea') },
  }
}

function turn(world, role, id, text, options = {}) {
  const article = world.window.document.createElement('article')
  article.setAttribute('data-testid', 'conversation-turn-' + id)
  const message = world.window.document.createElement('div')
  message.setAttribute('data-message-author-role', role)
  message.setAttribute('data-message-id', id)
  message.textContent = text || role + ' message ' + id
  if (options.hidden) message.setAttribute('data-hidden', '1')
  article.appendChild(message)
  if (role === 'assistant') {
    const copy = world.window.document.createElement('button')
    copy.setAttribute('data-testid', 'copy-turn-action-button')
    copy.setAttribute('aria-label', 'Copy')
    copy.textContent = 'Copy'
    article.appendChild(copy)
  }
  world.window.document.getElementById('turns').appendChild(article)
  return message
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

function submit(world, payload) {
  return world.call({ type: 'QF_AUTO_SUBMIT', payload })
}

function status(world, token, ids = {}) {
  return world.call({ type: 'QF_AUTO_STATUS', payload: { token, ...ids } })
}

async function waitState(world, token, wanted, timeoutMs = 9000, ids = {}) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    last = await status(world, token, ids)
    if (last && last.state === wanted) return last
    await sleep(120)
  }
  throw new Error('timed out waiting for ' + wanted + '; last=' + JSON.stringify(last))
}

// One submitted turn as ChatGPT renders it: the user text, Stop, address change.
async function sendTurn(world, { userId, prompt, url }) {
  turn(world, 'user', userId, prompt)
  stopButton(world, true)
  world.composer().textContent = ''
  if (url) world.go(url)
}

function finishTurn(world, assistantId, { keepStop = false, text = 'Finished answer' } = {}) {
  if (!keepStop) stopButton(world, false)
  turn(world, 'assistant', assistantId, text)
}

// 1. Five questions in a row. Each one survives a provisional address, hidden
//    duplicate nodes, a visible duplicate turn and a delayed finish.
{
  const storage = {}
  const world = makeWorld('https://chatgpt.com/', storage)
  const prompts = [1, 2, 3, 4, 5].map((n) => 'Question ' + n + ': explain cloud computing in detail')
  for (let index = 0; index < prompts.length; index++) {
    const question = index + 1
    const token = 'five-' + question
    const prompt = prompts[index]
    const ids = { sessionId: 'session-five', questionId: 'q' + question }
    const accepted = await submit(world, {
      runId: 'run-five', token, prompt, ...ids,
    })
    assert.equal(accepted.ok, true, 'question ' + question + ' is accepted')
    assert.equal(accepted.token, token)

    // ChatGPT keeps hidden copies of turns; they must never count as a second turn.
    turn(world, 'user', 'ghost-u' + question, prompt, { hidden: true })
    turn(world, 'assistant', 'ghost-a' + question, 'ghost', { hidden: true })
    if (question === 3) turn(world, 'user', 'duplicate-u3', 'An unrelated visible duplicate')

    await sendTurn(world, {
      userId: 'u' + question,
      prompt,
      url: question === 1 ? 'https://chatgpt.com/c/provisional-1' : undefined,
    })
    await sleep(250)
    if (question === 1) {
      // The new chat receives its final address while our own turn is on screen.
      world.go('https://chatgpt.com/c/final-1')
      await sleep(250)
    }
    const running = await status(world, token, ids)
    assert.equal(running.state, 'generating', 'question ' + question + ' is generating')

    // The answer text and its controls can appear before the stream really stops.
    finishTurn(world, 'a' + question, { keepStop: true })
    await sleep(2600)
    const early = await status(world, token, ids)
    assert.equal(early.state, 'generating', 'a finished-looking reply must wait for Stop to clear')

    stopButton(world, false)
    const done = await waitState(world, token, 'completed', 9000, ids)
    assert.equal(done.error, undefined, 'question ' + question + ' completes')
    assert.equal(done.submitted, true)
  }
  const duplicate = await submit(world, {
    runId: 'run-five', token: 'five-again', prompt: prompts[0],
    sessionId: 'session-five', questionId: 'q1',
  })
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.error, 'question-already-submitted-check-chat')
  assert.equal(Object.keys(storage.qfAutoTurnsV1 || {}).length, 5, 'each sent turn is recorded once')
}

// 2. A real conversation switch still stops the queue.
{
  const world = makeWorld('https://chatgpt.com/')
  const prompt = 'Question one'
  await submit(world, { runId: 'run-switch', token: 'switch-1', sessionId: 's-switch', questionId: 'q1', prompt })
  await sendTurn(world, { userId: 'su1', prompt, url: 'https://chatgpt.com/c/switch-a' })
  await sleep(300)
  world.window.document.getElementById('turns').replaceChildren()
  world.go('https://chatgpt.com/c/switch-b')
  turn(world, 'user', 'other-u', 'A different conversation')
  turn(world, 'assistant', 'other-a', 'Another answer')
  const failed = await waitState(world, 'switch-1', 'failed')
  assert.equal(failed.error, 'conversation-changed')
}

// 3. A finished turn survives a content-script restart (extension reload).
{
  const storage = {}
  const prompt = 'Question one: define SaaS'
  const ids = { sessionId: 's-reload', questionId: 'q1' }
  const first = makeWorld('https://chatgpt.com/', storage)
  await submit(first, { runId: 'run-reload', token: 'reload-1', prompt, ...ids })
  await sendTurn(first, { userId: 'ru1', prompt, url: 'https://chatgpt.com/c/reload-final' })
  await sleep(300)
  finishTurn(first, 'ra1')
  const done = await waitState(first, 'reload-1', 'completed', 9000, ids)
  assert.equal(done.error, undefined)
  await sleep(400) // let the stored record settle

  // A new script instance has no live turns, only the stored record and the page.
  const second = makeWorld('https://chatgpt.com/c/reload-final', storage)
  turn(second, 'user', 'ru1', prompt)
  turn(second, 'assistant', 'ra1', 'Finished answer')
  const recovered = await status(second, 'reload-1', ids)
  assert.equal(recovered.ok, true)
  assert.equal(recovered.recovered, true, 'the status comes from the stored record')
  assert.equal(recovered.state, 'completed', 'a verified finished answer survives a reload')
}

// 4. A record whose click never happened is reported as not submitted, so the
//    website can resend it safely.
{
  const storage = {
    qfAutoTurnsV1: {
      'never-sent': {
        token: 'never-sent', runId: 'r', sessionId: 's-never', questionId: 'q1',
        prompt: 'Question never sent', userId: '', clicked: false, at: Date.now(), state: 'waiting',
      },
    },
  }
  const world = makeWorld('https://chatgpt.com/', storage)
  const result = await status(world, 'never-sent', { sessionId: 's-never', questionId: 'q1' })
  assert.equal(result.ok, false)
  assert.equal(result.error, 'turn-not-submitted-check-chat')
}

// 5. A layout without a Send control still submits through the editor.
{
  const world = makeWorld('https://chatgpt.com/')
  const prompt = 'Question one: define edge computing'
  const ids = { sessionId: 's-enter', questionId: 'q1' }
  world.window.document.querySelector('[data-testid="send-button"]').remove()
  world.composer().addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    turn(world, 'user', 'en-u1', prompt)
    stopButton(world, true)
    world.composer().textContent = ''
  })
  const accepted = await submit(world, { runId: 'run-enter', token: 'enter-1', prompt, ...ids })
  assert.equal(accepted.ok, true, 'Enter sends the prompt')
  await sleep(300)
  finishTurn(world, 'en-a1')
  const done = await waitState(world, 'enter-1', 'completed', 9000, ids)
  assert.equal(done.error, undefined)
}

// 6. A visible service limit stops the turn instead of waiting forever.
{
  const world = makeWorld('https://chatgpt.com/')
  const prompt = 'Question one'
  await submit(world, { runId: 'run-limit', token: 'limit-1', sessionId: 's-limit', questionId: 'q1', prompt })
  await sendTurn(world, { userId: 'lu1', prompt, url: 'https://chatgpt.com/c/limit-1' })
  await sleep(300)
  const dialog = world.window.document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  dialog.textContent = 'You have reached your usage limit. Try again later.'
  world.window.document.body.appendChild(dialog)
  const failed = await waitState(world, 'limit-1', 'failed')
  assert.match(String(failed.error), /service-restriction/)
}

// 7. Current turn-section layout: <section data-turn> turns and the action bar
//    uses the .turn-action-controls class instead of the old testids.
{
  const world = makeWorld('https://chatgpt.com/')
  const doc = world.window.document
  const prompt = 'Question one: explain DNS'
  const ids = { sessionId: 's-section', questionId: 'q1' }
  const accepted = await submit(world, { runId: 'run-section', token: 'section-1', prompt, ...ids })
  assert.equal(accepted.ok, true)
  const user = doc.createElement('section')
  user.setAttribute('data-testid', 'conversation-turn-2')
  user.setAttribute('data-turn', 'user')
  user.textContent = 'You said: ' + prompt
  doc.getElementById('turns').appendChild(user)
  stopButton(world, true)
  world.composer().textContent = ''
  const reply = doc.createElement('section')
  reply.setAttribute('data-testid', 'conversation-turn-3')
  reply.setAttribute('data-turn', 'assistant')
  reply.textContent = 'Finished answer'
  const bar = doc.createElement('div')
  bar.className = 'turn-action-controls'
  const copy = doc.createElement('button')
  copy.textContent = 'Copy'
  bar.appendChild(copy)
  reply.appendChild(bar)
  doc.getElementById('turns').appendChild(reply)
  await sleep(300)
  const early = await status(world, 'section-1', ids)
  assert.equal(early.state, 'generating', 'a visible Stop control still means generating')
  stopButton(world, false)
  const done = await waitState(world, 'section-1', 'completed', 9000, ids)
  assert.equal(done.error, undefined, 'a turn-section reply completes')
}

// 8. 2026-11 app shell: no data-message-author-role, role only in the content
//    search unit key, reply footer inside [data-turn-key]. The composer also
//    shows placeholder text, which must not block completion.
{
  const world = makeWorld('https://chatgpt.com/')
  const doc = world.window.document
  const prompt = 'Question one: explain TLS'
  const ids = { sessionId: 's-unit', questionId: 'q1' }
  const accepted = await submit(world, { runId: 'run-unit', token: 'unit-1', prompt, ...ids })
  assert.equal(accepted.ok, true)
  const unitTurn = (role, key, text, withActions) => {
    const wrapper = doc.createElement('div')
    wrapper.setAttribute('data-turn-key', key + '-wrap')
    const unit = doc.createElement('div')
    unit.setAttribute('data-content-search-unit-key', key + ':0:' + role)
    unit.textContent = text
    wrapper.appendChild(unit)
    if (withActions) {
      const footer = doc.createElement('div')
      footer.className = 'turn-action-controls'
      const copy = doc.createElement('button')
      copy.setAttribute('aria-label', 'Copy')
      copy.textContent = 'Copy'
      footer.appendChild(copy)
      wrapper.appendChild(footer)
    }
    doc.getElementById('turns').appendChild(wrapper)
    return unit
  }
  unitTurn('user', 'turn-1', prompt, false)
  stopButton(world, true)
  world.composer().textContent = 'Ask anything'
  unitTurn('assistant', 'turn-2', 'Finished answer', true)
  await sleep(300)
  const early = await status(world, 'unit-1', ids)
  assert.equal(early.state, 'generating')
  stopButton(world, false)
  const done = await waitState(world, 'unit-1', 'completed', 9000, ids)
  assert.equal(done.error, undefined, 'a unit-key reply completes even with composer placeholder text')
}

// 9. A finished page whose action bar never renders stops quickly with a stall
//    reason that names the missing condition, not an endless Processing state.
{
  const world = makeWorld('https://chatgpt.com/')
  const prompt = 'Question one'
  const ids = { sessionId: 's-stall', questionId: 'q1' }
  await submit(world, { runId: 'run-stall', token: 'stall-1', prompt, ...ids })
  await sendTurn(world, { userId: 'st-u1', prompt, url: 'https://chatgpt.com/c/stall-1' })
  await sleep(250)
  stopButton(world, false)
  // A reply without any response action control.
  const article = world.window.document.createElement('article')
  article.setAttribute('data-testid', 'conversation-turn-9')
  const reply = world.window.document.createElement('div')
  reply.setAttribute('data-message-author-role', 'assistant')
  reply.setAttribute('data-message-id', 'st-a1')
  reply.textContent = 'Unverified answer'
  article.appendChild(reply)
  world.window.document.getElementById('turns').appendChild(article)
  await sleep(400)
  const waiting = await status(world, 'stall-1', ids)
  assert.equal(waiting.state, 'generating')
  assert.match(String(waiting.detail), /response-action-buttons/,
    'the status names the completion condition that is missing')
}

console.log('PASS: mocked ChatGPT pipeline — five questions, provisional address, duplicate nodes, delayed finish, switch, reload recovery, Enter fallback, service limit, turn-section and unit-key layouts, stall detail')
process.exit(0)
