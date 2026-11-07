import type { AccountsResult, AccountSummary } from '@shared/domain/account'
import { listeners } from '@/helpers/listeners'
import type { generation } from '@/services/generation'

type AccountCalls = typeof generation.accounts

let calls: AccountCalls | null = null
/** The service's subscribers outlive a swap of its answers, as a store connected once does. */
const changed = listeners<AccountSummary[]>()

/** As the service does, a kept change pushes the list to `onChange` before the call answers. */
async function pushed(change: Promise<AccountsResult>): Promise<AccountsResult> {
  const result = await change
  if (!result.failure) changed.emit(result.accounts)
  return result
}

const unchanged = async (): Promise<AccountsResult> => ({ accounts: [] })

/**
 * Stands in for `@/services/generation` in a suite's `vi.mock`. The service itself opens
 * IndexedDB, the job loop and the project store on import; the accounts store only needs its
 * account calls, swapped per case.
 */
export const fakeGeneration = {
  generation: {
    get accounts() {
      return calls
    },
    provider: { authState: async () => ({ authenticated: true }) },
  },
}

/**
 * AI Desktop Studio's `installFakeBridge`, for the account calls alone. A suite also registers
 * `ACCOUNT_ACTIONS` (`registerActions(ACCOUNT_ACTIONS)`): the store's buttons go through them. The store
 * reads a change's list from the push alone, so a suite that changes the list connects it.
 */
export function installFakeAccounts(overrides: Partial<AccountCalls> = {}): void {
  calls = {
    list: async () => [],
    onChange: changed.on,
    onActiveChange: () => () => {},
    ...overrides,
    add: async (...args) => await pushed(overrides.add ? overrides.add(...args) : unchanged()),
    rename: async (...args) =>
      await pushed(overrides.rename ? overrides.rename(...args) : unchanged()),
    remove: async (...args) =>
      await pushed(overrides.remove ? overrides.remove(...args) : unchanged()),
    activate: async (...args) =>
      await pushed(overrides.activate ? overrides.activate(...args) : unchanged()),
  }
}
