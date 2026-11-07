// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen, waitFor, within } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { actionNamed, registerActions } from '@/core/actions/registry'
import { ACCOUNT_ACTIONS } from '@/features/generation/accountActions'
import type { AccountsResult, AccountSummary } from '@shared/domain/account'
import { useAccounts } from '@/stores/accounts'
import { installFakeAccounts } from '@/stores/accounts-fixtures'
import { AccountSettings } from './AccountSettings'

vi.mock('@/services/generation', () =>
  import('@/stores/accounts-fixtures').then(fixtures => fixtures.fakeGeneration),
)

// The store's buttons go through the account actions, as the editor's do.
beforeAll(() => {
  if (!actionNamed('accounts.add')) registerActions(ACCOUNT_ACTIONS)
})

const KEY = 'api_key_visible'
const SECRET = 's3cr3t_visible'

const studio: AccountSummary = { id: 'a', name: 'Studio', providerId: 'scenario', active: true }

async function fillAndAdd(name = 'Studio'): Promise<void> {
  await userEvent.type(screen.getByLabelText(/Nom/), name)
  await userEvent.type(screen.getByLabelText(/Clé API/), KEY)
  await userEvent.type(screen.getByLabelText(/Secret API/), SECRET)
  await userEvent.click(screen.getByRole('button', { name: 'Ajouter un compte' }))
}

