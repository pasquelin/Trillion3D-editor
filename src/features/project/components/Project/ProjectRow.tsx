import { mdiDotsHorizontal, mdiFolderOutline } from '@mdi/js'
import { memo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useContextMenu } from '@/hooks/useContextMenu'
import { ContextMenu } from '@/components/ContextMenu'
import { MenuButton } from '@/components/MenuButton'
import { Row } from '@/components/Row'
import { TIP_LEFT } from '@/helpers/tooltip'
import { timeAgo } from '@/helpers/relativeTime'
import { InlineRename } from '@/components/InlineRename'
import { ROW_LINE } from '@/components/styles'
import { renderMenuRows } from '@/components/menuRows'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { projectMenuRows } from './projectMenuRows'

export type ProjectRowProps = {
  project: ProjectRecord
  /**
   * Asks for the field, naming the row it should open on. Absent leaves the menu row refused
   * rather than dead. The id travels as an argument, not in a closure: the panel builds this
   * once, and a handler rebuilt per render would memoise this row against nothing.
   */
  onRenameStart?: (id: string) => void
  /**
   * Fired with the new name, or with the old one when the edit was abandoned. **Its presence is
   * what puts this row into its field**: the panel hands it to the one row being renamed only.
   */
  onRenameCommit?: (project: ProjectRecord, name: string) => void
}

/**
 * One known project: its name, where it lives, and its menu — ADS's row.
 *
 * The subtitle is WHERE, as ADS's is the path: the browser shows no path, so it says « browser »
 * or « disk » and the folder's own name, which is what tells two « Test » apart. The date rides in
 * the tooltip, as in ADS.
 *
 * The menu is held per row rather than by the panel: lifted, opening one row's menu re-rendered
 * every other row. The RENAME is the panel's: the double-click that starts it lands on the cell.
 */
export const ProjectRow = memo(function ProjectRow({
  project,
  onRenameStart,
  onRenameCommit,
}: ProjectRowProps) {
  const { t, i18n } = useTranslation()
  const menu = useContextMenu()
  const current = useProjectStore(state => state.record?.id === project.id)

  // Where the row's own identity joins the panel's handlers: bound HERE and not in `renderRow`,
  // which runs on every render of the collection and would hand this row a new prop each time.
  const startRename = useCallback(() => onRenameStart?.(project.id), [onRenameStart, project.id])
  const commitRename = useCallback(
    (name: string) => onRenameCommit?.(project, name),
    [onRenameCommit, project],
  )
  const rows = projectMenuRows(t, project, current, onRenameStart && startRename)

  const when = timeAgo(new Date(project.opened).toISOString(), i18n.language)
  const storage = t(project.storage === 'opfs' ? 'project.inBrowser' : 'project.onDisk')
  const where = project.handle ? `${storage} · ${project.handle.name}` : storage

  if (onRenameCommit)
    return (
      // Both handlers stopped: this list opens a project on a SINGLE click, so a click landing in
      // the field would replace the open project while a name was being typed.
      <span
        className={ROW_LINE}
        onPointerDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}
        onDoubleClick={event => event.stopPropagation()}
      >
        <InlineRename
          value={project.name}
          label={t('home.projects.rename')}
          onCommit={commitRename}
        />
      </span>
    )

  return (
    <div
      className="h-full min-w-0"
      onContextMenu={menu.open}
      // The gesture every file manager renames with. Caught here rather than through the
      // collection's `onActivate`, which is also what Enter fires: Enter opens, as in every list.
      // The single click underneath still opens, and on the open row it does nothing.
      onDoubleClick={startRename}
    >
      <Row
        icon={mdiFolderOutline}
        title={project.name}
        subtitle={where}
        hint={when ? t('home.projects.rowHint', { path: where, when }) : where}
        actions={
          // Both handlers stopped: a press on the menu would open the very project it offers to
          // forget.
          <span
            className="flex shrink-0 items-center"
            onPointerDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}
          >
            <MenuButton
              icon={mdiDotsHorizontal}
              label={t('home.projects.actions')}
              description={t('home.projects.actionsHint')}
              tooltip={TIP_LEFT}
              variant="header"
              rowCount={rows.length}
              opensOnClick
              rows={close => renderMenuRows(rows, close)}
            />
          </span>
        }
      />
      {/* The date lives in the tooltip otherwise, and a tooltip is hover-only. */}
      {when && <span className="sr-only">{t('home.projects.openedAt', { when })}</span>}
      {menu.at && (
        <ContextMenu at={menu.at} onClose={menu.close}>
          {renderMenuRows(rows, menu.close)}
        </ContextMenu>
      )}
    </div>
  )
})
