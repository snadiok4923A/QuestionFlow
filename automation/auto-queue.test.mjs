// Mocked-browser regression checks for the automatic ChatGPT turn flow.
// These fixtures never contact ChatGPT; they load the real content script.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

const source = readFileSync(new URL('../../Thought_Flow2/chrome-extension/content/qf-chatgpt.js', import.meta.url), 'utf8')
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

// 14. A draft that belongs to the user is never overwritten or sent.
{
  const world = makeWorld('https://chatgpt.com/')
  const composer = world.composer()
  composer.textContent = 'My own question draft'
  const result = await submit(world, {
    runId: 'run-draft', token: 'dr1', sessionId: 's12', questionId: 'q1', prompt: 'Question one',
  })
  assert.equal(result.ok, false)
  assert.equal(result.error, 'composer-has-user-draft')
  assert.equal(composer.textContent, 'My own question draft', 'the user draft is untouched')
  assert.equal(world.window.document.querySelector('[data-message-author-role="user"]'), null, 'nothing was sent')
}

// 15. A leftover QuestionFlow insertion from an interrupted run is replaced.
{
  const world = makeWorld('https://chatgpt.com/')
  const filled = await world.call({
    type: 'QF_FILL',
    payload: { questionId: 'old', questionText: 'Old', prompt: 'Old question', index: 1, total: 2 },
  })
  assert.equal(filled.ok, true)
  assert.equal(world.composer().textContent, 'Old question')
  const accepted = await submit(world, {
    runId: 'run-stale', token: 'st1', sessionId: 's13', questionId: 'q1', prompt: 'Question one',
  })
  assert.equal(accepted.ok, true, 'a QuestionFlow leftover must not block the run')
  assert.equal(world.composer().textContent, 'Question one')
}

// 16. Manual fill keeps a user draft too.
{
  const world = makeWorld('https://chatgpt.com/')
  const composer = world.composer()
  composer.textContent = 'Draft typed by the user'
  const result = await world.call({
    type: 'QF_FILL',
    payload: { questionId: 'q1', questionText: 'Question', prompt: 'Question one', index: 1, total: 1, force: true },
  })
  assert.equal(result.ok, false)
  assert.equal(result.error, 'composer-has-user-draft')
  assert.equal(composer.textContent, 'Draft typed by the user')
}

// 17. A composer that is not rendered yet is unavailable, not a user draft.
{
  const world = makeWorld('https://chatgpt.com/')
  world.composer().remove()
  const result = await submit(world, {
    runId: 'run-nocomposer', token: 'nc1', sessionId: 's14', questionId: 'q1', prompt: 'Question one',
  })
  assert.equal(result.ok, false)
  assert.equal(result.error, 'composer-not-found')
}

// Helpers for the conversation rollover fixtures.
function notice(world, text, role = 'alert') {
  const box = world.window.document.createElement('div')
  box.setAttribute('role', role)
  box.textContent = text
  world.window.document.body.appendChild(box)
  return box
}

function newChatControl(world, onOpen) {
  const link = world.window.document.createElement('a')
  link.setAttribute('data-testid', 'create-new-chat-button')
  link.setAttribute('aria-label', 'New chat')
  link.setAttribute('href', '/')
  link.textContent = 'New chat'
  link.addEventListener('click', (event) => { event.preventDefault(); onOpen() })
  world.window.document.body.appendChild(link)
  return link
}

// 18. An explicit conversation-length notice stops before insertion and reports
//     the limit, so the website can decide to open a new chat.
{
  const world = makeWorld('https://chatgpt.com/c/full-1')
  notice(world, 'This conversation reached its maximum length. Start a new chat to continue.')
  newChatControl(world, () => undefined)
  const result = await submit(world, { runId: 'run-limit', token: 'cl1', sessionId: 's15', questionId: 'q1', prompt: 'Question one' })
  assert.equal(result.ok, false)
  assert.equal(result.error, 'conversation-context-limit', 'the conversation limit is named exactly')
  assert.equal(result.newChat, true, 'the extension reports that New Chat is available')
  assert.equal(world.composer().textContent, '', 'nothing is left in the composer')
  assert.equal(world.window.document.querySelector('[data-message-author-role="user"]'), null, 'nothing was sent')
}

