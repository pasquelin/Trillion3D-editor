const MIB = 1024 * 1024

/**
 * What every open picture's undo may hold on the card: the copies its structural edits keep, the
 * very surfaces of the layers they took off the stack among them (`CanvasStructure`), the surfaces
 * held for an undo that brings a layer back (`CanvasLayerTree`), and the tiles its strokes
 * photographed (`PixelPatches`). One budget for the page — an engine per picture, each with a
 * budget of its own, let four pictures hold four times what the card can spare —, and only the
 * card: a picture is at most 2048 a side, and a copy read into the page's memory and back cost
 * more than the steps it saved. 768 MiB: two crops of a 2048² picture of twenty layers, or the
 * flatten of forty-eight.
 */
const CARD_BUDGET = 768 * MIB

/**
 * One thing a picture holds for its undo: when its step was made among every picture's
 * (`stepOrder`), what it weighs, whether it stays whatever it weighs — the newest, the last step's
 * —, and how its picture lets it go, the history stopping honestly there.
 */
export type Holding = { order: number; bytes: number; spared: boolean; lose: () => void }

/** Each open picture's holdings, read at each weighing. */
const pictures = new Set<() => readonly Holding[]>()

let made = 0

/** A holding's place among the steps of every picture: the oldest go first. */
export function stepOrder(): number {
  made += 1
  return made
}

/** A picture's holdings (`holdings`), weighed with every other's until the release it answers. */
export function holdOnCard(holdings: () => readonly Holding[]): () => void {
  pictures.add(holdings)
  return () => void pictures.delete(holdings)
}

/**
 * Weighs every picture's holdings, at once: newest first, they stay while they fit the budget — a
 * spared one always, counted all the same —, and from the first that does not, every older one
 * goes, whatever its picture, the oldest first.
 */
export function weighCard(): void {
  const newestFirst = [...pictures]
    .flatMap(holdings => holdings())
    .sort((one, other) => other.order - one.order)
  const going: Holding[] = []
  let weight = 0
  let full = false
  for (const one of newestFirst) {
    if (one.spared) {
      weight += one.bytes
      continue
    }
    full ||= weight + one.bytes > CARD_BUDGET
    if (full) going.push(one)
    else weight += one.bytes
  }
  for (const one of going) one.lose()
}
