// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import type { Sequence } from '@/model/sequence'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SEQUENCE_ACTIONS } from './actions'
import { sequenceDocuments } from './sequenceDocuments'

// jsdom serves and decodes no sound: every file here lasts this long.
vi.mock('@/runtime/audio/soundBuffers', async original => ({
  ...(await original<typeof import('@/runtime/audio/soundBuffers')>()),
  soundDuration: async () => 3.21,
}))
vi.mock('@/vfs/projectUrls', async original => ({
  ...(await original<typeof import('@/vfs/projectUrls')>()),
  editorAssets: { url: async (path: string) => path },
}))

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

async function created(): Promise<string> {
  // `as`: `levelSequence.create` answers the path it wrote.
  const made = (await ok('levelSequence.create', { template: 'custom', open: false })) as {
    path: string
  }
  return made.path
}

async function subsOf(path: string): Promise<Sequence['subs']> {
  // `as`: the summary `levelSequence.get` answers, read for the sequence it holds.
  const read = (await ok('levelSequence.get', { path })) as { sequence: Sequence }
  return read.sequence.subs
}

beforeAll(() => registerActions(SEQUENCE_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
})

describe('sub-sequences, by action', () => {
  // An offset is a time into the shot: laying it and trimming it must land on the same instant.
  it('takes an offset into the sub-sequence the same way whether it is laid or edited', async () => {
    const outer = await created()
    const shot = await created()
    await ok('levelSequence.addSub', { path: outer, sequence: shot, time: 0, offset: 0.03 })
    const [laid] = await subsOf(outer)
    await ok('levelSequence.editSub', { path: outer, subId: laid?.id, offset: 0.03 })
    const [edited] = await subsOf(outer)

    expect(edited?.offset).toBe(laid?.offset)
  })

  // The reference's Hierarchical Bias: 0, the default, is written as none, as older files hold it.
  it('sets a section’s bias, kept through another edit, and none written at 0', async () => {
    const outer = await created()
    const shot = await created()
    await ok('levelSequence.addSub', { path: outer, sequence: shot, time: 0 })
    const [laid] = await subsOf(outer)
    expect(laid).not.toHaveProperty('bias')
    await ok('levelSequence.editSub', { path: outer, subId: laid?.id, bias: 2 })
    await ok('levelSequence.editSub', { path: outer, subId: laid?.id, time: 1 })
    expect((await subsOf(outer))[0]).toMatchObject({ bias: 2, start: 1_000_000 })
    await ok('levelSequence.editSub', { path: outer, subId: laid?.id, bias: 0 })
    expect((await subsOf(outer))[0]).not.toHaveProperty('bias')
    const refused = await runAction('levelSequence.editSub', {
      path: outer,
      subId: laid?.id,
      bias: 0.5,
    })
    expect(refused.ok).toBe(false)
  })
})

describe('a sound of a sequence, by action', () => {
  // The clock's durations land on its frames, as `editSub` and `editAnimation` take theirs.
  it('lands a trimmed duration on a frame, a moved sound keeping its length', async () => {
    const path = await created()
    const length = 1_234_567
    sequenceDocuments.hold(path, {
      ...sequenceDocuments.held(path).value,
      fps: 25,
      audio: [
        { id: 'a', path: 'Audio/Rain.ogg', start: 0, offset: 0, duration: length, volume: 1 },
      ],
    })
    const soundOf = () => sequenceDocuments.held(path).value.audio[0]

    await ok('levelSequence.editAudio', { path, audioId: 'a', time: 1 })
    expect(soundOf()?.duration).toBe(length)

    await ok('levelSequence.editAudio', { path, audioId: 'a', duration: 0.51 })
    expect(soundOf()?.duration).toBe(520_000)
  })

  it('lands a duration it is laid with on a frame, and keeps the file’s length without one', async () => {
    const path = await created()
    await useProjectStore.getState().fs?.write('Audio/Rain.ogg', new Uint8Array(1))
    await ok('levelSequence.settings', { path, fps: 25 })
    const lengths = () => sequenceDocuments.held(path).value.audio.map(sound => sound.duration)

    await ok('levelSequence.addAudio', { path, sound: 'Audio/Rain.ogg', time: 0, duration: 0.51 })
    await ok('levelSequence.addAudio', { path, sound: 'Audio/Rain.ogg', time: 1 })

    expect(lengths()).toEqual([520_000, 3_210_000])
  })
})

