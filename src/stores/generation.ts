import { create } from 'zustand'
import type { AiRoleId } from '@shared/domain/aiRole'
import type { ModelFamily } from '@shared/domain/model'

type GenerationState = {
  /**
   * What the generator makes. ADS reads it off the workspace in front; here it follows the tab
   * in front (`documentFamily.ts`) and the panel can change it — 3D by default, the level's.
   */
  family: ModelFamily
  /** The employment asked for by hand, over what the context suggests. */
  forcedCapability: AiRoleId | null
  setFamily: (family: ModelFamily) => void
  forceCapability: (role: AiRoleId | null) => void
}

export const useGeneration = create<GenerationState>()(set => ({
  family: '3d',
  forcedCapability: null,
  // The operation forced for a family goes with it; staying on the same family keeps it.
  setFamily: family =>
    set(state => (state.family === family ? {} : { family, forcedCapability: null })),
  forceCapability: role => set({ forcedCapability: role }),
}))
