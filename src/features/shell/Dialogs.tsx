import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/Input'
import { WindowButton } from '@/components/WindowButton'
import { WINDOW_CAPTION } from '@/components/windowStyles'
import { HINT_TOP } from '@/helpers/tooltip'
import { trillion3d, version } from '../../../package.json'
import { Dialog } from './Dialog'
import { settle, useDialogStore, type CloseChoice, type DialogRequest } from './dialogStore'
import { ProjectBrowser } from './ProjectBrowser'

/**
 * Split off as ADS's `main.tsx` splits them: windows opened on purpose and rarely, whose code
 * (the settings' registry, sections and search; every shipped licence) would otherwise sit in the
 * chunk the first screen waits for.
 */
const SettingsWindow = lazy(async () => ({
  default: (await import('@/features/settings/SettingsWindow/SettingsWindow')).SettingsWindow,
}))
const LicencesWindow = lazy(async () => ({
  default: (await import('./LicencesWindow')).LicencesWindow,
}))
const NewDocumentWindow = lazy(async () => ({
  default: (await import('@/features/document/NewDocument/NewDocumentWindow')).NewDocumentWindow,
}))
const LibraryWindow = lazy(async () => ({
  default: (await import('@/features/library/LibraryWindow')).LibraryWindow,
}))
const FileInfoWindow = lazy(async () => ({
  default: (await import('@/features/content/FileInfoWindow/FileInfoWindow')).FileInfoWindow,
}))
const CharacterAnimationWindow = lazy(async () => ({
  default: (await import('@/features/character/components/CharacterAnimationWindow'))
    .CharacterAnimationWindow,
}))
const BulkRenameDialog = lazy(async () => ({
  default: (await import('@/features/content/BulkRenameDialog')).BulkRenameDialog,
}))
const ZipImportDialog = lazy(async () => ({
  default: (await import('@/features/content/ZipImportDialog')).ZipImportDialog,
}))
const ExtendDialog = lazy(async () => ({
  default: (await import('@/features/image/components/ExtendDialog')).ExtendDialog,
}))

/**
 * Every window and question open, oldest first. The whole stack rather than its top: a question
 * asked over a window must not unmount it, or the window's section, search and scroll go with it.
 * One host and one layer for all of them, so the order of the page is the order of the stack.
 */
export function Dialogs() {
  const stack = useDialogStore(state => state.stack)
  return stack.map(request => (
    <Suspense key={request.id} fallback={null}>
      <DialogFor request={request} />
    </Suspense>
  ))
}

function DialogFor({ request }: { request: DialogRequest }) {
  switch (request.kind) {
    case 'text':
      return <TextDialog request={request} />
    case 'confirm':
      return <ConfirmDialog request={request} />
    case 'choice':
      return <ChoiceDialog request={request} />
    case 'newDocument':
      return <NewDocumentWindow ask={request.ask} onClose={() => settle(request)} />
    case 'library':
      return (
        <LibraryWindow
          kind={request.of}
          value={request.value}
          onClose={entry => settle(request, entry)}
        />
      )
    case 'projects':
      return <ProjectBrowser onClose={() => settle(request)} />
    case 'settings':
      return (
        <SettingsWindow
          section={request.section}
          asked={request.asked}
          onClose={() => settle(request)}
        />
      )
    case 'licences':
      return <LicencesWindow onClose={() => settle(request)} />
    case 'fileInfo':
      return <FileInfoWindow path={request.path} onClose={() => settle(request)} />
    case 'characterAnimation':
      return <CharacterAnimationWindow path={request.path} onClose={() => settle(request)} />
    case 'bulkRename':
      return <BulkRenameDialog paths={request.paths} onClose={() => settle(request)} />
    case 'zipImport':
      return <ZipImportDialog name={request.name} onAnswer={into => settle(request, into)} />
    case 'aiExtend':
      return <ExtendDialog path={request.path} onAnswer={margins => settle(request, margins)} />
    case 'about':
      return <AboutDialog request={request} />
  }
}

