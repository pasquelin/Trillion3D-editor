import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Viewport } from '@/engine/viewport'
import type { LibraryEntry } from '@/features/library/libraryCatalog'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel } from '@/model/factory'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { emptySequence } from '@/model/sequence'
import { openLevel } from '@/stores/level'
import { stageDrops } from './dropAsset'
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
const SCRIPT: LibraryEntry = { ...MATERIAL, kind: 'script', id: 'spin' }

vi.mock('@/features/library/libraryMaking', () => ({
  carriedTile: (carried: string) =>
    carried === 'sparks' ? EFFECT : carried === 'spin' ? SCRIPT : MATERIAL,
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

describe('a library tile dropped on a sequence’s stage', () => {
  const SEQUENCE = 'Sequences/Film.seq.json'
  const stage = stageDrops(SEQUENCE, () => true)

  afterEach(() => sequenceDocuments.forget(SEQUENCE))

  it('makes its file, then an actor the sequence brings itself where it fell', async () => {
    await dropLibraryTile(viewOf(), 'sparks', 10, 20, stage)

    expect(mocks.act).toHaveBeenCalledWith('levelSequence.spawn', {
      kind: 'particleEffect',
      position: [1, 2, 3],
      patch: { system: 'Made/sparks' },
      path: SEQUENCE,
    })
  })

  // What falls on one of its stand-ins dresses its template, as a mesh of the scene wears it.
  it('makes a material, then dresses the sequence’s own mesh it fell on', async () => {
    sequenceDocuments.hold(SEQUENCE, {
      ...emptySequence('custom', null),
      bindings: [
        {
          id: 'b',
          actorId: 'box',
          name: 'Ghost',
          tracks: [],
          spawn: { ...createActor('mesh'), id: 'box' },
        },
      ],
    })

    await dropLibraryTile(viewOf(), 'rust', 10, 20, stage)

    expect(mocks.act).toHaveBeenCalledWith('levelSequence.updateSpawn', {
      path: SEQUENCE,
      actorId: 'box',
      patch: { materialFile: 'Made/rust' },
    })
  })

  // A script is a component, a scene's; a material dresses a mesh alone: nothing is made for them.
  it('makes no file for what the sequence’s own actor it fell on does not take', async () => {
    const carrying = (spawn: ReturnType<typeof createActor>) =>
      sequenceDocuments.hold(SEQUENCE, {
        ...emptySequence('custom', null),
        bindings: [
          { id: 'b', actorId: 'box', name: 'Ghost', tracks: [], spawn: { ...spawn, id: 'box' } },
        ],
      })
    carrying(createActor('mesh'))
    await dropLibraryTile(viewOf(), 'spin', 10, 20, stage)
    carrying(createActor('light', { light: 'point' }))
    await dropLibraryTile(viewOf(), 'rust', 10, 20, stage)

    expect(mocks.makeFromLibrary).not.toHaveBeenCalled()
    expect(mocks.act).not.toHaveBeenCalled()
  })

  // The stage's scene actors are not in its world: none wears what a tile makes, though a scene is
  // open behind it.
  it('makes no file for what dresses an actor, and says what it needs', async () => {
    await dropLibraryTile(viewOf(), 'rust', 10, 20, stage)

    expect(mocks.makeFromLibrary).not.toHaveBeenCalled()
    expect(mocks.act).not.toHaveBeenCalled()
    expect(mocks.writeLog).toHaveBeenCalledWith(
      'warning',
      'viewport',
      i18n.t('library.dropNeedsActor', { name: NAME }),
    )
  })
})
