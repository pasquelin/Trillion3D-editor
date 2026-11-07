import { listeners } from '@/helpers/listeners'

/**
 * "Show this line": asked by `code.open` (an agent, an error of the Output Log) and answered by
 * the code tab of that file, now if it is open, or as soon as its editor is made.
 */
export type CodeSpot = { line: number; column: number }

const pending = new Map<string, CodeSpot>()
const asked = listeners<string>()

export function revealInCode(path: string, spot: CodeSpot): void {
  pending.set(path, spot)
  asked.emit(path)
}

/** The spot waiting for `path`, taken: it is shown once. */
export function takeReveal(path: string): CodeSpot | null {
  const spot = pending.get(path) ?? null
  pending.delete(path)
  return spot
}

export const onReveal = asked.on
