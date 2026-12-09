/**
 * Local inference for the document-aware question model.
 *
 * The model is a multinomial logistic regression over 59 dense features.
 * Weights are exported from ml/train_doc_model.py. Running it in TypeScript
 * keeps inference fully offline and adds no runtime dependency.
 */
import weights from './weights.json'
import {
  ANSWER_CUE,
  CONJUNCTION_STARTS,
  FOOTER_CUE,
  HEADER_CUE,
  IMPERATIVES,
  INDEX_CUE,
  INSTRUCTION_CUE,
  INTERROGATIVES,
  NUMBER_MARKER,
  OPTION_MARKER,
  QUESTION_PHRASES,
  featureMatrix,
  markerOf,
  type DocLine,
} from './features'

export type Role =
  | 'QUESTION_START'
  | 'QUESTION_CONTINUATION'
  | 'MCQ_OPTION'
  | 'SUB_QUESTION'
  | 'INSTRUCTION'
  | 'ANSWER'
  | 'HEADER'
  | 'FOOTER'
  | 'INDEX'
  | 'OTHER'

export const QUESTION_ROLES = new Set<Role>([
  'QUESTION_START',
  'QUESTION_CONTINUATION',
  'MCQ_OPTION',
  'SUB_QUESTION',
])

const CLASSES = weights.classes as Role[]
const MEAN = weights.mean
const SCALE = weights.scale
const COEF = weights.coef
const INTERCEPT = weights.intercept

function softmax(logits: number[]): number[] {
  const max = Math.max(...logits)
  const exps = logits.map((value) => Math.exp(value - max))
  const total = exps.reduce((sum, value) => sum + value, 0) || 1
  return exps.map((value) => value / total)
}

export function predictRoles(lines: DocLine[]): Role[] {
  const matrix = featureMatrix(lines)
  return matrix.map((features) => {
    const logits = COEF.map((row, classIndex) => {
      let sum = INTERCEPT[classIndex]
      for (let i = 0; i < features.length; i += 1) {
        sum += row[i] * ((features[i] - MEAN[i]) / (SCALE[i] || 1))
      }
      return sum
    })
    const probabilities = softmax(logits)
    let best = 0
    for (let i = 1; i < probabilities.length; i += 1) {
      if (probabilities[i] > probabilities[best]) best = i
    }
    return CLASSES[best]
  })
}

const DOTTED_INDEX = /\.{4,}\s*\d{1,3}\s*$/

function isQuestionish(text: string, kind: string | null): boolean {
  const probe = kind === 'number' ? text.replace(NUMBER_MARKER, '') : text
  const probeLow = probe.toLowerCase().replace(/^[([{"']+/, '')
  const firstWord = probeLow.split(' ')[0] ?? ''
  return (
    text.endsWith('?') ||
    INTERROGATIVES.includes(firstWord) ||
    IMPERATIVES.includes(firstWord) ||
    QUESTION_PHRASES.some((phrase) => probeLow.startsWith(phrase))
  )
}

/** Deterministic clean-up of model roles. Mirrors ml/extract_questions.py. */
export function postprocessRoles(lines: DocLine[], roles: Role[]): Role[] {
  const output = [...roles]
  let blockWords = 0

  const decide = (index: number, initial: Role): Role => {
    const text = lines[index].text.trim()
    const low = text.toLowerCase()
    const words = text.split(/\s+/).filter(Boolean)
    const previous = index > 0 ? output[index - 1] : undefined
    const kind = markerOf(text).kind
    if (!text) return initial
    const questionish = isQuestionish(text, kind)

    // "2. Define cloud computing." is a question even without a '?'.
    if (kind === 'number' && questionish) return 'QUESTION_START'

    // Answer prose that continues after an answer line.
    if (
      !QUESTION_ROLES.has(initial) &&
      previous === 'ANSWER' &&
      kind === null &&
      !questionish &&
      text.endsWith('.')
    ) {
      return 'ANSWER'
    }

    // A complete sentence after a complete question is answer prose.
    if (
      initial === 'QUESTION_CONTINUATION' &&
      previous &&
      QUESTION_ROLES.has(previous) &&
      kind === null &&
      !questionish &&
      text.endsWith('.') &&
      /^[A-Z]/.test(text) &&
      words.length >= 4 &&
      blockWords >= 4 &&
      /\.\s*$/.test(lines[index - 1].text)
    ) {
      return 'ANSWER'
    }

    if (!QUESTION_ROLES.has(initial)) {
      if (previous && QUESTION_ROLES.has(previous)) {
        const previousText = lines[index - 1].text.trimEnd()
        if (OPTION_MARKER.test(text) && text.length < 110) return 'MCQ_OPTION'
        if (/[\u2022\u00b7,]\s*$/.test(previousText) && kind !== 'number') {
          return 'QUESTION_CONTINUATION'
        }
        if (!/[.!?]\s*$/.test(previousText)) {
          // A question block cannot stop in the middle of a sentence.
          if (
            !ANSWER_CUE.test(text) &&
            !FOOTER_CUE.test(text) &&
            !INDEX_CUE.test(text) &&
            !INSTRUCTION_CUE.test(text)
          ) {
            return 'QUESTION_CONTINUATION'
          }
        }
        if (
          (/^[a-z]/.test(text) || CONJUNCTION_STARTS.some((word) => low.startsWith(`${word} `))) &&
          !ANSWER_CUE.test(text)
        ) {
          return 'QUESTION_CONTINUATION'
        }
      }
      return initial
    }

    // Question roles: demote page furniture and section headers.
    if (
      previous &&
      QUESTION_ROLES.has(previous) &&
      /[\u2022\u00b7,]\s*$/.test(lines[index - 1].text) &&
      kind !== 'number'
    ) {
      return 'QUESTION_CONTINUATION'
    }
    if (text.length < 45 && FOOTER_CUE.test(text)) return 'FOOTER'
    if (INDEX_CUE.test(text) || DOTTED_INDEX.test(text)) return 'INDEX'
    if (INSTRUCTION_CUE.test(text)) return 'INSTRUCTION'
    const letters = [...text].filter((char) => /\p{L}/u.test(char))
    const upper = letters.filter((char) => char === char.toUpperCase() && char !== char.toLowerCase())
    if (text.length < 70 && HEADER_CUE.test(text) && letters.length > 0 && upper.length > 0.6 * letters.length) {
      return 'HEADER'
    }
    return initial
  }

  for (let index = 0; index < lines.length; index += 1) {
    output[index] = decide(index, output[index])
    const role = output[index]
    if (role === 'QUESTION_START') blockWords = lines[index].text.split(/\s+/).filter(Boolean).length
    else if (QUESTION_ROLES.has(role)) blockWords += lines[index].text.split(/\s+/).filter(Boolean).length
    else blockWords = 0
  }
  return output
}
