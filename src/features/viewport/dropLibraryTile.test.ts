import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Viewport } from '@/engine/viewport'
import type { LibraryEntry } from '@/features/library/libraryCatalog'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel } from '@/model/factory'
import { openLevel } from '@/stores/level'
import { dropLibraryTile } from './dropLibraryTile'

const mocks = vi.hoisted(() => ({
  makeFromLibrary: vi.fn(),
  writeLog: vi.fn(),
  act: vi.fn(),
}))

const MATERIAL: LibraryEntry = {
  kind: 'material',
  id: 'rust',
  family: 'metals',
  icon: '',
  caption: 'library.titleOf',
  hint: '',
}
const EFFECT: LibraryEntry = { ...MATERIAL, kind: 'particleSystem', id: 'sparks' }

vi.mock('@/features/library/libraryMaking', () => ({
  carriedTile: (carried: string) => (carried === 'sparks' ? EFFECT : MATERIAL),
  sceneDropOf: (entry: LibraryEntry) => (entry.kind === 'particleSystem' ? 'place' : 'wear'),
  makeFromLibrary: mocks.makeFromLibrary,
  madeAsset: (entry: LibraryEntry) => ({ path: `Made/${entry.id}`, kind: entry.kind }),
}))
vi.mock('@/stores/editor', async importOriginal => ({
  ...(await importOriginal<typeof import('@/stores/editor')>()),
  writeLog: mocks.writeLog,
}))
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act: mocks.act,
}))
// The scene's objects carry their actor's id: here, every hit falls on the box.
vi.mock('@/runtime/build', () => ({ actorIdOf: () => 'box' }))

/** The level the drops fall in, a box in it. */
const openScene = () =>
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [{ ...createActor('mesh'), id: 'box' }],
  })

/** A view that answers where the drop fell, `meanwhile` run while it is asked. */
const viewOf = (meanwhile: () => void = () => undefined): Viewport =>
  // `as`: the drop asks the view what lies under the pointer, and nothing else.
  ({
    sceneryAt: async () => {
      meanwhile()
      return { point: { x: 1, y: 2, z: 3 }, object: {} }
    },
  }) as unknown as Viewport

// `as`: a view whose pick fails, as one torn down under the drop does.
const gone = {
  sceneryAt: async () => {
    throw new Error('The world is disposed')
  },
} as unknown as Viewport

const NAME = i18n.t(MATERIAL.caption)

beforeEach(() => {
  Object.values(mocks).forEach(mock => mock.mockReset())
  mocks.makeFromLibrary.mockResolvedValue({ ok: true, data: {} })
  openScene()
})

describe('a library tile dropped on the view', () => {
  it('makes its file, then lands it on what it fell on', async () => {
    await dropLibraryTile(viewOf(), 'rust', 10, 20)

    expect(mocks.makeFromLibrary).toHaveBeenCalled()
    expect(mocks.act).toHaveBeenCalledWith('material.assign', {
      actorId: 'box',
      path: 'Made/rust',
    })
  })

  it('makes no file when the view could not say where it fell, and says it missed', async () => {
    await dropLibraryTile(gone, 'rust', 10, 20)

    expect(mocks.makeFromLibrary).not.toHaveBeenCalled()
    // The miss, rather than a want of an actor it never had the chance to find.
    expect(mocks.writeLog).toHaveBeenCalledWith(
      'warning',
      'viewport',
      i18n.t('library.dropMissed', { name: NAME }),
    )
    expect(mocks.writeLog).not.toHaveBeenCalledWith(
      'warning',
      'viewport',
      i18n.t('library.dropNeedsActor', { name: NAME }),
    )
  })

  it('makes no file when its scene went while the view was asked', async () => {
    await dropLibraryTile(viewOf(openScene), 'sparks', 10, 20)

    expect(mocks.makeFromLibrary).not.toHaveBeenCalled()
    expect(mocks.act).not.toHaveBeenCalled()
    expect(mocks.writeLog).toHaveBeenCalledWith(
      'warning',
      'viewport',
      i18n.t('library.dropMissed', { name: NAME }),
    )
  })
})
