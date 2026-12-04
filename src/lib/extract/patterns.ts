/**
 * Pattern rules used by the extraction engine.
 * Kept separate from the parser so they can be tuned and tested independently.
 */

export const QUESTION_WORDS = new Set([
  // interrogatives
  'what', 'why', 'how', 'when', 'where', 'which', 'who', 'whom', 'whose',
  'whether', 'explain', 'define', 'discuss', 'describe', 'differentiate',
  'distinguish', 'compare', 'contrast', 'illustrate', 'calculate', 'compute',
  'demonstrate', 'derive', 'prove', 'state', 'list', 'enumerate', 'mention',
  'write', 'name', 'give', 'show', 'evaluate', 'analyse', 'analyze',
  'justify', 'comment', 'elaborate', 'outline', 'summarize', 'summarise',
  'identify', 'classify', 'draw', 'label', 'solve', 'find', 'determine',
  'express', 'convert', 'rewrite', 'trace', 'examine', 'interpret',
  'criticise', 'criticize', 'propose', 'design', 'implement', 'suggest',
  'estimate', 'verify', 'simplify', 'expand', 'factorize', 'integrate',
  'differentiate', 'sketch', 'tabulate', 'match', 'fill', 'choose',
  'select', 'arrange', 'prepare', 'develop', 'construct', 'assess',
])

/** Multi-word openings that behave like a single question word. */
export const QUESTION_PHRASES = [
  'write a short note',
  'write short notes',
  'write a note',
  'write down',
  'write the',
  'short note on',
  'give an account',
  'give reason',
  'give reasons',
  'give example',
  'give examples',
  'state whether',
  'state the',
  'list the',
  'name the',
  'find the',
  'show that',
  'prove that',
  'explain why',
  'explain how',
  'explain the',
  'describe the',
  'discuss the',
  'compare and contrast',
  'differentiate between',
  'distinguish between',
  'what is',
  'what are',
  'how does',
  'how do',
  'why is',
  'why do',
  'in what way',
  'to what extent',
  'comment on',
  'bring out',
  'elaborate on',
  'throw light on',
  'account for',
  'with the help of',
  'on the basis of',
]

/** Bengali interrogatives / instruction openers (matched as prefixes). */
export const BENGALI_PREFIXES = [
  'কী', 'কি', 'কেন', 'কীভাবে', 'কিভাবে', 'কখন', 'কোথায়', 'কাকে', 'কার',
  'কোন', 'কত', 'কতটা', 'ব্যাখ্যা', 'সংজ্ঞা', 'বর্ণনা', 'আলোচনা', 'তুলনা',
  'পার্থক্য', 'উদাহরণ', 'সংক্ষেপে', 'লিখ', 'লেখ', 'লেখো', 'নির্ণয়',
  'প্রমাণ', 'গণনা', 'চিত্র', 'উল্লেখ', 'মন্তব্য', 'বিশ্লেষণ', 'শ্রেণিবিভাগ',
  'দেখাও', 'সমাধান', 'প্রশ্ন', 'উত্তর দাও', 'বিবরণ', 'সহ', 'গুরুত্ব',
]

/** Lines that begin an answer / solution block. */
export function isAnswerHeader(text: string): boolean {
  const t = text.trim()
  if (/^(answer|ans)\b/i.test(t)) {
    // "Answer the following questions" is an exam instruction, not an answer block.
    if (/^(answer|ans)\s+(the\s+following|any|all|each|every|in|briefly|shortly)\b/i.test(t)) {
      return false
    }
    return true
  }
  if (/^(solutions?|explanation|answer\s*key|marking\s*scheme|model\s*answer)\b/i.test(t)) return true
  return /^(উত্তর(?:পত্র)?|সমাধান)\s*(?:[:：.\-–—]|$)/.test(t)
}

/** Exam instructions and paper metadata that are never questions. */
export function isInstructionLine(text: string): boolean {
  const t = text.trim()
  return (
    /^(answer|attempt)\s+(any|all|each|every|the\s+following|all\s+the)\b/i.test(t) ||
    /^(time|date|duration|day)\s*(allowed)?\s*[:：]/i.test(t) ||
    /^(full|total|maximum|max|pass|minimum)\s*marks?\s*[:：]/i.test(t) ||
    /^(marks?|mks?|credit)\s*[:：]\s*\d/i.test(t) ||
    /^(instructions?|general\s+instructions?|special\s+instructions?|note|n\.?b\.?|প্রশ্নপত্র|নির্দেশনা)\s*[:：.)-]/i.test(t) ||
    /^(subject|course|class|semester|programme|program|stream|paper|set|exam(?:ination)?(?:\s+code)?|question\s+paper|model\s+question|board|university|college|school)\s*[:：]/i.test(t) ||
    /^(roll|registration|regd\.?|enrol(?:l)?ment|candidate)\s*(no\.?|number)?\s*[:：]/i.test(t) ||
    /^(marks?\s+distribution|distribution\s+of\s+marks|group\s+[a-e]\s*:)/i.test(t) ||
    /^বিষয়\s*[:：]|^শ্রেণি\s*[:：]|^সময়\s*[:：]|^পূর্ণমান\s*[:：]|^বিষয়\s*কোড\s*[:：]/i.test(t)
  )
}

