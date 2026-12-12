/**
 * Conservative completion gate. It uses visible controls only: the Stop control,
 * our own user turn, the reply that follows it and the response action buttons.
 * The conditions must hold for a short settle window. A turn that finished before
 * the first poll is accepted after a longer settle, so a fast answer is not
 * reported as "generation start not confirmed".
 *
 * When the page looks finished (no Stop control) but one condition never becomes
 * true, the gate fails with a stall error that names the missing condition. That
 * replaces an endless Processing state. A stall never trips while Stop is visible,
 * because long answers are legitimate.
 */
function createCompletionGate(startAt, settleMs = 1800, startTimeoutMs = 45000, totalTimeoutMs = 600000, lateSettleMs = 5000, stallMs = 120000) {
  let sawBusy = false, idleSince = null, terminal = null, stallSince = null, stallKey = "";
  const missingOf = (s) => [
    s.busy ? "generating" : "",
    !s.userAdded ? "own-question-turn" : "",
    !s.assistantAdded ? "assistant-reply" : "",
    !s.finishedControl ? "response-action-buttons" : ""
  ].filter(Boolean).join(",") || "settle-window";
  return function observe(s) {
    if (terminal) return terminal;
    const fail = (error) => terminal = {state:"failed",error, missing:missingOf(s)};
    if (s.error) return fail(s.error);
    const missing = missingOf(s);
    if (s.now - startAt >= totalTimeoutMs) return fail("completion-timeout: still missing " + missing);
    const settled = !s.busy && s.userAdded && s.assistantAdded && s.finishedControl;
    if (s.busy) { sawBusy = true; idleSince = null; }
    if (settled) {
      if (idleSince === null) idleSince = s.now;
      const window = sawBusy ? settleMs : lateSettleMs;
      if (s.now - idleSince >= window) return terminal = {state:"completed"};
    } else {
      idleSince = null;
    }
    // The page is idle but a completion condition is still false: report which
    // one, instead of showing Processing until the long total timeout.
    if (!s.busy && !settled) {
      if (stallKey !== missing) { stallKey = missing; stallSince = s.now; }
      if (stallSince !== null && s.now - stallSince >= stallMs) {
        return fail("completion-stalled: no change for " + Math.round(stallMs / 1000) + "s, still missing " + missing);
      }
    } else {
      stallSince = null; stallKey = "";
    }
    if (!sawBusy) {
      if (s.now - startAt >= startTimeoutMs) return fail("generation-start-not-confirmed: still missing " + missing);
      return {state:"waiting", missing};
    }
    return {state:"generating", missing};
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
 * conversation switch. The address bar is only a hint: while our own submitted
 * turn is on screen, any address belongs to our conversation. ChatGPT can
 * rewrite a new chat from a provisional id to its final id more than once, and
 * that is never a switch. A switch removes our turn from the page instead.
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
      if (turnVisible && next) {
        const kind = conversation && conversation !== next ? "rekeyed" : "initialized"
        conversation = next
        adopted = true
        return kind
      }
      if (!next) return conversation ? "left" : "same"
      if (conversation === next) return "same"
      if (!conversation) { adopted = true; conversation = next; return "initialized" }
      return "switched"
    },
    adopt(nextPathname) {
      const next = conversationRoute(nextPathname)
      if (next) { conversation = next; adopted = true }
    },
    get adopted() { return adopted }
  }
}

