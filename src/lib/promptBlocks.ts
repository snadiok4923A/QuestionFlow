import type { PromptBlock, Question } from '../types'

export interface OrderedPromptBlock {
  block: PromptBlock
  /** Index of the question the block follows. -1 means "before the first question". */
  anchor: number
}

/**
 * Prompt blocks in reading order. A block follows the question named by
 * `afterId`, so moving a question also moves the block that belongs to it.
 * An unknown anchor falls back to the top, which keeps an orphan visible.
 */
export function orderPromptBlocks(
  questions: Question[],
  blocks: PromptBlock[] = [],
): OrderedPromptBlock[] {
  const index = new Map(questions.map((question, i) => [question.id, i]))
  return blocks
    .map((block, order) => ({
      block,
      anchor: block.afterId ? index.get(block.afterId) ?? -1 : -1,
      order,
    }))
    .sort((a, b) => a.anchor - b.anchor || a.order - b.order)
    .map(({ block, anchor }) => ({ block, anchor }))
}

/**
 * The block that governs a question: the most recent one above it in the list.
 * Undefined means the question uses the session instructions.
 */
export function activePromptBlock(
  questions: Question[],
  blocks: PromptBlock[] = [],
  questionId?: string,
): PromptBlock | undefined {
  if (!questionId) return undefined
  const at = questions.findIndex((question) => question.id === questionId)
  if (at < 0) return undefined
  let found: PromptBlock | undefined
  for (const item of orderPromptBlocks(questions, blocks)) {
    if (item.anchor < at) found = item.block
  }
  return found
}

/** The trimmed instruction text of a block, or undefined when it is empty. */
export function promptBlockText(block?: PromptBlock): string | undefined {
  const text = block?.text.trim()
  return text || undefined
}
