export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** A rectangle from two points. Dragging in any direction gives a positive size. */
export function rectFromPoints(x0: number, y0: number, x1: number, y1: number): Rect {
  return {
    left: Math.min(x0, x1),
    top: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0),
  }
}

/** True when two rectangles overlap or touch. Touching counts as a hit. */
export function intersects(a: Rect, b: Rect): boolean {
  return (
    a.left <= b.left + b.width &&
    a.left + a.width >= b.left &&
    a.top <= b.top + b.height &&
    a.top + a.height >= b.top
  )
}

/** Ids of the boxes that the marquee touches, in the order given. */
export function selectInRect(
  boxes: Array<{ id: string; rect: Rect }>,
  marquee: Rect,
): string[] {
  return boxes.filter((box) => intersects(marquee, box.rect)).map((box) => box.id)
}

/** Vertical scroll speed for a pointer. Zero means "do not scroll". */
export function edgeScrollSpeed(
  pointerY: number,
  top: number,
  bottom: number,
  edge = 72,
  max = 24,
): number {
  if (pointerY < top + edge) {
    return -Math.min(max, Math.ceil((top + edge - pointerY) / 4))
  }
  if (pointerY > bottom - edge) {
    return Math.min(max, Math.ceil((pointerY - (bottom - edge)) / 4))
  }
  return 0
}
