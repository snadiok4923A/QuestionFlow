/**
 * Conservative completion gate. It uses visible controls only: the Stop control,
 * a finished assistant turn, an empty composer and a short settle window.
 * A turn that finished before the first poll is accepted after a longer settle,
 * so a fast answer is not reported as "generation start not confirmed".
 */
function createCompletionGate(startAt, settleMs = 1800, startTimeoutMs = 20000, totalTimeoutMs = 600000, lateSettleMs = 5000) {
  let sawBusy = false, idleSince = null, terminal = null;
  return function observe(s) {
    if (terminal) return terminal;
    const fail = (error) => terminal = {state:"failed",error};
    if (s.error) return fail(s.error);
    if (s.now - startAt >= totalTimeoutMs) return fail("completion-timeout");
    const settled = !s.busy && s.userAdded && s.assistantAdded && s.finishedControl && s.ready;
    if (s.busy) { sawBusy = true; idleSince = null; }
    if (!sawBusy) {
      if (settled) {
        if (idleSince === null) idleSince = s.now;
        if (s.now - idleSince >= lateSettleMs) return terminal = {state:"completed"};
      } else idleSince = null;
      if (s.now - startAt >= startTimeoutMs) return fail("generation-start-not-confirmed");
      return {state:"waiting"};
    }
    if (settled) {
      if (idleSince === null) idleSince = s.now;
      if (s.now - idleSince >= settleMs) return terminal = {state:"completed"};
    } else idleSince = null;
    return {state:"generating"};
  };
}
;
/** Returns a stable path for the current page. Query strings and hashes are ignored. */
function normalizeRoute(pathname) {
  const path = String(pathname || "/").replace(/\/+$/, "")
  return path || "/"
}

/**
 * The durable address of a conversation, or "" on a new-chat screen.
 * A project URL (/g/<project>/c/<id>) names the same conversation as /c/<id>,
 * so both shapes compare equal.
 */
function conversationRoute(pathname) {
  const path = normalizeRoute(pathname)
  if (/^\/g\/[^/]+\/c\/[^/]+$/.test(path)) return "/c/" + path.split("/").pop()
  if (/^\/c\/[^/]+$/.test(path)) return path
  return ""
}

function isOnScreen(el) {
  if (!el) return false
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}

/**
 * Decides whether a URL change is the new chat receiving its address or a real
 * conversation switch. The first address that appears while our submitted turn
 * is on screen belongs to our turn. A later change to a different durable
 * conversation is a switch candidate; the caller adds a grace window.
 */
function createConversationTracker(pathname) {
  let currentPath = normalizeRoute(pathname)
  let conversation = conversationRoute(pathname)
  let adopted = false
  return {
    get path() { return currentPath },
    get conversation() { return conversation },
    observe(nextPathname, turnVisible) {
      const path = normalizeRoute(nextPathname)
      if (path === currentPath) return "same"
      currentPath = path
      const next = conversationRoute(path)
      if (!next) return conversation ? "left" : "same"
      if (conversation === next) return "same"
      // The new chat receives its address while our own turn is on screen. Only
      // the first such change belongs to this turn; a later one is a switch.
      if (!adopted && turnVisible) { adopted = true; conversation = next; return "initialized" }
      if (!conversation) { adopted = true; conversation = next; return "initialized" }
      return "switched"
    },
    adopt(nextPathname) {
      const next = conversationRoute(nextPathname)
      if (next) { conversation = next; adopted = true }
    }
  }
}

