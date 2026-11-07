import { mdiFolderOpenOutline } from '@mdi/js'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Collection } from '@/components/Collection/Collection'
import { EmptyState } from '@/components/EmptyState'
import { act } from '@/core/actions/registry'
import { createDocumentOfKind } from '@/features/document/newDocument'
import { useKnownProjects } from '@/project/useKnownProjects'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { canPickFolder } from '@/vfs/handleFs'
import { ProjectRow } from './ProjectRow'

/**
 * Every project this browser knows — ADS's Projects panel, in the window the web gives it.
 *
 * Ordered by CREATION, never by the last opening (`listProjects`): that order moved the row out
 * from under the pointer that had just aimed at it. A click opens, as Enter and Space do; the
 * double-click renames, and is deliberately not `Collection`'s `onActivate` — Enter fires that
 * slot, and would rename a row where every other list opens it.
 */
export function Projects() {
  const { t } = useTranslation()
  const { projects } = useKnownProjects()
  const open = useProjectStore(state => state.record?.id)
  const [renaming, setRenaming] = useState<string | null>(null)

  /**
   * The field is closed first, whatever comes back: `InlineRename` commits the ORIGINAL name when
   * the edit was abandoned, and a write fired for it would stamp the manifest for a gesture that
   * said no. A refusal is said in the Output Log, by `act` — the field is gone by then.
   *
   * Both take the row they act on rather than closing over it, and are held for the panel's
   * lifetime: `renderRow` runs on every render, and a handler built there memoises `ProjectRow`
   * against nothing.
   */
  const startRename = useCallback((id: string) => setRenaming(id), [])
  const commitRename = useCallback((project: ProjectRecord, name: string): void => {
    setRenaming(null)
    if (name !== project.name) act('project.rename', { id: project.id, name })
  }, [])

  // Nothing until the database answers: drawn sooner, the empty state would greet everyone.
  if (!projects) return null

  return (
    <Collection
      label={t('project.browserTitle')}
      items={projects}
      // Two steps of text on every line, which is what asks for the room — not the fill.
      rowHeight="filled"
      // Here selecting IS opening: there is no state beside it for a second colour to stand for.
      selectedIds={open === undefined ? [] : [open]}
      // The open one is not reopened: that would settle its work and reload it for nothing.
      onOpen={project => {
        if (project.id !== open) act('project.open', { id: project.id })
      }}
      renderRow={project => (
        // The commit handler goes to the row being renamed and to no other: its presence is what
        // opens the field.
        <ProjectRow
          project={project}
          onRenameStart={startRename}
          onRenameCommit={renaming === project.id ? commitRename : undefined}
        />
      )}
      // It says what to do rather than that there is nothing: an editor with no project yet is
      // an editor about to have one.
      empty={
        <EmptyState
          icon={mdiFolderOpenOutline}
          message={t('home.projects.none')}
          action={{
            label: t('project.create'),
            hint: t('project.newHint'),
            onClick: () => void createDocumentOfKind('project'),
          }}
          // A folder of the disk is the only project not listed here, and only Chrome and Edge
          // open one: elsewhere the button would promise a picker that never comes.
          secondary={
            canPickFolder()
              ? {
                  label: t('project.open'),
                  hint: t('project.openHint'),
                  onClick: () => act('project.openFolder'),
                }
              : undefined
          }
        />
      }
    />
  )
}
