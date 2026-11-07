import { z } from 'zod'
import {
  checkAccountName,
  type AccountFailure,
  type AccountSummary,
  type AccountsResult,
} from '@shared/domain/account'
import { SCENARIO_CLOUD, type CloudProviderId } from '@shared/domain/aiCloud'
import { withoutKey } from '@shared/collections'
import { digest } from '@shared/hash'
import { orElse } from '@shared/promises'
import { listeners } from '@/helpers/listeners'
import { dbGet, dbUpdate, STORES } from '@/vfs/database'
import type { Credentials } from './client'

/**
 * The stored API keys, as AI Desktop Studio's account book (`main/settings/accounts.ts`): named
 * accounts, one active per cloud.
 *
 * Kept in this browser's IndexedDB, never in a project — a project travels in zips and exports,
 * a key must not. A page has no keychain: the key is readable by this page's own code, which is
 * what the settings say in place of ADS's « encrypted by the system keychain ».
 */
export type StoredAccount = {
  id: string
  name: string
  credentials: Credentials
  providerId: CloudProviderId
}

type AccountBook = {
  accounts: readonly StoredAccount[]
  /** The active account id per cloud. */
  activeByProvider: Readonly<Record<string, string>>
}

export const EMPTY_BOOK: AccountBook = { accounts: [], activeByProvider: {} }

/**
 * What names a key across sessions, as ADS's `accountFingerprint`: a job outliving the tab finds
 * its key again by it — removed and added back, the same key is the same account.
 */
export const accountFingerprint = (credentials: Credentials): string => digest(credentials.key)

class AccountError extends Error {
  constructor(readonly failure: AccountFailure) {
    super(failure)
    this.name = 'AccountError'
  }
}

export function summariesOf(book: AccountBook): AccountSummary[] {
  return book.accounts.map(account => ({
    id: account.id,
    name: account.name,
    providerId: account.providerId,
    active: book.activeByProvider[account.providerId] === account.id,
  }))
}

/** The active account of a cloud, with its key, or `null` when none is held. */
export function activeAccountFor(book: AccountBook, provider: CloudProviderId) {
  const id = book.activeByProvider[provider]
  return book.accounts.find(account => account.id === id) ?? null
}

function requireName(name: string, book: AccountBook, selfId?: string): string {
  const failure = checkAccountName(name, book.accounts, selfId)
  if (failure) throw new AccountError(failure)
  return name.trim()
}

function requireHeld(book: AccountBook, id: string): StoredAccount {
  const account = book.accounts.find(candidate => candidate.id === id)
  if (!account) throw new AccountError('unknown-account')
  return account
}

/** The first key of a cloud becomes its active one; later ones wait to be picked. */
export function addAccount(book: AccountBook, account: StoredAccount): AccountBook {
  const accounts = [...book.accounts, { ...account, name: requireName(account.name, book) }]
  const provider = account.providerId
  const activeByProvider = book.activeByProvider[provider]
    ? book.activeByProvider
    : { ...book.activeByProvider, [provider]: account.id }

  return { accounts, activeByProvider }
}

export function renameAccount(book: AccountBook, id: string, name: string): AccountBook {
  requireHeld(book, id)
  const renamed = requireName(name, book, id)
  return {
    ...book,
    accounts: book.accounts.map(account =>
      account.id === id ? { ...account, name: renamed } : account,
    ),
  }
}

/** Removing the active key hands the cloud to its next key, or to none. */
export function removeAccount(book: AccountBook, id: string): AccountBook {
  const provider = requireHeld(book, id).providerId
  const accounts = book.accounts.filter(account => account.id !== id)

  if (book.activeByProvider[provider] !== id) return { ...book, accounts }

  const successor = accounts.find(account => account.providerId === provider)
  const rest = withoutKey(book.activeByProvider, provider)
  return {
    accounts,
    activeByProvider: successor ? { ...rest, [provider]: successor.id } : rest,
  }
}

export function activateAccount(book: AccountBook, id: string): AccountBook {
  const account = requireHeld(book, id)
  return {
    ...book,
    activeByProvider: { ...book.activeByProvider, [account.providerId]: id },
  }
}

const StoredBook = z.object({
  accounts: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      credentials: z.object({ key: z.string(), secret: z.string() }),
      // Absent on every key written before clouds were a list: those were Scenario's.
      providerId: z.string().default(SCENARIO_CLOUD),
    }),
  ),
  activeByProvider: z.record(z.string(), z.string()),
})

const BOOK_KEY = 'ai.accounts'

/**
 * The book in memory, written through to IndexedDB. Read synchronously by everything that builds
 * a client — `ready` is awaited once, before the first generation can be asked for.
 */
type AccountStore = {
  ready: Promise<void>
  book: () => AccountBook
  summaries: () => AccountSummary[]
  /**
   * Runs one change of the book; a refused one answers the failure and keeps the book as it was,
   * and a write the browser refused rejects — nothing was stored, and the caller must say so.
   */
  change: (edit: (book: AccountBook) => AccountBook) => Promise<AccountsResult>
  /** Told after every change kept, in this tab or in another one. */
  onChange: (listener: (book: AccountBook) => void) => () => void
}

/** What every tab of the editor hears when one of them changed the book. */
const CHANNEL = 't3d-editor:accounts'

const parsedBook = (stored: unknown): AccountBook | null => {
  const book = StoredBook.safeParse(stored)
  return book.success ? book.data : null
}

export function createAccountStore(): AccountStore {
  let book = EMPTY_BOOK
  /** Moved by every write here: a read begun before it answers an older book, and is dropped. */
  let writes = 0
  const changed = listeners<AccountBook>()
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL)

  const reload = async (): Promise<void> => {
    const asked = writes
    const read = parsedBook(await orElse(dbGet(STORES.settings, BOOK_KEY), undefined))
    if (read && asked === writes) book = read
  }
  const ready = reload()

  // Another tab wrote the book: this one reads it again.
  if (channel) {
    channel.onmessage = () => void ready.then(reload).then(() => changed.emit(book))
  }

  return {
    ready,
    book: () => book,
    summaries: () => summariesOf(book),
    change: async edit => {
      await ready
      // Edited from what is stored, in the transaction that writes it: two tabs take turns.
      let seen = book
      try {
        const next = await dbUpdate(STORES.settings, BOOK_KEY, stored => {
          seen = parsedBook(stored) ?? book
          return edit(seen)
        })
        writes += 1
        book = next
      } catch (error) {
        if (error instanceof AccountError)
          return { accounts: summariesOf(seen), failure: error.failure }
        throw error
      }
      channel?.postMessage('changed')
      changed.emit(book)
      return { accounts: summariesOf(book) }
    },
    onChange: changed.on,
  }
}
