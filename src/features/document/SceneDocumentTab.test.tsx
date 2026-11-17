// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DetailsPanel } from '@/features/gui/GuiPanels'
import { avatarScenes } from '@/features/avatar/avatarScene'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import { createActor } from '@/model/factory'
import { avatarFileOf, avatarText } from '@/model/avatar'
import { closeLevelDocuments } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { cleanup, render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { SceneDocumentTab } from './SceneDocumentTab'

// The engine's view is no part of what the tab decides: it stands for the document it shows.
vi.mock('@/features/viewport/LevelDocument', () => ({
  SceneView: ({ document }: { document: string }) => <div data-testid="view">{document}</div>,
}))

const HERO = 'Avatars/Hero.avatar.json'
const hero = (name: string) => avatarText(avatarFileOf(name, [createActor('group')]))
let fs: FileSystem

beforeEach(() => {
  fs = memoryFileSystem({ [HERO]: hero('Hero') })
  useProjectStore.setState({ fs })
})

afterEach(() => {
  // The tab gone first: still drawn, it would ask for its document again.
  cleanup()
  avatarScenes.close(HERO)
  closeLevelDocuments()
  useProjectStore.setState({ fs: null })
})

describe('the tab of a file opened as a level document', () => {
  it('shows its scene once read', async () => {
    render(<SceneDocumentTab scene={avatarScenes} path={HERO} />)

    const view = await waitFor(() => screen.getByTestId('view'))
    expect(view.textContent).toBe(`avatar:${HERO}`)
  })

  // Another tab of the browser saved it: read again in place, its view never torn down.
  it('keeps its view while its file is read again', async () => {
    render(<SceneDocumentTab scene={avatarScenes} path={HERO} />)
    const view = await waitFor(() => screen.getByTestId('view'))

    await fs.write(HERO, hero('Hero 2'))
    await avatarScenes.reread(HERO)

    expect(screen.getByTestId('view')).toBe(view)
  })

  // Written from outside into what it cannot read: the tab says so, then shows it once fixed.
  it('says it could not be opened once its file turned unreadable, and shows it fixed', async () => {
    render(<SceneDocumentTab scene={avatarScenes} path={HERO} />)
    await waitFor(() => screen.getByTestId('view'))

    await fs.write(HERO, '{ not json')
    await avatarScenes.reread(HERO).catch(() => undefined)
    expect(await screen.findByText(i18n.t('documents.avatar.notOpened'))).toBeTruthy()
    expect(screen.queryByTestId('view')).toBeNull()

    await fs.write(HERO, hero('Hero'))
    await avatarScenes.reread(HERO)
    await waitFor(() => screen.getByTestId('view'))
  })

  // Its reread failed in front of the tab: seen there, it is not read a second time, nor logged.
  it('reads it no second time once a reread failed in front of it', async () => {
    render(<SceneDocumentTab scene={avatarScenes} path={HERO} />)
    await waitFor(() => screen.getByTestId('view'))
    await fs.write(HERO, '{ not json')
    const read = vi.spyOn(fs, 'read')

    await avatarScenes.reread(HERO).catch(() => undefined)
    expect(await screen.findByText(i18n.t('documents.avatar.notOpened'))).toBeTruthy()
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(read).toHaveBeenCalledTimes(1)
  })
})

describe('a tab opened on a file refused before it came', () => {
  // An agent's open failed with no tab; the file was fixed without a word since.
  it('reads it once more, and shows it fixed', async () => {
    await fs.write(HERO, '{ not json')
    await avatarScenes.open(HERO).catch(() => undefined)
    await fs.write(HERO, hero('Hero'))
    render(<SceneDocumentTab scene={avatarScenes} path={HERO} />)

    await waitFor(() => screen.getByTestId('view'))
  })
})

describe('a tab on a file it could not read', () => {
  // Coming back to the tab is no new failure: the log gets no copy of the same error.
  it('reads it no more as it comes back', async () => {
    await fs.write(HERO, '{ not json')
    const read = vi.spyOn(fs, 'read')
    render(<SceneDocumentTab scene={avatarScenes} path={HERO} />)
    expect(await screen.findByText(i18n.t('documents.avatar.notOpened'))).toBeTruthy()
    const reads = read.mock.calls.length
    cleanup()

    render(<SceneDocumentTab scene={avatarScenes} path={HERO} />)
    expect(await screen.findByText(i18n.t('documents.avatar.notOpened'))).toBeTruthy()
    expect(read.mock.calls.length).toBe(reads)
  })
})

describe('the panels beside its tab', () => {
  // Refused from the first: the Details say what its tab says, not that it is still read.
  it('say its file could not be opened, as its tab does', async () => {
    await fs.write(HERO, '{ not json')
    useFrontDocument.setState({ id: documentId('avatar', HERO) })
    await avatarScenes.open(HERO).catch(() => undefined)
    render(<DetailsPanel />)

    expect(await screen.findByText(i18n.t('documents.avatar.notOpened'))).toBeTruthy()
    expect(screen.queryByText(i18n.t('documents.avatar.reading'))).toBeNull()
    useFrontDocument.setState({ id: null })
  })
})
