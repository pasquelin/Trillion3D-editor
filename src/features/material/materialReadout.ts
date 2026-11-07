import { create } from 'zustand'
import { withoutKey } from '@shared/collections'
import { sameValues } from '@/helpers/objects'
import type { MaterialFile } from '@/model/materialAsset'
import type { GraphFault } from '@/runtime/materialGraph'

/**
 * What the material editor has worked out of each file it shows — the material as it draws, the
 * engine's faults, why it cannot be drawn — for the panels beside its graph (Statistiques), which
 * read it rather than compile the graph a second time. Session state, by path.
 */
type MaterialReadout = {
  file: MaterialFile | null
  faults: readonly GraphFault[]
  problem: string | null
}

export const useMaterialReadouts = create<Record<string, MaterialReadout>>(() => ({}))

/** Written by the editor on every render: only what changed reaches the panels. */
export function publishReadout(path: string, readout: MaterialReadout): void {
  const held = useMaterialReadouts.getState()[path]
  if (
    held &&
    held.file === readout.file &&
    held.problem === readout.problem &&
    sameValues(held.faults, readout.faults)
  )
    return
  useMaterialReadouts.setState({ [path]: readout })
}

/** The editor closed: what it worked out goes with it, never shown stale when it opens again. */
export function dropReadout(path: string): void {
  if (path in useMaterialReadouts.getState())
    useMaterialReadouts.setState(readouts => withoutKey(readouts, path), true)
}

/** The node a fault is drawn on: one inside a called function's nodes (`call/inner`) is its call's. */
export const faultNode = (fault: GraphFault): string | null => fault.node?.split('/')[0] ?? null

/** The first fault found at node `id`, or nothing. */
export const faultAt = (faults: readonly GraphFault[], id: string): string | null =>
  faults.find(fault => faultNode(fault) === id)?.message ?? null
