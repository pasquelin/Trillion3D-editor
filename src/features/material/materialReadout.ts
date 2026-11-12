import type { GraphCost } from 'trillion3d'
import { create } from 'zustand'
import { withoutKey } from '@shared/collections'
import { sameValues } from '@/helpers/objects'
import type { MaterialFile } from '@/model/materialAsset'
import { hasFault, type GraphFault } from '@/model/materialInspection'

/**
 * What the material editor has worked out of each file it shows — the material as it draws, the
 * engine's faults, why it cannot be drawn — for the panels beside its graph (Statistiques), which
 * read it rather than compile the graph a second time. Session state, by path.
 */
type MaterialReadout = {
  file: MaterialFile | null
  faults: readonly GraphFault[]
  problem: string | null
  /** What the engine counts of the graph compiled; null where it does not compile. */
  cost: GraphCost | null
}

export const useMaterialReadouts = create<Record<string, MaterialReadout>>(() => ({}))

/** Written by the editor on every render: only what changed reaches the panels. */
export function publishReadout(path: string, given: MaterialReadout): void {
  // No cost beside a fault or a notice: the one place that rule is held.
  const cost = hasFault(given.faults, given.problem) ? null : given.cost
  const held = useMaterialReadouts.getState()[path]
  if (
    held &&
    held.file === given.file &&
    held.problem === given.problem &&
    sameValues(held.cost, cost) &&
    sameValues(held.faults, given.faults)
  )
    return
  useMaterialReadouts.setState({ [path]: { ...given, cost } })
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
