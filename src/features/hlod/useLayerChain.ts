import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { walkChain } from '@/features/compile/hlodModel'
import type { HlodLayerFile } from '@/model/hlodLayer'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import { fileRevision, useProjectStore } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { hlodLayerDocuments } from './hlodLayerDocuments'
import { isLayerPath, linkOf } from './layerFamily'

/**
 * A chain as read so far — each layer by its path, nearest first —, whether its far end is known,
 * and whether it never will be: a layer that does not read, or a chain coming back on itself,
 * which has no far end.
 */
type LayerChain = {
  chain: { path: string; layer: HlodLayerFile }[]
  complete: boolean
  broken: boolean
}

type Entries = ReturnType<typeof hlodLayerDocuments.useEntries.getState>['entries']

/** A layer that did not read: its path, its file's revision then, and the project's files. */
type Failure = { path: string; revision: number; fs: FileSystem | null }

/**
 * A layer and the layers that build it again farther, nearest first, each by its path: what its
 * tab says the chain is. A layer not read yet is read, and joins the chain once it is; one that
 * does not read, or comes back to a layer already in the chain, ends it.
 */
export function useLayerChain(path: string | null): LayerChain {
  // A scene names its layer, and a layer its parent, by the project's own path, as the actions
  // write it: one written otherwise by hand (`./`, empty, climbing out, no `.hlod.json`) names no
  // layer — broken, as its field says « missing ».
  const walk = (entries: Entries) =>
    path === null
      ? { chain: [], next: null }
      : walkChain(path, at => {
          const layer = isLayerPath(at) ? entries[at]?.value : undefined
          return layer && linkOf(layer)
        })
  // The chain's own paths and layers, as held: an edit of another layer redraws nothing here.
  const paths = hlodLayerDocuments.useEntries(useShallow(state => walk(state.entries).chain))
  const layers = hlodLayerDocuments.useEntries(
    useShallow(state => walk(state.entries).chain.flatMap(at => state.entries[at]?.value ?? [])),
  )
  const next = hlodLayerDocuments.useEntries(state => walk(state.entries).next)
  // A layer that did not read stays so only while its file is as it was read, in the project it
  // was read in: written again — fixed by hand or by an agent — or another project open, it is
  // read again.
  const fs = useProjectStore(state => state.fs)
  const revision = useProjectStore(() =>
    next !== null && isLayerPath(next) ? fileRevision(next) : 0,
  )
  const [failed, setFailed] = useState<Failure | null>(null)
  const broken =
    next !== null &&
    (paths.includes(next) ||
      !isLayerPath(next) ||
      (failed?.path === next && failed.revision === revision && failed.fs === fs))
  const unread = next === null || broken ? null : next
  useEffect(() => {
    if (!unread) return undefined
    // Let go of once the chain stops elsewhere, or the file is written again: that read is old.
    let current = true
    hlodLayerDocuments.ensure(unread).catch(() => {
      if (current) setFailed({ path: unread, revision, fs })
    })
    return () => {
      current = false
    }
  }, [unread, revision, fs])
  return {
    chain: paths.flatMap((at, rank) => {
      const layer = layers[rank]
      return layer ? [{ path: at, layer }] : []
    }),
    complete: next === null,
    broken,
  }
}

/**
 * Every layer file of the project, each read once listed, by path: what a scene's levels and a
 * parent's loops are counted over. One that does not read is left out.
 */
export function useProjectLayers(): ReadonlyMap<string, HlodLayerFile> {
  const paths = useProjectAssets('hlodLayer')
  const layers = hlodLayerDocuments.useEntries(
    useShallow(state => paths.map(path => state.entries[path]?.value)),
  )
  const fs = useProjectStore(state => state.fs)
  // The revisions of the files not held, alone: a write elsewhere redraws nothing here.
  const unheld = useProjectStore(
    useShallow(() => paths.map((path, rank) => (layers[rank] ? 0 : fileRevision(path)))),
  )
  // Each one not held asked once per revision of its file in this project: listed anew, let go of
  // with its tab (« Don't save »), refused as another project opened, or written again once it did
  // not read — never again as each other layer lands. A cache lost costs one ask, shared.
  const revisions = useMemo(() => new Map<string, number>(), [fs])
  useEffect(() => {
    paths.forEach((path, rank) => {
      // Held: let go of later, it is asked again.
      if (layers[rank] !== undefined) {
        revisions.delete(path)
        return
      }
      const revision = unheld[rank] ?? 0
      if (revisions.get(path) === revision) return
      revisions.set(path, revision)
      hlodLayerDocuments.ensure(path).catch(() => undefined)
    })
  }, [revisions, paths, layers, unheld])
  return useMemo(
    () =>
      new Map(
        paths.flatMap((path, at): [string, HlodLayerFile][] => {
          const layer = layers[at]
          return layer ? [[path, layer]] : []
        }),
      ),
    [paths, layers],
  )
}