describe('AccountSettings', () => {
  let disconnect = () => {}

  // Connected as the app connects it: a change's list arrives through the service's push.
  beforeEach(async () => {
    useAccounts.setState({ accounts: [] })
    installFakeAccounts()
    disconnect = await useAccounts.getState().connect()
  })

  afterEach(() => disconnect())

  // The subscription lives in `SettingsWindow`: a leaf that opened one would tear it down and
  // rebuild it every time the user walks the section tree.
  it('shows the accounts the store holds', () => {
    useAccounts.setState({ accounts: [studio] })

    render(<AccountSettings />)
    expect(screen.getByText('Studio')).toBeInTheDocument()
  })

  it('says so when nothing is stored yet', async () => {
    render(<AccountSettings />)

    expect(await screen.findByText(/Aucun compte pour l’instant/)).toBeInTheDocument()
  })

  it('sends the account and clears the fields, without echoing the credentials back', async () => {
    const add = vi.fn((): Promise<AccountsResult> => Promise.resolve({ accounts: [studio] }))
    installFakeAccounts({ add })

    render(<AccountSettings />)
    await fillAndAdd()

    expect(add).toHaveBeenCalledWith('Studio', KEY, SECRET, 'scenario')
    await screen.findByText('Studio')

    // Nothing typed may survive in the rendered tree, input values included.
    expect(document.body.innerHTML).not.toContain(SECRET)
    expect(document.body.innerHTML).not.toContain(KEY)
  })

  it('masks the secret as it is typed', () => {
    render(<AccountSettings />)

    expect(screen.getByLabelText(/Secret API/)).toHaveAttribute('type', 'password')
  })

  // A key is not English: red underlines, and a browser asked to store what it reads.
  it('keeps the browser out of what is typed', () => {
    render(<AccountSettings />)

    const form = screen.getByRole('button', { name: 'Ajouter un compte' }).closest('form')
    expect(form).toHaveAttribute('autocomplete', 'off')
    expect(form).toHaveAttribute('spellcheck', 'false')
  })

  it('stays on the provider picked once an account is added', async () => {
    render(<AccountSettings />)
    await fillAndAdd()

    await waitFor(() => expect(screen.getByLabelText(/Nom/)).toHaveValue(''))
    expect(screen.getByLabelText(/Service/)).toHaveValue('scenario')
  })

  it('keeps what was typed when the name is refused', async () => {
    installFakeAccounts({ add: () => Promise.resolve({ accounts: [], failure: 'duplicate' }) })

    render(<AccountSettings />)
    await fillAndAdd()

    expect(await screen.findByRole('alert')).toHaveTextContent('Un autre compte porte déjà ce nom.')
    // Retyping a key because a name clashed would be its own small punishment.
    expect(screen.getByLabelText(/Clé API/)).toHaveValue(KEY)
  })

  it('refuses to submit a name the list already holds, before asking the service', async () => {
    const add = vi.fn((): Promise<AccountsResult> => Promise.resolve({ accounts: [] }))
    installFakeAccounts({ add })
    useAccounts.setState({ accounts: [studio] })

    render(<AccountSettings />)
    await userEvent.type(screen.getByLabelText(/Nom/), 'studio')
    await userEvent.type(screen.getByLabelText(/Clé API/), KEY)
    await userEvent.type(screen.getByLabelText(/Secret API/), SECRET)

    expect(screen.getByRole('button', { name: 'Ajouter un compte' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(add).not.toHaveBeenCalled()
  })

  it('reports a refusal from the service rather than clearing the fields', async () => {
    installFakeAccounts({ add: () => Promise.reject(new Error('no storage')) })

    render(<AccountSettings />)
    await fillAndAdd()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Le compte n’a pas pu être enregistré.',
    )
  })

  it('switches to another account on demand', async () => {
    const activate = vi.fn((): Promise<AccountsResult> => Promise.resolve({ accounts: [] }))
    installFakeAccounts({ activate })
    useAccounts.setState({
      accounts: [studio, { id: 'b', name: 'Client X', providerId: 'scenario', active: false }],
    })

    render(<AccountSettings />)
    await userEvent.click(screen.getByRole('button', { name: 'Utiliser ce compte' }))
    expect(activate).toHaveBeenCalledWith('b')
  })

  it('renames an account in place', async () => {
    const rename = vi.fn((): Promise<AccountsResult> => Promise.resolve({ accounts: [studio] }))
    installFakeAccounts({ rename })
    useAccounts.setState({ accounts: [studio] })

    render(<AccountSettings />)
    await userEvent.click(screen.getByRole('button', { name: 'Renommer' }))
    // The add form carries a name field of its own; this one sits next to Enregistrer.
    const form = screen.getByRole('button', { name: 'Enregistrer' }).closest('form')
    if (!(form instanceof HTMLElement)) throw new Error('the rename field sits in no form')
    const field = within(form).getByLabelText('Nom')
    await userEvent.clear(field)
    await userEvent.type(field, 'Client X')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(rename).toHaveBeenCalledWith('a', 'Client X')
  })

  it('puts the caret in the name the rename opens', async () => {
    useAccounts.setState({ accounts: [studio] })

    render(<AccountSettings />)
    await userEvent.click(screen.getByRole('button', { name: 'Renommer' }))

    const form = screen.getByRole('button', { name: 'Enregistrer' }).closest('form')
    if (!(form instanceof HTMLElement)) throw new Error('the rename field sits in no form')
    expect(within(form).getByLabelText('Nom')).toHaveFocus()
  })

  it('reports a rename the service refused, and keeps the row open', async () => {
    installFakeAccounts({
      rename: () => Promise.resolve({ accounts: [studio], failure: 'duplicate' }),
    })
    useAccounts.setState({ accounts: [studio] })

    render(<AccountSettings />)
    await userEvent.click(screen.getByRole('button', { name: 'Renommer' }))
    const form = screen.getByRole('button', { name: 'Enregistrer' }).closest('form')
    if (!(form instanceof HTMLElement)) throw new Error('the rename field sits in no form')
    await userEvent.type(within(form).getByLabelText('Nom'), ' 2')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Un autre compte porte déjà ce nom.')
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeInTheDocument()
  })

  /**
   * Three words, three consequences one cannot tell apart from them: what "Supprimer" leaves
   * behind is the whole question, and the row says none of it.
   */
  it('says what removing a key does not touch', () => {
    useAccounts.setState({ accounts: [studio] })
    render(<AccountSettings />)

    expect(screen.getByRole('button', { name: 'Supprimer' })).toHaveAttribute(
      'data-tooltip-content',
      'Oublie la clé dans ce navigateur ; le compte distant n’est pas touché',
    )
  })

  // The sentence lives here: no cloud held publishes a balance, and the row says why none shows.
  it('says the service publishes no remaining credit', () => {
    useAccounts.setState({ accounts: [studio] })
    render(<AccountSettings />)

    expect(screen.getByText('Ce service ne publie pas le crédit restant.')).toBeInTheDocument()
  })

  it('removes an account on demand', async () => {
    const remove = vi.fn((): Promise<AccountsResult> => Promise.resolve({ accounts: [] }))
    installFakeAccounts({ remove })
    useAccounts.setState({ accounts: [studio] })

    render(<AccountSettings />)
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer' }))
    expect(remove).toHaveBeenCalledWith('a')
  })

  it('tells a greyed Add button what is still missing, in the order the form is filled', async () => {
    render(<AccountSettings />)
    const add = () => screen.getByRole('button', { name: 'Ajouter un compte' })
    const said = () => add().getAttribute('data-tooltip-content')

    expect(said()).toBe('Un nom est obligatoire.')
    await userEvent.type(screen.getByLabelText(/Nom/), 'Studio')
    expect(said()).toBe('Collez d’abord la clé API.')
    await userEvent.type(screen.getByLabelText(/Clé API/), KEY)
    expect(said()).toBe('Collez d’abord le secret API.')
    await userEvent.type(screen.getByLabelText(/Secret API/), SECRET)
    expect(said()).toBe('Enregistre la clé dans ce navigateur, jamais dans le projet')
  })

  it('tells a greyed Save button why the name is refused', async () => {
    useAccounts.setState({ accounts: [studio] })

    render(<AccountSettings />)
    await userEvent.click(screen.getByRole('button', { name: 'Renommer' }))
    const save = screen.getByRole('button', { name: 'Enregistrer' })
    const form = save.closest('form')
    if (!(form instanceof HTMLElement)) throw new Error('the rename field sits in no form')
    await userEvent.clear(within(form).getByLabelText('Nom'))

    expect(save.getAttribute('data-tooltip-content')).toBe('Un nom est obligatoire.')
  })
})
