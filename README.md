# QuestionFlow

**Extract the questions from a document. Throw away the old answers. Work through them again — one at a time, with ChatGPT.**

QuestionFlow is a local-first document question extractor, question queue manager and
ChatGPT companion:

1. Upload a PDF, DOCX or TXT (or paste text) and QuestionFlow extracts only the
   questions, dropping answers, marking schemes and page furniture.
2. Review, edit, split, merge, reorder and de-duplicate the extracted questions.
3. Press **Start** and the StudyFlow browser extension inserts the current question plus
   your instructions into the ChatGPT tab you already have open.
4. You read the answer in ChatGPT, press **Next**, and the next question is inserted.

It is the sister product of **ThoughtFlow**. The design system (Tailwind 4 tokens,
zinc surfaces, lucide icons, `rounded-xl` controls, compact type scale, sidebar +
workspace layout) is reused from the ThoughtFlow source in this workspace; the purple
accent is replaced with a dark raspberry palette (`#BE185D` / `#DB2777`), as requested.

There is **no OpenAI API mode**: no API key is stored, no request is sent to a model
provider by the website, and generated answers stay in your ChatGPT conversation.

---

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| UI | React 19 + TypeScript + Vite | Same stack as ThoughtFlow |
| Styling | Tailwind CSS 4 (`@theme` tokens) | Same design tokens as ThoughtFlow |
| Icons | lucide-react | ThoughtFlow's icon library |
| PDF text | `pdfjs-dist` | Runs in the browser, no server |
| PDF OCR | `tesseract.js` | Real OCR for scanned pages |
| DOCX | `mammoth` | Real `.docx` text extraction |
| Persistence | IndexedDB + `localStorage` | Sessions, questions and notes stay on device |
| ChatGPT link | Shared StudyFlow browser extension | Messaging only — no scraping, no private APIs |
| Export | `jspdf` + `docx` + plain builders | PDF, DOCX, Markdown, TXT, JSON |
| Tests | Vitest | Extraction, prompt builder and queue logic |

Everything runs in the browser. Nothing is uploaded to a QuestionFlow server, and the
website never calls an AI provider. Document processing stays local (pdf.js +
Tesseract WASM; IndexedDB instead of SQLite).

### Local question model

PDF files with a text layer go through a small document-aware model trained in
[`ml/`](ml/): 59 line features (numbering, context, indentation, page position)
and a 12 kB logistic regression that runs in TypeScript, offline. It labels each
line as a question start, continuation, MCQ option, answer, header, index and so
on, then joins question lines into complete blocks. Scanned pages, DOCX and TXT
still use the rule-based extractor in `src/lib/extract/`, which is also the
fallback. Training, evaluation and the measured limits are in
[`ml/REPORT.md`](ml/REPORT.md).

---

## Installation

Requirements: Node.js 20.19+, npm, and Chrome/Edge/Brave or Firefox.

```bash
npm install
npm run dev        # http://127.0.0.1:5173
```

Other scripts:

```bash
npm run build      # typecheck (tsc -b) + production bundle
npm test           # Vitest: extraction, document model, prompt and queue suites (40 tests)
npm run preview    # serve the production build on :4173
```

### Install the StudyFlow extension

One shared extension, **StudyFlow**, works on both QuestionFlow and ThoughtFlow.
Download `StudyFlow.zip` (from this website or from ThoughtFlow; both files are
identical) and extract it. The canonical source lives in
`Thought_Flow2/chrome-extension/`.

Chrome/Edge/Brave:

1. `chrome://extensions` → enable **Developer mode** → **Load unpacked**.
2. Select the extracted `StudyFlow` folder (the one with `manifest.json`).
3. Reload QuestionFlow and keep a `https://chatgpt.com` tab open.

Firefox:

