import { z } from 'zod'
import { ACCOUNT_FAILURES, type AccountFailure, type AccountsResult } from '@shared/domain/account'
import { CLOUD_IDS, cloudAuth, SCENARIO_CLOUD } from '@shared/domain/aiCloud'
import { defineAction } from '@/core/actions/registry'
import { failureAnswer } from '@/services/failureMessage'
import { generation } from '@/services/generation'

/**
 * How a refusal of the account book reads once thrown. An action's failure crosses the registry
 * as text only, so the code rides in it and `refusalCodeOf` reads it back.
 */
const REFUSED = 'refused: '

/** The list a change answers, or its refusal thrown as a code the settings translate. */
function accountsOf(result: AccountsResult) {
  if (result.failure) throw new Error(`${REFUSED}${result.failure}`)
  return result.accounts
}

/** The code a refused account action carries, `null` for any other failure (a storage refused). */
export function refusalCodeOf(error: string): AccountFailure | null {
  if (!error.startsWith(REFUSED)) return null
  const code = error.slice(REFUSED.length)
  return ACCOUNT_FAILURES.find(failure => failure === code) ?? null
}

/** A cloud of the registry: an enum, so an agent reads the values it may name. */
const Provider = z.enum(CLOUD_IDS).default(SCENARIO_CLOUD)

/**
 * The stored API keys, one action per change, so the settings' buttons and an agent go through
 * the same calls. A refused change throws its code (`duplicate`, `too-long`…), which the settings
 * translate. Keys are never read back.
 */
export const ACCOUNT_ACTIONS = [
  defineAction({
    name: 'accounts.list',
    title: 'actions.accounts.list',
    description:
      'Lists the stored API accounts — name, cloud, and whether it is the one in use for its cloud. Never the keys.',
    input: z.object({}),
    risk: 'read',
    run: async () => await generation.accounts.list(),
  }),
  defineAction({
    name: 'accounts.readAuthState',
    title: 'actions.accounts.readAuthState',
    description:
      'Says whether the active key of a cloud answers, as the settings show it: { authenticated: true }, or { authenticated: false, error, reason }, error being the code (missing, invalid-credentials, network…) and reason the sentence that says what to do about it. One cheap authenticated call; spends nothing.',
    input: z.object({
      provider: Provider,
    }),
    risk: 'read',
    run: async ({ provider }) => {
      const state = await generation.provider.authState(provider)
      // The code as `error`, its sentence as `reason`, as every other answer of the clouds words it.
      return state.authenticated ? state : { authenticated: false, ...failureAnswer(state.reason) }
    },
  }),
  defineAction({
    name: 'accounts.add',
    title: 'actions.accounts.add',
    description: `Stores an API key under a name, in this browser (never in the project), for one of the clouds: ${CLOUD_IDS.join(', ')}. A cloud that takes a key and a secret (Scenario) needs both. The first key of a cloud becomes its active one.`,
    input: z.object({
      name: z.string().min(1),
      key: z.string().min(1),
      secret: z.string().default('').describe('Required by a cloud that takes a key and a secret'),
      provider: Provider,
    }),
    risk: 'files',
    run: async ({ name, key, secret, provider }) => {
      if (cloudAuth(provider) === 'key-secret' && !secret.trim()) {
        throw new Error(`${provider} takes a key and its secret`)
      }
      return accountsOf(await generation.accounts.add(name, key, secret, provider))
    },
  }),
  defineAction({
    name: 'accounts.activate',
    title: 'actions.accounts.activate',
    description: 'Makes a stored account the one its cloud uses from now on.',
    input: z.object({ id: z.string().min(1) }),
    risk: 'files',
    run: async ({ id }) => accountsOf(await generation.accounts.activate(id)),
  }),
  defineAction({
    name: 'accounts.rename',
    title: 'actions.accounts.rename',
    description: 'Renames a stored account. The key stays the same.',
    input: z.object({ id: z.string().min(1), name: z.string().min(1) }),
    risk: 'files',
    run: async ({ id, name }) => accountsOf(await generation.accounts.rename(id, name)),
  }),
  defineAction({
    name: 'accounts.remove',
    title: 'actions.accounts.remove',
    description:
      'Forgets a stored key in this browser; the remote account is untouched. Its cloud moves to its next key, or to none.',
    input: z.object({ id: z.string().min(1) }),
    risk: 'destructive',
    run: async ({ id }) => accountsOf(await generation.accounts.remove(id)),
  }),
]
