/* QuestionFlow Companion — popup. Controls the website queue over messaging. */
const api = globalThis.browser ?? globalThis.chrome

const el = (id) => document.getElementById(id)
const controls = {
  start: el("startBtn"),
  next: el("nextBtn"),
  pause: el("pauseBtn"),
  resume: el("resumeBtn"),
  stop: el("stopBtn")
}

let poll = null

function setDot(node, state) {
  node.className = `dot ${state}`
}

function setText(node, text) {
  node.textContent = text
}

function render(status) {
  const state = status && status.state ? status.state : null
  const siteOpen = Boolean(status && status.siteOpen)
  const chatOpen = Boolean(status && status.chatGptOpen)
  const running = Boolean(state && state.running)
  const total = state ? Number(state.total) || 0 : 0

  setText(el("versionLine"), status && status.version ? `ChatGPT companion · v${status.version}` : "ChatGPT companion")

  setDot(el("siteDot"), siteOpen ? "on" : "off")
  setText(el("siteText"), siteOpen ? "Connected" : "Not found")

  setDot(el("chatDot"), chatOpen ? "on" : siteOpen ? "warn" : "off")
  setText(
    el("chatText"),
    chatOpen ? "Detected" : siteOpen ? "Open a ChatGPT tab" : "—"
  )

  if (!state || !total) {
    setText(el("queueLine"), "No queue")
    setText(el("questionText"), "Open QuestionFlow and extract a document to begin.")
  } else {
    const index = Number(state.index) || 0
    setText(
      el("queueLine"),
      `Question ${index} of ${total} · ${Number(state.completed) || 0} completed`
    )
    setText(el("questionText"), state.question || "No question selected.")
  }

  controls.start.disabled = !siteOpen || running || !total
  controls.next.disabled = !siteOpen || !total
  controls.pause.disabled = !siteOpen || !running
  controls.resume.disabled = !siteOpen || running || !total
  controls.stop.disabled = !siteOpen || (!running && !total)

  if (!siteOpen) {
    setText(el("hint"), "Open the QuestionFlow website in a tab to start the queue.")
  } else if (!chatOpen) {
    setText(el("hint"), "Open chatgpt.com in a tab. Questions are inserted there, never sent for you.")
  } else if (running) {
    setText(el("hint"), "Waiting for you to send the question in ChatGPT, then press Next to confirm.")
  } else {
    setText(el("hint"), "Start inserts the current question. Send it in ChatGPT, then press Next.")
  }

  setText(
    el("statusLine"),
    siteOpen && chatOpen ? "Ready." : siteOpen ? "ChatGPT tab missing." : "QuestionFlow is not open."
  )
}

async function refresh() {
  let status = null
  try {
    status = await api.runtime.sendMessage({ type: "QF_POPUP_STATUS" })
  } catch {
    status = null
  }
  render(status && status.ok ? status : { siteOpen: false, chatGptOpen: false, state: null })
}

async function command(name) {
  try {
    await api.runtime.sendMessage({ type: "QF_COMMAND", command: name })
  } catch {
    /* background restarting */
  }
  setTimeout(refresh, 350)
}

controls.start.addEventListener("click", () => command("start"))
controls.next.addEventListener("click", () => command("next"))
controls.pause.addEventListener("click", () => command("pause"))
controls.resume.addEventListener("click", () => command("resume"))
controls.stop.addEventListener("click", () => command("stop"))

el("openSite").addEventListener("click", async () => {
  try {
    await api.runtime.sendMessage({ type: "QF_OPEN_SITE" })
  } catch {
    /* ignore */
  }
  setTimeout(refresh, 400)
})

refresh()
poll = setInterval(refresh, 2500)
window.addEventListener("unload", () => clearInterval(poll))
