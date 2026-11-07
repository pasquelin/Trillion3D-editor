import { useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { ModelSummary } from '@shared/domain/model'
import type { PlanAccess } from '@shared/domain/plan'
import { usePlanRefusal } from './usePlanRefusal'

/** The word a row shows for a refusal, and the sentence its tooltip explains it with. */
export type ModelRefusalWord = { word: string; hint: string }

/**
 * Why a model cannot be picked right now, or `undefined` when it can.
 *
 * One reason in the editor: a plan that does not reach it, which is a purchase. AI Desktop
 * Studio's second — weights not on the disk, and its download — has no place here, every model
 * running in a cloud.
 */
type ModelReach = {
  /** The word the row shows, and the sentence its tooltip explains it with. */
  refusal: ModelRefusalWord | undefined
}

const WITHIN: ModelReach = { refusal: undefined }

export function useModelReach(plan: PlanAccess | null): (model: ModelSummary) => ModelReach {
  const { t } = useTranslation()
  const refusalFor = usePlanRefusal(plan)
  // Held rather than rebuilt: a list memoises its rows on this word and asks it again for every
  // one of them, so a fresh object per model woke the whole list on every frame of a scroll.
  const locked = useRef<ModelRefusalWord | null>(null)

  return useMemo(
    () => model => {
      const beyond = refusalFor(model.requiredPlanLevel)
      if (beyond === undefined) return WITHIN

      if (locked.current?.hint !== beyond) {
        locked.current = { word: t('models.planLocked'), hint: beyond }
      }
      return { refusal: locked.current }
    },
    [refusalFor, t],
  )
}
