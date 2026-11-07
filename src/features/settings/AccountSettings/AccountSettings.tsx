import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { SCENARIO_CLOUD } from '@shared/domain/aiCloud'
import { accountsByProvider, useAccounts } from '@/stores/accounts'
import { WindowFailure } from '@/components/WindowFailure'
import { WINDOW_CAPTION, WINDOW_GROUP_LABEL } from '@/components/windowStyles'
import { failureMessageKey } from '@/services/failureMessage'
import { AccountSettingsAddForm } from './AccountSettingsAddForm'
import { AccountSettingsRow } from './AccountSettingsRow'

/**
 * The stored API keys — AI Desktop Studio's `AccountSettings`.
 *
 * The only place a key is ever typed. What is typed here is never read back, so the fields are
 * cleared even on success. The keys stay in this browser, never in the project.
 */
export function AccountSettings() {
  const { t } = useTranslation()

  const auth = useAccounts(state => state.auth)
  const refreshAuth = useAccounts(state => state.refreshAuth)
  const accounts = useAccounts(state => state.accounts)
  const groups = accountsByProvider(accounts)

  useEffect(() => {
    void refreshAuth()
  }, [refreshAuth])

  return (
    <div className="flex max-w-lg flex-col gap-4">
      {accounts.length === 0 ? (
        <p className={WINDOW_CAPTION}>{t('accounts.none')}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {groups.map(group => (
            <li key={group.providerId}>
              <h4 className={WINDOW_GROUP_LABEL}>{t(`aiClouds.${group.providerId}`)}</h4>
              <ul className="flex flex-col gap-2">
                {group.accounts.map(account => (
                  <AccountSettingsRow
                    key={account.id}
                    account={account}
                    authenticated={auth.authenticated}
                  />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {!auth.authenticated && accounts.some(account => account.providerId === SCENARIO_CLOUD) && (
        <WindowFailure>{t(failureMessageKey(auth.reason))}</WindowFailure>
      )}

      <AccountSettingsAddForm />

      <p className={WINDOW_CAPTION}>{t('accounts.explanation')}</p>
      <p className={WINDOW_CAPTION}>{t('auth.explanation')}</p>
    </div>
  )
}
