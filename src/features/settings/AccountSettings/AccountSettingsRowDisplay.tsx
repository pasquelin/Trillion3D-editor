import { useTranslation } from 'react-i18next'
import type { AccountSummary } from '@shared/domain/account'
import { SCENARIO_CLOUD } from '@shared/domain/aiCloud'
import { WindowTag } from '@/components/WindowTag'
import { WindowButton } from '@/components/WindowButton'
import { WINDOW_CAPTION } from '@/components/windowStyles'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useAccounts } from '@/stores/accounts'

type Props = { account: AccountSummary; authenticated: boolean; onRename: (draft: string) => void }

export function AccountSettingsRowDisplay({ account, authenticated, onRename }: Props) {
  const { t } = useTranslation()
  const remove = useAccounts(state => state.remove)
  const activate = useAccounts(state => state.activate)
  // Only Scenario's key is probed; another cloud's reads as working, as in ADS.
  const keyWorks = account.providerId !== SCENARIO_CLOUD || authenticated
  return (
    <li className="flex flex-col gap-0.5">
      <div className="flex items-center gap-2">
        <span className="flex flex-1 items-center gap-2 truncate text-sm">
          {account.name}
          {account.active && (
            <WindowTag tone={keyWorks ? 'success' : 'error'}>
              {keyWorks ? t('accounts.active') : t('accounts.notConnected')}
            </WindowTag>
          )}
        </span>
        {!account.active && (
          <WindowButton
            {...HINT_LEFT(t('accounts.useHint'))}
            onClick={() => void activate(account.id)}
          >
            {t('accounts.use')}
          </WindowButton>
        )}
        <WindowButton
          variant="secondary"
          {...HINT_LEFT(t('accounts.renameHint'))}
          onClick={() => onRename(account.name)}
        >
          {t('accounts.rename')}
        </WindowButton>
        <WindowButton
          variant="secondary"
          className="text-error"
          {...HINT_LEFT(t('accounts.removeHint'))}
          onClick={() => void remove(account.id)}
        >
          {t('accounts.remove')}
        </WindowButton>
      </div>
      {/* The line AI Desktop Studio writes once its balances are read. No cloud held here
          publishes a balance, so it is the one sentence any key can carry. */}
      <p className={WINDOW_CAPTION}>{t('accounts.credits.unpublished')}</p>
    </li>
  )
}
