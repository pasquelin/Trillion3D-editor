import { mdiImageCheckOutline, mdiStopCircleOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { ProgressBar } from '@/components/ProgressBar'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { tipFor } from '@/helpers/tooltip'
import { useTasks } from '@/stores/tasks'
import { useReferenceTask } from './referenceActions'

/**
 * The reference image, at the foot of the tool column: starts it; while it is drawn, says how far
 * it is and stops it.
 */
export function ViewportReference() {
  const { t } = useTranslation()
  const taskId = useReferenceTask(state => state.taskId)
  const row = useTasks(state => (taskId ? state.running[taskId] : undefined))

  if (!row)
    return (
      <ToolButton
        icon={mdiImageCheckOutline}
        label={t('viewport.reference.start')}
        description={t('viewport.reference.startHint')}
        tooltip={tipFor('vertical')}
        acts
        onClick={() => act('viewport.referenceImage', {}, 'ui')}
      />
    )
  return (
    <>
      <ToolButton
        icon={mdiStopCircleOutline}
        label={t('viewport.reference.stop')}
        description={t('viewport.reference.stopHint')}
        tooltip={tipFor('vertical')}
        active
        acts
        onClick={() => act('task.cancelLocalTask', { taskId: row.id }, 'ui')}
      />
      <ProgressBar ratio={row.ratio} label={row.label} className="w-full" />
    </>
  )
}
