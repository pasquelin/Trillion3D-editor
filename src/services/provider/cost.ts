import type { CostEstimate, JobTarget } from '@shared/domain/job'
import { isRecord } from '@shared/guards'
import { bodyOf, statusOf } from './client'

export type CostEstimator = (
  target: JobTarget,
  body: Record<string, unknown>,
) => Promise<CostEstimate>

/** A generation asked with `dryRun`, which prices it without running it. */
type DryRun = (target: JobTarget, body: Record<string, unknown>) => Promise<unknown>

function priceIn(payload: unknown): CostEstimate {
  if (!isRecord(payload)) return null

  const cost = payload.creativeUnitsCost ?? payload.estimatedCost
  return typeof cost === 'number' && Number.isFinite(cost) ? { creativeUnits: cost } : null
}

/**
 * What a form would cost, asked of the API. A 402 still carries the price — the account cannot
 * afford it, which is exactly when the figure matters.
 */
export function costEstimatorOf(run: DryRun): CostEstimator {
  return async (target, body) => {
    try {
      return priceIn(await run(target, body))
    } catch (error) {
      if (statusOf(error) === 402) return priceIn(bodyOf(error))
      throw error
    }
  }
}
