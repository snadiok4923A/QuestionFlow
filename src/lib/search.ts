export interface SearchableQuestion {
  id: string
  text: string
}

/** Splits a query into lower-case words. A blank query gives no words. */
export function tokenizeQuery(query: string): string[] {
  return Array.from(new Set(query.toLowerCase().trim().split(/\s+/).filter(Boolean)))
}

/** True when every query word appears inside the text. Case does not matter. */
export function matchesQuery(text: string, tokens: string[]): boolean {
  if (!tokens.length) return false
  const lower = text.toLowerCase()
  return tokens.every((token) => lower.includes(token))
}

/** Matching questions in their original order. */
export function searchQuestions<T extends SearchableQuestion>(questions: T[], query: string): T[] {
  const tokens = tokenizeQuery(query)
  if (!tokens.length) return []
  return questions.filter((question) => matchesQuery(question.text, tokens))
}
