import { useTranslation } from 'react-i18next'
import { WindowButton } from '@/components/WindowButton'
import { HINT_TOP } from '@/helpers/tooltip'
import { Dialog } from '@/features/shell/Dialog'
import type { ZipInto } from '@/features/shell/dialogStore'

/**
 * A project zip brought in while a project is open: opened as a project of its own, or laid into
 * the open one (`project.importZip`'s `into`). Escape and Cancel bring nothing in.
 */
export function ZipImportDialog({
  name,
  onAnswer,
}: {
  name: string
  onAnswer: (into: ZipInto | null) => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog
      title={t('content.zipProject.title')}
      onClose={() => onAnswer(null)}
      actions={
        <>
          <WindowButton
            size="dialog"
            variant="secondary"
            className="me-auto"
            onClick={() => onAnswer(null)}
          >
            {t('common.cancel')}
          </WindowButton>
          <WindowButton
            size="dialog"
            variant="secondary"
            {...HINT_TOP(t('content.zipProject.newProjectHint'))}
            onClick={() => onAnswer('new')}
          >
            {t('content.zipProject.newProject')}
          </WindowButton>
          <WindowButton
            size="dialog"
            autoFocus
            {...HINT_TOP(t('content.zipProject.intoOpenHint'))}
            onClick={() => onAnswer('open')}
          >
            {t('content.zipProject.intoOpen')}
          </WindowButton>
        </>
      }
    >
      {t('content.zipProject.message', { name })}
    </Dialog>
  )
}
