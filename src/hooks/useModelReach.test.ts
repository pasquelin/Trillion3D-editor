// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { renderHook } from '@/testing/library-fixtures'
import { describe, expect, it } from 'vitest'
import type { ModelSummary } from '@shared/domain/model'
import type { PlanAccess } from '@shared/domain/plan'
import { useModelReach } from './useModelReach'

/**
 * Ported from AI Desktop Studio's `useModelReach.test.ts`. The cases about weights missing from
 * the disk stayed behind: every model of the editor runs in a cloud.
 */
const model = (over: Partial<ModelSummary> = {}): ModelSummary => ({
  id: 'flux',
  name: 'Flux',
  family: 'image',
  runsOn: 'scenario',
  capabilities: [],
  tags: [],
  ...over,
})

const BASIC: PlanAccess = { name: 'cu-basic', level: 25 }

const reachOf = (plan: PlanAccess | null, summary: ModelSummary) =>
  renderHook(() => useModelReach(plan)).result.current(summary)

describe('why a model is out of reach', () => {
  it('says nothing about a model within reach', () => {
    expect(reachOf(BASIC, model({ requiredPlanLevel: 25 })).refusal).toBeUndefined()
  })

  // An unread plan refuses nothing, or the editor greys out models the account is paying for.
  it('says nothing while the plan is unknown', () => {
    expect(reachOf(null, model({ requiredPlanLevel: 50 })).refusal).toBeUndefined()
  })

  /**
   * A list memoises its rows on this word, and a scroll asks it again for every one of them: a
   * fresh object per model woke the whole list on every frame of a scroll.
   */
  it('hands the same refusal to two models locked behind the same plan', () => {
    const { result } = renderHook(() => useModelReach(BASIC))

    const one = result.current(model({ id: 'a', requiredPlanLevel: 50 }))
    const two = result.current(model({ id: 'b', requiredPlanLevel: 50 }))

    expect(one.refusal).toBe(two.refusal)
  })

  it('names the plan for a cloud model beyond it', () => {
    const reach = reachOf(BASIC, model({ requiredPlanLevel: 50 }))

    expect(reach.refusal?.word).toBe('Hors abonnement')
    expect(reach.refusal?.hint).toBe(
      'Ce modèle n’est pas inclus dans l’abonnement cu-basic. La génération serait refusée.',
    )
  })
})
