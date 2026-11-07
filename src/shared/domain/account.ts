/**
 * A stored account, as a screen may know it. The key and secret never appear here: they stay in
 * the generation service's account book, in this browser's IndexedDB. That book is not encrypted
 * and the page's own code can read it; screens are simply never handed what it holds.
 */
export type AccountSummary = {
  id: string
  name: string
  /**
   * Which cloud the key opens — the settings list groups by it, and one key is active per group.
   * The service fills it at read: a key stored before clouds became a list reads as `scenario`.
   */
  providerId: string
  /** Active FOR ITS CLOUD. Two providers each have one, and they are not exclusive. */
  active: boolean
}

/** The clouds a key is active for, read off ONE listing rather than one ask per cloud. */
export function activeProvidersOf(accounts: readonly AccountSummary[]): ReadonlySet<string> {
  return new Set(accounts.filter(account => account.active).map(account => account.providerId))
}

const ACCOUNT_NAME_MAX_LENGTH = 60

/** Why a name was refused. */
type AccountNameFailure = 'empty' | 'too-long' | 'duplicate'

/** Why a change to the account list was refused. Crosses the boundary as a code. */
export type AccountFailure = AccountNameFailure | 'unknown-account'

/** Every refusal code, so the side reading a refusal back names the same ones. */
export const ACCOUNT_FAILURES: readonly AccountFailure[] = [
  'empty',
  'too-long',
  'duplicate',
  'unknown-account',
]

/** Named accounts, whatever else the caller holds about them. */
type Named = { id: string; name: string }

/**
 * Whether a name may be given to an account, `null` when it may. Shared so the field and the
 * writer agree on the rule: the name is required and unique because the settings list shows
 * nothing else, and two entries reading the same would leave the user picking blind.
 *
 * `selfId` exempts the account being renamed, so keeping its own name is not a duplicate.
 */
export function checkAccountName(
  name: string,
  existing: readonly Named[],
  selfId?: string,
): AccountNameFailure | null {
  const trimmed = name.trim()

  if (trimmed.length === 0) return 'empty'
  if (trimmed.length > ACCOUNT_NAME_MAX_LENGTH) return 'too-long'

  const taken = existing.some(
    account => account.id !== selfId && account.name.toLowerCase() === trimmed.toLowerCase(),
  )

  return taken ? 'duplicate' : null
}

/**
 * What every change to the account list answers: the list as it now stands.
 *
 * The authentication state is deliberately absent. Probing it costs a network round trip, and
 * only a change of active key can alter it. A caller that needs it asks
 * `generation.provider.authState()`.
 */
export type AccountsResult = {
  accounts: AccountSummary[]
  /** Set when the change was refused. `accounts` then holds what was already there. */
  failure?: AccountFailure
}
