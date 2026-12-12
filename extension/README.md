# QuestionFlow Companion extension

A small Manifest V3 extension that connects the QuestionFlow website to your open
ChatGPT tab. It inserts **one question at a time** into the ChatGPT message box and
can optionally submit reviewed questions in the experimental Auto Start mode.

- No API key, no server, no account access.
- It never reads reply text or touches ChatGPT cookies, storage or private network endpoints. Auto Start observes generation controls only.
- The only data it handles is the question text and instructions that QuestionFlow
  already has on screen.

## How it works

```
QuestionFlow tab                    extension background              ChatGPT tab
────────────────                    ────────────────────              ───────────
page  ──postMessage──▶ site-bridge ──runtime.sendMessage──▶ service worker
                                                              │
                                                              ├─ tabs.query  chatgpt.com
                                                              └─ tabs.sendMessage ──▶ chatgpt.js
                                                                                        │ writes composer
page  ◀──postMessage── site-bridge ◀──sendResponse────────────── result ◀──────────────┘
```

- `content/site-bridge.js` runs on `localhost` / `127.0.0.1` (the QuestionFlow site)
  and relays `window.postMessage` RPC to the background worker.
- `background.js` finds the most recently used ChatGPT tab, injects the content
  script if needed, and forwards the fill request. It also stores the queue
  position (question 3 of 12) for the toolbar badge and popup.
- `content/chatgpt.js` locates the composer (`#prompt-textarea`,
  `div.ProseMirror[contenteditable="true"]`, `textarea`) and writes the prompt with
  a paste event, with `execCommand("insertText")` and a plain input fallback.
- `popup/` shows both connection states and the queue position, and sends
  Start / Next / Pause / Resume / Stop commands back to the website.

Manual Start retains the original Send and Next workflow.

## Experimental Auto Start (1.1.0)

Reload the updated extension and refresh both tabs. Keep exactly one ChatGPT tab open
with an empty composer. Review and select the questions in QuestionFlow, then click
**Auto Start** in its bottom bar. The queue submits one prompt, observes visible
generation and completion controls, and advances only after a confirmed status and
a short settling window. Pause/Stop prevents the next submission; an already in-flight
turn may finish. Resume uses **Auto Resume**. Uncertain turns, missing controls,
navigation, timeouts or alerts stop the queue without automatic retries.
Review ChatGPT before retrying any failed or interrupted turn. The feature is local
and experimental; live-site behavior is not yet verified. Do not bypass service
limits or restrictions. The old manual mode remains available.

Regression: `node automation/turn-gate.test.mjs` and `node automation/auto-queue.test.mjs`
from the repository root. The second file loads this content script in a mocked browser;
it never contacts ChatGPT.

## Install — Chrome / Edge / Brave (Load unpacked)

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this `extension` folder (the one containing
   `manifest.json`).
4. Pin **QuestionFlow Companion** to the toolbar.
5. Open QuestionFlow (`http://127.0.0.1:5173`), reload it, and keep
   `https://chatgpt.com` open in another tab.

## Install — Firefox (temporary add-on)

Firefox uses `background.scripts` instead of a service worker, so it has its own
manifest:

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select `extension/manifest.firefox.json`.
4. Reload the QuestionFlow page.

Temporary add-ons are removed when Firefox closes; repeat the two steps after a
restart, or sign the Firefox build for permanent installation.

## Build layout

| File | Purpose |
| --- | --- |
| `manifest.json` | Chrome MV3 manifest (service worker background) |
| `manifest.firefox.json` | Firefox MV3 manifest (event-page background) |
| `background.js` | Tab discovery, message routing, badge/popup state |
| `content/site-bridge.js` | QuestionFlow page ⇄ extension bridge |
| `content/chatgpt.js` | Composer detection and prompt insertion |
| `popup/` | Status + Start / Next / Pause / Resume / Stop controls |
| `icons/` | 16/32/48/128 px icons (`generate-icons.mjs` redraws them) |

The same `background.js`, content scripts and popup run in both browsers: the code
uses `globalThis.browser ?? globalThis.chrome`, so promise-based Firefox APIs and
Chrome's MV3 promise APIs both work.

## Site permissions

The bridge is limited to `http://localhost/*` and `http://127.0.0.1/*` (any port).
If you publish QuestionFlow somewhere else, add that origin to both
`host_permissions` and the QuestionFlow `content_scripts` match list in both
manifests.

## Reloading while developing

After editing extension files: reload the extension on `chrome://extensions`
(or `about:debugging`), then refresh both the QuestionFlow and ChatGPT tabs. The
background worker also re-injects the content scripts on tab load, so a refresh
is enough in most cases.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Website says “Extension not installed” | Extension disabled, or the page was loaded before installation. Reload the QuestionFlow tab. |
| Popup says “Not found” for QuestionFlow | Open the site on localhost/127.0.0.1 and reload it. |
| Popup says “Open a ChatGPT tab” | Open `https://chatgpt.com` and keep it in a tab. |
| “ChatGPT is open but its message box was not found” | Reload the ChatGPT tab; ChatGPT changed its composer markup. |
| Question inserted twice | Press **Next** in QuestionFlow after answering; the composer is only refilled for a different question. |
