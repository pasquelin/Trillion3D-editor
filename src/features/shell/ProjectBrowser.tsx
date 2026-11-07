import { useTranslation } from 'react-i18next'
import { ModalWindow, type WindowSize } from '@/components/ModalWindow'
import { Projects } from '@/features/project/components/Project/Projects'

/** The « Nouveau document » window's size, whose shelf this window first laid: 860 × 680. */
const PROJECT_BROWSER_SIZE: WindowSize = {
  width: 860,
  height: 680,
  minWidth: 720,
  minHeight: 520,
}

/**
 * File › Open project… and the header's « Manage projects… »: ADS's Projects panel, in a window
 * of its own because the web has no home screen to hold it. It stays open after an opening, as
 * the panel stays beside the project it opened: the first click of a double-click would otherwise
 * close it before the rename it starts.
 */
export function ProjectBrowser({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <ModalWindow
      title={t('project.browserTitle')}
      size={PROJECT_BROWSER_SIZE}
      content="panels"
      onClose={onClose}
    >
      <Projects />
    </ModalWindow>
  )
}
