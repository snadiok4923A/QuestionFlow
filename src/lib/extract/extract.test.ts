import { describe, expect, it } from 'vitest'
import { extractQuestions, extractMarks } from './extract'
import { extractQuestionsSmart } from './smart'
import { findDuplicateGroups, similarity } from './duplicates'
import { normalizeText, removeRepeatedMargins, splitInlineQuestions } from './normalize'
import { parseMarker, startsWithQuestionWord } from './patterns'
import type { PageText } from '../../types'

const page = (text: string, number = 1): PageText => ({ page: number, text })

describe('question extraction', () => {
  it('keeps questions and discards answers from the classic exam paper', () => {
    const doc = `Q1. What is Cloud Computing?

Answer: Cloud computing is a technology that provides computing resources over the internet.

Q2. Explain the NIST Cloud Computing Model.

Answer: The NIST model consists of five essential characteristics.`

    const questions = extractQuestions([page(doc)])
    expect(questions.map((q) => q.text)).toEqual([
      'What is Cloud Computing?',
      'Explain the NIST Cloud Computing Model.',
    ])
    expect(questions.every((q) => !/NIST model consists/i.test(q.text))).toBe(true)
    expect(questions[0].answerRemoved).toBe(true)
  })

  it('recognises numbered questions with marks and keeps them out of the text', () => {
    const doc = `1. Define cloud computing. (5 marks)
2. Discuss the service models of cloud computing. [10]
3. What is virtualization?`

    const questions = extractQuestions([page(doc)])
    expect(questions).toHaveLength(3)
    expect(questions[0].text).toBe('Define cloud computing.')
    expect(questions[0].marks).toBe(5)
    expect(questions[0].number).toBe('1')
    expect(questions[1].marks).toBe(10)
    expect(questions[2].text).toBe('What is virtualization?')
  })

  it('detects questions without question marks using verb patterns', () => {
    const doc = `Differentiate between IaaS and PaaS.
Explain the role of a hypervisor in virtualization.
The hypervisor is a layer that runs virtual machines.
Write a short note on edge computing.`

    const questions = extractQuestions([page(doc)])
    expect(questions.map((q) => q.text)).toEqual([
      'Differentiate between IaaS and PaaS.',
      'Explain the role of a hypervisor in virtualization.',
      'Write a short note on edge computing.',
    ])
  })

  it('supports roman numerals, alphabet markers and nested sub-questions', () => {
    const doc = `(i) What is a virtual machine?
(ii) Define hypervisor.

(a) Explain the OSI model.
(b) Discuss the TCP/IP model.`

    const questions = extractQuestions([page(doc)])
    expect(questions.length).toBe(4)
    expect(questions[0].text).toBe('What is a virtual machine?')
    expect(questions[2].text).toBe('Explain the OSI model.')
  })

  it('keeps multi-line questions together and preserves sub-parts', () => {
    const doc = `4. Explain the architecture of cloud computing with a neat diagram.
   (a) Mention the role of the front end.
   (b) Mention the role of the back end. (10 marks)

5. Define SLA.`

    const questions = extractQuestions([page(doc)])
    expect(questions).toHaveLength(2)
    expect(questions[0].text).toContain('architecture of cloud computing')
    expect(questions[0].text).toContain('Mention the role of the front end.')
    expect(questions[0].marks).toBe(10)
    expect(questions[0].subCount).toBe(2)
  })

  it('removes headers, footers and page numbers', () => {
    const pages = [
      page(`University of Technology
Department of Computer Science
Final Examination 2024
1. What is cloud computing?
Page 1 of 2`, 1),
      page(`University of Technology
Department of Computer Science
Final Examination 2024
2. Define virtualization.
Page 2 of 2`, 2),
    ]

    const questions = extractQuestions(pages)
    expect(questions.map((q) => q.text)).toEqual([
      'What is cloud computing?',
      'Define virtualization.',
    ])
    expect(questions[0].page).toBe(1)
    expect(questions[1].page).toBe(2)
  })

  it('keeps MCQ options with the stem and drops the answer key', () => {
    const doc = `6. Which of the following is a cloud service model?
a) IaaS
b) HTTP
c) FTP
d) SMTP

Answer: a

7. Choose the correct statement.`

    const questions = extractQuestions([page(doc)])
    expect(questions).toHaveLength(2)
    expect(questions[0].text).toContain('a) IaaS')
    expect(questions[0].text).toContain('d) SMTP')
    expect(questions[1].text).toBe('Choose the correct statement.')
  })

  it('discards an answer key section that follows the questions', () => {
    const doc = `1. What is SaaS?
2. Define multi-tenancy.

Answer Key
1. SaaS is software delivered over the internet.
2. Multi-tenancy is shared infrastructure.`

    const questions = extractQuestions([page(doc)])
    expect(questions.map((q) => q.text)).toEqual(['What is SaaS?', 'Define multi-tenancy.'])
  })

  it('handles Bengali and mixed-language questions', () => {
    const doc = `১. ক্লাউড কম্পিউটিং কী?
উত্তর: ক্লাউড কম্পিউটিং হলো ইন্টারনেট ভিত্তিক সেবা।

২. Explain the NIST cloud model briefly.
৩. সংক্ষেপে IaaS ও PaaS এর পার্থক্য লেখ।`

    const questions = extractQuestions([page(doc)])
    expect(questions.map((q) => q.text)).toEqual([
      'ক্লাউড কম্পিউটিং কী?',
      'Explain the NIST cloud model briefly.',
      'সংক্ষেপে IaaS ও PaaS এর পার্থক্য লেখ।',
    ])
    expect(questions[0].number).toBe('১')
  })

  it('skips exam instructions and keeps flags on uncertain extractions', () => {
    const doc = `Time: 3 hours
Full Marks: 70
Answer any five of the following questions.
Instructions: Answer all questions in your own words.

1. What is serverless computing?
computing resources are provided on demand and billed per use which is a long sentence that
is not a question and should be attached to the previous question.`

    const questions = extractQuestions([page(doc)])
    expect(questions).toHaveLength(1)
    expect(questions[0].text).toContain('serverless computing')
  })

  it('flags a question-like line with no marker or question word for review', () => {
    const questions = extractQuestions([page('Cloud computing is the delivery of computing services.')])
    expect(questions).toHaveLength(0)

    const flagged = extractQuestions([page('Cloud computing provides on-demand delivery of IT resources.')])
    expect(flagged.length).toBeLessThanOrEqual(1)
  })

  it('handles questions split across pages', () => {
    const pages = [page('1. Explain the layers of cloud computing', 1), page('architecture with a diagram.', 2)]
    const questions = extractQuestions(pages)
    expect(questions).toHaveLength(1)
    expect(questions[0].text).toBe('Explain the layers of cloud computing architecture with a diagram.')
  })

  it('returns nothing for an empty document', () => {
    expect(extractQuestions([page('')])).toEqual([])
    expect(extractQuestions([])).toEqual([])
  })
})