function TextDialog({ request }: { request: Extract<DialogRequest, { kind: 'text' }> }) {
  const { t } = useTranslation()
  const [value, setValue] = useState(request.initial)
  const finish = (answer: string | null) => settle(request, answer)
  return (
    <Dialog
      title={request.title}
      onClose={() => finish(null)}
      actions={
        <>
          <WindowButton size="dialog" variant="secondary" onClick={() => finish(null)}>
            {t('common.cancel')}
          </WindowButton>
          <WindowButton
            size="dialog"
            disabled={!value.trim()}
            {...(value.trim() ? undefined : HINT_TOP(t('common.nameFirst')))}
            onClick={() => finish(value.trim())}
          >
            {request.confirm || t('common.ok')}
          </WindowButton>
        </>
      }
    >
      <label className="flex flex-col gap-1.5">
        <span className={WINDOW_CAPTION}>{request.label}</span>
        <Input
          autoFocus
          value={value}
          onChange={event => setValue(event.target.value)}
          onFocus={event => event.target.select()}
          onKeyDown={event => {
            if (event.key === 'Enter' && value.trim()) finish(value.trim())
          }}
        />
      </label>
    </Dialog>
  )
}

/**
 * A yes or no. Cancel is the default, as AI Desktop Studio's own questions have it: a stray
 * Return must give the safe answer, never the one that deletes.
 */
function ConfirmDialog({ request }: { request: Extract<DialogRequest, { kind: 'confirm' }> }) {
  const { t } = useTranslation()
  const finish = (answer: boolean) => settle(request, answer)
  return (
    <Dialog
      title={request.title}
      onClose={() => finish(false)}
      actions={
        <>
          <WindowButton size="dialog" variant="secondary" autoFocus onClick={() => finish(false)}>
            {t('common.cancel')}
          </WindowButton>
          <WindowButton
            size="dialog"
            variant={request.danger ? 'danger' : 'primary'}
            onClick={() => finish(true)}
          >
            {request.confirm || t('common.ok')}
          </WindowButton>
        </>
      }
    >
      {request.message}
    </Dialog>
  )
}

/**
 * Save, Don't save or Cancel, in ADS's order and wording. Save is the default, as there: it is the
 * answer that loses nothing. Escape is Cancel, never consent to throwing work away.
 */
function ChoiceDialog({ request }: { request: Extract<DialogRequest, { kind: 'choice' }> }) {
  const { t } = useTranslation()
  const finish = (answer: CloseChoice) => settle(request, answer)
  return (
    <Dialog
      title={request.title}
      onClose={() => finish('cancel')}
      actions={
        <>
          <WindowButton
            size="dialog"
            variant="quiet"
            className="me-auto"
            onClick={() => finish('discard')}
          >
            {request.labels?.discard ?? t('documents.dontSave')}
          </WindowButton>
          <WindowButton size="dialog" variant="secondary" onClick={() => finish('cancel')}>
            {t('documents.cancel')}
          </WindowButton>
          <WindowButton size="dialog" autoFocus onClick={() => finish('save')}>
            {request.labels?.save ?? t('documents.save')}
          </WindowButton>
        </>
      }
    >
      {request.message}
    </Dialog>
  )
}

/** A name, not a word of the interface: the same in every language, as ADS's `APP_NAME`. */
const APP_NAME = 'Trillion3D Editor'

/** The engine is pinned to one commit; its first seven characters name it, as git does. */
const ENGINE_COMMIT = trillion3d.commit.slice(0, 7)

/**
 * What AI Desktop Studio's About panel says — the name, the version, the build and the
 * copyright — with the engine's commit as the build: the editor's own pages carry no commit.
 */
function AboutDialog({ request }: { request: Extract<DialogRequest, { kind: 'about' }> }) {
  const { t } = useTranslation()
  const close = () => settle(request)
  return (
    <Dialog
      title={t('help.about.title')}
      onClose={close}
      actions={
        <WindowButton size="dialog" autoFocus {...HINT_TOP(t('about.closeHint'))} onClick={close}>
          {t('common.close')}
        </WindowButton>
      }
    >
      <div className="flex flex-col gap-2">
        <p>
          <span className="font-semibold">{APP_NAME}</span>{' '}
          <span className={WINDOW_CAPTION}>{t('about.version', { version })}</span>
        </p>
        <p className={WINDOW_CAPTION}>{t('about.engine', { commit: ENGINE_COMMIT })}</p>
        <p>{t('help.about.body')}</p>
        <p className={WINDOW_CAPTION}>{t('about.copyright')}</p>
      </div>
    </Dialog>
  )
}
