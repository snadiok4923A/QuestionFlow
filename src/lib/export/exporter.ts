import type { Question } from '../../types'
import { markdownToLines, markdownToPlainText } from '../markdown'

export type ExportFormat = 'pdf' | 'docx' | 'md' | 'txt' | 'json'

export interface ExportPayload {
  title: string
  source?: string
  includeAnswers: boolean
  createdAt: string
  questions: Question[]
}

function labelFor(question: Question, index: number): string {
  return question.number?.trim() ? `Q${question.number}` : `${index + 1}.`
}

export function buildMarkdown({ title, source, includeAnswers, createdAt, questions }: ExportPayload): string {
  const lines: string[] = [`# ${title}`, '']
  if (source) lines.push(`**Source:** ${source}  `)
  lines.push(`**Exported:** ${new Date(createdAt).toLocaleString()}  `)
  lines.push(`**Questions:** ${questions.length}`, '', '---', '')

  questions.forEach((question, index) => {
    const marks = question.marks ? ` *(${question.marks} marks)*` : ''
    lines.push(`### ${labelFor(question, index)}${marks}`, '', question.text, '')
    if (includeAnswers) {
      const answer = question.answer?.trim()
      lines.push(answer ? answer : '_No answer generated._', '')
    }
  })

  return lines.join('\n').trimEnd() + '\n'
}

export function buildPlainText(payload: ExportPayload): string {
  const { title, source, includeAnswers, questions, createdAt } = payload
  const lines: string[] = [title.toUpperCase(), '='.repeat(Math.min(title.length || 1, 60))]
  if (source) lines.push(`Source: ${source}`)
  lines.push(`Exported: ${new Date(createdAt).toLocaleString()}`, '')

  questions.forEach((question, index) => {
    const marks = question.marks ? ` (${question.marks} marks)` : ''
    lines.push(`${labelFor(question, index)}${marks} ${question.text}`, '')
    if (includeAnswers) {
      lines.push(question.answer?.trim() ? markdownToPlainText(question.answer) : 'No answer generated.', '')
      lines.push('-'.repeat(48), '')
    }
  })

  return lines.join('\n').trimEnd() + '\n'
}

export function buildJson(payload: ExportPayload): string {
  return JSON.stringify(
    {
      title: payload.title,
      source: payload.source,
      exportedAt: new Date().toISOString(),
      questionCount: payload.questions.length,
      answersIncluded: payload.includeAnswers,
      questions: payload.questions.map((q, index) => ({
        order: index + 1,
        number: q.number,
        marks: q.marks,
        page: q.page,
        question: q.text,
        ...(payload.includeAnswers
          ? { answer: q.answer || '', status: q.status, answeredAt: q.answeredAt }
          : {}),
      })),
    },
    null,
    2,
  )
}

export async function buildDocx(payload: ExportPayload): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, BorderStyle } =
    await import('docx')

  const children: InstanceType<typeof Paragraph>[] = [
    new Paragraph({
      text: payload.title,
      heading: HeadingLevel.TITLE,
      spacing: { after: 120 },
    }),
  ]

  const meta = [payload.source ? `Source: ${payload.source}` : '', `Exported: ${new Date(payload.createdAt).toLocaleString()}`]
    .filter(Boolean)
    .join('   ·   ')
  children.push(
    new Paragraph({
      children: [new TextRun({ text: meta, size: 18, color: '6B6B6B' })],
      spacing: { after: 240 },
    }),
  )

  payload.questions.forEach((question, index) => {
    const marks = question.marks ? `  (${question.marks} marks)` : ''
    children.push(
      new Paragraph({
        spacing: { before: 240, after: 100 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 2, color: 'E5E5E5', space: 2 } },
        children: [
          new TextRun({ text: `${labelFor(question, index)}  `, bold: true, color: '9D174D' }),
          new TextRun({ text: question.text, bold: true }),
          new TextRun({ text: marks, italics: true, color: '6B6B6B', size: 20 }),
        ],
      }),
    )

    if (payload.includeAnswers) {
      const answer = question.answer?.trim()
      if (!answer) {
        children.push(
          new Paragraph({ children: [new TextRun({ text: 'No answer generated.', italics: true })] }),
        )
      } else {
        for (const line of markdownToLines(answer)) {
          children.push(
            new Paragraph({
              alignment: AlignmentType.LEFT,
              spacing: { after: line.style === 'h' ? 60 : 90 },
              heading: line.style === 'h' ? HeadingLevel.HEADING_3 : undefined,
              indent: line.style === 'li' ? { left: 320 } : undefined,
              children: [
                new TextRun({
                  text: line.text,
                  size: line.style === 'h' ? 22 : 22,
                  bold: line.style === 'h',
                }),
              ],
            }),
          )
        }
      }
    }
  })

  const doc = new Document({
    creator: 'QuestionFlow',
    title: payload.title,
    sections: [{ properties: {}, children }],
  })
  return Packer.toBlob(doc)
}

