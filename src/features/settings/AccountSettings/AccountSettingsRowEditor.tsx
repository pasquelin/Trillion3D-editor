import { useState, type SubmitEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { checkAccountName, type AccountSummary } from '@shared/domain/account'
import { TextField } from '@/components/TextField'
import { WindowButton } from '@/components/WindowButton'
import { WindowFailure } from '@/components/WindowFailure'
import { HINT_LEFT, HINT_TOP } from '@/helpers/tooltip'
import { useAccounts, type AccountSaveFailure } from '@/stores/accounts'
import { FAILURE_KEYS } from './failureKeys'

type Props = { account: AccountSummary; draft: string; onDraft: (draft: string | null) => void }

/**
 * A name edited in its row. A `TextField`, not `InlineRename`: that one commits on blur, so a press
 * on Cancel would save first, and it has no way back once a name is refused.
 */
export function AccountSettingsRowEditor({ account, draft, onDraft }: Props) {
  const { t } = useTranslation()
  const accounts = useAccounts(state => state.accounts)
  const rename = useAccounts(state => state.rename)
  const [failure, setFailure] = useState<AccountSaveFailure | null>(null)
  const nameFailure = checkAccountName(draft, accounts, account.id)
  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const refused = await rename(account.id, draft.trim())
    if (refused) setFailure(refused)
    else onDraft(null)
  }
  return (
    <li>
      <form className="flex items-center gap-2" onSubmit={submit}>
        <div className="min-w-0 flex-1">
          <TextField
            // The caret goes where the press on Rename meant it.
            autoFocus
            label={t('accounts.name')}
            hint={HINT_LEFT(t('accounts.nameHint'))}
            scId="account.name"
            value={draft}
            onChange={onDraft}
            onReset={draft === account.name ? undefined : () => onDraft(account.name)}
          />
        </div>
        <WindowButton
          type="submit"
          {...HINT_TOP(nameFailure ? t(FAILURE_KEYS[nameFailure]) : t('accounts.saveHint'))}
          disabled={nameFailure !== null}
        >
          {t('accounts.save')}
        </WindowButton>
        <WindowButton
          variant="secondary"
          {...HINT_TOP(t('accounts.cancelHint'))}
          onClick={() => onDraft(null)}
        >
          {t('accounts.cancel')}
        </WindowButton>
      </form>
      {failure && <WindowFailure className="mt-1">{t(FAILURE_KEYS[failure])}</WindowFailure>}
    </li>
  )
}
