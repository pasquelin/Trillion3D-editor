import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { isUnder } from '@shared/domain/folder'
import { Button } from '@/components/Button'
import { FolderPicker } from '@/components/FolderPicker/FolderPicker'
import { wentAhead } from '@/features/shell/Document/unsavedDocuments'
import { creationOf, kindFacts, type NewKind } from '@/features/document/creatable'
import {
  checkDocumentName,
  DOCUMENT_NAME_REFUSALS,
  freeDocumentName,
  untitledDocumentName,
} from '@/features/document/documentNames'
import { entryOf } from '@/features/library/libraryCatalog'
import { proposedName } from '@/features/library/libraryMaking'
import { runAction } from '@/core/actions/registry'
import { isComposing } from '@/helpers/composition'
import { HINT_TOP } from '@/helpers/tooltip'
import type { NewProject } from '@/project/projects'
import { roleFolderOf } from '@/project/roleFolders'
import { fileNamesIn } from '@/services/projectFolders'
import { NewDocumentNameField } from './NewDocumentNameField'
import { scenePathOf, useLevelStore } from '@/stores/level'
import { NewDocumentSceneField, shownLink, type NewSequenceLink } from './NewDocumentSceneField'
import { NewDocumentStorageField } from './NewDocumentStorageField'
import { NewDocumentTemplateField } from './NewDocumentTemplateField'

/** One array for a project, which is checked against no folder, so the field is not re-run. */
const NOTHING_TAKEN: readonly string[] = []

type NewDocumentFormProps = {
  kind: NewKind
  /** The folder the Content Browser pointed at, or `null` to open on its role's folder. */
  picked: string | null
  /** The open project's name, which heads the folder picker's first column. */
  projectName: string
  onCancel: () => void
  /** The action ran and the document (or the project) is open: the window can go. */
  onMade: () => void
}

/**
 * What a document is called, what it opens on, and where it goes — or, for a project, where the
 * browser keeps it. Mounted under a `key` of its kind, so picking another remounts rather than
 * reconciles — which is what leaves it one effect.
 *
 * It never writes a file itself: every kind ends in its action (`creationOf`) with the starting
 * point in the input, the very call an agent makes.
 */
