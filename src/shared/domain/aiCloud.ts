import { activeProvidersOf, type AccountSummary } from './account'
import { ROLE_FAMILIES, type ModelFamily } from './model'

/**
 * The clouds a generation can be served by — a LIST, never a name in a branch, as in AI Desktop
 * Studio. What a cloud serves is data it declares here, so a second cloud arrives as one entry
 * (and its runner in `services/provider/clouds.ts`) rather than as branches everywhere.
 */
export type CloudProviderId = string

/** How the key is typed. Scenario takes a key and a secret. */
type CloudAuth = 'key' | 'key-secret'

type CloudProvider = {
  readonly id: CloudProviderId
  /** The generation families it publishes. */
  readonly families: readonly ModelFamily[]
  readonly auth: CloudAuth
}

/** The cloud the editor was built on: a stored key with no cloud named is one of its keys. */
export const SCENARIO_CLOUD: CloudProviderId = 'scenario'

/** The registry, and the one place a cloud is named. */
export const CLOUD_PROVIDERS: readonly CloudProvider[] = [
  {
    id: SCENARIO_CLOUD,
    families: ROLE_FAMILIES,
    auth: 'key-secret',
  },
]

export const CLOUD_IDS: readonly CloudProviderId[] = CLOUD_PROVIDERS.map(one => one.id)

/** The clouds that publish anything of a family. */
export function cloudsOfFamily(family: ModelFamily): readonly CloudProviderId[] {
  return CLOUD_PROVIDERS.filter(cloud => cloud.families.includes(family)).map(cloud => cloud.id)
}

/**
 * Whether a key active among `accounts` is one of a cloud publishing the family: what a generation
 * of it waits for.
 */
export function keyServes(accounts: readonly AccountSummary[], family: ModelFamily): boolean {
  const held = activeProvidersOf(accounts)
  return cloudsOfFamily(family).some(cloud => held.has(cloud))
}

/** How the key is typed. An unknown id is treated as Scenario — the stored default. */
export function cloudAuth(id: CloudProviderId): CloudAuth {
  return CLOUD_PROVIDERS.find(one => one.id === id)?.auth ?? 'key-secret'
}
