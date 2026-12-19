import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { useProjectStore as useProject } from '@/stores/project'
// The editor's two ways to a project: its project browser, on « recent » or on « new ».
import { COMMANDS } from './commands'

export type NoProjectProps = {
  icon: string
  /** Why THIS panel needs one. */
  message: string
  /**
   * Offers the two ways to a project: the centre's start screen alone. A panel beside it says
   * only why it is empty — a second pair of the same buttons asks the same question twice. The
   * start screen draws it only once `editorHeld` says there is no project, the reopening stuck
   * included (`shownEarly`, said in `message`): it draws then, known or not.
   */
  offers?: boolean
}

/**
 * What a panel shows when it needs a project and there is none — and, on the start screen alone,
 * the two ways to get one (`offers`): every panel saying them asked the same question twice.
 *
 * **It never draws before the main process has answered.** `project` starts `null` and means
 * "not asked yet" until `known` turns — and the studio reopens the last project on launch, so a
 * panel that took the initial `null` for an answer offers to create a project to someone who
 * already has one, for as long as the reopening takes.
 */
export function NoProject({ icon, message, offers = false }: NoProjectProps) {
  const { t } = useTranslation()
  const known = useProject(state => state.known) || offers

  return (
    <EmptyState
      icon={icon}
      message={known ? message : t('collection.loading')}
      {...(known && offers
        ? {
            action: {
              label: t('project.open'),
              hint: t('project.openHint'),
              onClick: COMMANDS.openProject,
            },
            secondary: {
              label: t('project.create'),
              hint: t('project.newHint'),
              onClick: COMMANDS.newProject,
            },
          }
        : {})}
    />
  )
}
