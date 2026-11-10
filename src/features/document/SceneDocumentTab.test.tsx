// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pawnScenes } from '@/features/pawn/pawnScene'
import { i18n } from '@/i18n/i18n'
import { createActor } from '@/model/factory'
import { pawnFileOf, pawnText } from '@/model/pawn'
import { closeLevelDocuments } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { SceneDocumentTab } from './SceneDocumentTab'

// The engine's view is no part of what the tab decides: it stands for the document it shows.
vi.mock('@/features/viewport/LevelDocument', () => ({
  SceneView: ({ document }: { document: string }) => <div data-testid="view">{document}</div>,
}))

const HERO = 'Pawns/Hero.pawn.json'
let fs: FileSystem

beforeEach(() => {
  fs = memoryFileSystem({ [HERO]: pawnText(pawnFileOf('Hero', [createActor('group')])) })
  useProjectStore.setState({ fs })
})

afterEach(() => {
  closeLevelDocuments()
  useProjectStore.setState({ fs: null })
})

describe('the tab of a file opened as a level document', () => {
  it('shows its scene once read', async () => {
    render(<SceneDocumentTab scene={pawnScenes} path={HERO} />)

    const view = await waitFor(() => screen.getByTestId('view'))
    expect(view.textContent).toBe(`pawn:${HERO}`)
  })

  // Written from outside into what it cannot read: the tab says so, never a view of nothing.
  it('says it could not be opened once its file changed into what it cannot read', async () => {
    render(<SceneDocumentTab scene={pawnScenes} path={HERO} />)
    await waitFor(() => screen.getByTestId('view'))

    await fs.write(HERO, '{ not json')
    await pawnScenes.reread(HERO).catch(() => undefined)

    await waitFor(() => expect(screen.queryByTestId('view')).toBeNull())
    expect(await screen.findByText(i18n.t('documents.pawn.notOpened'))).toBeTruthy()
  })
})
