import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { showSettings } from './dialogStore'

/** The way to the API keys, for an empty panel a key would fill or a refused key leaves empty. */
export function useConfigureKeys() {
  const { t } = useTranslation()
  return {
    label: t('auth.configure'),
    hint: t('auth.configureHint'),
    onClick: () => void showSettings('account'),
  }
}

/**
 * What a panel shows when no API key is set, and the way to set it — ported from AI Desktop
 * Studio. Written once: a panel that only says what is missing leaves the user hunting for the
 * settings window.
 */
export function MissingCredentials({ icon, message }: { icon: string; message?: string }) {
  const { t } = useTranslation()
  const configure = useConfigureKeys()
  return (
    <EmptyState
      icon={icon}
      // The panel's own sentence where it has one: what a key would show there.
      message={message ?? t('generation.noCredentials')}
      action={configure}
    />
  )
}