export function NewDocumentForm({
  kind,
  picked,
  projectName,
  onCancel,
  onMade,
}: NewDocumentFormProps) {
  const { t } = useTranslation()
  const facts = kind === 'project' ? null : kindFacts(kind)

  // The picker's columns start at the project root; it stands on the role's folder, wherever
  // its marker put it.
  const [folder, setFolder] = useState(() => {
    if (!facts) return picked ?? ''
    const home = roleFolderOf(facts.role)
    // A kind known by its folder does not open where it would read as something else.
    const refused = facts.staysInRole && picked !== home && !isUnder(picked ?? '', home)
    return picked === null || refused ? home : picked
  })
  const [taken, setTaken] = useState<readonly string[] | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  // Once typed in, the name is the author's: a template picked later leaves it alone.
  const [typed, setTyped] = useState(false)
  const [start, setStart] = useState(() => creationOf(kind).start)
  const [storage, setStorage] = useState<NewProject['storage']>('opfs')
  // The scene open, whichever it is when the sequence is made, until none is picked.
  const [link, setLink] = useState<NewSequenceLink>('open')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const folderId = useId()
  const refusalId = useId()

  useEffect(() => {
    let live = true
    void (async () => {
      // What the folder holds is what a typed name is refused against, so it is read FIRST: a
      // field open over an empty listing would accept a name the folder already has.
      const files = facts ? await fileNamesIn(folder) : NOTHING_TAKEN
      if (!live) return
      setTaken(files)
      // A kind named by its template opens on that name: its file says what the game reads it as.
      const named = kind !== 'project' && creationOf(kind).namedByTemplate && entryOf(kind, start)
      const first = !facts
        ? t('project.defaultName')
        : named
          ? freeDocumentName(files, proposedName(named), facts.extension)
          : untitledDocumentName(files, t(`documents.kinds.${kind}`), facts.extension)
      // Once: a folder picked later must not overwrite a name already being typed.
      setDraft(current => current ?? first)
    })()
    return () => {
      live = false
    }
    // `start` is left out: read for the first name only, a template picked later names the file.
  }, [facts, folder, kind, t])

  const ready = draft !== null
  useEffect(() => {
    if (!ready) return
    field.current?.focus()
    // And the whole name with it: the field opens on a name that is there to be replaced.
    field.current?.select()
  }, [ready])

  // The folder is still being read. Nothing is drawn rather than a field over a listing that is
  // not there yet — a name refused against the wrong folder is worse than a wait.
  if (draft === null || taken === null) return null

  const refusal = checkDocumentName(draft, facts?.extension ?? '', taken)

  const commit = async (): Promise<void> => {
    if (refusal || busy) return
    setBusy(true)
    setFailed(false)
    const { action, field } = creationOf(kind)
    // A project is no file of a folder: where it lives is the storage it is kept in.
    const where = kind === 'project' ? { storage } : { folder }
    // A sequence works with the scene open unless told none (`levelSequence.create`): told so
    // whenever the field shows none, a scene open with no file yet included.
    const none = shownLink(link, scenePathOf(useLevelStore.getState())) === 'none'
    const scene = kind === 'levelSequence' && none ? { scene: null } : {}
    // A new level or project asks about the unsaved work it replaces; Cancel leaves the window
    // open. A refusal is in the Output Log, in the action's words, and the window stays too.
    const result = await runAction(action, {
      name: draft.trim(),
      [field]: start,
      ...where,
      ...scene,
    })
    setBusy(false)
    if (wentAhead(result)) onMade()
    else if (!result.ok) setFailed(true)
  }

  /**
   * Enter makes the document from anywhere in the form, not from the name field alone. What keeps
   * the key says so itself: a folder row marks the event handled, and a plain BUTTON has its own
   * click — a template tile is neither, `aria-pressed` saying it is a choice.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>): void => {
    if (event.key !== 'Enter' || isComposing(event) || event.defaultPrevented) return

    const target = event.target
    if (target instanceof HTMLButtonElement && !target.hasAttribute('aria-pressed')) return

    event.preventDefault()
    void commit()
  }

  const actions = (
    <>
      <Button className="shrink-0" onClick={onCancel}>
        {t('documents.cancel')}
      </Button>
      <Button
        type="submit"
        variant="primary"
        className="shrink-0"
        disabled={refusal !== null || busy}
        {...(refusal
          ? HINT_TOP(t(DOCUMENT_NAME_REFUSALS[refusal]))
          : busy
            ? HINT_TOP(t('documents.creating'))
            : undefined)}
      >
        {t('documents.create')}
      </Button>
    </>
  )

  return (
    <form
      // The name at the top, the browser taking the slack, the buttons at the bottom edge
      // wherever that edge is.
      className="flex min-h-0 flex-1 flex-col gap-3"
      onKeyDown={onKeyDown}
      onSubmit={event => {
        event.preventDefault()
        void commit()
      }}
    >
      <NewDocumentNameField
        ref={field}
        extension={facts?.extension ?? null}
        value={draft}
        onChange={next => {
          setTyped(true)
          setDraft(next)
        }}
        refusalId={refusal ? refusalId : null}
      />

      {refusal && (
        <p id={refusalId} role="alert" className="text-warning m-0 text-xs">
          {t(DOCUMENT_NAME_REFUSALS[refusal])}
        </p>
      )}

      {/* Under the name and above the folder, which is the order the questions come in: what it
          is called, what it holds, where it goes. */}
      <NewDocumentTemplateField
        kind={kind}
        value={start}
        onChange={entry => {
          setStart(entry.id)
          if (!typed) setDraft(freeDocumentName(taken, proposedName(entry), facts?.extension ?? ''))
        }}
      />

      {kind === 'levelSequence' && <NewDocumentSceneField value={link} onChange={setLink} />}

      {failed && (
        <p role="alert" className="text-warning m-0 text-xs">
          {t('documents.createFailed')}
        </p>
      )}

      {facts ? (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5">
          <span id={folderId} className="text-muted text-xs">
            {t('documents.folderField')}
          </span>
          <FolderPicker
            value={folder}
            onChange={setFolder}
            rootName={projectName}
            labels={{
              columns: t('documents.folderField'),
              empty: t('documents.folderEmpty'),
              newFolder: t('documents.newFolder'),
              newFolderName: t('documents.newFolderName'),
              newFolderLabel: t('documents.newFolderLabel'),
              create: t('documents.create'),
              cancel: t('documents.cancel'),
              folderTaken: t('documents.folderTaken'),
              folderFailed: t('documents.folderFailed'),
            }}
            // Handed to the picker rather than drawn under it: the three buttons belong on one
            // line, and only the picker knows when its own field has taken that line over.
            actions={actions}
          />
        </div>
      ) : (
        <>
          {/* A project is no file of a folder: where it lives is the storage it is kept in. */}
          <NewDocumentStorageField value={storage} onChange={setStorage} />
          <div className="mt-auto flex items-center justify-end gap-2">{actions}</div>
        </>
      )}
    </form>
  )
}
