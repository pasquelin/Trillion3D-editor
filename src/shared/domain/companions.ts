import type { PathChange } from './fileOp'
import { isScenePath, SCENE_EXTENSION } from '@/model/project'
import { layersFileOf } from './openRaster'

/**
 * The folder a scene's HLOD build is written to, beside it (`Main.scene.json` → `Main_HLOD`): the
 * one rule of that name. Null for any other file.
 */
export function hlodFolderOf(path: string): string | null {
  return isScenePath(path) ? `${path.slice(0, -SCENE_EXTENSION.length)}_HLOD` : null
}

/** A file that goes with another: how it is named after it, and how it goes. */
type Companion = {
  /** The companion's path for a file, null when it has none. */
  of: (path: string) => string | null
  /** Whether a copy carries it: a copy of a scene builds its own HLOD at its first save. */
  copies: boolean
  /** Whether it replaces one standing at the destination: a build left by an old scene. */
  replaces: boolean
}

/**
 * The files that go wherever another file goes, each named after it: the layers a PNG keeps beside
 * it (`Wall.png` → `Wall.ora`), a scene's HLOD build (`Main_HLOD`). One list, read by every gesture
 * that carries a file — a move, a rename, the trash and back, a copy — so a layered picture never
 * arrives somewhere flat.
 */
const COMPANIONS: readonly Companion[] = [
  { of: layersFileOf, copies: true, replaces: false },
  { of: hlodFolderOf, copies: false, replaces: true },
]

/** A companion of a file and where it lands, and whether it replaces what stands there. */
export type CompanionChange = PathChange & { replaces: boolean }

/** Each companion of `from` that `gesture` carries, and where it lands beside `to`. */
export function companionPlans(
  from: string,
  to: string,
  gesture: 'move' | 'copy',
): CompanionChange[] {
  return COMPANIONS.flatMap(({ of, copies, replaces }) => {
    if (gesture === 'copy' && !copies) return []
    const companion = of(from)
    const landing = of(to)
    return companion && landing && companion !== landing
      ? [{ from: companion, to: landing, replaces }]
      : []
  })
}

/**
 * `paths` without the companions of another of them that `gesture` carries: those go with it
 * already, and taken again on their own — a duplicate of both — they would land a second time,
 * beside nothing. A companion the gesture leaves behind (a copy's HLOD folder) stays in the choice.
 */
export function withoutCompanions(paths: readonly string[], gesture: 'move' | 'copy'): string[] {
  const going = new Set(
    paths.flatMap(path =>
      COMPANIONS.filter(({ copies }) => gesture === 'move' || copies).map(({ of }) => of(path)),
    ),
  )
  return paths.filter(path => !going.has(path))
}