/** Section / part headings that reset answer mode. */
export function isSectionHeading(text: string): boolean {
  const t = text.trim()
  if (t.length > 70) return false
  return (
    /^(section|part|unit|chapter|module|paper|group|block)\s*[-–—:.]?\s*([a-z0-9]+|i{1,3}v?|vi{0,3}|ix|x)\b\s*[:.\-–—]?$/i.test(t) ||
    /^(section|part|unit)\s*[-–—:.]?\s*[a-z0-9]+\s*[:.\-–—]\s*.{0,50}$/i.test(t) ||
    /^[A-Z][A-Z\s&/()-]{4,60}$/.test(t)
  )
}

/** A line that looks like an answer key row such as "1. b  2. c  3. a". */
export function isAnswerKeyRow(text: string): boolean {
  const t = text.trim()
  if (t.length > 140) return false
  const hits = t.match(/\b\d{1,3}\s*[.)-]\s*[a-hA-H]\b/g)
  return Boolean(hits && hits.length >= 3)
}

export const PAGE_NUMBER_RE = [
  /^[-–—\s]*\d{1,3}[-–—\s]*$/,
  /^page\s*[-:]?\s*\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i,
  /^\d{1,4}\s*\/\s*\d{1,4}$/,
  /^পৃষ্ঠা\s*[-:]?\s*[০-৯\d]+$/,
]

export function isPageNumberLine(text: string): boolean {
  const t = text.trim()
  if (!t || t.length > 24) return false
  return PAGE_NUMBER_RE.some((re) => re.test(t))
}

export interface Marker {
  kind: 'number' | 'qnumber' | 'letter' | 'roman' | 'bullet'
  label: string
  rest: string
}

const ROMAN = 'i{1,3}|iv|v|vi{1,3}|ix|xi{1,3}|x'

/**
 * Detect a leading question marker. Returns the label and the remaining text.
 * The marker itself is preserved in `label` so numbering is never lost.
 */
export function parseMarker(line: string): Marker | null {
  const t = line.trim()
  if (!t) return null
  let m: RegExpMatchArray | null

  m = t.match(/^(?:q(?:uestion)?|প্রশ্ন)\s*(?:no\.?|number|নং)?\s*[:.\-–#]?\s*(\d{1,3})\s*[.)\]:\-–]?\s+(.*)$/i)
  if (m) return { kind: 'qnumber', label: m[1], rest: m[2].trim() }

  m = t.match(/^[\[(]\s*(\d{1,3})\s*[\])]\s*(.*)$/)
  if (m && m[2].trim()) return { kind: 'number', label: m[1], rest: m[2].trim() }

  m = t.match(/^(\d{1,3})\s*[.)]\s+(.*)$/)
  if (m && m[2].trim()) return { kind: 'number', label: m[1], rest: m[2].trim() }

  // Bengali digits: ১. / ২)
  m = t.match(/^([০-৯]{1,3})\s*[.)]\s*(.*)$/)
  if (m && m[2].trim()) return { kind: 'number', label: m[1], rest: m[2].trim() }

  m = t.match(/^\(([a-hA-H])\)\s*(.+)$/)
  if (m) return { kind: 'letter', label: m[1].toLowerCase(), rest: m[2].trim() }

  m = t.match(/^([a-hA-H])\s*[.)]\s+(.+)$/)
  if (m) return { kind: 'letter', label: m[1].toLowerCase(), rest: m[2].trim() }

  m = t.match(new RegExp(`^(?:\\((${ROMAN})\\)|(${ROMAN})\\s*[.)])\\s*(.+)$`, 'i'))
  if (m) {
    return { kind: 'roman', label: (m[1] ?? m[2]).toLowerCase(), rest: m[3].trim() }
  }

  m = t.match(/^(?:[-–—•▪●◦*·]|\(\d+\))\s+(.*)$/)
  if (m && m[1].trim()) return { kind: 'bullet', label: '•', rest: m[1].trim() }

  return null
}

export function startsWithQuestionWord(text: string): boolean {
  const cleaned = text.replace(/^[\s"'“”‘’([{]+/, '').trim()
  if (!cleaned) return false
  const first = cleaned.match(/^[A-Za-z]+/)
  if (first && QUESTION_WORDS.has(first[0].toLowerCase())) return true
  const lower = cleaned.toLowerCase()
  if (QUESTION_PHRASES.some((p) => lower.startsWith(p))) return true
  if (BENGALI_PREFIXES.some((p) => cleaned.startsWith(p))) return true
  // Bengali questions often put the interrogative at the end ("…কী?").
  return (
    /[\u0980-\u09FF]/.test(cleaned) &&
    /[?？]\s*$/.test(cleaned) &&
    /(কী|কি|কেন|কীভাবে|কিভাবে|কখন|কোথায়|কাকে|কার|কোন|কত)/.test(cleaned)
  )
}

const STRONG_INTERROGATIVE =
  /^(what|why|how|when|where|which|who|whom|whose|whether|কী|কি|কেন|কীভাবে|কিভাবে|কখন)\b/i

/** Used when deciding whether to split one paragraph into two questions. */
export function startsNewQuestionStrongly(text: string): boolean {
  const t = text.trim()
  if (parseMarker(t)) return true
  return STRONG_INTERROGATIVE.test(t)
}
