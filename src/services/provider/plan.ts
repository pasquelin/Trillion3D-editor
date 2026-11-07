import { levelOfPlan, type PlanAccess } from '@shared/domain/plan'
import { DEFAULT_TTL_MS } from './modelRegistryContract'

/** What `GET /teams` answers — only the plan names are read. */
export type RemoteTeams = { teams?: readonly { plan?: string }[] }

type TeamsCatalog = { teams: () => Promise<RemoteTeams> }

export type PlanReader = {
  /** The best plan among the key's teams, or `null` when it cannot be read: nothing is greyed. */
  access: () => Promise<PlanAccess | null>
}

/** The registry's own ten minutes: a plan and the grades read against it age together. */
const TTL_MS = DEFAULT_TTL_MS

/** The best plan of a list of team plans, a plan whose worth is unknown ranking last. */
function bestPlan(teams: RemoteTeams['teams']): PlanAccess | null {
  const rank = (plan: PlanAccess): number => plan.level ?? -1
  return (teams ?? [])
    .flatMap(team => (team.plan === undefined ? [] : [team.plan]))
    .map(name => ({ name, level: levelOfPlan(name) }))
    .reduce<PlanAccess | null>(
      (best, plan) => (best === null || rank(plan) > rank(best) ? plan : best),
      null,
    )
}

/**
 * Read once per account and kept ten minutes — every picker opening asks it. Two asks at once
 * share one request.
 */
export function createPlanReader(options: {
  catalog: () => TeamsCatalog
  note: (error: unknown) => void
}): PlanReader {
  let cached: { at: number; value: Promise<PlanAccess | null> } | null = null

  const read = async (): Promise<PlanAccess | null> =>
    bestPlan((await options.catalog().teams()).teams)

  return {
    access: () => {
      if (cached && Date.now() - cached.at < TTL_MS) return cached.value
      const value: Promise<PlanAccess | null> = read().catch((error: unknown) => {
        options.note(error)
        // A refused read is no answer to keep: the next ask tries again.
        if (cached?.value === value) cached = null
        return null
      })
      cached = { at: Date.now(), value }
      return value
    },
  }
}
