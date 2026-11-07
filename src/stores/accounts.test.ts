import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { actionNamed, registerActions } from '@/core/actions/registry'
import { ACCOUNT_ACTIONS } from '@/features/generation/accountActions'
import { failureAnswer } from '@/services/failureMessage'
import { generation } from '@/services/generation'
import { ok } from '@/testing/actions-fixtures'
import type { AccountsResult, AccountSummary } from '@shared/domain/account'
import { accountsByProvider, useAccounts } from './accounts'
import { installFakeAccounts } from './accounts-fixtures'

vi.mock('@/services/generation', () =>
  import('@/stores/accounts-fixtures').then(fixtures => fixtures.fakeGeneration),
)

// The store's buttons go through the account actions, as the editor's do.
beforeAll(() => {
  if (!actionNamed('accounts.add')) registerActions(ACCOUNT_ACTIONS)
})

const studio: AccountSummary = { id: 'a', name: 'Studio', providerId: 'scenario', active: true }
const client: AccountSummary = {
  id: 'b',
  name: 'Client X',
  providerId: 'scenario',
  active: false,
}

const result = (accounts: AccountSummary[]): Promise<AccountsResult> =>
  Promise.resolve({ accounts })

// The list groups by cloud, one active key per group.
describe('accountsByProvider', () => {
  const google: AccountSummary = { id: 'g', name: 'Perso', providerId: 'google', active: true }

  it('keeps one group while one cloud is held', () => {
    expect(accountsByProvider([studio, client])).toEqual([
      { providerId: 'scenario', accounts: [studio, client] },
    ])
  })

  it('splits the keys by the cloud each one opens', () => {
    const groups = accountsByProvider([studio, google, client])

    expect(groups.map(group => group.providerId)).toEqual(['scenario', 'google'])
    expect(groups[0]?.accounts).toEqual([studio, client])
    expect(groups[1]?.accounts).toEqual([google])
  })

  it('answers nothing for a book that holds nothing', () => {
    expect(accountsByProvider([])).toEqual([])
  })
})

describe('useAccounts', () => {
  beforeEach(() => {
    useAccounts.setState({ accounts: [] })
    installFakeAccounts()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('connect', () => {
    it('publishes what the service holds', async () => {
      installFakeAccounts({ list: () => Promise.resolve([studio]) })

      await useAccounts.getState().connect()
      expect(useAccounts.getState().accounts).toEqual([studio])
    })

    // The active-key subscription stays silent at boot, so the key read is probed once here.
    it('probes the key once the list is read', async () => {
      const probe = vi.spyOn(generation.provider, 'authState')
      installFakeAccounts({ list: () => Promise.resolve([studio]) })

      await useAccounts.getState().connect()
      expect(probe).toHaveBeenCalledOnce()
    })

    // An activation made in another tab, or by an agent, reaches the settings' tag and banner.
    it('probes the key again each time an active key moves', async () => {
      let moved = (): void => {}
      installFakeAccounts({
        onActiveChange: listener => {
          moved = listener
          return () => {}
        },
      })
      await useAccounts.getState().connect()
      const probe = vi.spyOn(generation.provider, 'authState')

      moved()
      expect(probe).toHaveBeenCalledOnce()
    })

    // A switch landing while the read is in flight is newer than what the read answers.
    it('keeps a switch that landed while the read was in flight', async () => {
      let push: ((accounts: AccountSummary[]) => void) | null = null
      installFakeAccounts({
        onChange: callback => {
          push = callback
          return () => {}
        },
        list: () => {
          push?.([studio, client])
          return Promise.resolve([studio])
        },
      })

      await useAccounts.getState().connect()
      expect(useAccounts.getState().accounts).toHaveLength(2)
    })

    it('still hands back the unsubscribe when the read fails', async () => {
      const stopAccounts = vi.fn()
      const stopActive = vi.fn()
      installFakeAccounts({
        list: () => Promise.reject(new Error('no storage')),
        onChange: () => stopAccounts,
        onActiveChange: () => stopActive,
      })

      // Throwing here would strand the listeners with nobody holding the way to remove them.
      const unsubscribe = await useAccounts.getState().connect()
      unsubscribe()

      expect(stopAccounts).toHaveBeenCalledOnce()
      expect(stopActive).toHaveBeenCalledOnce()
    })
  })

  describe('mutations', () => {
    // The list arrives through the service's push, made before the action answers.
    it('answers null with the pushed list already published', async () => {
      installFakeAccounts({ add: () => result([studio]) })
      const stop = await useAccounts.getState().connect()

      expect(await useAccounts.getState().add('Studio', 'k', 's')).toBeNull()
      expect(useAccounts.getState().accounts).toEqual([studio])
      stop()
    })

    // Probing costs a network round trip, and a rename leaves the active key where it was.
    it('does not probe the key after a change', async () => {
      installFakeAccounts({ rename: () => result([{ ...studio, name: 'Other' }]) })
      const stop = await useAccounts.getState().connect()
      const probe = vi.spyOn(generation.provider, 'authState')

      await useAccounts.getState().rename('a', 'Other')
      expect(probe).not.toHaveBeenCalled()
      stop()
    })

    it('answers the code when the service refuses', async () => {
      installFakeAccounts({
        add: () => Promise.resolve({ accounts: [], failure: 'duplicate' }),
      })

      expect(await useAccounts.getState().add('Studio', 'k', 's')).toBe('duplicate')
    })

    // A storage the browser refuses rejects the call. Every caller must be able to say so.
    it('turns a rejected call into a failure rather than letting it escape', async () => {
      installFakeAccounts({ remove: () => Promise.reject(new Error('no storage')) })
      useAccounts.setState({ accounts: [studio] })

      await expect(useAccounts.getState().remove('a')).resolves.toBe('unexpected')
    })

    it('leaves the list alone when the call was rejected', async () => {
      installFakeAccounts({ rename: () => Promise.reject(new Error('no storage')) })
      useAccounts.setState({ accounts: [studio] })

      await useAccounts.getState().rename('a', 'Other')
      expect(useAccounts.getState().accounts).toEqual([studio])
    })
  })

  describe('activate', () => {
    it('does nothing when the account is already the active one', async () => {
      const activate = vi.fn(() => result([studio]))
      installFakeAccounts({ activate })
      useAccounts.setState({ accounts: [studio] })

      expect(await useAccounts.getState().activate('a')).toBeNull()
      expect(activate).not.toHaveBeenCalled()
    })
  })
})

describe('accounts.readAuthState', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  // `reason` is the sentence in every cloud answer an agent reads; the code goes as `error`.
  it('answers a refused key with its code and the sentence that says what to do', async () => {
    vi.spyOn(generation.provider, 'authState').mockResolvedValue({
      authenticated: false,
      reason: 'invalid-credentials',
    })

    expect(await ok('accounts.readAuthState', {})).toEqual({
      authenticated: false,
      ...failureAnswer('invalid-credentials'),
    })
  })

  it('answers a key that answers as it is', async () => {
    expect(await ok('accounts.readAuthState', {})).toEqual({ authenticated: true })
  })
})