// 19. New Chat clears the tracking of the previous conversation, so the same
//     unfinished question can be sent once in the fresh chat.
{
  const world = makeWorld('https://chatgpt.com/c/full-2')
  await submit(world, { runId: 'run-roll', token: 'rl1', sessionId: 's16', questionId: 'q1', prompt: 'Question one' })
  await sendTurn(world, { userId: 'rlu1' })
  await sleep(200)
  finishTurn(world, 'rla1')
  await waitState(world, 'rl1', 'completed')
  const stale = notice(world, 'This conversation reached its maximum length. Start a new chat to continue.')
  newChatControl(world, () => {
    stale.remove()
    world.window.document.getElementById('turns').replaceChildren()
    world.go('https://chatgpt.com/')
  })
  const limited = await submit(world, { runId: 'run-roll', token: 'rl2', sessionId: 's16', questionId: 'q2', prompt: 'Question two' })
  assert.equal(limited.error, 'conversation-context-limit')
  const opened = await world.call({ type: 'QF_NEW_CHAT', payload: { runId: 'run-roll', sessionId: 's16', questionId: 'q2' } })
  assert.equal(opened.ok, true, 'the extension opens New Chat')
  assert.equal(opened.ready, true, 'the new conversation is ready before the queue continues')
  const again = await submit(world, { runId: 'run-roll', token: 'rl2b', sessionId: 's16', questionId: 'q2', prompt: 'Question two' })
  assert.equal(again.ok, true, 'the same question is accepted in the new chat')
  await sendTurn(world, { userId: 'rlu2', url: 'https://chatgpt.com/c/new-roll' })
  await sleep(200)
  finishTurn(world, 'rla2')
  const done = await waitState(world, 'rl2b', 'completed')
  assert.equal(done.error, undefined)
}

// 20. A new chat that the user opens by hand is adopted, not rejected.
{
  const world = makeWorld('https://chatgpt.com/')
  await submit(world, { runId: 'run-manual', token: 'm1', sessionId: 's17', questionId: 'q1', prompt: 'Question one' })
  await sendTurn(world, { userId: 'mu1', url: 'https://chatgpt.com/c/manual-1' })
  await sleep(200)
  finishTurn(world, 'ma1')
  await waitState(world, 'm1', 'completed')
  // The user opens a new chat: the previous turns are gone and the address is new.
  world.window.document.getElementById('turns').replaceChildren()
  world.go('https://chatgpt.com/')
  const next = await submit(world, { runId: 'run-manual', token: 'm2', sessionId: 's17', questionId: 'q2', prompt: 'Question two' })
  assert.equal(next.ok, true, 'a new chat opened by the user must not look like a switch')
}

// 21. A usage limit is not a conversation limit: the queue stops and no New Chat
//     is offered.
{
  const world = makeWorld('https://chatgpt.com/c/limited-1')
  notice(world, "You've reached your usage limit. Try again at 6 PM.", 'dialog')
  newChatControl(world, () => undefined)
  const result = await submit(world, { runId: 'run-usage', token: 'ul1', sessionId: 's18', questionId: 'q1', prompt: 'Question one' })
  assert.equal(result.state, 'failed')
  assert.match(String(result.error), /^service-restriction/, 'a usage limit is reported as a service restriction')
  assert.notEqual(result.error, 'conversation-context-limit', 'a usage limit is never context exhaustion')
  assert.equal(result.newChat, undefined, 'no New Chat is offered for a usage limit')
}


