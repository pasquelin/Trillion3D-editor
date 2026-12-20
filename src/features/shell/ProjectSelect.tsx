import {
  mdiFolderMultipleOutline,
  mdiFolderOpenOutline,
  mdiFolderOutline,
  mdiFolderPlusOutline,
  mdiFolderRemoveOutline,
} from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { MenuRow } from '@/components/MenuRow'
import { Separator } from '@/components/Separator'
import { TitleBarSelect } from '@/components/TitleBarSelect'
import { UiIcon } from '@/components/UiIcon'
import { createDocumentOfKind } from '@/features/document/newDocument'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { useKnownProjects } from '@/project/useKnownProjects'
import { useProjectStore } from '@/stores/project'
import { canPickFolder } from '@/vfs/handleFs'
import { act } from '@/core/actions/registry'
import { COMMANDS } from './commands'
import { useEditorHeld } from './editorHeld'

/**
 * Which project the editor has open, and the way into another one — ADS's title-bar select, for
 * the header's right end.
 *
 * ONE project is open at a time, and opening another closes the first. So the menu lists every
 * project this browser knows rather than what is open now: the ticked row IS the open one, and
 * every other row is a switch.
 *
 * Ordered by creation, the same key the project browser uses. One list must not be read in two
 * orders — and the order of the last opening reshuffles on every opening, which in a MENU means
 * the row under the pointer is not the row that was aimed at.
 */
export function ProjectSelect() {
  const { t } = useTranslation()

  const record = useProjectStore(state => state.record)
  const known = useProjectStore(state => state.known)
  const { projects, reload } = useKnownProjects()
  const recent = projects ?? []
  // A folder of the disk is the only project the list cannot hold, and only Chrome and Edge
  // open one: elsewhere the row would promise a picker that never comes.
  const opensFolders = canPickFolder()
  const starting = useEditorHeld() === 'starting'

  // Nothing until the last project has been reopened or found missing, as the panels wait for
  // the same answer: drawn straight away, the chrome states « no project open » to everyone who
  // has one, and a screen reader reads that statement out before it is taken back.
  if (!known) return null

  const name = record ? record.name : t('project.none')

  return (
    <TitleBarSelect
      leading={<UiIcon path={mdiFolderOutline} size={12} className="shrink-0" />}
      label={name}
      // The name CONTAINS what the eye reads (WCAG 2.5.3): the visible text is the project, and
      // a name of "Project" alone would answer to a word nowhere on the button.
      name={t('project.switch', { name })}
      hint={t('project.switchHint')}
      // The projects, plus the ways to one that is not among them, plus the row that acts on the
      // OPEN one, plus the window that manages them all. Never fewer than two, so this button
      // always has a menu — which is why it hands `TitleBarSelect` no `onAct`.
      rowCount={recent.length + (record ? 1 : 0) + (opensFolders ? 3 : 2)}
      width="max-w-52"
      unavailable={starting ? t('editorStart.heldStarting') : undefined}
      // Read again at each opening: another tab of this browser may have made one since.
      onOpen={reload}
      rows={close => (
        <>
          {recent.map(entry => {
            const current = entry.id === record?.id
            return (
              <MenuRow
                key={entry.id}
                label={entry.name}
                icon={mdiFolderOutline}
                checked={current}
                tick="one-of"
                // The open one is a no-op, so it must not be the row that promises to close what
                // is open and take its place.
                tip={HINT_RIGHT(t(current ? 'project.currentHint' : 'project.useHint'))}
                onSelect={() => {
                  close()
                  if (!current) act('project.open', { id: entry.id }, 'menu')
                }}
              />
            )
          })}

          {recent.length > 0 && <Separator orientation="horizontal" className="self-center" />}

          {/* Between the two groups because it belongs to neither: every row above SWITCHES the
              open project and every row below reaches another, where this one leaves it. */}
          {record !== null && (
            <>
              <MenuRow
                label={t('project.close')}
                icon={mdiFolderRemoveOutline}
                tip={HINT_RIGHT(t('project.closeHint'))}
                onSelect={() => {
                  close()
                  COMMANDS.closeProject()
                }}
              />
              <Separator orientation="horizontal" className="self-center" />
            </>
          )}

          <MenuRow
            label={t('project.create')}
            icon={mdiFolderPlusOutline}
            tip={HINT_RIGHT(t('project.newHint'))}
            onSelect={() => {
              close()
              void createDocumentOfKind('project')
            }}
          />
          {opensFolders && (
            <MenuRow
              label={t('project.open')}
              icon={mdiFolderOpenOutline}
              tip={HINT_RIGHT(t('project.openHint'))}
              onSelect={() => {
                close()
                act('project.openFolder', {}, 'menu')
              }}
            />
          )}
          {/* Last, because it is no project of its own: the window where the rows above are
              renamed, forgotten or deleted — File › Open project… opens the same one. */}
          <MenuRow
            label={t('project.manage')}
            icon={mdiFolderMultipleOutline}
            tip={HINT_RIGHT(t('project.manageHint'))}
            onSelect={() => {
              close()
              COMMANDS.openProject()
            }}
          />
        </>
      )}
    />
  )
}
