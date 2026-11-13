// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson } from '@/vfs/types'
import { createSequenceFile, templateSequence } from './createSequence'
import { sequenceDocuments } from './sequenceDocuments'

function level() {
  const scene = emptyLevel('Test')
  // `as`: `createActor` answers the union; these two are asked for cameras.
  const main = { ...(createActor('camera', { name: 'Main' }) as ActorOf<'camera'>), main: true }
  const side = createActor('camera', { name: 'Side' }) as ActorOf<'camera'>
  return { ...scene, actors: [side, main] }
}

describe('what each of ADS’s timeline templates opens on', () => {
  it('films a cinematic through the main camera, bound with its transform and lens', () => {
    const scene = level()
    const sequence = templateSequence('cinematic', scene)
    expect(sequence.levelId).toBe(scene.id)
    expect(sequence.cuts.map(cut => [cut.cameraId, cut.start, cut.duration])).toEqual([
      [scene.actors[1]?.id, 0, 8 * SECOND],
    ])
    expect(sequence.bindings[0]?.tracks.map(track => track.property)).toEqual(['transform', 'fov'])
    expect(sequence.playOnStart).toBe(false)
  })

  it('plays an intro on start, cuts a dialogue between two cameras, loops gameplay', () => {
    const scene = level()
    expect(templateSequence('intro', scene).playOnStart).toBe(true)
    const dialogue = templateSequence('dialogue', scene)
    expect(dialogue.cuts.map(cut => cut.cameraId)).toEqual([
      scene.actors[1]?.id,
      scene.actors[0]?.id,
      scene.actors[1]?.id,
      scene.actors[0]?.id,
    ])
    expect(templateSequence('gameplay', scene)).toMatchObject({ loop: true, cuts: [] })
    expect(templateSequence('custom', null)).toMatchObject({ levelId: null, bindings: [] })
  })
})

describe('a sequence file created', () => {
  it('writes a preset of the library round the actor selected, as the schema’s JSON', async () => {
    const fs = memoryFileSystem()
    useProjectStore.setState({ fs })
    // `as`: `createActor` answers the union; this one is asked for a camera.
    const main = { ...(createActor('camera', { name: 'Main' }) as ActorOf<'camera'>), main: true }
    const crate = createActor('mesh', { name: 'Crate' })
    const made = await createSequenceFile({
      template: 'orbitHalf',
      level: { ...emptyLevel('Test'), actors: [main, crate] },
      selection: [crate.id],
      name: 'Round',
    })
    if (!made) throw new Error('Nothing called the making off, yet nothing was made')

    expect(made.path).toMatch(/Round\.seq\.json$/)
    expect(made.sequence.template).toBe('cinematic')
    expect(made.sequence.cuts[0]?.cameraId).toBe(main.id)
    expect(sequenceDocuments.entryOf(made.path)?.value).toBe(made.sequence)
    // The file is the sequence itself: nothing of it is laid out in another shape.
    expect(await readJson(fs, made.path)).toEqual(made.sequence)
    sequenceDocuments.forget(made.path)
  })

  // A held entry for a file never written: its tab, its Save and its dirty mark all lie.
  it('leaves nothing held when its file cannot be written', async () => {
    const fs = memoryFileSystem()
    useProjectStore.setState({
      fs: {
        ...fs,
        write: async (path, data) => {
          if (path.endsWith('.seq.json')) throw new Error('The disk is full')
          await fs.write(path, data)
        },
      },
    })

    await expect(
      createSequenceFile({ template: 'custom', level: null, name: 'Refused' }),
    ).rejects.toThrow('The disk is full')

    expect(Object.keys(sequenceDocuments.useEntries.getState().entries)).toEqual([])
  })
})
