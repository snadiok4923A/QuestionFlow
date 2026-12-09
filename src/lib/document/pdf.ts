import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PageLine, PageText } from '../../types'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export interface ParseProgress {
  stage: 'reading' | 'text' | 'ocr' | 'done'
  page: number
  total: number
  message: string
}

interface PdfOptions {
  ocrLang: string
  onProgress?: (progress: ParseProgress) => void
}

export interface PdfResult {
  pages: PageText[]
  pageCount: number
  usedOcr: boolean
  warnings: string[]
}

interface TextFragment {
  str: string
  transform: number[]
  width?: number
  height?: number
}

function groupTextItems(
  items: TextFragment[],
  pageWidth: number,
  pageHeight: number,
): PageLine[] {
  const rows = new Map<number, Array<{ x: number; width: number; text: string }>>()
  for (const item of items) {
    if (!item.str) continue
    const y = Math.round(item.transform[5] * 2) / 2
    const x = item.transform[4]
    const row = rows.get(y) ?? []
    row.push({ x, width: item.width ?? 0, text: item.str })
    rows.set(y, row)
  }
  const lines: PageLine[] = []
  const orderedY = [...rows.keys()].sort((a, b) => b - a)
  const clamp = (value: number) => Math.max(0, Math.min(1, value))
  for (const y of orderedY) {
    const row = rows.get(y)!.sort((a, b) => a.x - b.x)
    const text = row.map((cell) => cell.text).join(' ').replace(/\s+/g, ' ').trim()
    if (!text) continue
    const x0 = Math.min(...row.map((cell) => cell.x))
    const x1 = Math.max(...row.map((cell) => cell.x + cell.width))
    const height = 10
    lines.push({
      text,
      x0: clamp(x0 / pageWidth),
      x1: clamp(x1 / pageWidth),
      y0: clamp(1 - (y + height) / pageHeight),
      y1: clamp(1 - y / pageHeight),
    })
  }
  return lines
}

let ocrWorkerPromise: Promise<import('tesseract.js').Worker> | null = null
let ocrWorkerLang = ''

async function getOcrWorker(lang: string) {
  if (ocrWorkerPromise && ocrWorkerLang === lang) return ocrWorkerPromise
  if (ocrWorkerPromise) {
    const previous = await ocrWorkerPromise.catch(() => null)
    await previous?.terminate().catch(() => undefined)
  }
  ocrWorkerLang = lang
  ocrWorkerPromise = (async () => {
    const { createWorker } = await import('tesseract.js')
    return createWorker(lang, 1)
  })()
  return ocrWorkerPromise
}

export async function disposeOcrWorker(): Promise<void> {
  if (!ocrWorkerPromise) return
  const worker = await ocrWorkerPromise.catch(() => null)
  ocrWorkerPromise = null
  await worker?.terminate().catch(() => undefined)
}

async function ocrPdfPage(
  doc: pdfjs.PDFDocumentProxy,
  pageNumber: number,
  lang: string,
): Promise<string> {
  const page = await doc.getPage(pageNumber)
  const viewport = page.getViewport({ scale: 2 })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not create a canvas for OCR.')
  await page.render({ canvasContext: context, viewport, canvas } as never).promise
  const worker = await getOcrWorker(lang)
  const result = await worker.recognize(canvas)
  canvas.width = 0
  canvas.height = 0
  return result.data.text ?? ''
}

export async function parsePdf(file: File, options: PdfOptions): Promise<PdfResult> {
  const buffer = await file.arrayBuffer()
  const warnings: string[] = []
  let doc: pdfjs.PDFDocumentProxy
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise
  } catch (error) {
    const name = (error as { name?: string })?.name
    if (name === 'PasswordException') {
      throw new Error('This PDF is password protected. Remove the password and try again.')
    }
    throw new Error('This PDF could not be opened. It may be corrupted or unsupported.')
  }

  const total = doc.numPages
  const pages: PageText[] = []
  let usedOcr = false
  let ocrFailed = false

  try {
    for (let i = 1; i <= total; i++) {
      options.onProgress?.({
        stage: 'text',
        page: i,
        total,
        message: `Reading page ${i} of ${total}`,
      })

      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      const fragments = content.items
        .map((item) => item as { str?: unknown; transform?: unknown })
        .filter(
          (item): item is TextFragment =>
            typeof item.str === 'string' && Array.isArray(item.transform),
        )
      const lines = groupTextItems(fragments, page.view[2], page.view[3])
      const text = lines.map((line) => line.text).join('\n').trim()

      if (text.replace(/\s/g, '').length >= 24 || ocrFailed) {
        pages.push({ page: i, text, lines })
        continue
      }

      // Scanned page: fall back to OCR.
      options.onProgress?.({
        stage: 'ocr',
        page: i,
        total,
        message: `Page ${i} has no selectable text — running OCR (${i}/${total})`,
      })
      try {
        const ocrText = await ocrPdfPage(doc, i, options.ocrLang || 'eng')
        usedOcr = true
        pages.push({ page: i, text: ocrText.trim() || text })
      } catch (error) {
        ocrFailed = true
        warnings.push(
          `OCR is unavailable (${(error as Error).message || 'worker could not start'}). Scanned pages were skipped — you can paste their text manually.`,
        )
        pages.push({ page: i, text })
      }
    }
  } finally {
    await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.().catch(() => undefined)
  }

  options.onProgress?.({ stage: 'done', page: total, total, message: 'Document ready' })
  return { pages, pageCount: total, usedOcr, warnings }
}