// 22. A response preference screen is not an answer state. With no neutral exit
//     the turn stops and names the condition; no response is chosen or rated.
{
  const world = makeWorld('https://chatgpt.com/')
  await submit(world, { runId: 'run-pref', token: 'pf1', sessionId: 's19', questionId: 'q1', prompt: 'Question one' })
  await sendTurn(world, { userId: 'pfu1', url: 'https://chatgpt.com/c/pref-1' })
  await sleep(300)
  const dialog = world.window.document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  dialog.textContent = 'Which response do you prefer?'
  let rated = 0
  for (const label of ['Response 1', 'Response 2']) {
    const card = world.window.document.createElement('button')
    card.setAttribute('aria-label', label)
    card.textContent = label
    card.addEventListener('click', () => { rated++ })
    dialog.appendChild(card)
  }
  const thumb = world.window.document.createElement('button')
  thumb.setAttribute('aria-label', 'Good response')
  thumb.textContent = 'Good response'
  thumb.addEventListener('click', () => { rated++ })
  dialog.appendChild(thumb)
  world.window.document.body.appendChild(dialog)
  const failed = await waitState(world, 'pf1', 'failed', 12000)
  assert.equal(failed.error, 'preference-choice-required', 'the preference screen is reported separately')
  assert.equal(rated, 0, 'no response is selected and no rating is sent')
}

// 23. A normal Skip control resolves the preference screen, and the turn still
//     completes on its own.
{
  const world = makeWorld('https://chatgpt.com/')
  await submit(world, { runId: 'run-pref-skip', token: 'ps1', sessionId: 's20', questionId: 'q1', prompt: 'Question one' })
  await sendTurn(world, { userId: 'psu1', url: 'https://chatgpt.com/c/pref-2' })
  await sleep(300)
  const dialog = world.window.document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  dialog.textContent = 'Which response do you prefer?'
  const skip = world.window.document.createElement('button')
  skip.textContent = 'Skip'
  skip.addEventListener('click', () => dialog.remove())
  dialog.appendChild(skip)
  world.window.document.body.appendChild(dialog)
  await sleep(700)
  assert.equal(world.window.document.querySelector('[role="dialog"]'), null, 'the neutral Skip control is used')
  finishTurn(world, 'psa1')
  const done = await waitState(world, 'ps1', 'completed')
  assert.equal(done.error, undefined, 'a dismissed preference screen lets the answer complete')
}


// 24. A new chat page can be visible before its composer is mounted. The bounded
//     readiness wait must use the composer when it appears, not fail at once.
{
  const world = makeWorld('https://chatgpt.com/')
  const composer = world.composer()
  const send = world.window.document.querySelector('[data-testid="send-button"]')
  composer.remove()
  world.window.setTimeout(() => world.window.document.body.insertBefore(composer, send), 1200)
  const result = await submit(world, {
    runId: 'run-slow-composer', token: 'sc1', sessionId: 's21', questionId: 'q1', prompt: 'Question one',
  })
  assert.equal(result.ok, true, 'a composer that appears during the wait is used')
  assert.equal(world.composer().textContent, 'Question one')
  await sendTurn(world, { userId: 'scu1', url: 'https://chatgpt.com/c/slow-1' })
  await sleep(300)
  finishTurn(world, 'sca1')
  const done = await waitState(world, 'sc1', 'completed')
  assert.equal(done.error, undefined)
}

// 25. New Chat is ready only after the page shell and one stable composer are
//     back. A composer that mounts a second later is still found.
{
  const world = makeWorld('https://chatgpt.com/c/full-3')
  const composer = world.composer()
  newChatControl(world, () => {
    composer.remove()
    world.window.document.getElementById('turns').replaceChildren()
    world.go('https://chatgpt.com/')
    world.window.setTimeout(() => world.window.document.body.appendChild(composer), 1000)
  })
  const started = Date.now()
  const opened = await world.call({ type: 'QF_NEW_CHAT', payload: { runId: 'run-ready', sessionId: 's22', questionId: 'q1' } })
  assert.equal(opened.ok, true, 'New Chat waits for the real page')
  assert.equal(opened.ready, true)
  assert.ok(Date.now() - started >= 1000, 'it does not report ready before the composer exists')
  assert.ok(world.composer().isConnected, 'the composer is attached')
  const accepted = await submit(world, { runId: 'run-ready', token: 'rd1', sessionId: 's22', questionId: 'q1', prompt: 'Question one' })
  assert.equal(accepted.ok, true, 'the same run can submit once the new chat is ready')
}

