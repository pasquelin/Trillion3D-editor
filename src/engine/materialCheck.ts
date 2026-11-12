import type { GraphCost, Texture } from 'trillion3d'
import { orElse } from '@shared/promises'
import type { MaterialFile } from '@/model/materialAsset'
import type { GraphFault } from '@/model/materialInspection'
import { readingOf } from '@/runtime/blendReading'
import {
  buildGraph,
  type BuiltGraph,
  graphTextures,
  resolveGraph,
  textureKey,
} from '@/runtime/materialGraph'
import { messageOf } from '@shared/guards'
import { loadEngine, type Engine } from './loadEngine'

/**
 * A material's graph checked by the engine's own compiler (`material.check`): a missing input, a
 * type error, a node the domain has no value for, each node refused named, before any world draws
 * the material. The graph is the one a world builds (`buildGraph`): only the nodes the outputs
 * reach, switches resolved, each texture a stand-in, as only its presence is read.
 *
 * The build of the last file asked about is kept, with its check and its count: the count of a
 * file reuses the build and the check, and each is made once. It is let go when another file
 * comes, once nothing uses it any more, and when no material document is open (`holdCheck`).
 */

/** What is kept of one file: its build, and the check and the count made of it. */
type Kept = {
  file: MaterialFile
  engine: Engine
  built: BuiltGraph
  /** The stand-in texture the build reads, if it reads any. */
  stand: Texture | null
  /** The check, made once. */
  faults?: Promise<GraphFault[]>
  /** The count, made once and only of a file whose check is clean. */
  cost?: Promise<GraphCost | null>
  /** How many checks or counts are running on the build: it is let go when none is. */
  busy: number
  /** Replaced by another file's, or released: let go as soon as nothing runs on it. */
  retired: boolean
}

let kept: Promise<Kept> | null = null
let holders = 0

/** Lets the build go once nothing runs on it. */
function retire(one: Kept): void {
  one.retired = true
  if (one.busy === 0) one.stand?.dispose()
}

/** Runs `use` on the build, which is not let go meanwhile. */
async function using<T>(one: Kept, use: () => Promise<T>): Promise<T> {
  one.busy += 1
  try {
    return await use()
  } finally {
    one.busy -= 1
    if (one.retired && one.busy === 0) one.stand?.dispose()
  }
}

async function make(file: MaterialFile): Promise<Kept> {
  const engine = await loadEngine()
  const resolved = resolveGraph(file.graph ?? { nodes: [], outputs: {} })
  const read = graphTextures(resolved)
  const stand = read.length ? engine.texture.data(new Uint8Array(4), 1, 1) : null
  const textures = new Map(
    stand ? read.map(({ path, linear }) => [textureKey(path, linear), stand]) : [],
  )
  const built = buildGraph(engine, resolved, file.domain, textures)
  return { file, engine, built, stand, busy: 0, retired: false }
}

/** The build of `file`: the kept one for the same file, else a new one, which retires the last. */
function builtOf(file: MaterialFile): Promise<Kept> {
  const last = kept
  kept = (async () => {
    const one = await orElse<Kept | undefined>(last ?? undefined, undefined)
    if (one?.file === file) return one
    if (one) retire(one)
    return make(file)
  })()
  return kept
}

/** Keeps the build while a material document is open; the returned call lets it go. */
export function holdCheck(): () => void {
  holders += 1
  return () => {
    holders -= 1
    releaseCheck()
  }
}

/** Lets the kept build go, if no material document holds it. */
export function releaseCheck(): void {
  if (holders > 0 || !kept) return
  const last = kept
  kept = null
  void last.then(retire, () => {})
}

/** The check of a build, made once: the engine's refusals, on the editor's nodes. */
function checked(one: Kept): Promise<GraphFault[]> {
  one.faults ??= using(one, async () => {
    const { engine, built } = one
    if (!built.graph) return built.faults
    const problems = await engine.material.check(built.graph, readingOf(one.file))
    return [
      ...built.faults,
      ...problems.map(problem => ({
        node: built.ranks[problem.node] ?? null,
        output: problem.output ?? null,
        message: problem.message,
      })),
    ]
  })
  return one.faults
}

/** The faults the engine finds in a material's graph, on the editor's nodes; none without one. */
export async function inspectMaterial(file: MaterialFile): Promise<GraphFault[]> {
  if (!file.graph) return []
  return checked(await builtOf(file))
}

/**
 * The cost of a file: the engine's count of its graph, from the build and the check kept for it
 * (a file not yet checked is checked first). Null without a graph and for a file the check found
 * faults in: the engine refuses to count a graph that does not compile, and it is not asked. A
 * refusal is warned of once, for the file it is made of.
 */
export async function costMaterial(file: MaterialFile): Promise<GraphCost | null> {
  if (!file.graph) return null
  const one = await builtOf(file)
  one.cost ??= using(one, async () => {
    const { engine, built } = one
    if (!built.graph || (await checked(one)).length > 0) return null
    try {
      return await engine.material.cost(built.graph, readingOf(file))
    } catch (error) {
      console.warn(`[trillion3d-editor] material cost: ${messageOf(error)}`)
      return null
    }
  })
  return one.cost
}
