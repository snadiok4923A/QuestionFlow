/**
 * QuestionFlow Companion — background (Chrome MV3 service worker, Firefox event page).
 *
 * The extension has exactly two jobs:
 *   1. carry a question from the QuestionFlow tab to the ChatGPT tab;
 *   2. report whether both tabs exist so the website can show its status.
 *
 * Chat content is never read: `content/chatgpt.js` only writes into the
 * composer. There is no server, no API key and no history.
 */

const api = globalThis.browser ?? globalThis.chrome

const SITE_PATTERNS = ["http://localhost/*", "http://127.0.0.1/*"]
const CHATGPT_PATTERNS = ["https://chatgpt.com/*", "https://chat.openai.com/*"]
const SITE_SCRIPT = "content/site-bridge.js"
const CHAT_SCRIPT = "content/chatgpt.js"
const STATE_KEY = "qfSiteState"
const BADGE_COLOR = "#BE185D"

function version() {
  try {
    return api.runtime.getManifest().version
  } catch {
    return ""
  }
}

function mostRecent(tabs) {
  return (
    (tabs || [])
      .filter((tab) => typeof tab.id === "number")
      .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] || null
  )
}

async function findTab(patterns) {
  try {
    return mostRecent(await api.tabs.query({ url: patterns }))
  } catch {
    return null
  }
}

/** Content scripts survive most reloads, but repair them after an extension reload. */
async function ensureChatScript(tab) {
  if (!tab || typeof tab.id !== "number") return false
  try {
    const pong = await api.tabs.sendMessage(tab.id, { type: "QF_PING" })
    if (pong && pong.ok) return true
  } catch {
    /* not injected yet */
  }
  try {
    await api.scripting.executeScript({ target: { tabId: tab.id }, files: [CHAT_SCRIPT] })
    const pong = await api.tabs.sendMessage(tab.id, { type: "QF_PING" })
    return Boolean(pong && pong.ok)
  } catch {
    return false
  }
}

async function ensureSiteScript(tab) {
  if (!tab || typeof tab.id !== "number") return false
  try {
    const pong = await api.tabs.sendMessage(tab.id, { type: "QF_SITE_PING_V2" })
    if (pong?.ok && pong.protocol === 2) return true
  } catch {}
  try {
    await api.scripting.executeScript({ target: { tabId: tab.id }, files: [SITE_SCRIPT] })
    const pong = await api.tabs.sendMessage(tab.id, { type: "QF_SITE_PING_V2" })
    return Boolean(pong?.ok && pong.protocol === 2)
  } catch {
    return false
  }
}

function isQuestionFlowTab(tab) {
  try {
    const url = new URL(tab.url || "")
    return url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      ["/QuestionFlow", "/QuestionFlow/"].includes(url.pathname)
  } catch { return false }
}

async function repairOpenSiteTabs() {
  try {
    const tabs = await api.tabs.query({ url: SITE_PATTERNS })
    await Promise.all(tabs.filter(isQuestionFlowTab).map(ensureSiteScript))
  } catch {}
}

async function bringToFront(tab) {
  if (!tab || typeof tab.id !== "number") return
  try {
    await api.tabs.update(tab.id, { active: true })
    if (typeof tab.windowId === "number") await api.windows.update(tab.windowId, { focused: true })
  } catch {
    /* window may be closing */
  }
}

async function readState() {
  try {
    const stored = await api.storage.session.get(STATE_KEY)
    return stored ? stored[STATE_KEY] || null : null
  } catch {
    try {
      const stored = await api.storage.local.get(STATE_KEY)
      return stored ? stored[STATE_KEY] || null : null
    } catch {
      return null
    }
  }
}

function paintBadge(state) {
  try {
    api.action.setBadgeBackgroundColor({ color: BADGE_COLOR })
    const text = state && state.running && state.index ? String(state.index) : ""
    api.action.setBadgeText({ text })
  } catch {
    /* no toolbar in this context */
  }
}

async function saveState(state) {
  try {
    await api.storage.session.set({ [STATE_KEY]: state })
  } catch {
    try {
      await api.storage.local.set({ [STATE_KEY]: state })
    } catch {
      /* storage unavailable */
    }
  }
  paintBadge(state)
}

async function status() {
  const chat = await findTab(CHATGPT_PATTERNS)
  let ready = false
  if (chat && await ensureChatScript(chat)) {
    try {
      const pong = await api.tabs.sendMessage(chat.id, { type: "QF_PING" })
      ready = Boolean(pong?.ok && pong.composer && !pong.stopControl)
    } catch { /* connected is separate from composer readiness */ }
  }
  return {
    ok: true,
    version: version(),
    chatGptOpen: Boolean(chat),
    chatGptTitle: chat && chat.title ? chat.title : "",
    ready
  }
}

async function fill(payload) {
  const chat = await findTab(CHATGPT_PATTERNS)
  if (!chat) return { ok: false, error: "no-chatgpt-tab" }
  if (!(await ensureChatScript(chat))) return { ok: false, error: "chatgpt-unreachable" }

  let result
  try {
    result = await api.tabs.sendMessage(chat.id, { type: "QF_FILL", payload })
  } catch {
    return { ok: false, error: "chatgpt-unreachable" }
  }
  if (result && result.ok) await bringToFront(chat)
  return result || { ok: false, error: "no-response" }
}

