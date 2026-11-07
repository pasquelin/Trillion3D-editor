import { create } from 'zustand'
import type { AccountFailure, AccountSummary } from '@shared/domain/account'
import { runQuietly } from '@/core/actions/registry'
import { refusalCodeOf } from '@/features/generation/accountActions'
import { generation, type AuthState } from '@/services/generation'

/** Why an account could not be saved, including a refusal that never reached the account book. */
export type AccountSaveFailure = AccountFailure | 'unexpected'

type AccountsState = {
  accounts: AccountSummary[]
  /** Whether the active Scenario key answers, as ADS's settings hold it. */
  auth: AuthState
  /** Asks the API again — one cheap call. */
  refreshAuth: () => Promise<void>

  /**
   * Loads the accounts, follows every change and probes the key once read, then each time a
   * cloud's active key moves. Returns the unsubscribe.
   */
  connect: () => Promise<() => void>
  /** Every mutation answers `null` on success, or why it was refused. */
  add: (
    name: string,
    key: string,
    secret: string,
    providerId?: string,
  ) => Promise<AccountSaveFailure | null>
  rename: (id: string, name: string) => Promise<AccountSaveFailure | null>
  remove: (id: string) => Promise<AccountSaveFailure | null>
  activate: (id: string) => Promise<AccountSaveFailure | null>
}

/**
 * The keys, grouped by the cloud they open, in the order the accounts arrive. One key is active
 * per group and they are not exclusive: one cloud may serve images while another serves text.
 */
export function accountsByProvider(
  accounts: readonly AccountSummary[],
): readonly { providerId: string; accounts: readonly AccountSummary[] }[] {
  const groups = new Map<string, AccountSummary[]>()
  for (const account of accounts) {
    const held = groups.get(account.providerId)
    if (held) held.push(account)
    else groups.set(account.providerId, [account])
  }

  return [...groups].map(([providerId, held]) => ({ providerId, accounts: held }))
}

/**
 * The stored API keys, as AI Desktop Studio's `useAccounts`, replicated from the generation
 * service. The credentials themselves never reach this store: a screen learns which accounts
 * exist and which one is in use, never what they hold. Every change goes through its action
 * (`accounts.*`), the one entry point an agent uses too.
 */
export const useAccounts = create<AccountsState>()((set, get) => {
  let probes = 0

  /**
   * Runs an account action quietly — the settings say a refusal beside the field, not in the
   * Output Log. The list it changed is already here: the service pushes it before the action
   * answers. Nor does it probe the key: renaming or dropping an idle key leaves it as it was, and
   * a move of the active one, from here or elsewhere, reaches `connect`'s subscription.
   */
  const mutate = async (
    name: string,
    input: Record<string, unknown>,
  ): Promise<AccountSaveFailure | null> => {
    const result = await runQuietly(name, input)
    if (result.ok) return null
    // A refusal of the account book carries its code; anything else (a storage the browser
    // refused) was never stored, and every caller must be able to say so.
    return refusalCodeOf(result.error) ?? 'unexpected'
  }

  return {
    accounts: [],
    auth: { authenticated: false, reason: 'missing' },

    refreshAuth: async () => {
      // Only the latest probe answers: one begun before a switch must not land after the next.
      const ticket = ++probes
      const auth = await generation.provider.authState()
      if (ticket === probes) set({ auth })
    },

    connect: async () => {
      let pushed = false
      const stopAccounts = generation.accounts.onChange(accounts => {
        pushed = true
        set({ accounts })
      })
      // Probing costs a network round trip, and only a move of the active key can change its
      // answer — ADS re-probes on that alone.
      const stopActive = generation.accounts.onActiveChange(() => void get().refreshAuth())

      try {
        const accounts = await generation.accounts.list()
        // A switch landing while the read was in flight is newer than what the read answered.
        if (!pushed) set({ accounts })
        // The active-key subscription stays silent at boot: the key read is probed here, once.
        void get().refreshAuth()
      } catch {
        // The subscriptions still stand: throwing here would strand the listeners with nobody
        // holding the way to remove them.
      }

      return () => {
        stopAccounts()
        stopActive()
      }
    },

    add: (name, key, secret, providerId) =>
      mutate('accounts.add', {
        name,
        key,
        secret,
        ...(providerId ? { provider: providerId } : {}),
      }),

    rename: (id, name) => mutate('accounts.rename', { id, name }),

    remove: id => mutate('accounts.remove', { id }),

    activate: async id => {
      if (get().accounts.find(account => account.id === id)?.active) return null
      return await mutate('accounts.activate', { id })
    },
  }
})