// 26. The New chat button inside the conversation-full banner is never used,
//     because that button can carry a summary of the old conversation. The
//     normal sidebar New Chat is used instead and opens a clean chat.
{
  const world = makeWorld('https://chatgpt.com/c/full-banner')
  let bannerClicks = 0
  let sidebarClicks = 0
  const banner = notice(world, 'This conversation reached its maximum length. Start a new chat to continue.')
  const bannerButton = world.window.document.createElement('button')
  bannerButton.setAttribute('aria-label', 'New chat')
  bannerButton.textContent = 'New chat'
  bannerButton.addEventListener('click', () => {
    bannerClicks++
    // A banner New chat can start with a summary of the previous conversation.
    turn(world, 'user', 'summary-1')
  })
  banner.appendChild(bannerButton)
  const nav = world.window.document.createElement('nav')
  nav.setAttribute('data-testid', 'sidebar')
  const sidebar = world.window.document.createElement('a')
  sidebar.setAttribute('data-testid', 'create-new-chat-button')
  sidebar.setAttribute('aria-label', 'New chat')
  sidebar.setAttribute('href', '/')
  sidebar.textContent = 'New chat'
  sidebar.addEventListener('click', (event) => {
    event.preventDefault()
    sidebarClicks++
    banner.remove()
    world.window.document.getElementById('turns').replaceChildren()
    world.go('https://chatgpt.com/')
  })
  nav.appendChild(sidebar)
  world.window.document.body.appendChild(nav)
  const limited = await submit(world, { runId: 'run-banner', token: 'bn1', sessionId: 's23', questionId: 'q1', prompt: 'Question one' })
  assert.equal(limited.error, 'conversation-context-limit')
  assert.equal(limited.newChat, true, 'a normal New Chat control is available')
  const opened = await world.call({ type: 'QF_NEW_CHAT', payload: { runId: 'run-banner', sessionId: 's23', questionId: 'q1' } })
  assert.equal(opened.ok, true, 'the sidebar New Chat opens a fresh conversation')
  assert.equal(bannerClicks, 0, 'the banner New chat button is never clicked')
  assert.equal(sidebarClicks, 1, 'the sidebar New Chat is used')
  assert.equal(world.window.document.querySelector('[data-message-author-role="user"]'), null, 'the new chat has no summary turn')
  const accepted = await submit(world, { runId: 'run-banner', token: 'bn2', sessionId: 's23', questionId: 'q1', prompt: 'Question one' })
  assert.equal(accepted.ok, true, 'the queue continues in the clean chat')
}