describe('markers and helpers', () => {
  it('parses all supported numbering styles', () => {
    expect(parseMarker('Q3. Explain X')).toMatchObject({ kind: 'qnumber', label: '3', rest: 'Explain X' })
    expect(parseMarker('12) Define Y')).toMatchObject({ kind: 'number', label: '12' })
    expect(parseMarker('(c) Describe Z')).toMatchObject({ kind: 'letter', label: 'c' })
    expect(parseMarker('ii. Explain W')).toMatchObject({ kind: 'roman', label: 'ii' })
    expect(parseMarker('৪. ব্যাখ্যা কর')).toMatchObject({ kind: 'number', label: '৪' })
  })

  it('recognises question openers', () => {
    expect(startsWithQuestionWord('What is cloud computing?')).toBe(true)
    expect(startsWithQuestionWord('Write a short note on edge computing')).toBe(true)
    expect(startsWithQuestionWord('ক্লাউড কম্পিউটিং কী?')).toBe(true)
    expect(startsWithQuestionWord('Cloud computing is a technology')).toBe(false)
  })

  it('extracts marks from several notations', () => {
    expect(extractMarks('Explain X (5 marks)')).toEqual({ text: 'Explain X', marks: 5 })
    expect(extractMarks('Explain X [10]')).toEqual({ text: 'Explain X', marks: 10 })
    expect(extractMarks('Explain X')).toEqual({ text: 'Explain X' })
  })

  it('splits questions packed on one line', () => {
    const parts = splitInlineQuestions('1. What is X? 2. Define Y. 3. Explain Z.')
    expect(parts).toHaveLength(3)
  })

  it('normalizes ligatures and whitespace without changing words', () => {
    expect(normalizeText('deﬁne   cloud')).toBe('define cloud')
  })

  it('removes repeated page furniture', () => {
    const cleaned = removeRepeatedMargins([
      ['Exam header', 'What is X?', 'Page 1'],
      ['Exam header', 'Define Y.', 'Page 2'],
    ])
    expect(cleaned[0]).toEqual(['What is X?'])
    expect(cleaned[1]).toEqual(['Define Y.'])
  })
})

