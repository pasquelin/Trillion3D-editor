import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SelectField } from '@/components/SelectField'
import { TextField } from '@/components/TextField'
import { WindowButton } from '@/components/WindowButton'
import { WindowFailure } from '@/components/WindowFailure'
import { checkAccountName } from '@shared/domain/account'
import { CLOUD_PROVIDERS, cloudAuth, SCENARIO_CLOUD } from '@shared/domain/aiCloud'
import { HINT_LEFT, HINT_TOP } from '@/helpers/tooltip'
import { useAccounts, type AccountSaveFailure } from '@/stores/accounts'
import { FAILURE_KEYS } from './failureKeys'

type AccountFields = { providerId: string; name: string; key: string; secret: string }

/** A blank form on a provider: the one picked last stays, as the next account is often its twin. */
const blank = (providerId: string): AccountFields => ({ providerId, name: '', key: '', secret: '' })

export function AccountSettingsAddForm() {
  const { t } = useTranslation()
  const accounts = useAccounts(state => state.accounts)
  const add = useAccounts(state => state.add)

  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<AccountSaveFailure | null>(null)
  const [fields, setFields] = useState(() => blank(SCENARIO_CLOUD))
  const edit = (changed: Partial<AccountFields>): void =>
    setFields(current => ({ ...current, ...changed }))

  const wantsSecret = cloudAuth(fields.providerId) === 'key-secret'
  // The action validates what crosses into the book: this only says when the button may press.
  const nameFailure = checkAccountName(fields.name, accounts)
  const complete =
    fields.key.trim() !== '' &&
    (!wantsSecret || fields.secret.trim() !== '') &&
    nameFailure === null
  // What a greyed button waits on, in the order the form is filled: the name, the key, the secret.
  const missing =
    nameFailure !== null
      ? t(FAILURE_KEYS[nameFailure])
      : fields.key.trim() === ''
        ? t('accounts.needKey')
        : wantsSecret && fields.secret.trim() === ''
          ? t('accounts.needSecret')
          : undefined

  const submit = async (): Promise<void> => {
    setBusy(true)
    try {
      const refused = await add(
        fields.name.trim(),
        fields.key,
        wantsSecret ? fields.secret : '',
        fields.providerId,
      )
      setFailure(refused)
      if (refused) return
      // The provider STAYS: two accounts of the same cloud are added one after the other, and a
      // form snapping back to Scenario — where a key and a secret look alike — filed the second
      // account under the wrong provider without a word.
      setFields(blank(fields.providerId))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      // Inherited by every field: a key typed here is neither remembered by the browser's
      // autofill nor handed to its spellchecker.
      autoComplete="off"
      spellCheck={false}
      className="flex flex-col gap-2 border-t border-current/10 pt-4"
      onSubmit={event => {
        event.preventDefault()
        if (complete && !busy) void submit()
      }}
    >
      {/* Flat while every cloud held generates: AI Desktop Studio groups them only once assistant
          clouds stand beside the generation ones. */}
      <SelectField
        label={t('accounts.provider')}
        hint={HINT_LEFT(t('accounts.providerHint'))}
        scId="newAccount.provider"
        value={fields.providerId}
        options={CLOUD_PROVIDERS.map(provider => ({
          value: provider.id,
          label: t(`aiClouds.${provider.id}`),
        }))}
        onChange={providerId => edit({ providerId })}
      />

      <TextField
        label={t('accounts.name')}
        hint={HINT_LEFT(t('accounts.nameHint'))}
        scId="newAccount.name"
        value={fields.name}
        onChange={name => edit({ name })}
        onReset={fields.name ? () => edit({ name: '' }) : undefined}
      />

      <TextField
        label={t('auth.key')}
        hint={HINT_LEFT(t('accounts.keyHint'))}
        scId="newAccount.key"
        value={fields.key}
        onChange={key => edit({ key })}
        onReset={fields.key ? () => edit({ key: '' }) : undefined}
      />

      {wantsSecret && (
        <TextField
          type="password"
          label={t('auth.secret')}
          hint={HINT_LEFT(t('accounts.secretHint'))}
          scId="newAccount.secret"
          value={fields.secret}
          onChange={secret => edit({ secret })}
          onReset={fields.secret ? () => edit({ secret: '' }) : undefined}
        />
      )}

      {failure && <WindowFailure>{t(FAILURE_KEYS[failure])}</WindowFailure>}

      <WindowButton
        type="submit"
        className="mt-2"
        {...HINT_TOP(complete ? t('accounts.addHint') : (missing ?? t('accounts.addHint')))}
        disabled={busy || !complete}
      >
        {busy ? t('accounts.adding') : t('accounts.add')}
      </WindowButton>
    </form>
  )
}
