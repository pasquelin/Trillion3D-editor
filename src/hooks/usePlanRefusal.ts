import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { isBeyondPlan, type PlanAccess } from '@shared/domain/plan'

/**
 * Why a model is out of reach, or `undefined` when it is not.
 *
 * A sentence exactly when `isBeyondPlan` is true, which is what lets a caller read `!== undefined`
 * as the predicate itself — a surface greys a row on that answer and explains it with the same
 * one, so no row can end up dimmed with nothing to say why.
 *
 * The plan is passed in rather than read here because `usePlanAccess` is state per caller, not a
 * cache: a surface holding the plan for something else would end up with two copies of it.
 *
 * The sentence names the plan, not the model, so `useMemo` interpolates it once per plan instead
 * of once per render.
 */
export function usePlanRefusal(
  plan: PlanAccess | null,
): (requiredLevel: number | undefined) => string | undefined {
  const { t } = useTranslation()

  return useMemo(() => {
    const sentence = plan ? t('models.planLockedHint', { plan: plan.name }) : undefined
    return requiredLevel => (isBeyondPlan(requiredLevel, plan) ? sentence : undefined)
  }, [plan, t])
}
