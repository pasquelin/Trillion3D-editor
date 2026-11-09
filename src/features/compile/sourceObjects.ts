import { useEffect, useState } from 'react'
import type { CompiledNode, CompiledNodeList } from 'trillion3d'
import { cachedOn } from '@/engines/core/cachedOn'
import { useLatest } from '@/hooks/useLatest'
import {
  aimAtProject,
  fileRevision,
  onFileChange,
  projectFs,
  useProjectStore,
  type ProjectAim,
} from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { isAtOrUnder } from '@shared/domain/folder'
import { messageOf } from '@shared/guards'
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

export type ObjectsRead = {
  nodes: ModelObject[] | null
  error: string | null
  /** The page cannot run its compiler, which lists the nodes. */
  blocked: boolean
}

/** The source's objects, listed again whenever the editor writes or removes the source, or an
 *  option a listing reads changes. */
export function useModelObjects(source: string | null, options: Options): ObjectsRead {
  const [read, setRead] = useState<ObjectsRead & { source: string | null }>({
    nodes: null,
    error: null,
    blocked: false,
    source: null,
  })
  const fs = useProjectStore(state => state.fs)
  const [revision, setRevision] = useState(0)
  const latest = useLatest(options)
  const listing = JSON.stringify(listingOptions(options))
  useEffect(() => {
    if (source === null) return
    return onFileChange(change => {
      if (isAtOrUnder(source, change.path)) setRevision(count => count + 1)
    })
  }, [source])
  useEffect(() => {
    if (source === null || fs === null) return
    let live = true
    const settle = (next: ObjectsRead) => live && setRead({ ...next, source })
    void pageBlock().then(block =>
      block
        ? settle({ nodes: null, error: null, blocked: true })
        : readModelObjects(source, latest.current).then(
            nodes => settle({ nodes, error: null, blocked: false }),
            (error: unknown) => settle({ nodes: null, error: messageOf(error), blocked: false }),
          ),
    )
    return () => {
      live = false
    }
  }, [source, fs, revision, listing, latest])
  return read.source === source ? read : { nodes: null, error: null, blocked: false }
}