export async function buildPdf(payload: ExportPayload): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 56
  const maxWidth = pageWidth - margin * 2
  let y = margin

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - margin) {
      doc.addPage()
      y = margin
    }
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.setTextColor(20, 16, 22)
  for (const line of doc.splitTextToSize(payload.title, maxWidth) as string[]) {
    doc.text(line, margin, y)
    y += 24
  }

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(110, 105, 115)
  const meta = [payload.source ? `Source: ${payload.source}` : '', `Exported: ${new Date(payload.createdAt).toLocaleString()}`]
    .filter(Boolean)
    .join('   ·   ')
  for (const line of doc.splitTextToSize(meta, maxWidth) as string[]) {
    doc.text(line, margin, y)
    y += 13
  }
  y += 10
  doc.setDrawColor(225, 220, 226)
  doc.line(margin, y, pageWidth - margin, y)
  y += 22

  payload.questions.forEach((question, index) => {
    ensureSpace(60)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(157, 23, 77)
    const number = labelFor(question, index)
    const marks = question.marks ? ` (${question.marks} marks)` : ''
    doc.text(number, margin, y)
    const numberWidth = doc.getTextWidth(`${number} `)
    doc.setTextColor(20, 16, 22)
    const questionLines = doc.splitTextToSize(`${question.text}${marks}`, maxWidth - numberWidth) as string[]
    questionLines.forEach((line, lineIndex) => {
      if (lineIndex === 0) {
        doc.text(line, margin + numberWidth, y)
      } else {
        y += 14
        ensureSpace(20)
        doc.text(line, margin, y)
      }
    })
    y += 22

    if (payload.includeAnswers) {
      const answer = question.answer?.trim()
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      doc.setTextColor(45, 40, 48)

      if (!answer) {
        ensureSpace(20)
        doc.setTextColor(130, 125, 135)
        doc.text('No answer generated.', margin, y)
        y += 16
      } else {
        for (const line of markdownToLines(answer)) {
          doc.setFont('helvetica', line.style === 'h' ? 'bold' : 'normal')
          doc.setFontSize(line.style === 'h' ? 10.5 : 10)
          doc.setTextColor(line.style === 'h' ? 20 : 45, line.style === 'h' ? 16 : 40, line.style === 'h' ? 22 : 48)
          const indent = line.style === 'li' ? 12 : 0
          const wrapped = doc.splitTextToSize(line.text, maxWidth - indent) as string[]
          for (const part of wrapped) {
            ensureSpace(16)
            doc.text(part, margin + indent, y)
            y += 13.5
          }
          y += line.style === 'h' ? 6 : 3
        }
      }
      y += 10
      ensureSpace(12)
      doc.setDrawColor(238, 232, 239)
      doc.line(margin, y, pageWidth - margin, y)
      y += 18
    }
  })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(150, 145, 155)
  const pageCount = doc.getNumberOfPages()
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p)
    doc.text(`QuestionFlow · ${p} / ${pageCount}`, pageWidth / 2, pageHeight - 28, { align: 'center' })
  }

  return doc.output('blob')
}