1. `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…**.
2. Select `StudyFlow/manifest.firefox.json`.

The extension detects QuestionFlow and ThoughtFlow automatically from the URL. No
mode selection is needed. Both browsers share the same background, content scripts
and popup; the manifest is the only browser-specific file.

---

## Using it

1. **Upload** a paper, question bank or notes. PDF (text or scanned), DOCX and TXT are
   supported, plus pasted text and drag-and-drop.
2. **Review** the extracted questions. Every question keeps its original wording,
   numbering, marks, page and MCQ options. Uncertain items are flagged for review.
3. **Queue** the selected questions. Start, pause, resume, stop, skip, retry and go
   back at any time, from the website or the extension popup.
4. **Insert** — the extension writes the instructions and the current question into
   ChatGPT. It never submits, so you can edit the prompt first.
5. **Confirm** with **Next** (or **Mark answered & next**). Only then does the next
   question get inserted. Answers stay in the ChatGPT conversation.
6. **Export** the question sheet or your optional answer notes as PDF, DOCX, MD, TXT
   or JSON.

### Queue rules

- Strictly one question at a time: the next one is only inserted after you confirm the
  previous one.
- States: `pending`, `processing` (waiting in the ChatGPT composer), `completed`,
  `paused`, `skipped`, `failed`.
- The queue position is saved with the session, so refreshing the page returns to the
  same question.
- Duplicate protection: the website will not re-insert the question that is already in
  the composer, and the extension rejects the identical question twice in a row.
- Start / Next / Pause / Resume / Stop are available in the website bottom bar, the
  answer panel and the extension popup.

---

## How the website talks to the extension

```
page → window.postMessage → content/site-bridge.js → chrome.runtime.sendMessage
     → qf-background.js → tabs.sendMessage → content/qf-chatgpt.js → composer
```

| Message | Direction | Meaning |
| --- | --- | --- |
| `questionflow:request` | page → bridge | `status`, `fill` or `focus` request |
| `questionflow:response` | bridge → page | result for that request id |
| `questionflow:ready` | bridge → page | extension present (also sets a DOM attribute) |
| `questionflow:state` | page → bridge | queue position for popup and badge |
| `questionflow:command` | bridge → page | Start / Next / Pause / Resume / Stop from the popup |

The website shows the connection status in the top bar, answer panel and Settings, and
displays installation instructions when the bridge is missing. Nothing else is shared:
no conversation text, no ChatGPT response, no tokens.

---

## Project layout

```
src/
  components/        Views, answer panel, bottom bar, export dialog, extension status
  lib/document/      pdf.js text + OCR, mammoth DOCX, TXT/plain dispatch
  lib/extract/       Question detection, answer stripping, duplicates (+ tests)
  lib/queue/         Status machine, progress helpers (+ tests)
  lib/extension/     Website side of the messaging bridge
  lib/prompt.ts      Instructions → ChatGPT prompt (+ test)
  lib/export/        PDF, DOCX, MD, TXT, JSON writers
  store/AppStore.tsx Reducer, IndexedDB autosave, queue driving
public/
  StudyFlow.zip          Unified extension package, identical to ThoughtFlow's copy
  studyflow-logo.svg     Shared StudyFlow logo
```

---

## Extraction notes

- Questions are found from numbering (`1.`, `1)`, `Q1`, `(a)`, `i.`, Bengali digits),
  structure and MCQ options — not only from question marks.
- Multi-line questions, sub-parts, math and marks (`[5]`, `(5 marks)`) are preserved.
- Answer blocks, “Answer:”, “Ans.”, marking schemes, headers, footers and page numbers
  are removed before review.
- English, Bengali and mixed papers are supported; OCR language is configurable.
- Nothing is invented: if the text is ambiguous the question is flagged
  `needsReview` with a reason instead of being rewritten.

---

## Limitations

- The queue needs the extension and an open ChatGPT tab. Without them the website
  still extracts, edits and exports questions, and can copy the prompt manually.
- The extension writes into the composer only. It cannot confirm what ChatGPT replied,
  by design — you confirm completion.
- ChatGPT composer markup changes occasionally; selectors are isolated in
  `Thought_Flow2/chrome-extension/content/qf-chatgpt.js` for a one-file fix.
- Hindi OCR (`hin`), Bengali OCR (`ben`) and scanned-page OCR download language data
  the first time; the first scanned upload therefore needs a network connection.
- Deployed copies of the website need their origin added to the extension manifests
  (see [extension/README.md](extension/README.md#site-permissions)).
