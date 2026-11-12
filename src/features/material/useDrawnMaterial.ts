import type { GraphCost } from 'trillion3d'
import { useEffect, useMemo, useRef, useState } from 'react'
import { messageOf } from '@shared/guards'
import { costMaterial, holdCheck, inspectMaterial } from '@/engine/materialCheck'
import { sameValues } from '@/helpers/objects'
import type { MaterialFile } from '@/model/materialAsset'
import type { GraphFault } from '@/model/materialInspection'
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
    // A reread of the same content is the same file, for every consumer: what keys on the file
    // (the engine's check, the count) does not start again.
    const settle = (next: DrawnMaterial) =>
      setDrawn(held => {
        const same = sameValues(held.file, next.file)
        const file = same ? held.file : next.file
        const unchanged =
          same && held.problem === next.problem && sameValues(held.faults, next.faults)
        return unchanged ? held : { ...next, file }
      })
    resolveMaterial(path, editorAssets).then(
      resolved => live && settle({ file: resolved.file, problem: null, faults: resolved.faults }),
      error => live && settle({ file: null, problem: messageOf(error), faults: NOTHING }),
    )
    return () => {
      live = false
    }
  }, [entries, path])
  return drawn
}

/** What was last counted of a file. */
type Counted = { of: MaterialFile | null; cost: GraphCost | null }

/**
 * What the engine says of a material's graph, a moment after an edit: its compiler's faults for
 * the graph as drawn, with what the last build in a world found (an image that would not load),
 * each once (the same list from one render to the next until one of them changes), and, where
 * `withCost` (the Statistics panel is shown), what the graph costs.
 *
 * Two effects. The check, keyed on the file alone, inspects it once; an answer for a file edited
 * since is let go. The count, keyed on the file and the panel, only asks: whether the file may be
 * counted (it is checked first, and a faulty one has no cost) is decided where the build is kept,
 * which also counts a file once however often the panel hides and shows. The panel hiding only
 * hides the cost, and a file of new content shows none of the old one's. A closed document asks
 * nothing more. Whether a cost is shown beside faults is the readout's rule (`hasFault`).
 */
export function useGraphCheck(
  path: string,
  drawn: DrawnMaterial,
  withCost: boolean,
): { faults: readonly GraphFault[]; cost: GraphCost | null } {
  const { file } = drawn
  const [checked, setChecked] = useState<readonly GraphFault[]>(NOTHING)
  const [counted, setCounted] = useState<Counted>({ of: null, cost: null })
  const built = useMaterialFaults(state => state[path])
  // The build kept for the check and the count lives while a material document is open.
  useEffect(() => holdCheck(), [])
  useEffect(() => {
    if (!file?.graph) {
      setChecked(NOTHING)
      return
    }
    let live = true
    const timer = setTimeout(() => {
      const said = (faults: readonly GraphFault[]) => {
        // The same answer again keeps the list it gave: nothing renders for it.
        if (live) setChecked(held => (sameValues(held, faults) ? held : faults))
      }
      inspectMaterial(file).then(said, error =>
        said([{ node: null, output: null, message: messageOf(error) }]),
      )
    }, CHECK_DELAY_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [file])
  /** The file the count last ran for: one edited since waits, the panel shown asks at once. */
  const countedFile = useRef(file)
  useEffect(() => {
    const edited = countedFile.current !== file
    countedFile.current = file
    if (!file || !withCost) return
    let live = true
    const count = () =>
      costMaterial(file).then(
        cost => {
          if (live)
            setCounted(held => (held.of === file && held.cost === cost ? held : { of: file, cost }))
        },
        error => console.warn(`[trillion3d-editor] material cost: ${messageOf(error)}`),
      )
    // As the check, a moment after an edit: a slider dragged counts once it rests.
    const timer = edited ? setTimeout(count, CHECK_DELAY_MS) : null
    if (!edited) void count()
    return () => {
      live = false
      if (timer !== null) clearTimeout(timer)
    }
  }, [file, withCost])
  const faults = useMemo(() => {
    const seen = new Set<string>()
    return [...drawn.faults, ...checked, ...(built ?? [])].filter(fault => {
      const key = `${fault.node}|${fault.output}|${fault.message}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [built, checked, drawn.faults])
  // A cost kept for the panel hidden shows again; one counted for another file never shows.
  const cost = withCost && counted.of === file ? counted.cost : null
  return { faults, cost }
}
