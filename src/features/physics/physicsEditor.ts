import type { RagdollProblem } from 'trillion3d'
import { create } from 'zustand'
import type { PhysicsPick } from './physicsPreview'

/**
 * What a physics asset's tab and its Details share, by asset path: the part picked — its capsule
 * or its joint's cone, in the view or in the parts list, the same either way —, and the engine's
 * problems with the asset as the tab's model checks it, its bones against its skeleton.
 */
export const usePhysicsEditor = create<{
  picked: Record<string, PhysicsPick | null>
  problems: Record<string, readonly RagdollProblem[]>
  pick(path: string, pick: PhysicsPick | null): void
  found(path: string, problems: readonly RagdollProblem[]): void
}>(set => ({
  picked: {},
  problems: {},
  pick: (path, pick) => set(state => ({ picked: { ...state.picked, [path]: pick } })),
  found: (path, problems) => set(state => ({ problems: { ...state.problems, [path]: problems } })),
}))
