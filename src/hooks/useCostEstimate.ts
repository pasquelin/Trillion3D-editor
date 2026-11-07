import { useCallback, useEffect, useRef, useState } from 'react'
import { useForgettableTimeout } from './useForgettableTimeout'
import { useTranslation } from 'react-i18next'
import { formatUnits } from '@/helpers/format'
import { INTERACTIVE_REQUESTS_PER_MINUTE, type CostEstimate } from '@shared/domain/job'
import type { FieldDescriptor } from '@shared/domain/model'
import type { FormValues } from '@/helpers/dynamicForm'
import { generation } from '@/services/generation'

/** Typing settles before a price is asked: one estimate per pause, not per keystroke. */
const ESTIMATE_DEBOUNCE_MS = 600

/** The estimates' share of the requests a minute the editor keeps for what the user waits on. */
const ESTIMATE_MIN_INTERVAL_MS = 60_000 / INTERACTIVE_REQUESTS_PER_MINUTE

/** Shared by every form: two panels pricing at once still spend one budget. */
let lastSentAt = 0

type CostWatch = {
  /** Beside the button: the figure, or nothing while none came. */
  note: string | undefined
  onValuesChange: (body: FormValues) => void
}

/** A form missing a required value cannot be priced: the API would refuse the dry run. */
function priceable(fields: readonly FieldDescriptor[], body: FormValues): boolean {
  return fields.every(field => !field.required || body[field.key] !== undefined)
}

/**
 * What the form would cost, asked of the API as it is filled — ported from AI Desktop Studio.
 * An estimate is a courtesy: a refused one leaves the button without a figure, never disabled.
 */
export function useCostEstimate(
  targetId: string | null,
  fields: readonly FieldDescriptor[],
): CostWatch {
  const { t, i18n } = useTranslation()
  const [estimate, setEstimate] = useState<CostEstimate>(null)
  const { after, forget } = useForgettableTimeout()
  const priced = useRef<string | null>(null)
  const asked = useRef(0)

  const request = useCallback(
    (body: FormValues): void => {
      if (!targetId) return
      lastSentAt = Date.now()
      const ticket = ++asked.current
      void generation.provider
        .estimateCost({ id: targetId }, body)
        .catch(() => {
          priced.current = null
          return null
        })
        .then(answer => {
          // Only the latest ask may answer: a slow one must not overwrite a newer price.
          if (ticket === asked.current) {
            setEstimate(prev => (prev?.creativeUnits === answer?.creativeUnits ? prev : answer))
          }
        })
    },
    [targetId],
  )

  // A price belongs to its model: another model shows nothing until it is priced.
  const [pricedTarget, setPricedTarget] = useState(targetId)
  if (pricedTarget !== targetId) {
    setPricedTarget(targetId)
    setEstimate(null)
  }

  /** Drops what is waiting and what is on its way: neither prices what the form holds now. */
  const drop = useCallback(() => {
    forget()
    asked.current += 1
    priced.current = null
  }, [forget])

  useEffect(() => drop, [targetId, drop])

  const onValuesChange = useCallback(
    (body: FormValues): void => {
      // A price waiting for older values is no price of these.
      forget()
      if (!priceable(fields, body)) {
        // Nor is a figure for a form the API would refuse: the button shows none.
        drop()
        setEstimate(null)
        return
      }
      const shape = `${targetId ?? ''}:${JSON.stringify(body)}`
      if (shape === priced.current) return

      const since = Date.now() - lastSentAt
      after(Math.max(ESTIMATE_DEBOUNCE_MS, ESTIMATE_MIN_INTERVAL_MS - since), () => {
        priced.current = shape
        request(body)
      })
    },
    [fields, targetId, request, after, forget, drop],
  )

  const note = estimate
    ? t('generation.estimatedCost', { units: formatUnits(estimate.creativeUnits, i18n.language) })
    : undefined

  return { note, onValuesChange }
}
