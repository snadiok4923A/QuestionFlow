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
  if (globalThis.__qfSiteBridge) {
    announce()
    return
  }
  globalThis.__qfSiteBridge = true

  const REQUEST = "questionflow:request"
  const RESPONSE = "questionflow:response"
  const READY = "questionflow:ready"
  const STATE = "questionflow:state"
  const COMMAND = "questionflow:command"

  function post(message) {
    try {
      window.postMessage(message, window.location.origin)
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

  function announce() {
    try {
      document.documentElement.setAttribute("data-questionflow-extension", "ready")
    } catch {
      /* ignore */
    }
    post({ source: READY, version: version() })
  }

  announce()

  window.addEventListener("pageshow", (event) => {
    if (event && event.persisted) {
      globalThis.__qfSiteBridge = true
      announce()
    }
  })

  window.addEventListener("pagehide", () => {
    try {
      document.documentElement.removeAttribute("data-questionflow-extension")
    } catch {
      /* ignore */
    }
  })

  // A new automatic run is authorized only by a real click on the Auto Start control.
  let autoGrantAt = 0
  let authorizedRun = null
  document.addEventListener("click", event => {
    if (event.isTrusted && event.target?.closest?.("[data-qf-auto-start]")) autoGrantAt = Date.now()
  }, true)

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
      if (data.action === "focus") {
        return await api.runtime.sendMessage({ type: "QF_FOCUS" })
      }
      return { ok: false, error: "unknown-action" }
    } catch (error) {
      return { ok: false, error: (error && error.message) || "extension-unavailable" }
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return
    const data = event.data
    if (!data || typeof data.source !== "string") return

    if (data.source === REQUEST && typeof data.id === "string") {
      handleRequest(data).then((result) => {
        post({ source: RESPONSE, id: data.id, data: result })
      })
      return
    }

    if (data.source === STATE) {
      api.runtime.sendMessage({ type: "QF_SITE_STATE", state: data.state }).catch(() => {})
    }
  })

  api.runtime.onMessage.addListener((message) => {
    if (!message) return
    if (message.type === "QF_COMMAND" && typeof message.command === "string") {
      post({ source: COMMAND, command: message.command })
    }
  })
})()
