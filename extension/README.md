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

## Auto Start (1.1.9)

Reload the updated extension and refresh both tabs. Keep exactly one ChatGPT tab open
with an empty composer. Review and select the questions in QuestionFlow, then click
**Auto Start** in its bottom bar. The queue submits one prompt, observes visible
generation and completion controls, and advances only after a confirmed status and
a short settling window. Pause/Stop prevents the next submission; an already in-flight
turn may finish. Resume uses **Auto Resume**. A missing completion signal, a real
conversation switch, a timeout or a service restriction stops the queue without an
automatic retry. Review ChatGPT before retrying any failed or interrupted turn.

How a turn is identified:

- Our own user turn is matched by message id, then by its text. The address bar is
  only a hint: while our turn is on screen, a rewritten address (a new chat getting
  its final id) is not a conversation switch.
- Hidden or duplicate turn nodes are ignored. They no longer fail a good answer.
- The page layout is detected, not assumed: message nodes
  (`data-message-author-role`), turn sections (`data-turn`) and the newer
  content-search unit keys are all supported. This was the 1.1.5 completion fix.
- Completion needs the Stop control to be gone, our own question turn, the reply
  after it, a visible response action bar (`.turn-action-controls` or the old
  copy/good/bad testids) and a settling window. A finished-looking reply that still
  streams is not completion. The composer is only reported for diagnostics, so a
  placeholder or a draft in it cannot block a finished answer.
- A sent turn is stored in `chrome.storage.local` for 45 minutes. After an extension
  reload the stored record and the visible page are enough to report the result, so
  Auto Start after a reload can reconcile a sent question instead of resending it.
- If the Send control is missing or stays disabled, the script re-enters the text
  through the editor and then submits with Enter. It never clicks a disabled or
  ambiguous control.
- One trusted Auto Start click approves the whole run, and the approval has no time
  limit. A slow reconcile (or a queue that starts minutes later in the same run)
  keeps the same run id, so it does not ask for approval again. A new Auto Start
  needs a new click.
- The composer is classified before each insert: empty, the expected prompt, an
  earlier QuestionFlow insertion, a user draft, or not rendered yet. A user draft is
  never overwritten and stops the run with `composer-has-user-draft`. A leftover
  QuestionFlow prompt is replaced. A composer that is still rendering is waited for
  up to 6 seconds, and the same node must stay usable for a short settle window. The
  website retries `composer-not-found` twice, 2 seconds apart, with the same token,
  because the extension has not created a turn yet. A page that stays without a
  composer stops the run and keeps the question ready to send.
- A conversation-length notice is separate from a usage or rate limit. When ChatGPT
  says the conversation reached its limit, nothing is inserted and the run reports
  `conversation-context-limit`. With the Settings option “Start a new chat when the
  conversation is full” the website asks the extension to click ChatGPT's normal New
  Chat control in the top-left sidebar. The New chat button inside the limit banner is
  never used, because that button can start the next chat with a summary of the old
  conversation. The extension waits for an empty conversation with a usable composer
  and no limit banner, clears the tracking of the old conversation and sends the same
  question once there. Multiple rollovers in one run are allowed. Usage, rate and
  service limits still stop the queue; they never open a new chat.
- A new chat that the user opens by hand is adopted at the next submission, because
  a page with no turns is a fresh conversation, not a switch to another one.
- New Chat is ready only after the page has finished loading, the chat shell is back,
  no user turns are on screen, and one composer node has stayed usable for 500 ms.
  The answering tab id is returned to the website, so a tab that ChatGPT replaced is
  followed. A stale tab id falls back to the only ChatGPT tab, and the content script
  still rejects a different conversation.
- Protocol rule: ChatGPT can show a “which response do you prefer?” screen. The
  extension detects it separately from generation. It clicks only a neutral Skip,
  Dismiss or Continue control, never a thumb, a rating or a response card. If no
  neutral control exists it reports `preference-choice-required`; the question is
  paused with an explanation, and completed answers and progress are kept. The
  prompt also asks for one consolidated answer, but that cannot switch off a
  platform-level preference screen. QuestionFlow does not add a first-response
  selection mode, because choosing a response sends preference feedback to ChatGPT
  that QuestionFlow cannot verify or undo.

## Interrupted turns and deleted questions

The website tracks every question by its own id, never by list position. Deleting a
question also clears the active, filled and pending pointers, and releases that
question's turn record and duplicate guard in the extension. A deleted question can
never stay active or be sent later.

When Auto Start reconciles an earlier run, a stored turn has one of three outcomes:

