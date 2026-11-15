import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ModalWindow, type WindowSize } from '@/components/ModalWindow'
import { creatablesFor, type NewDocumentAsk, type NewKind } from '@/features/document/creatable'
import { act } from '@/core/actions/registry'
import { useKnownProjects } from '@/project/useKnownProjects'
import { useProjectStore } from '@/stores/project'
import { NewDocumentForm } from './NewDocumentForm'
import { NewDocumentKinds } from './NewDocumentKinds'
import { NewDocumentNoProject } from './NewDocumentNoProject'

/** ADS's `windows.ts` for this window: 860 × 680, down to 720 × 520. */
const NEW_DOCUMENT_SIZE: WindowSize = { width: 860, height: 680, minWidth: 720, minHeight: 520 }

type NewDocumentWindowProps = {
  ask: NewDocumentAsk
  onClose: () => void
}

/**
 * What to make, what to call it, what it opens on and where it goes — ADS's one window for
 * everything new: the rail's « + », File › New…, New project…, New file ▸ and the Content
 * Browser's « + » all open it, each on its own section.
 *
 * The ways into a project act here, where ADS answers them to its studio: the page is the studio,
 * and a project opened from this pane leaves the window standing on the form it was asked for.
 */
export function NewDocumentWindow({ ask, onClose }: NewDocumentWindowProps) {
  const { t } = useTranslation()
  const project = useProjectStore(state => state.project)
  const known = useKnownProjects()
  const creatables = creatablesFor(ask.surface, project?.modules)
  // Landing on the likeliest row rather than on a prompt: the caller either named a kind, or the
  // surface it came from puts one first. An empty pane would be a click for everybody. A kind of a
  // module the project switched off is not landed on: it is not offered either.
  const asked = ask.kind === 'project' || creatables.some(one => one === ask.kind) ? ask.kind : null
  const [kind, setKind] = useState<NewKind>(asked ?? creatables[0] ?? 'project')

  const body =
    kind === 'project' || project ? (
      <div className="flex h-full flex-col">
        <h2 className="mb-4 text-base font-semibold">{t(`documents.newByKind.${kind}`)}</h2>
        {/* Remounted per kind: the suggested name and the starting folder are read once, and
            reconciling them would leave a name typed for another kind in the field. */}
        <NewDocumentForm
          key={kind}
          kind={kind}
          picked={ask.picked}
          projectName={project?.name ?? ''}
          onCancel={onClose}
          onMade={onClose}
        />
      </div>
    ) : (
      <NewDocumentNoProject
        recent={known.projects ?? []}
        onNewProject={() => setKind('project')}
        onOpenProject={() => act('project.openFolder')}
        onOpenRecent={id => act('project.open', { id })}
      />
    )

  return (
    <ModalWindow
      title={t('documents.new')}
      size={NEW_DOCUMENT_SIZE}
      onClose={onClose}
      navLabel={t('documents.newKinds')}
      nav={
        <NewDocumentKinds
          creatables={creatables}
          selected={kind}
          hasProject={project !== null}
          onSelect={setKind}
          onNewProject={() => setKind('project')}
        />
      }
    >
      {body}
    </ModalWindow>
  )
}
