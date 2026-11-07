import { useCallback, useEffect, useState } from 'react'
import type { PlanAccess } from '@shared/domain/plan'
import { generation } from '@/services/generation'
import { useAccountChange } from './useAccountChange'

/**
 * The account's plan, or `null` while it is unknown — unread, no key held, or refused.
 *
 * `null` is the permissive answer wherever it is read: nothing is greyed out, and a picker
 * behaves exactly as it did before it asked. That is deliberate — see `isBeyondPlan`.
 *
 * Plain state rather than a query cache: the caching that matters is the service's ten minutes,
 * and what this avoids is a second replica of it. No key held, the service answers `null`
 * without a request, so nothing here gates on being signed in.
 */
export function usePlanAccess(): PlanAccess | null {
  const [access, setAccess] = useState<PlanAccess | null>(null)
  const [attempt, setAttempt] = useState(0)

  // The account switch: the plan read under the previous key is not this one's, and keeping it
  // would grey out models the new account pays for.
  useAccountChange(
    useCallback(() => {
      setAccess(null)
      setAttempt(count => count + 1)
    }, []),
  )

  useEffect(() => {
    let live = true
    void generation.provider
      .plan()
      .then(plan => {
        if (live) setAccess(plan)
      })
      .catch(() => {
        // An unreadable plan refuses nothing.
        if (live) setAccess(null)
      })

    return () => {
      live = false
    }
  }, [attempt])

  return access
}
