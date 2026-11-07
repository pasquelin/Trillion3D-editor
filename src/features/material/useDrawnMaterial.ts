import { useEffect, useMemo, useState } from 'react'
import { messageOf } from '@shared/guards'
import { checkMaterial } from '@/engine/materialCheck'
import { sameValues } from '@/helpers/objects'
import type { MaterialFile } from '@/model/materialAsset'
import type { GraphFault } from '@/runtime/materialGraph'
import { resolveMaterial } from '@/runtime/materialFiles'
import { editorAssets } from '@/vfs/projectUrls'
import { materialDocuments } from './materialDocuments'
import { useMaterialFaults } from './materialLive'

/** How long typing settles before the engine compiles the graph again. */
const CHECK_DELAY_MS = 200

type DrawnMaterial = {
  /** The material as it draws: an instance's parents with its overrides; null while read. */
  file: MaterialFile | null
  /** Why it cannot be drawn — a parent missing, a loop. */
  problem: string | null
  /** What stopped a function call it makes, on the call's node. */
  faults: readonly GraphFault[]
}

const NOTHING: readonly GraphFault[] = []
const UNREAD: DrawnMaterial = { file: null, problem: null, faults: NOTHING }

/**
 * The material file at `path` as it draws, read again whenever a file of the editor changes — an
 * instance follows its parent's edits as the scene does; nothing while `path` is null.
 */
export function useDrawnMaterial(path: string | null): DrawnMaterial {
  const [drawn, setDrawn] = useState<DrawnMaterial>(UNREAD)
  const entries = materialDocuments.useEntries(state => state.entries)
  useEffect(() => {
    if (!path) {
      setDrawn(UNREAD)
      return
    }
    let live = true
    resolveMaterial(path, editorAssets).then(
      resolved => live && setDrawn({ file: resolved.file, problem: null, faults: resolved.faults }),
      error => live && setDrawn({ file: null, problem: messageOf(error), faults: NOTHING }),
    )
    return () => {
      live = false
    }
  }, [entries, path])
  return drawn
}

/**
 * What is wrong with a material's graph: the engine compiler's answer for the graph as drawn, and
 * what the last build in a world found (an image that would not load), each once — the same list
 * from one render to the next until one of them changes.
 */
export function useGraphFaults(path: string, drawn: DrawnMaterial): readonly GraphFault[] {
  const file = drawn.file
  const [checked, setChecked] = useState<readonly GraphFault[]>(NOTHING)
  const built = useMaterialFaults(state => state[path])
  useEffect(() => {
    // The same answer again keeps the list it gave: no render of the graph for it.
    const answer = (next: readonly GraphFault[]) =>
      setChecked(held => (sameValues(held, next) ? held : next))
    if (!file?.graph) {
      answer(NOTHING)
      return
    }
    let live = true
    const timer = setTimeout(() => {
      checkMaterial(file).then(
        faults => live && answer(faults),
        error => live && answer([{ node: null, output: null, message: messageOf(error) }]),
      )
    }, CHECK_DELAY_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [file])
  return useMemo(() => {
    const seen = new Set<string>()
    return [...drawn.faults, ...checked, ...(built ?? [])].filter(fault => {
      const key = `${fault.node}|${fault.output}|${fault.message}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [built, checked, drawn.faults])
}
