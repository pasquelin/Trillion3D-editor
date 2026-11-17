import { beforeEach, describe, expect, it } from 'vitest'
import { newGui } from '@/engines/gui/guiState'
import { fileInfoOf } from '@/features/content/fileInfo'
import { particleDocuments } from '@/features/particles/particleDocuments'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { followOpenDocuments } from '@/features/shell/Document/documentFollow'
import { emptyLevel } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { particleTemplate } from '@/model/particleTemplates'
import { followerOf, followStoredPaths } from '@/project/storedPaths'
import { holdGui, runGuiCommand, useGuis } from '@/stores/gui'
import { closeLevel, editLevel, openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { DOCUMENT_KIND_SPECS, rereadSettled, startDocumentKinds } from './documentKinds'

const HUD = 'GUI/HUD.ui.json'
const INTRO = 'Sequences/Intro.seq.json'
const FIRE = 'Effects/Fire.particles.json'
const SCENE = 'Scenes/Main.scene.json'

function open(seed: Record<string, Uint8Array | string>): FileSystem {
  const fs = watchedFileSystem(memoryFileSystem(seed))
  useProjectStore.setState({ fs })
  return fs
}

beforeEach(() => {
  useGuis.setState({ entries: {} })
  sequenceDocuments.useEntries.setState({ entries: {} })
  particleDocuments.useEntries.setState({ entries: {} })
})

startDocumentKinds()

describe('the documents the editor holds', () => {
  // File Info's « used by » counts what a document holds unsaved, not only the open scene's.
  it('show an interface’s unsaved citation in the references', async () => {
    const fs = open({ [HUD]: '{}', 'Images/Logo.png': new Uint8Array([1]) })
    holdGui(HUD, newGui(), null, {})
    runGuiCommand(HUD, {
      id: 'cite',
      apply: state => ({ ...state, document: { ...state.document, name: 'Images/Logo.png' } }),
      revert: state => state,
    })

    const info = await fileInfoOf(fs, 'Images/Logo.png')

    expect(info?.usedBy.map(one => one.path)).toEqual([HUD])
  })

  // The file and the held sequence take the same rewrite: the tab does not turn modified.
  it('keep a saved Level Sequence saved when a sound it plays moves', async () => {
    const fs = open({ 'Audio/Wind.wav': new Uint8Array([1]) })
    const intro = {
      ...emptySequence('custom', null),
      audio: [{ id: 'a', path: 'Audio/Wind.wav', start: 0, duration: 1, offset: 0, volume: 1 }],
    }
    sequenceDocuments.hold(INTRO, intro)
    await sequenceDocuments.save(INTRO)
    await fs.write('Audio/Breeze.wav', new Uint8Array([1]))
    await fs.remove('Audio/Wind.wav')
    const changes = [{ from: 'Audio/Wind.wav', to: 'Audio/Breeze.wav' }]

    const written = await followStoredPaths(fs, changes)
    followOpenDocuments(changes, await followerOf(fs, changes), written)

    const entry = sequenceDocuments.held(INTRO)
    expect(entry.value.audio[0]?.path).toBe('Audio/Breeze.wav')
    expect(sequenceDocuments.isDirty(entry)).toBe(false)
  })

  // An agent's `files.write` over a system no tab shows: what Play reads is the new file.
  it('read a file written from outside again, with no tab open on it', async () => {
    const fs = open({ [FIRE]: JSON.stringify(particleTemplate('fire')) })
    await particleDocuments.ensure(FIRE)

    const written = { ...particleTemplate('fire'), parameters: [] }
    await fs.write(FIRE, JSON.stringify(written))

    await expect.poll(() => particleDocuments.entryOf(FIRE)?.value).toEqual(written)
  })

  // A restore, a copy or an import over the open scene's file is a write like an agent's.
  it('read the open scene again when its file is written from outside, unless it holds edits', async () => {
    const fs = open({ [SCENE]: JSON.stringify(emptyLevel('Main')) })
    openLevel(SCENE, emptyLevel('Main'))

    await fs.write(SCENE, JSON.stringify(emptyLevel('Restored')))
    await rereadSettled(SCENE)
    expect(useLevelStore.getState().level?.name).toBe('Restored')

    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    await fs.write(SCENE, JSON.stringify(emptyLevel('Again')))
    await rereadSettled(SCENE)
    expect(useLevelStore.getState().level?.name).toBe('Edited')
    closeLevel()
  })

  it('let go of the last project’s documents when another opens', async () => {
    open({ [FIRE]: JSON.stringify(particleTemplate('fire')) })
    await particleDocuments.ensure(FIRE)
    holdGui(HUD, newGui(), null, {})

    open({})

    expect(particleDocuments.entryOf(FIRE)).toBeNull()
    expect(useGuis.getState().entries).toEqual({})
  })
})

describe('a kind that saves beside its file', () => {
  // What an export warns of: the game it ships still names the file the edits did not go into.
  it('says so for a compressed sound and a picture that is not a PNG, and only for those', () => {
    const beside = (kind: 'audio' | 'image', path: string) =>
      DOCUMENT_KIND_SPECS[kind].savesBeside?.(path)

    expect(beside('audio', 'Sounds/Hit.mp3')).toBe('format')
    expect(beside('audio', 'Sounds/Hit.wav')).toBeNull()
    expect(beside('image', 'Textures/Photo.jpg')).toBe('format')
    expect(beside('image', 'Textures/Wall.png')).toBeNull()
    expect(DOCUMENT_KIND_SPECS.gui.savesBeside).toBeUndefined()
  })
})