/** True when the previous question's conversation is still on screen. */
function sameConversation(anchor) {
  if (!anchor) return true
  const current = conversationRoute(location.pathname)
  const users = roleElements("user").filter(isOnScreen)
  const wanted = anchor.userId ? anchor.userId.replace(/"/g, '\\"') : ""
  const previousUser = wanted
    ? document.querySelector('[data-message-id="' + wanted + '"], [data-turn-id="' + wanted + '"]')
    : null
  if (previousUser) {
    if (current) anchor.conversation = current
    anchor.path = normalizeRoute(location.pathname)
    return true
  }
  const want = [anchor.signature, anchor.prompt].filter(Boolean)
  if (want.length && users.some(el => want.some(text => plainText(el).includes(text)))) {
    if (current) anchor.conversation = current
    return true
  }
  if (anchor.conversation && current) return anchor.conversation === current
  // The answer was given from a new-chat screen that received its address late.
  return !anchor.conversation
}

/** Last part of a turn's own text; used only to recognise our submitted question. */
function signatureOf(el) {
  return plainText(el).slice(-160)
}

/**
 * Elements that carry a message role. ChatGPT has used three layouts: message
 * nodes with data-message-author-role, turn sections with data-turn, and the
 * 2026-11 app shell where the role is the suffix of a content-search unit key.
 * The first layout that exists on this page wins.
 */
function roleElements(role) {
  const selectors = [
    '[data-message-author-role="' + role + '"]',
    '[data-testid^="conversation-turn-"][data-turn="' + role + '"]',
    '[data-content-search-unit-key$=":' + role + '"], [data-chatgpt-search-unit-key$=":' + role + '"]'
  ]
  for (const selector of selectors) {
    const found = Array.from(document.querySelectorAll(selector))
    if (found.length) return found
  }
  return []
}

/** The durable id of a message node, for every layout ChatGPT has used. */
function messageIdOf(el) {
  if (!el || !el.getAttribute) return ""
  return el.getAttribute("data-message-id") || el.getAttribute("data-turn-id") ||
    el.getAttribute("data-turn-key") || el.getAttribute("data-content-search-unit-key") ||
    el.getAttribute("data-chatgpt-search-unit-key") || ""
}

/** The turn wrapper that also holds the response action buttons. */
function turnContainerOf(el) {
  if (!el) return null
  return el.closest('article, [data-testid^="conversation-turn-"], [data-turn-key]') ||
    el.closest("[data-turn]") || el.parentElement || el
}

/** Plain visible text of a node, used only to recognise our own question. */
function plainText(el) {
  return String((el && (el.innerText || el.textContent)) || "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * The assistant reply that follows our own user turn. Duplicate, hidden or
 * virtualised turn nodes are ignored instead of treated as an error.
 */
function assistantAfter(userEl, assistants, sawUserTurn = false) {
  if (!assistants || !assistants.length) return null
  if (userEl) {
    const after = assistants.find(el => (userEl.compareDocumentPosition(el) & 4) !== 0)
    if (after) return after
    // A virtualised list can place the reply node before the user node.
    if (sawUserTurn && assistants.length === 1) return assistants[0]
    return null
  }
  return sawUserTurn ? assistants[0] : null
}

/** A visible service restriction, so the queue stops instead of waiting. */
function serviceRestriction() {
  const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isOnScreen)
  for (const dialog of dialogs) {
    const text = String(dialog.innerText || dialog.textContent || "").replace(/\s+/g, " ")
    if (/(usage limit|message limit|limit reached|reached your|try again later|upgrade to|too many requests|temporarily unavailable)/i.test(text)) {
      return text.trim().slice(0, 90)
    }
  }
  return ""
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

  // Turn records outlive a content-script restart, so a queue that survives an
  // extension reload or re-injection can still verify its submitted question.
  // Only identifiers and the prompt already sent to ChatGPT are stored.
  const TURN_STORE_KEY = "qfAutoTurnsV1"
  const TURN_STORE_TTL_MS = 45 * 60 * 1000
  const TURN_STORE_LIMIT = 20

  function storageArea() {
    try { return (api && api.storage && api.storage.local) || null } catch { return null }
  }

  async function readTurnStore() {
    const area = storageArea()
    if (!area) return {}
    try {
      const stored = await area.get(TURN_STORE_KEY)
      const all = stored && stored[TURN_STORE_KEY]
      if (!all || typeof all !== "object") return {}
      const now = Date.now()
      const fresh = {}
      for (const [token, record] of Object.entries(all)) {
        if (record && typeof record.at === "number" && now - record.at < TURN_STORE_TTL_MS) fresh[token] = record
      }
      return fresh
    } catch {
      return {}
    }
  }

  async function writeTurnStore(next) {
    const area = storageArea()
    if (!area) return
    try {
      await area.set({ [TURN_STORE_KEY]: next })
    } catch {
      /* storage is optional; a live turn still works */
    }
  }

  async function rememberTurn(turn) {
    if (!turn || !turn.clicked) return
    const all = await readTurnStore()
    all[turn.token] = {
      token: turn.token, runId: turn.runId, sessionId: turn.sessionId, questionId: turn.questionId,
      prompt: turn.prompt, userId: turn.userId || "", clicked: true, clickedAt: turn.clickedAt || Date.now(),
      state: turn.state, at: Date.now()
    }
    const tokens = Object.keys(all).sort((a, b) => all[b].at - all[a].at).slice(0, TURN_STORE_LIMIT)
    const trimmed = {}
    for (const token of tokens) trimmed[token] = all[token]
    await writeTurnStore(trimmed)
  }

  async function forgetTurn(token) {
    const all = await readTurnStore()
    if (all[token]) { delete all[token]; await writeTurnStore(all) }
  }

  async function recallTurn(token, key) {
    const all = await readTurnStore()
    if (token && all[token]) return all[token]
    return Object.values(all).find(record => key && record.sessionId + ":" + record.questionId === key) || null
  }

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

  /** Re-enters the text through the editor command, which real editors observe. */
  function resyncComposer(el, text) {
    try {
      el.focus()
      selectAllContents(el)
      let done = false
      try { done = document.execCommand("insertText", false, text) } catch { done = false }
      if (!done && !textLanded(el, text)) el.textContent = text
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }))
    } catch {
      /* the caller checks the composer again */
    }
  }

  /** Sends the prompt from the editor itself, for layouts without a Send control. */
  function pressEnter(el) {
    for (const type of ["keydown", "keypress", "keyup"]) {
      try {
        el.dispatchEvent(new KeyboardEvent(type, {
          key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true
        }))
      } catch {
        /* keyboard events are best effort */
      }
    }
  }

  async function waitForNewUserTurn(turn, ms) {
    const until = Date.now() + ms
    while (Date.now() < until) {
      if (newTurns("user", turn.users).filter(onScreen).length > 0) return true
      await sleep(100)
    }
    return false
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


  const STOP_SELECTOR = 'button[data-testid="stop-button"], button[data-testid="composer-stop-button"], button[aria-label="Stop generating"], button[aria-label="Stop streaming"], form button[aria-label="Stop answering"]'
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
  // The response action bar renders only after a reply is finished. Current
  // ChatGPT builds use .turn-action-controls; older builds use these testids.
  const FINISHED_SELECTOR = 'button[data-testid="copy-turn-action-button"], button[data-testid="good-response-turn-action-button"], button[data-testid="bad-response-turn-action-button"], [data-testid="turn-action-controls"] button, .turn-action-controls button, button[data-testid*="turn-action"]'
  /**
   * A visible response action control that belongs to this reply. The action bar
   * can sit inside the turn wrapper, in a sibling footer or outside the wrapper
   * that holds the message node, so all three positions are checked.
   */
  function responseActionFor(assistant, scope) {
    if (!assistant) return null
    const belongs = el => onScreen(el) && !el.closest("pre, code") &&
      (assistant.compareDocumentPosition(el) & 4) !== 0
    const near = scope ? Array.from(scope.querySelectorAll(FINISHED_SELECTOR)).filter(belongs) : []
    if (near.length) return near[0]
    let node = assistant
    for (let depth = 0; depth < 2 && node; depth++) {
      const parent = node.parentElement
      if (!parent) break
      const found = Array.from(parent.querySelectorAll(FINISHED_SELECTOR)).filter(belongs)
      if (found.length) return found[0]
      node = parent
    }
    // Last resort: any visible action button that follows this reply on the page.
    return shown(FINISHED_SELECTOR).find(el => belongs(el) &&
      el.getBoundingClientRect().top >= assistant.getBoundingClientRect().top) || null
  }
  /** Which message layout this page uses, for diagnostics. */
  function layoutName() {
    if (document.querySelector('[data-message-author-role]')) return "message-role"
    if (document.querySelector('[data-testid^="conversation-turn-"][data-turn]')) return "turn-section"
    if (document.querySelector('[data-content-search-unit-key], [data-chatgpt-search-unit-key]')) return "turn-unit-key"
    return "unknown"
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
    const entries = roleElements(role)
    return new Map(entries.map(el => [messageIdOf(el) || el, el]))
  }
  const newTurns = (role, baseline) => Array.from(roleTurns(role)).filter(([id]) => !baseline.has(id)).map(([, el]) => el)
  function snapshotAuto(turn) {
    return {ok: true, state: turn.state, error: turn.error, token: turn.token, submitted: Boolean(turn.clicked), detail: turn.detail || ""}
  }

  function finishAuto(turn, status) {
    const previous = turn.state
    turn.state = status.state
    turn.error = status.error
    if (status.missing) turn.detail = status.missing
    if (previous !== turn.state || (status.state === "failed" && previous !== "failed")) {
      log("turn", String(turn.token).slice(0, 8), previous, "->", turn.state, turn.error || "")
    }
    if (status.state === "completed") turn.detail = ""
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
      void rememberTurn(turn)
      // Nothing left this page, so this question was never sent and may be retried.
      if (status.state === "failed" && !turn.clicked) {
        void forgetTurn(turn.token)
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

  /** Our own user turn: by id, then by text, then as the only fresh turn. */
  function findOurUserTurn(turn, users) {
    let user = null
    if (turn.userId) user = users.find(el => messageIdOf(el) === turn.userId) || null
    if (!user && turn.signature) {
      user = users.find(el => plainText(el).includes(turn.signature) || signatureOf(el) === turn.signature) || null
    }
    // New layouts wrap the message with labels and buttons, so the prompt is
    // matched as contained text instead of an exact node signature.
    if (!user && turn.prompt) user = users.find(el => plainText(el).includes(turn.prompt)) || null
    // Before our own turn is seen, the only fresh turn is the prompt we just
    // sent, even when a stale address still names the previous conversation.
    // After that, an unknown single turn belongs to someone else.
    if (!user && users.length === 1 && !turn.userSeen) user = users[0]
    // A virtualised list can unmount and remount the turn with a new node.
    if (!user && turn.userSeen && turn.prompt) {
      user = roleElements("user").filter(onScreen).find(el => plainText(el).includes(turn.prompt)) || null
    }
    return user
  }

  function observeAuto(turn) {
    if (turn.state === "completed" || turn.state === "failed") return
    try {
      const now = Date.now()
      const users = newTurns("user", turn.users).filter(onScreen)
      const assistants = newTurns("assistant", turn.assistants).filter(onScreen)
      const currentRoute = conversationRoute(location.pathname)
      const awayNow = Boolean(turn.tracker.conversation) && currentRoute !== turn.tracker.conversation
      const user = findOurUserTurn(turn, users)
      // The page, not the address bar, decides identity: a visible own turn is
      // proof that the address belongs to this conversation.
      turn.tracker.observe(location.pathname, Boolean(user))
      if (user) turn.tracker.adopt(location.pathname)
      const away = Boolean(turn.tracker.conversation) &&
        conversationRoute(location.pathname) !== turn.tracker.conversation
      const streaming = busy()
      if (user) {
        if (!turn.userId) turn.userId = messageIdOf(user)
        if (!turn.signature) turn.signature = signatureOf(user)
        if (!turn.userSeen) log("submission acknowledged in the page", String(turn.token).slice(0, 8), "layout:", layoutName())
        turn.userSeen = true
        turn.lostSince = null
      } else if (turn.userSeen && turn.lostSince === null) {
        turn.lostSince = now
      }
      if (away) {
        // Only a missing own turn plus another address counts as a switch, and
        // only after a grace window so an address rewrite is not a switch.
        if (turn.lostSince !== null && now - turn.lostSince >= VANISH_GRACE_MS) {
          log("conversation switch", turn.tracker.conversation, "->", normalizeRoute(location.pathname))
          finishAuto(turn, {state:"failed",error:"conversation-changed"})
        }
        return
      }
      const assistant = assistantAfter(user, assistants, turn.userSeen)
      // Remember the reply once our own turn has been identified. A reply that
      // arrives before that is not proof of our own answer.
      if ((user || turn.userSeen) && assistant) turn.assistantSeen = true
      const scope = turnContainerOf(assistant)
      const composer = findComposer()
      const restricted = serviceRestriction()
      const error = restricted ? "service-restriction: " + restricted : undefined
      const before = turn.state
      const status = turn.observe({
        now, busy: streaming,
        // A pair of turns is one unit: a virtualised user turn that scrolled out
        // of the DOM must not block a reply that is visibly finished.
        userAdded: Boolean(user) || (turn.userSeen && Boolean(turn.assistantSeen)),
        assistantAdded: Boolean(turn.assistantSeen),
        finishedControl: Boolean(responseActionFor(assistant, scope)),
        // The composer is reported for diagnostics only. A placeholder or a
        // draft must never stop a finished answer from completing.
        ready: Boolean(composer), error
      })
      finishAuto(turn, status)
      if (turn.state !== "completed" && turn.state !== "failed" &&
          turn.waitingOn !== (status.missing || "")) {
        turn.waitingOn = status.missing || ""
        log("completion waiting on", turn.waitingOn || "settle-window", "| layout:", layoutName(),
          "| own-turn:", Boolean(user) || turn.userSeen, "| reply:", Boolean(assistant),
          "| actions:", Boolean(responseActionFor(assistant, scope)), "| stop:", streaming)
      }
      if (turn.state !== before) {
        log("generation status", turn.state, turn.error || "", turn.detail || "")
        if (turn.state === "completed" || turn.state === "failed") void rememberTurn(turn)
      }
    } catch {
      finishAuto(turn, {state:"failed",error:"completion-signal-unavailable"})
    }
  }

  /** Rebuilds the status of a turn that this script instance no longer holds. */
  async function recoverStatus(stored) {
    if (!stored.clicked) {
      return {ok:false, state:"failed", error:"turn-not-submitted-check-chat", token: stored.token, submitted:false}
    }
    const user = roleElements("user").filter(onScreen).find(el => plainText(el).includes(stored.prompt))
    if (!user) {
      return {ok:true, state:"failed", error:"turn-not-found-check-chat", token: stored.token, submitted:true, detail:"own-question-turn"}
    }
    const assistants = roleElements("assistant").filter(onScreen)
    const assistant = assistantAfter(user, assistants, true)
    const scope = turnContainerOf(assistant)
    const finished = Boolean(responseActionFor(assistant, scope))
    const restricted = serviceRestriction()
    let state = "generating"
    let error, detail = finished ? "" : "response-action-buttons"
    if (restricted) { state = "failed"; error = "service-restriction: " + restricted }
    else if (assistant && finished && !busy()) state = "completed"
    else if (assistant && !busy() && !finished && Date.now() - (stored.clickedAt || 0) > 120000) {
      state = "failed"; error = "completion-stalled: still missing response-action-buttons"
    }
    log("recovered turn", String(stored.token).slice(0, 8), state, error || "", "| layout:", layoutName(), "| detail:", detail)
    if (state === "failed") void forgetTurn(stored.token)
    return {ok:true, state, error, token: stored.token, submitted:true, recovered:true, detail}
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
      userId:"",userSeen:false,assistantSeen:false,users:roleTurns("user"),
      assistants:roleTurns("assistant"),alerts:new Set(shown('[role="alert"]'))}
    activeAuto = turn
    autoTurns.set(token, turn)
    turnIndex.set(key, turn)
    log("submitted", key, normalizeRoute(location.pathname), "| layout:", layoutName())
    try {
      if (!await insertText(composer, text) || normalize(readComposer(composer)) !== normalize(text)) {
        finishAuto(turn,{state:"failed",error:"prompt-insertion-not-confirmed"})
        return snapshotAuto(turn)
      }
      // A composer update may land before React enables the Send control.
      // Wait for readiness, never click a disabled or ambiguous control.
      const findSend = () => {
        const controls = shown(SEND_SELECTOR).filter(isSendControl)
        const enabled = controls.filter(el => !el.disabled && el.getAttribute("aria-disabled") !== "true")
        if (enabled.length === 1) return { button: enabled[0], reason: "" }
        return { button: null, reason: enabled.length > 1 ? "ambiguous-send-control" :
          controls.length ? "send-control-disabled" : "send-control-not-found" }
      }
      const waitForSend = async (deadline) => {
        let outcome = { button: null, reason: "send-control-not-found" }
        while (Date.now() < deadline) {
          if (busy()) return { button: null, reason: "another-answer-is-in-progress" }
          if (newTurns("user",turn.users).length || newTurns("assistant",turn.assistants).length) {
            return { button: null, reason: "conversation-turn-changed" }
          }
          const restricted = serviceRestriction()
          if (restricted) return { button: null, reason: "service-restriction: " + restricted }
          const liveComposer = findComposer()
          if (!liveComposer || normalize(readComposer(liveComposer)) !== normalize(text)) {
            return { button: null, reason: "composer-changed-check-chat" }
          }
          outcome = findSend()
          if (outcome.button) return outcome
          await sleep(100)
        }
        return outcome
      }
      let outcome = await waitForSend(Date.now() + 2500)
      if (!outcome.button && outcome.reason !== "service-restriction") {
        // A synthetic paste can land in the DOM without reaching the editor state
        // that enables Send. Re-enter the text through the editor command.
        log("re-syncing composer before send", key, outcome.reason)
        resyncComposer(composer, text)
        outcome = await waitForSend(Date.now() + 2500)
      }
      let sendByEnter = false
      if (!outcome.button && !String(outcome.reason).startsWith("service-restriction") &&
          outcome.reason !== "composer-changed-check-chat" && outcome.reason !== "conversation-turn-changed") {
        // Last resort: a plain Enter in the editor submits the prompt. Mostly a
        // newer layout hides the Send control until the editor has focus.
        log("no send control, trying Enter", key, outcome.reason)
        pressEnter(findComposer() || composer)
        sendByEnter = await waitForNewUserTurn(turn, 2000)
      }
      if (!outcome.button && !sendByEnter) {
        const detail = outcome.reason === "send-control-not-found" ? outcome.reason + " [" + describeComposerControls(composer) + "]" : outcome.reason
        finishAuto(turn,{state:"failed",error:detail})
        return snapshotAuto(turn)
      }
      // At most one send attempt for this question in this tab, even if delivery is uncertain.
      sentQuestions.add(key)
      turn.clicked = true
      turn.clickedAt = Date.now()
      log(sendByEnter ? "send by Enter" : "send control clicked", key)
      void rememberTurn(turn)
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
      if (outcome.button) outcome.button.click()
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
        turns: Array.from(autoTurns.values())
          .slice(-5)
          .map(t => String(t.token).slice(0, 8) + ":" + t.state + (t.error ? "(" + t.error + ")" : "") +
            (t.detail ? "[" + t.detail + "]" : "")),
        layout: layoutName(),
        stopControl: busy(),
        diagnostics: logRing.slice(-20)
      })
      return
    }

    if (message.type === "QF_AUTO_SUBMIT") {
      autoSubmit(message.payload || {}).then(sendResponse).catch(() => sendResponse({ok:false,error:"submission-uncertain-check-chat"}))
      return true
    }
    if (message.type === "QF_AUTO_STATUS") {
      const payload = message.payload || {}
      const key = String(payload.sessionId || "") + ":" + String(payload.questionId || "")
      const found = autoTurns.get(payload.token) || turnIndex.get(key)
      if (found) {
        sendResponse(snapshotAuto(found))
        return
      }
      // After an extension reload this script has no live turn. The stored record
      // plus the visible page is enough to verify the submitted question.
      recallTurn(payload.token, key)
        .then((stored) => stored ? recoverStatus(stored) : {ok:false,error:"turn-not-found-check-chat"})
        .then(sendResponse)
        .catch(() => sendResponse({ok:false,error:"status-unavailable-check-chat"}))
      return true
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
      void forgetTurn(p.token || (turn && turn.token) || "")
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