describe('the engine’s own settings of an event and a sound, by action', () => {
  const eventsOf = async (path: string) => {
    // `as`: the summary `levelSequence.get` answers, read for the sequence it holds.
    const read = (await ok('levelSequence.get', { path })) as { sequence: Sequence }
    return read.sequence
  }

  it('refuses a repeater that ends before it starts, which the engine would refuse whole', async () => {
    const path = await created()
    await expect(
      ok('levelSequence.addEvent', { path, name: 'Hum', time: 2, until: 1 }),
    ).rejects.toThrow('until')
    // 0 is a time, not "none": it ends before an event at one second.
    await expect(
      ok('levelSequence.addEvent', { path, name: 'Hum', time: 1, until: 0 }),
    ).rejects.toThrow('until')
    await ok('levelSequence.addEvent', { path, name: 'Hum', time: 1, until: 2 })
    expect((await eventsOf(path)).events[0]?.until).toBe(2_000_000)
  })

  it('takes an event back to once, and a flag back to its default', async () => {
    const path = await created()
    const made = (await ok('levelSequence.addEvent', {
      path,
      name: 'Hum',
      time: 1,
      until: 2,
      fireForwards: false,
    })) as { eventId: string }
    await ok('levelSequence.editEvent', {
      path,
      eventId: made.eventId,
      until: null,
      fireForwards: true,
    })
    const [event] = (await eventsOf(path)).events
    expect(event?.until).toBeUndefined()
    expect(event?.fireForwards).toBeUndefined()
  })

  it('sets what the game does then, keeps it through another edit, and takes it off', async () => {
    const path = await created()
    const travel = { scene: 'Scenes/Town.scene.json', start: 'Gate' }
    const made = (await ok('levelSequence.addEvent', {
      path,
      name: 'Door',
      time: 1,
      then: { kind: 'openScene', travel },
    })) as { eventId: string }
    const thenOf = async () => (await eventsOf(path)).events[0]?.then
    expect(await thenOf()).toEqual({ kind: 'openScene', travel })
    await ok('levelSequence.editEvent', { path, eventId: made.eventId, name: 'Gate' })
    expect(await thenOf()).toEqual({ kind: 'openScene', travel })
    const next = { kind: 'playSequence', sequence: 'Outro' }
    await ok('levelSequence.editEvent', { path, eventId: made.eventId, then: next })
    expect(await thenOf()).toEqual(next)
    await expect(
      ok('levelSequence.editEvent', { path, eventId: made.eventId, then: { kind: 'explode' } }),
    ).rejects.toThrow()
    await ok('levelSequence.editEvent', { path, eventId: made.eventId, then: null })
    expect(await thenOf()).toBeUndefined()
  })
})

describe('a camera cut’s eases, by action', () => {
  it('sets each ease within the cut and its blend, each edit one undo step', async () => {
    const path = await created()
    sequenceDocuments.hold(path, {
      ...sequenceDocuments.held(path).value,
      cuts: [{ id: 'c', cameraId: 'cam', start: 0, duration: 2_000_000 }],
    })
    const cutOf = () => sequenceDocuments.held(path).value.cuts[0]

    await ok('levelSequence.editCut', { path, cutId: 'c', easeIn: 0.5, easeOut: 9 })
    await ok('levelSequence.editCut', { path, cutId: 'c', blend: 'linear' })
    expect(cutOf()).toMatchObject({ easeIn: 500_000, easeOut: 2_000_000, blend: 'linear' })

    await ok('levelSequence.undo', { path })
    expect(cutOf()).toMatchObject({ easeIn: 500_000, easeOut: 2_000_000 })
    expect(cutOf()?.blend).toBeUndefined()
    await ok('levelSequence.editCut', { path, cutId: 'c', easeIn: 0, easeOut: 0 })
    expect(cutOf()).toEqual({ id: 'c', cameraId: 'cam', start: 0, duration: 2_000_000 })
  })
})
