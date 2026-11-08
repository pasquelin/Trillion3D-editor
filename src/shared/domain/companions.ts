import type { PathChange } from './fileOp'
import { layersFileOf } from './openRaster'

/**
 * The files that go wherever another file goes, each named after it: the layers a PNG keeps beside
 * it (`Wall.png` → `Wall.ora`). One list, read by every gesture that carries a file — a move, a
 * rename, the trash and back, a copy — so a layered picture never arrives somewhere flat.
 */
const COMPANIONS: readonly ((path: string) => string | null)[] = [layersFileOf]

/** Each companion of `from`, and where it lands beside `to`: named after it the same way. */
export function companionChanges(from: string, to: string): PathChange[] {
  return COMPANIONS.flatMap(named => {
    const companion = named(from)
    const landing = named(to)
    return companion && landing && companion !== landing ? [{ from: companion, to: landing }] : []
  })
}

/**
 * `paths` without the companions of another of them: those go with it already, and taken again
 * on their own — a duplicate of both — they would land a second time, beside nothing.
 */
export function withoutCompanions(paths: readonly string[]): string[] {
  const going = new Set(paths.flatMap(path => COMPANIONS.map(named => named(path))))
  return paths.filter(path => !going.has(path))
}