// 27. Two consecutive conversation rollovers in one run: each one opens a
//     clean chat and the queue keeps its progress.
{
  const world = makeWorld('https://chatgpt.com/c/full-a')
  let opened = 0
  function sidebarNewChat() {
    const nav = world.window.document.createElement('nav')
    const link = world.window.document.createElement('a')
    link.setAttribute('data-testid', 'create-new-chat-button')
    link.setAttribute('aria-label', 'New chat')
    link.setAttribute('href', '/')
    link.textContent = 'New chat'
    link.addEventListener('click', (event) => {
      event.preventDefault()
      opened++
      world.window.document.querySelectorAll('[role="alert"]').forEach(node => node.remove())
      world.window.document.getElementById('turns').replaceChildren()
      world.go('https://chatgpt.com/')
    })
    nav.appendChild(link)
    world.window.document.body.appendChild(nav)
  }
  sidebarNewChat()
  const first = await submit(world, { runId: 'run-two', token: 'tw1', sessionId: 's24', questionId: 'q1', prompt: 'Question one' })
  assert.equal(first.ok, true)
  await sendTurn(world, { userId: 'twu1', url: 'https://chatgpt.com/c/full-a' })
  await sleep(200)
  finishTurn(world, 'twa1')
  await waitState(world, 'tw1', 'completed')

  notice(world, 'This conversation reached its maximum length. Start a new chat to continue.')
  const limited1 = await submit(world, { runId: 'run-two', token: 'tw2', sessionId: 's24', questionId: 'q2', prompt: 'Question two' })
  assert.equal(limited1.error, 'conversation-context-limit')
  const roll1 = await world.call({ type: 'QF_NEW_CHAT', payload: { runId: 'run-two', sessionId: 's24', questionId: 'q2' } })
  assert.equal(roll1.ok, true, 'the first rollover opens a clean chat')
  const second = await submit(world, { runId: 'run-two', token: 'tw2b', sessionId: 's24', questionId: 'q2', prompt: 'Question two' })
  assert.equal(second.ok, true, 'the queue continues after the first rollover')
  await sendTurn(world, { userId: 'twu2', url: 'https://chatgpt.com/c/new-a' })
  await sleep(200)
  finishTurn(world, 'twa2')
  await waitState(world, 'tw2b', 'completed')

  notice(world, 'This conversation reached its maximum length. Start a new chat to continue.')
  const limited2 = await submit(world, { runId: 'run-two', token: 'tw3', sessionId: 's24', questionId: 'q3', prompt: 'Question three' })
  assert.equal(limited2.error, 'conversation-context-limit')
  const roll2 = await world.call({ type: 'QF_NEW_CHAT', payload: { runId: 'run-two', sessionId: 's24', questionId: 'q3' } })
  assert.equal(roll2.ok, true, 'a second rollover in the same run is supported')
  const third = await submit(world, { runId: 'run-two', token: 'tw3b', sessionId: 's24', questionId: 'q3', prompt: 'Question three' })
  assert.equal(third.ok, true, 'the queue continues after the second rollover')
  assert.equal(opened, 2, 'exactly two fresh conversations were opened')
  const repeat = await submit(world, { runId: 'run-two', token: 'tw4', sessionId: 's24', questionId: 'q1', prompt: 'Question one' })
  assert.equal(repeat.ok, false, 'a completed question is not sent again after a rollover')
}


 // Hidden stale editor and a usable replacement with the same selector.
 {
   const world = makeWorld('https://chatgpt.com/')
   const editor = world.composer()
   const stale = editor.cloneNode(true)
   stale.setAttribute('hidden', '')
   editor.before(stale)
   const pong = await world.call({ type: 'QF_PING' })
   assert.equal(pong.composer, true)
   const result = await submit(world, {runId:'hidden-editor',token:'he1',sessionId:'hidden',questionId:'q1',prompt:'Question'})
   assert.equal(result.ok, true)
   assert.equal(editor.textContent, 'Question')
   assert.equal(stale.textContent, '')
   world.window.close()
 }

 // The editor disappears briefly during its stability window, then remounts.
 {
   const world = makeWorld('https://chatgpt.com/')
   const editor = world.composer()
   world.window.setTimeout(() => editor.remove(), 80)
   world.window.setTimeout(() => world.window.document.body.appendChild(editor), 650)
   const result = await submit(world, {runId:'remount-editor',token:'re1',sessionId:'remount',questionId:'q1',prompt:'Question'})
   assert.equal(result.ok, true)
   assert.equal(editor.textContent, 'Question')
   world.window.close()
 }

console.log('PASS: mocked ChatGPT fixtures — initialization, late address, switch, completion, duplicate, progression, interruption, re-key, virtualisation, three questions, re-attach, release, composer draft and availability, conversation rollover, new-chat tracking, manual new chat, usage limit, response preference screen, preference dismissal, slow composer readiness, new-chat readiness, banner New chat rejection, consecutive rollovers')
process.exit(0)