// First automatic request requires a single ChatGPT tab; subsequent ones stay pinned.
async function autoRequest(type, payload, sender) {
  let source
  try { source = new URL(sender.url || "") } catch { return {ok:false,error:"invalid-site-origin"} }
  if (source.protocol !== "http:" || !["localhost","127.0.0.1"].includes(source.hostname) ||
      !["/","/QuestionFlow","/QuestionFlow/"].includes(source.pathname) || sender.frameId !== 0) {
    return {ok:false,error:"invalid-site-origin"}
  }
  const tabs = await api.tabs.query({url:CHATGPT_PATTERNS})
  let chat = typeof payload.tabId === "number" ? tabs.find(t => t.id === payload.tabId) :
    type === "QF_AUTO_SUBMIT" && tabs.length === 1 ? tabs[0] : null
  // ChatGPT can replace its tab during a New Chat, so a recorded tab id may be
  // stale. Fall back to the only ChatGPT tab; the content script still checks
  // that the conversation on screen is the one this run is allowed to use.
  if (!chat && tabs.length === 1) chat = tabs[0]
  if (!chat || typeof chat.id !== "number") return {ok:false,error:"open-exactly-one-chatgpt-tab-or-restore-original"}
  if ((type === "QF_AUTO_SUBMIT" || type === "QF_NEW_CHAT") && !(await ensureChatScript(chat))) return {ok:false,error:"chatgpt-unreachable"}
  const ask = async () => {
    try {
      const result = await api.tabs.sendMessage(chat.id,{type,payload})
      return result ? {...result,tabId:chat.id,extensionVersion:version()} : {ok:false,error:"no-confirmation-check-chat"}
    } catch (error) {
      return {ok:false,error:transportError(error)}
    }
  }
  const first = await ask()
  // A status poll repairs a content script that an extension reload orphaned,
  // then asks again. Its stored turn record restores the answer check.
  if (first.ok || type !== "QF_AUTO_STATUS") return first
  if (!(await ensureChatScript(chat))) return first
  return ask()
}

/** Turns a transport failure into a code the website can explain. */
function transportError(error) {
  const text = String((error && error.message) || error || "")
  if (/extension context invalidated/i.test(text)) return "extension-reloaded-check-chat"
  if (/receiving end does not exist|could not establish connection/i.test(text)) return "chatgpt-script-missing-check-chat"
  return "chatgpt-unreachable-check-chat"
}

async function sendCommand(command) {
  const site = await findTab(SITE_PATTERNS)
  if (!site) return { ok: false, error: "no-site-tab" }
  if (!(await ensureSiteScript(site))) return { ok: false, error: "site-unreachable" }
  try {
    await api.tabs.sendMessage(site.id, { type: "QF_COMMAND", command })
    return { ok: true }
  } catch {
    return { ok: false, error: "site-unreachable" }
  }
}

async function popupStatus() {
  const site = await findTab(SITE_PATTERNS)
  const chat = await findTab(CHATGPT_PATTERNS)
  return {
    ok: true,
    version: version(),
    siteOpen: Boolean(site),
    chatGptOpen: Boolean(chat),
    chatGptTitle: chat && chat.title ? chat.title : "",
    state: await readState()
  }
}

async function openSite() {
  const site = await findTab(SITE_PATTERNS)
  if (site && isQuestionFlowTab(site)) {
    const ready = await ensureSiteScript(site)
    await bringToFront(site)
    return { ok: true, focused: true, ready }
  }
  try {
    await api.tabs.create({ url: "http://127.0.0.1:5173/QuestionFlow/" })
    return { ok: true, created: true }
  } catch {
    return { ok: false, error: "could-not-open" }
  }
}

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return
  if (!message.type.startsWith("QF_")) return

  const respond = (promise) => {
    promise
      .then((result) => sendResponse(result))
      .catch((error) =>
        sendResponse({ ok: false, error: (error && error.message) || "extension-error" })
      )
  }

  switch (message.type) {
    case "QF_STATUS":
      respond(status())
      return true
    case "QF_AUTO_SUBMIT":
    case "QF_AUTO_STATUS":
    case "QF_AUTO_RELEASE":
    case "QF_NEW_CHAT":
      respond(autoRequest(message.type,message.payload || {},sender))
      return true
    case "QF_FILL":
      respond(fill(message.payload || {}))
      return true
    case "QF_FOCUS":
      respond(
        findTab(CHATGPT_PATTERNS).then((tab) =>
          tab ? (bringToFront(tab), { ok: true }) : { ok: false, error: "no-chatgpt-tab" }
        )
      )
      return true
    case "QF_SITE_STATE":
      respond(saveState(message.state || null).then(() => ({ ok: true })))
      return true
    case "QF_POPUP_STATUS":
      respond(popupStatus())
      return true
    case "QF_COMMAND":
      respond(sendCommand(String(message.command || "")))
      return true
    case "QF_OPEN_SITE":
      respond(openSite())
      return true
    default:
      return
  }
})

api.runtime.onInstalled.addListener(() => {
  paintBadge(null)
  void repairOpenSiteTabs()
})

api.runtime.onStartup.addListener(() => {
  paintBadge(null)
  void repairOpenSiteTabs()
})
