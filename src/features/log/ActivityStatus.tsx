import { mdiAlertCircleOutline, mdiHistory } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { StatusFlyout } from '@/components/StatusFlyout'
import { UiIcon } from '@/components/UiIcon'
import { dismissAllLog, useLogStore } from '@/stores/editor'
import { ActivityList } from './ActivityList'

/**
 * The journal, in the status line as well as in its panel.
 *
 * Never silent, unlike the generations: a studio that shows nothing until something breaks
 * leaves the user with nowhere to look BEFORE it does — which is the whole complaint the
 * journal answers.
 */
export function ActivityStatus() {
  const { t } = useTranslation()
  const failures = useLogStore(state => state.failures)

  return (
    <StatusFlyout
      label={t('activity.open')}
      hint={t('activity.openHint')}
      // Opening it IS reading it: the toasts have said their piece by the time one gets here.
      onOpen={dismissAllLog}
      face={
        <>
          <UiIcon path={failures > 0 ? mdiAlertCircleOutline : mdiHistory} size={12} />
          {failures > 0 && (
            <span className="text-danger">{t('activity.failures', { count: failures })}</span>
          )}
        </>
      }
      panel={
        <div className="flex h-80 w-96 flex-col">
          <ActivityList />
        </div>
      }
    />
  )
}