/** True when the previous question's conversation is still on screen. */
function sameConversation(anchor) {
  if (!anchor) return true
  const current = conversationRoute(location.pathname)
  const users = Array.from(document.querySelectorAll('[data-message-author-role="user"]')).filter(isOnScreen)
  const previousUser = anchor.userId
    ? document.querySelector('[data-message-author-role="user"][data-message-id="' + anchor.userId.replace(/"/g, '\\"') + '"]')
    : null
  if (previousUser) {
    if (current) anchor.conversation = current
    anchor.path = normalizeRoute(location.pathname)
    return true
  }
  const want = [anchor.signature, anchor.prompt].filter(Boolean)
  if (want.length && users.some(el => want.includes(signatureOf(el)))) {
    if (current) anchor.conversation = current
    return true
  }
  if (anchor.conversation && current) return anchor.conversation === current
  // The answer was given from a new-chat screen that received its address late.
  return !anchor.conversation
}

/** Last part of a turn's own text; used only to recognise our submitted question. */
function signatureOf(el) {
  const text = String((el && (el.innerText || el.textContent)) || "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  return text.slice(-160)
}

/** QuestionFlow composer insertion and optional user-started sequential submission.
 * The automatic mode observes visible generation controls and turn identities only.
 * It never reads assistant text, uses private endpoints, or bypasses limits.
 */
(function () {
  const api = globalThis.browser ?? globalThis.chrome
  if (globalThis.__qfChatGpt) return
  globalThis.__qfChatGpt = true

  const COMPOSER_SELECTORS = [
    "#prompt-textarea",
    'div.ProseMirror[contenteditable="true"]',
    'form [contenteditable="true"]',
    'textarea#prompt-textarea',
    'textarea[data-id="root"]',
    "form textarea"
  ]

  const FILL_LOG = new Map()
  const FILL_TTL_MS = 10 * 60 * 1000
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  function visible(el) {
    if (!el || el.disabled) return false
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }

  function findComposer() {
    for (const selector of COMPOSER_SELECTORS) {
      const found = document.querySelector(selector)
      if (found && visible(found)) return found
    }
    return null
  }

  function normalize(value) {
    return String(value || "")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  }

  function readComposer(el) {
    return el instanceof HTMLTextAreaElement ? el.value : el.innerText || ""
  }

  function textLanded(el, text) {
    const current = normalize(readComposer(el))
    const expected = normalize(text)
    if (!current || !expected) return false
    return current.includes(expected.slice(-80))
  }

  function setNativeValue(el, value) {
    const proto =
      el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, "value")
    if (setter && setter.set) setter.set.call(el, value)
    else el.value = value
    el.dispatchEvent(new Event("input", { bubbles: true }))
    el.dispatchEvent(new Event("change", { bubbles: true }))
  }

  function selectAllContents(el) {
    el.focus()
    const selection = window.getSelection()
    if (!selection) return
    const range = document.createRange()
    range.selectNodeContents(el)
    selection.removeAllRanges()
    selection.addRange(range)
  }

  function pastePlainText(el, text) {
    try {
      const data = new DataTransfer()
      data.setData("text/plain", text)
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true
        })
      )
      return true
    } catch {
      return false
    }
  }

  function highlight(el) {
    const previous = el.style.boxShadow
    el.style.boxShadow = "0 0 0 2px #DB2777"
    setTimeout(() => {
      el.style.boxShadow = previous
    }, 1500)
  }

  async function insertText(el, text) {
    if (el instanceof HTMLTextAreaElement) {
      setNativeValue(el, text)
      await sleep(40)
      return textLanded(el, text)
    }

    selectAllContents(el)
    pastePlainText(el, text)
    await sleep(80)

    if (!textLanded(el, text)) {
      selectAllContents(el)
      try {
        document.execCommand("insertText", false, text)
      } catch {
        /* fall through */
      }
      await sleep(80)
    }

    if (!textLanded(el, text)) {
      el.textContent = text
      el.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText", data: text })
      )
      await sleep(60)
    }

    return textLanded(el, text)
  }

  function fingerprint(payload) {
    return `${payload.questionId || ""}::${payload.prompt || payload.questionText || ""}`
  }

  async function fillComposer(payload) {
    const key = fingerprint(payload)
    const last = FILL_LOG.get(key)
    if (!payload.force && last && Date.now() - last < FILL_TTL_MS) {
      return { ok: true, duplicate: true }
    }

    const composer = findComposer()
    if (!composer) {
      return { ok: false, error: "composer-not-found" }
    }

    const text = payload.prompt || payload.questionText || ""
    if (!text.trim()) return { ok: false, error: "empty-prompt" }

    const inserted = await insertText(composer, text)
    if (!inserted) return { ok: false, error: "insert-failed" }

    FILL_LOG.set(key, Date.now())
    for (const [entry, at] of FILL_LOG) {
      if (Date.now() - at > FILL_TTL_MS) FILL_LOG.delete(entry)
    }

    highlight(composer)
    try {
      composer.scrollIntoView({ block: "center" })
      composer.focus()
    } catch {
      /* ignore */
    }

    return { ok: true, duplicate: false }
  }


  const STOP_SELECTOR = 'button[data-testid="stop-button"], button[aria-label="Stop generating"], button[aria-label="Stop streaming"]'
  // Match only explicit Send controls, not a generic composer button (which can be voice/stop).
  const SEND_SELECTOR = 'button[data-testid="send-button"], button[data-testid="composer-send-button"], button[aria-label="Send prompt" i], button[aria-label="Send message" i], button[aria-label="Send" i], button[title="Send prompt" i], button[title="Send message" i], button[title="Send" i], button#composer-submit-button[type="submit"]'
  function isSendControl(button) {
    const label = [button.getAttribute("aria-label"), button.getAttribute("title"), button.getAttribute("data-testid")].filter(Boolean).join(" ")
    if (/stop|voice|microphone|dictat|record|cancel/i.test(label)) return false
    if (button.id === "composer-submit-button" && button.type === "submit") {
      // The shared composer id is not sufficient: require a Send identifier
      // or an unlabeled submit button explicitly associated with the composer.
      return /send/i.test(label) || !label.trim()
    }
    return true
  }

  function describeComposerControls(composer) {
    const form = composer.closest("form")
    const root = form || composer.closest('[data-testid="composer"]')
    if (!root) return "composer-container-not-found"
    return Array.from(root.querySelectorAll("button")).filter(onScreen).slice(-12).map(el =>
      ["id", "data-testid", "aria-label", "title", "type"].map(attr => {
        const value = el.getAttribute(attr)
        return value ? attr + "=" + value.slice(0, 70) : ""
      }).filter(Boolean).join(" ")
    ).filter(Boolean).join(" | ").slice(0, 650) || "no-visible-button-metadata"
  }
  const FINISHED_SELECTOR = 'button[data-testid="copy-turn-action-button"], button[data-testid="good-response-turn-action-button"], button[data-testid="bad-response-turn-action-button"]'
  // Completion controls sometimes live one level above the assistant message node.
  function turnScope(assistant) {
    if (!assistant) return null
    return assistant.closest('article, [data-testid^="conversation-turn-"]') ||
      assistant.closest('[data-testid^="conversation-turn"]') ||
      assistant.parentElement || assistant
  }
  function messageId(el) {
    return (el && el.getAttribute && el.getAttribute("data-message-id")) || ""
  }
  const autoTurns = new Map()
  const turnIndex = new Map()
  const sentQuestions = new Set()
  const runRoutes = new Map()
  let activeAuto = null
  // A turn must stay gone for this long before a changed address counts as a switch.
  const VANISH_GRACE_MS = 4000

  // Diagnostics only: short, bounded and never read from the answer text.
  const LOG_LIMIT = 60
  const logRing = []
  function log(...args) {
    try {
      logRing.push(new Date().toISOString().slice(11, 23) + " " + args.join(" "))
      if (logRing.length > LOG_LIMIT) logRing.shift()
      console.debug("[QF]", ...args)
    } catch {
      /* diagnostics must never break automation */
    }
  }

  function onScreen(el) {
    if (!el) return false
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }

  const shown = (selector, root = document) => Array.from(root.querySelectorAll(selector)).filter(onScreen)
  const busy = () => shown(STOP_SELECTOR).length > 0
  const roleTurns = (role) => {
    const entries = Array.from(document.querySelectorAll('[data-message-author-role="' + role + '"]'))
    return new Map(entries.map(el => [el.getAttribute("data-message-id") || el, el]))
  }
  const newTurns = (role, baseline) => Array.from(roleTurns(role)).filter(([id]) => !baseline.has(id)).map(([, el]) => el)
  function snapshotAuto(turn) {
    return {ok: true, state: turn.state, error: turn.error, token: turn.token, submitted: Boolean(turn.clicked)}
  }

  function finishAuto(turn, status) {
    const previous = turn.state
    turn.state = status.state
    turn.error = status.error
    if (previous !== turn.state || (status.state === "failed" && previous !== "failed")) {
      log("turn", String(turn.token).slice(0, 8), previous, "->", turn.state, turn.error || "")
    }
    if (status.state === "completed" || status.state === "failed") {
      clearInterval(turn.timer)
      turn.observer?.disconnect()
      if (turn.onClick) document.removeEventListener("click", turn.onClick, true)
      if (status.state === "completed") {
        runRoutes.set(turn.runId, {
          path: normalizeRoute(location.pathname),
          conversation: turn.tracker.conversation || conversationRoute(location.pathname),
          userId: turn.userId || "",
          signature: turn.signature || "",
          prompt: turn.prompt || ""
        })
      }
      // Nothing left this page, so this question was never sent and may be retried.
      if (status.state === "failed" && !turn.clicked) {
        const key = turn.sessionId + ":" + turn.questionId
        sentQuestions.delete(key)
        if (turnIndex.get(key) === turn) turnIndex.delete(key)
        autoTurns.delete(turn.token)
        // Take back our own insertion so a retry starts from an empty composer.
        const composer = findComposer()
        if (composer && turn.promptText && normalize(readComposer(composer)) === normalize(turn.promptText)) {
          try {
            composer.textContent = ""
            composer.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }))
          } catch {
            /* composer may be read-only */
          }
        }
      }
      if (activeAuto === turn) activeAuto = null
    }
  }

  function observeAuto(turn) {
    if (turn.state === "completed" || turn.state === "failed") return
    try {
      const now = Date.now()
      const users = newTurns("user", turn.users).filter(onScreen)
      const navigation = turn.tracker.observe(location.pathname, turn.userSeen || users.length > 0)
      // A switch is a state, not an event: the address keeps pointing at another
      // conversation after the first change, so check it on every sample.
      const away = Boolean(turn.tracker.conversation) &&
        conversationRoute(location.pathname) !== turn.tracker.conversation
      let user = null
      if (turn.userId) user = users.find(el => messageId(el) === turn.userId) || null
      if (!user && turn.signature) user = users.find(el => signatureOf(el) === turn.signature) || null
      // ChatGPT can give the sent message a new data-message-id after the server
      // acknowledgement. One fresh turn in our own conversation is still ours.
      if (!user && users.length === 1 && !away && navigation !== "switched") user = users[0]
      const streaming = busy()
      if (user) {
        if (!turn.userId) turn.userId = messageId(user)
        if (!turn.signature) turn.signature = signatureOf(user)
        if (!turn.userSeen) log("submission acknowledged in the page", String(turn.token).slice(0, 8))
        turn.userSeen = true
        turn.lostSince = null
      } else if (turn.lostSince === null) {
        turn.lostSince = now
      }
      if (away) {
        // A different conversation is on screen and our turn is gone. Stop only
        // after a grace window so a transient address rewrite is not a switch.
        if (turn.lostSince !== null && now - turn.lostSince >= VANISH_GRACE_MS) {
          log("conversation switch", turn.tracker.conversation, "->", normalizeRoute(location.pathname))
          finishAuto(turn, {state:"failed",error:"conversation-changed"})
        }
        return
      }
      const assistants = newTurns("assistant", turn.assistants).filter(onScreen)
      const assistant = assistants[0]
      const scope = turnScope(assistant)
      const composer = findComposer()
      const alert = shown('[role="alert"]').some(el => !turn.alerts.has(el))
      const error = users.length > 1 ? "unexpected-extra-user-turn" :
        assistants.length > 1 ? "ambiguous-assistant-turn" : alert ? "page-alert-check-chatgpt" : undefined
      const before = turn.state
      finishAuto(turn, turn.observe({
        now, busy: streaming,
        // A user turn and its answer always pair, so a virtualised user turn that
        // scrolled out of the DOM must not block completion.
        userAdded: Boolean(user) || (turn.userSeen && assistants.length === 1),
        assistantAdded: assistants.length === 1,
        finishedControl: Boolean(scope && shown(FINISHED_SELECTOR, scope).length),
        ready: Boolean(composer && !normalize(readComposer(composer))), error
      }))
      if (turn.state !== before) log("generation status", turn.state, turn.error || "")
    } catch {
      finishAuto(turn, {state:"failed",error:"completion-signal-unavailable"})
    }
  }

  async function autoSubmit(payload) {
    const token = payload.token
    const key = payload.sessionId + ":" + payload.questionId
    if (typeof token !== "string" || !token || !payload.runId || !payload.sessionId || !payload.questionId) {
      return {ok:false,error:"invalid-auto-request"}
    }
    if (autoTurns.has(token)) return snapshotAuto(autoTurns.get(token))
    // An earlier attempt for the same question is still running: re-attach to it
    // instead of failing, so a lost token never causes a second submission.
    const live = turnIndex.get(key)
    if (live && (live.state === "waiting" || live.state === "generating")) {
      log("re-attached to the live turn", key, live.state)
      return {...snapshotAuto(live), reattached: true}
    }
    if (activeAuto || busy()) return {ok:false,error:"another-answer-is-in-progress"}
    // The previous answer's turn proves that this is still the same conversation,
    // even when ChatGPT gave the new chat its address after that answer settled.
    if (!sameConversation(runRoutes.get(payload.runId))) {
      log("run rejected: conversation changed", key)
      return {ok:false,error:"conversation-changed"}
    }
    if (sentQuestions.has(key)) {
      log("duplicate submission blocked", key)
      return {ok:false,error:"question-already-submitted-check-chat"}
    }
    if (sentQuestions.size >= 2000) return {ok:false,error:"session-safety-limit-check-chat"}
    const composer = findComposer()
    if (!composer || normalize(readComposer(composer))) return {ok:false,error:"composer-not-empty-or-unavailable"}
    const text = payload.prompt
    if (typeof text !== "string" || !text.trim()) return {ok:false,error:"empty-prompt"}
    const turn = {token,runId:payload.runId,sessionId:payload.sessionId,questionId:payload.questionId,
      state:"waiting",clicked:false,prompt:normalize(text).slice(-160),promptText:text,signature:"",lostSince:null,
      routePath:normalizeRoute(location.pathname),tracker:createConversationTracker(location.pathname),
      userId:"",userSeen:false,users:roleTurns("user"),
      assistants:roleTurns("assistant"),alerts:new Set(shown('[role="alert"]'))}
    activeAuto = turn
    autoTurns.set(token, turn)
    turnIndex.set(key, turn)
    log("submitted", key, normalizeRoute(location.pathname))
    try {
      if (!await insertText(composer, text) || normalize(readComposer(composer)) !== normalize(text)) {
        finishAuto(turn,{state:"failed",error:"prompt-insertion-not-confirmed"})
        return snapshotAuto(turn)
      }
      // A composer update may land before React enables the Send control.
      // Wait briefly for readiness, never click a disabled or ambiguous control.
      const readyDeadline = Date.now() + 2500
      let button = null
      let reason = "send-control-not-found"
      while (true) {
        if (normalizeRoute(location.pathname) !== turn.routePath) { reason = "conversation-changed"; break }
        if (busy()) { reason = "another-answer-is-in-progress"; break }
        if (newTurns("user",turn.users).length || newTurns("assistant",turn.assistants).length) {
          reason = "conversation-turn-changed"; break
        }
        if (shown('[role="alert"]').some(el => !turn.alerts.has(el))) {
          reason = "page-alert-check-chatgpt"; break
        }
        const liveComposer = findComposer()
        if (!liveComposer || normalize(readComposer(liveComposer)) !== normalize(text)) {
          reason = "composer-changed-check-chat"; break
        }
        const controls = shown(SEND_SELECTOR).filter(isSendControl)
        const enabled = controls.filter(el => !el.disabled && el.getAttribute("aria-disabled") !== "true")
        if (enabled.length > 1) { reason = "ambiguous-send-control"; break }
        if (enabled.length === 1) { button = enabled[0]; break }
        reason = controls.length ? "send-control-disabled" : "send-control-not-found"
        if (Date.now() >= readyDeadline) break
        await sleep(100)
      }
      if (!button) {
        finishAuto(turn,{state:"failed",error:reason === "send-control-not-found" ? reason + " [" + describeComposerControls(composer) + "]" : reason})
        return snapshotAuto(turn)
      }
      // At most one click for this question in this tab, even if delivery is uncertain.
      sentQuestions.add(key)
      turn.clicked = true
      log("send control clicked", key)
      turn.observe = createCompletionGate(Date.now())
      turn.onClick = event => {
        if (event.isTrusted && event.target?.closest?.(STOP_SELECTOR)) {
          finishAuto(turn,{state:"failed",error:"generation-stopped-by-user"})
        }
      }
      document.addEventListener("click",turn.onClick,true)
      turn.observer = new MutationObserver(() => observeAuto(turn))
      turn.observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:["data-testid","aria-label","aria-disabled","disabled","data-message-id","data-message-author-role"]})
      turn.timer = setInterval(() => observeAuto(turn),250)
      button.click()
      observeAuto(turn)
      return snapshotAuto(turn)
    } catch {
      finishAuto(turn,{state:"failed",error:"submission-uncertain-check-chat"})
      return snapshotAuto(turn)
    }
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message.type !== "string") return

    if (message.type === "QF_PING") {
      sendResponse({
        ok: true,
        composer: Boolean(findComposer()),
        title: document.title,
        url: location.href,
        diagnostics: logRing.slice(-20)
      })
      return
    }

    if (message.type === "QF_AUTO_SUBMIT") {
      autoSubmit(message.payload || {}).then(sendResponse).catch(() => sendResponse({ok:false,error:"submission-uncertain-check-chat"}))
      return true
    }
    if (message.type === "QF_AUTO_STATUS") {
      const turn = autoTurns.get(message.payload?.token)
      const fallback = turn ? null : turnIndex.get(String(message.payload?.sessionId || "") + ":" + String(message.payload?.questionId || ""))
      const found = turn || fallback
      sendResponse(found ? snapshotAuto(found) : {ok:false,error:"turn-not-found-check-chat"})
      return
    }
    if (message.type === "QF_AUTO_RELEASE") {
      // Used only after an explicit user reset. A live turn is never released.
      const p = message.payload || {}
      const key = String(p.sessionId || "") + ":" + String(p.questionId || "")
      const turn = turnIndex.get(key)
      if (turn && (turn.state === "waiting" || turn.state === "generating")) {
        sendResponse({ok:false,error:"turn-still-active-check-chat"})
        return
      }
      if (turn) {
        clearInterval(turn.timer)
        turn.observer?.disconnect()
        if (turn.onClick) document.removeEventListener("click", turn.onClick, true)
        if (autoTurns.get(turn.token) === turn) autoTurns.delete(turn.token)
        if (activeAuto === turn) activeAuto = null
      }
      turnIndex.delete(key)
      sentQuestions.delete(key)
      log("released question lock", key)
      sendResponse({ok:true})
      return
    }
    if (message.type === "QF_FILL") {
      if (activeAuto) { sendResponse({ok:false,error:"automatic-turn-in-progress"}); return }
      fillComposer(message.payload || {})
        .then(sendResponse)
        .catch((error) =>
          sendResponse({ ok: false, error: (error && error.message) || "insert-failed" })
        )
      return true
    }
  })
})()