- The answer is finished: the question is marked completed and is not resent.
- The turn was never sent: the question returns to pending and can run again.
- The extension no longer holds the turn: the question is marked `paused` with
  “Outcome unknown”. Its token is kept, so it is never resent blind. The rest of the
  pending queue still runs. In the queue list, choose **Answered** (mark completed and
  keep the answer), **Skip** (never send), or **Retry (not sent)** after confirming
  that ChatGPT did not receive it. Retry asks for a second confirmation.

A yellow **Review** badge is an extraction warning, not a failure. Auto Start holds
that question back, so a link, page header, watermark or OCR fragment is never sent
as a prompt. Check the text, then click the badge to clear the warning; the question
joins the next run. A red error message means a technical stop; use the three
recovery choices above.

Diagnostics: the website logs `[QF] queue: <stage>` for every submit, wait and stop,
and the toast names the stage. The ChatGPT tab logs `[QF] submitted`, `[QF] turn …`,
`[QF] generation status`, `[QF] completion waiting on …` and `[QF] conversation switch`.
The waiting line names the exact condition that is still false (`own-question-turn`,
`assistant-reply`, `response-action-buttons`, `generating` or `settle-window`) and the
detected layout. If the page is idle while a condition stays false for 2 minutes, the
turn fails with `completion-stalled: … still missing <condition>` instead of showing
Processing for ten minutes. `QF_PING` returns the last 20 log lines, the layout and
the last five turn states to the background worker.

Service limits and other restrictions are never bypassed. Only visible controls and
visible turn identity are observed; reply text is never read.

Regression, from the repository root:

```
node automation/turn-gate.test.mjs
node automation/auto-queue.test.mjs
node automation/queue-pipeline.test.mjs
node automation/site-bridge.test.mjs
npx vitest run
```

All four load the real content scripts in a mocked browser. They never contact ChatGPT.
Live-site behavior is not verified by them.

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
| Queue stops with “conversation changed” | Your ChatGPT tab moved to another conversation. Open the original conversation, check the answer, then choose Answered, Skip or Retry for that question in the queue list. |
| Queue says “Outcome unknown” for a question | The extension no longer holds that turn. Check ChatGPT, then choose Answered, Skip or Retry (not sent) for the question. The other pending questions still run. |
| A deleted question still appears or blocks the queue | Reload the QuestionFlow tab. Deletion now clears all tracking pointers; report a remaining case with the `[QF]` console lines. |
| Queue stops with “connection was lost” | The extension was reloaded while the page was open. Reload the QuestionFlow tab, check ChatGPT, then press Auto Start. |
| Queue says “ChatGPT has your own draft” | You typed something in the ChatGPT message box. QuestionFlow leaves it untouched. Clear or send that draft in ChatGPT, then press Auto Start. |
| Queue says “the ChatGPT page was still starting” | The ChatGPT page did not show a usable message box in about 10 seconds. Open the ChatGPT tab, wait for the page to finish loading, then press Auto Start. Nothing was typed. |
| Queue stops with “extension is out of date” | An older extension is loaded. Reload the unpacked folder at version 1.1.9 on `chrome://extensions`, then reload both tabs. |
| Queue stops with “Send control was not usable” | Send that prompt by hand in ChatGPT, then press Auto Start again for the rest. |
| Queue stops with “service limit” | ChatGPT reported a usage or rate limit. Wait until it clears; the queue does not retry by itself and never opens a new chat for it. |
| Queue stops at “conversation reached its length limit” | Turn on **Settings → Automatic queue → Start a new chat when the conversation is full**, or open a new ChatGPT chat yourself, then press Auto Start. |
| QuestionFlow opened a new chat but the queue stopped | ChatGPT did not show a usable New Chat control, or the new page was not ready. Open a new chat yourself, check the last prompt in the old conversation, then press Auto Start. |
| A question is paused with “sent in a different ChatGPT conversation” | The recorded prompt belongs to another conversation. Check that conversation, then choose Answered, Skip or Retry. QuestionFlow never resends it blind. |
| Queue pauses with “ChatGPT asked you to choose between responses” | ChatGPT showed a response preference screen. Pick the answer in ChatGPT (or dismiss the screen), then choose Answered or Skip for that question. QuestionFlow does not choose or rate a reply. |
| Auto Start skips a question with a yellow Review badge | The extractor flagged a link, header, watermark or OCR noise. Check the text, then click the amber Review badge on the Questions page to clear it. Flagged questions are never sent automatically. |
