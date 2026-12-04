import type { DocKind, PageText } from '../../types'
import { normalizeText } from '../extract/normalize'
import { parsePdf, type ParseProgress } from './pdf'

export type { ParseProgress }

export interface ParseResult {
  pages: PageText[]
  pageCount?: number
  usedOcr: boolean
  warnings: string[]
  kind: DocKind
}

export function detectKind(file: File): DocKind | null {
  const name = file.name.toLowerCase()
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf'
  if (name.endsWith('.docx') || file.type.includes('wordprocessingml')) return 'docx'
  if (name.endsWith('.txt') || name.endsWith('.md') || file.type.startsWith('text/')) return 'txt'
  return null
}

export function textToPages(text: string): PageText[] {
  const normalized = normalizeText(text).trim()
  if (!normalized) return []
  return [{ page: 1, text: normalized }]
}

async function parseDocx(file: File): Promise<ParseResult> {
  const mammoth = await import('mammoth')
  const arrayBuffer = await file.arrayBuffer()
  const result = await mammoth.extractRawText({ arrayBuffer })
  const text = normalizeText(result.value).trim()
  const warnings: string[] = []
  if (!text) warnings.push('No readable text was found in this DOCX file.')
  const paragraphs = text.split(/\n{2,}/).filter(Boolean)
  if (paragraphs.length > 140) {
    warnings.push('Long DOCX document: page numbers are unavailable for Word files.')
  }
  return {
    pages: text ? [{ page: 1, text }] : [],
    usedOcr: false,
    warnings,
    kind: 'docx',
  }
}

async function parseTxt(file: File): Promise<ParseResult> {
  const text = normalizeText(await file.text()).replace(/^\uFEFF/, '').trim()
  return { pages: text ? [{ page: 1, text }] : [], usedOcr: false, warnings: [], kind: 'txt' }
}

export async function parseFile(
  file: File,
  options: { ocrLang: string; onProgress?: (progress: ParseProgress) => void },
): Promise<ParseResult> {
  const kind = detectKind(file)
  if (!kind) {
    throw new Error('Unsupported file type. Upload a PDF, DOCX or TXT file.')
  }
  if (file.size === 0) throw new Error('That file is empty.')
  if (file.size > 80 * 1024 * 1024) throw new Error('Files larger than 80 MB are not supported.')

  if (kind === 'pdf') {
    const result = await parsePdf(file, {
      ocrLang: options.ocrLang,
      onProgress: options.onProgress,
    })
    return { ...result, kind }
  }

  options.onProgress?.({
    stage: 'reading',
    page: 1,
    total: 1,
    message: kind === 'docx' ? 'Reading Word document' : 'Reading text file',
  })

  const result = kind === 'docx' ? await parseDocx(file) : await parseTxt(file)
  options.onProgress?.({ stage: 'done', page: 1, total: 1, message: 'Document ready' })
  return result
}

export function pageCountOf(pages: PageText[]): number {
  return pages.reduce((max, p) => Math.max(max, p.page), 0)
}
