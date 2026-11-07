import { useCallback, useEffect, useState } from 'react'
import type { ModelDescriptor } from '@shared/domain/model'
import { generation } from '@/services/generation'
import { useAccountChange } from './useAccountChange'

/**
 * A described model as AI Desktop Studio's query hook answers it — the four fields its panels
 * read. `isPending` holds while no answer for THIS model has landed, a `null` model included:
 * ADS's query is disabled then, and a disabled query with no data is pending.
 */
type DescriptorQuery = {
  data: ModelDescriptor | undefined
  isPending: boolean
  isError: boolean
  error: Error | null
}

/** One answer, stamped with the question it answers so a late one is never shown for the next. */
type Answer = { asked: string; data?: ModelDescriptor; error?: Error }

/**
 * The schema `DynamicForm` renders from. Plain state where ADS mounts a query client: the cache
 * that matters is the service's ten minutes, and switching back to a model answers from it.
 */
export function useDescriptor(modelId: string | null): DescriptorQuery {
  const [answer, setAnswer] = useState<Answer | null>(null)
  // Bumped on an account change: what the previous key described is not this one's to show.
  const [epoch, setEpoch] = useState(0)
  useAccountChange(useCallback(() => setEpoch(count => count + 1), []))

  const asked = modelId === null ? null : `${epoch}|${modelId}`

  useEffect(() => {
    if (modelId === null || asked === null) return

    let live = true
    void generation.provider.describeModel(modelId).then(
      data => {
        if (live) setAnswer({ asked, data })
      },
      (error: unknown) => {
        if (live)
          setAnswer({ asked, error: error instanceof Error ? error : new Error(String(error)) })
      },
    )

    return () => {
      live = false
    }
  }, [asked, modelId])

  const current = answer !== null && answer.asked === asked ? answer : null
  return {
    data: current?.data,
    isPending: current === null,
    isError: current?.error !== undefined,
    error: current?.error ?? null,
  }
}