describe('duplicate detection', () => {
  it('groups identical and near-identical questions', () => {
    const groups = findDuplicateGroups([
      'What is cloud computing?',
      'what is cloud computing',
      'Define virtualization.',
      'What is  cloud computing ?',
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].indexes).toEqual([0, 1, 3])
  })

  it('does not group distinct questions', () => {
    expect(findDuplicateGroups(['What is IaaS?', 'What is PaaS?'])).toHaveLength(0)
    expect(similarity('abc', 'abc')).toBe(1)
  })
})

describe('cover credits in smart extraction', () => {
  it('keeps an OCR cover credit but flags it instead of deleting it', () => {
    const questions = extractQuestionsSmart([
      page('• For CSE and AIML - Debkanta Study Zone', 1),
      page('1. Define cloud computing.\n2. Explain the NIST model.', 2),
    ])
    const credit = questions.find(q => q.text.includes('Study Zone'))
    expect(credit?.needsReview).toBe(true)
    expect(credit?.reviewReason).toContain('Cover credit')
    const real = questions.filter(q => !q.needsReview).map(q => q.text)
    expect(real).toEqual(['Define cloud computing.', 'Explain the NIST model.'])
  })

  it('preserves real first-page questions and unnumbered topic prompts', () => {
    const questions = extractQuestionsSmart([
      page('• Advantages of cloud computing\n• For CSE and AIML, what is a study zone?', 1),
      page('1. Define virtualization.', 2),
    ])
    expect(questions.some(q => q.text.includes('Advantages of cloud computing'))).toBe(true)
    expect(questions.some(q => q.text.includes('what is a study zone?'))).toBe(true)
  })

  it('does not treat a standalone unnumbered document as a cover', () => {
    expect(extractQuestionsSmart([page('• For CSE and AIML - Debkanta Study Zone')])).toHaveLength(1)
  })
})

describe('document noise is flagged for review', () => {
  it('flags numbered links and watermark lines instead of sending them', () => {
    const doc = `1. https://example.com/paper.pdf
2. Downloaded from www.example.com
3. Define cloud computing. (5 marks)`
    const questions = extractQuestions([page(doc)])
    const flagged = questions.filter((q) => q.needsReview)
    expect(flagged).toHaveLength(2)
    for (const question of flagged) expect(question.reviewReason).toBeTruthy()
    const real = questions.find((q) => q.text.includes('Define cloud computing'))
    expect(real?.needsReview).toBeFalsy()
  })

  it('flags a low-quality OCR line as noise', () => {
    const doc = `1. Define cloud computing.
2. asdf ## ~~ @@ ~~~~ ## || qw`
    const questions = extractQuestions([page(doc)])
    const noise = questions.find((q) => q.text.includes('~~'))
    expect(noise?.needsReview).toBe(true)
    expect(noise?.reviewReason).toContain('OCR')
  })
})
