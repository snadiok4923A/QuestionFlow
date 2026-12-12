/**
 * Site bridge — runs on the QuestionFlow website only.
 *
 * Content scripts live in an isolated world, so the page and the extension talk
 * over `window.postMessage`. The bridge relays RPC requests to the background
 * worker and forwards queue state / popup commands in the other direction.
 * No question text is stored here beyond the single in-flight message.
 */
(function () {
  const api = globalThis.browser ?? globalThis.chrome
  // A repeated injection must use the already initialized bridge.
  try {
    if (globalThis.__qfSiteBridge?.protocol === 2 && globalThis.__qfSiteBridge.announce?.()) return
  } catch {
    // An old isolated-world bridge cannot be reused after extension reload.
  }

  const REQUEST = "questionflow:v2:request"
  const RESPONSE = "questionflow:v2:response"
  const READY = "questionflow:ready"
  const STATE = "questionflow:v2:state"
  const COMMAND = "questionflow:command"

  function post(message) {
    try {
      window.postMessage({ ...message, bridgeId, protocol: 2 }, window.location.origin)
    } catch {
      /* page is navigating away */
    }
  }

  function version() {
    try {
      return api.runtime.getManifest().version
    } catch {
      return ""
    }
  }

  const bridgeId = crypto.randomUUID()
  let disconnected = false
  const bridge = { announce, protocol: 2 }
  globalThis.__qfSiteBridge = bridge

  function runtimeAlive() {
    try { return Boolean(api?.runtime?.id) } catch { return false }
  }

  function clearReady() {
    const root = document.documentElement
    if (root.getAttribute("data-questionflow-bridge-id") !== bridgeId) return
    root.removeAttribute("data-questionflow-extension")
    root.removeAttribute("data-questionflow-bridge-id")
    root.removeAttribute("data-questionflow-protocol")
  }

  function disconnect() {
    if (disconnected) return
    disconnected = true
    try { window.removeEventListener("message", onPageMessage) } catch {}
    try { window.removeEventListener("pageshow", onPageShow) } catch {}
    try { window.removeEventListener("pagehide", clearReady) } catch {}
    try { document.removeEventListener("click", onClick, true) } catch {}
    try { api.runtime.onMessage.removeListener(onRuntimeMessage) } catch {}
    try { clearReady() } catch {}
    try { if (globalThis.__qfSiteBridge === bridge) delete globalThis.__qfSiteBridge } catch {}
  }

  function invalidated(error) {
    return !runtimeAlive() || /extension context invalidated/i.test(String(error?.message || error || ""))
  }

  function announce() {
    if (disconnected || !runtimeAlive()) { disconnect(); return false }
    document.documentElement.setAttribute("data-questionflow-bridge-id", bridgeId)
    document.documentElement.setAttribute("data-questionflow-extension", "ready")
    document.documentElement.setAttribute("data-questionflow-protocol", "2")
    post({ source: READY, version: version() })
    return true
  }

  function onPageShow(event) {
    if (event?.persisted) announce()
  }

  // A new automatic run is authorized only by a real click on the Auto Start control.
  let autoGrantAt = 0
  let authorizedRun = null
  function onClick(event) {
    if (event.isTrusted && event.target?.closest?.("[data-qf-auto-start]")) autoGrantAt = Date.now()
  }

  async function handleRequest(data) {
    try {
      if (data.action === "status") {
        return await api.runtime.sendMessage({ type: "QF_STATUS" })
      }
      if (data.action === "fill") {
        return await api.runtime.sendMessage({ type: "QF_FILL", payload: data.payload })
      }
      if (data.action === "auto-submit" || data.action === "auto-status") {
        const runId = data.payload?.runId
        if (typeof runId !== "string" || !runId) return {ok:false,error:"invalid-run"}
        if (authorizedRun !== runId) {
          if (data.action !== "auto-submit" || !autoGrantAt || Date.now()-autoGrantAt > 5000) {
            return {ok:false,error:"auto-start-requires-user-click"}
          }
          authorizedRun = runId
          autoGrantAt = 0
        }
        return await api.runtime.sendMessage({type:data.action === "auto-submit" ? "QF_AUTO_SUBMIT" : "QF_AUTO_STATUS",payload:data.payload})
      }
      if (data.action === "auto-release") {
        return await api.runtime.sendMessage({ type: "QF_AUTO_RELEASE", payload: data.payload })
      }
      if (data.action === "focus") {
        return await api.runtime.sendMessage({ type: "QF_FOCUS" })
      }
      return { ok: false, error: "unknown-action:" + String(data.action).slice(0, 80) }
    } catch (error) {
      if (invalidated(error)) disconnect()
      return { ok: false, error: (error && error.message) || "extension-unavailable" }
    }
  }

  async function publishState(state) {
    // Chrome may throw synchronously before returning a Promise.
    try {
      await api.runtime.sendMessage({ type: "QF_SITE_STATE", state })
    } catch (error) {
      if (invalidated(error)) disconnect()
    }
  }

  function onPageMessage(event) {
    if (disconnected || !runtimeAlive()) { disconnect(); return }
    if (event.source !== window || event.origin !== window.location.origin) return
    const data = event.data
    if (!data || typeof data.source !== "string" || data.protocol !== 2) return
    if (document.documentElement.getAttribute("data-questionflow-bridge-id") !== bridgeId) return
    // New pages tag every message with the bridge they can see. Ignore a message
    // addressed to a different (stale) bridge instance.
    if (typeof data.bridgeId === "string" && data.bridgeId && data.bridgeId !== bridgeId) return

    if (data.source === REQUEST && typeof data.id === "string") {
      handleRequest(data).then((result) => {
        if (!disconnected && document.documentElement.getAttribute("data-questionflow-bridge-id") === bridgeId) post({ source: RESPONSE, id: data.id, data: result })
      })
      return
    }

    if (data.source === STATE) {
      void publishState(data.state)
    }
  }

  function onRuntimeMessage(message, sender, sendResponse) {
    if (!message || disconnected || !runtimeAlive()) return
    if (message.type === "QF_SITE_PING_V2") {
      const ready = announce()
      sendResponse({ ok: ready, bridgeId, protocol: 2 })
      return
    }
    if (message.type === "QF_COMMAND" && typeof message.command === "string") {
      post({ source: COMMAND, command: message.command })
    }
  }

  window.addEventListener("message", onPageMessage)
  window.addEventListener("pageshow", onPageShow)
  window.addEventListener("pagehide", clearReady)
  document.addEventListener("click", onClick, true)
  try {
    api.runtime.onMessage.addListener(onRuntimeMessage)
    announce()
  } catch (error) {
    disconnect()
  }
})()
