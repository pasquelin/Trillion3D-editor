import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { AiRoleId } from '@shared/domain/aiRole'
import type { FormValues } from '@/helpers/dynamicForm'

type ModelsState = {
  /** The model chosen for each employment — a pick writes that employment and no other. */
  selected: Partial<Record<AiRoleId, string>>
  /**
   * Values a caller prepared for an employment's form (an agent's `generator.prepare`), held until
   * the next preparation, as ADS holds them: the form opens on them whenever it is built again.
   */
  preset: Partial<Record<AiRoleId, FormValues>>
  /**
   * How many preparations were asked for: the generator tags what its form holds with the one it
   * was filled for, so an agent's submit never sends the form from before.
   */
  preparations: number
  select: (role: AiRoleId, modelId: string) => void
  prepare: (role: AiRoleId, modelId: string, params: FormValues) => void
}

/**
 * The models the generator uses, as AI Desktop Studio's `stores/models.ts` keeps them: the
 * choices survive a reload, the prepared values do not.
 */
export const useModels = create<ModelsState>()(
  persist(
    set => ({
      selected: {},
      preset: {},
      preparations: 0,
      select: (role, modelId) =>
        set(state => ({ selected: { ...state.selected, [role]: modelId } })),
      prepare: (role, modelId, params) =>
        set(state => ({
          selected: { ...state.selected, [role]: modelId },
          preset: { ...state.preset, [role]: params },
          preparations: state.preparations + 1,
        })),
    }),
    {
      name: 't3d-editor:models',
      partialize: state => ({ selected: state.selected }),
    },
  ),
)
