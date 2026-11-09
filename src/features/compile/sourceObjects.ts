import type { CompiledNode, CompiledNodeList } from 'trillion3d'
import { cachedOn } from '@/engines/core/cachedOn'
import { aimAtProject, fileRevision, projectFs, type ProjectAim } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { PAGE_BLOCKS } from './compileRoute'
import type { ObjectKey, Options } from './hlodModel'
import { listSourceNodes } from './jobs'
import { pageBlock } from './compileAvailability'

/**
 * The objects of a model, as the compiler lists its source's nodes without compiling it
 * (`listNodesInBrowser`, in the page): every format it reads — glTF, FBX, OBJ, USD, `.blend` —,
 * each node ranked as its compile publishes it, the rank a rule's `match.index` names. What the
 * per-object HLOD and streaming settings name.
 */

export type ModelObject = CompiledNode & {
  /** How many published nodes share its name: a rule by name reaches every one. */
  namesakes: number
}

/** How the rules the editor writes name `node`: by its name when no other node holds it, else by
 *  its rank, the one name an unnamed node has. */
export const objectKeyOf = (node: ModelObject): ObjectKey =>
  node.name !== null && node.namesakes === 1 ? { node: node.name } : { index: node.index }

/** The nodes the scene's roots reach, each parent before its children, in rank order: what a
 *  compile publishes, and what the tree draws. */
export function publishedObjects(list: Pick<CompiledNodeList, 'nodes' | 'roots'>): ModelObject[] {
  const byIndex = new Map(list.nodes.map(node => [node.index, node]))
  const children = new Map<number, number[]>()
  for (const node of list.nodes) {
    if (node.parent === null) continue
    const siblings = children.get(node.parent)
    if (siblings) siblings.push(node.index)
    else children.set(node.parent, [node.index])
  }
  const found: CompiledNode[] = []
  const seen = new Set<number>()
  const walk = (index: number) => {
    const node = byIndex.get(index)
    // The compiler refuses a hierarchy that loops: a node met twice is drawn once.
    if (!node || seen.has(index)) return
    seen.add(index)
    found.push(node)
    for (const child of children.get(index) ?? []) walk(child)
  }
  for (const root of list.roots) walk(root)
  const names = new Map<string, number>()
  for (const { name } of found) if (name !== null) names.set(name, (names.get(name) ?? 0) + 1)
  return found.map(node => ({
    ...node,
    namesakes: node.name === null ? 1 : (names.get(node.name) ?? 1),
  }))
}

/** The options the window edits, which place, stream or merge the objects but change no node: a
 *  listing leaves them out, so an edit of one object lists nothing again. */
const PLACING = ['hlod', 'objectSettings', 'partitionGrid', 'partitionGrids']

const listingOptions = (options: Options): Options =>
  Object.fromEntries(Object.entries(options).filter(([name]) => !PLACING.includes(name)))

/** The lists made, by project, then by source, its revision and the options listed with. */
const lists = new WeakMap<FileSystem, Map<string, Promise<ModelObject[]>>>()
const KEPT = 16

async function listObjects(
  project: ProjectAim,
  source: string,
  options: Options,
): Promise<ModelObject[]> {
  const block = await pageBlock()
  if (block)
    throw new Error(
      `The objects of ${source} are listed by the page's compiler, which cannot run here: ${PAGE_BLOCKS[block]}. compile.setObjectSettings still names an object by its node's name.`,
    )
  return publishedObjects(await listSourceNodes(project, source, options))
}

/** The objects of `source` as a compile with `options` publishes them, listed once per revision
 *  of the source. Async so that no project open answers a rejection, which every caller handles,
 *  not a throw; it awaits nothing before its aim is taken. */
export async function readModelObjects(source: string, options: Options): Promise<ModelObject[]> {
  const fs = projectFs()
  // Taken with the key it is cached under: a project opened during the wait for the page is not
  // the one listed, which would cache its objects under this one's files.
  const project = aimAtProject()
  const listing = listingOptions(options)
  const key = JSON.stringify([source, fileRevision(source), listing])
  const made = cachedOn(lists, fs, () => new Map<string, Promise<ModelObject[]>>())
  const known = made.get(key)
  if (known) return known
  const listed = listObjects(project, source, listing)
  made.set(key, listed)
  listed.catch(() => made.delete(key))
  const oldest = made.keys().next().value
  if (made.size > KEPT && oldest !== undefined) made.delete(oldest)
  return listed
}
