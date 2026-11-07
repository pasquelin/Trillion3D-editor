import { useTranslation } from 'react-i18next'
import { Toast } from '@/components/Toast/Toast'
import { ToastStack } from '@/components/Toast/ToastStack'
import { dismissLog, useLogStore } from '@/stores/editor'
import { ActivityListMessage } from './ActivityListMessage'
import { GLYPHS, TONES } from './activityLevels'

/**
 * Failures, said out loud once.
 *
 * Written on the design system rather than on `react-toastify`: a toast is a floating panel of
 * this studio, and a library would bring its own surface, its own radius and its own animation
 * to fight the tokens with — the same reason a dock never holds a DaisyUI control.
 *
 * Never information, but for the end of what a person pressed and waited on (`announce`), which
 * happens out of sight. A toast for every asset imported would train the user to look away from
 * the corner where the failures appear.
 *
 * They do not expire. A toast that faded after four seconds is one a user who was looking at
 * their canvas never saw — and it is dismissing it that marks it read, not waiting.
 */
export function ActivityToasts() {
  const { t } = useTranslation()
  const unread = useLogStore(state => state.unread)

  if (unread.length === 0) return null

  return (
    <ToastStack>
      {unread.map(entry => (
        <Toast
          key={entry.id}
          icon={GLYPHS[entry.level]}
          tone={TONES[entry.level]}
          dismissLabel={t('activity.dismiss')}
          dismissHint={t('activity.dismissHint')}
          onDismiss={() => dismissLog(entry.id)}
        >
          <ActivityListMessage entry={entry} clamp={false} />
        </Toast>
      ))}
    </ToastStack>
  )
}
