// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'
import type { Sequence } from '@/model/sequence'
import { useLogStore } from '@/stores/editor'
import {
  closeLevel,
  closeLevelDocuments,
  levelDocumentState,
  modelDocumentKey,
  openLevel,
  parkLevelDocument,
  SCENE_DOCUMENT,
  selectActors,
  showLevelDocument,
  useLevelStore,
} from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { SEQUENCE_ACTIONS } from './actions'

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const MODEL = modelDocumentKey('Models/Car.glb')

const actorOf = (id: string): Actor | undefined =>
  useLevelStore.getState().level?.actors.find(actor => actor.id === id)

// `as`: `level.addActor` answers the summary of the actor it added, its id first.
const added = async (input: unknown) => ((await ok('level.addActor', input)) as { id: string }).id

beforeAll(() => registerActions([...LEVEL_ACTIONS, ...SEQUENCE_ACTIONS]))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem(), record: null })
  // A model a test left in front would take the scene opened next behind it.
  closeLevelDocuments()
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
})

describe('a scene playing its sequences, made by actions alone', () => {
  it('plays an intro as the scene starts: a sequence, and its player placed with it', async () => {
    // `as`: `levelSequence.create` answers the path it wrote and the player it placed.
    const made = (await ok('levelSequence.create', { template: 'intro', open: false })) as {
      path: string
      player: string
    }
    expect(actorOf(made.player)).toMatchObject({ kind: 'sequencePlayer', sequence: made.path })
  })

  // The model's document was taken for the scene: its actors filmed, its id written as the scene's.
  it('builds an intro from the scene behind a model in front, and places its player there', async () => {
    // `as`: `createActor` answers the union; these two are asked for cameras.
    const camera = { ...(createActor('camera', { name: 'Main' }) as ActorOf<'camera'>), main: true }
    const scene = { ...emptyLevel('Main'), actors: [camera] }
    openLevel('Scenes/Main.scene.json', scene)
    const own = { ...(createActor('camera', { name: 'Own' }) as ActorOf<'camera'>), main: true }
    parkLevelDocument(MODEL, 'Models/Car.glb', { ...emptyLevel('Car'), actors: [own] })
    showLevelDocument(MODEL)
    selectActors([own.id])
    // `as`: `levelSequence.create` answers the path it wrote, its sequence and the player it placed.
    const made = (await ok('levelSequence.create', { template: 'intro', open: false })) as {
      path: string
      sequence: Sequence
      player?: string
      playerNotPlaced?: string
    }
    expect(made.playerNotPlaced).toBeUndefined()
    expect(made.sequence.levelId).toBe(scene.id)
    expect(made.sequence.cuts.map(cut => cut.cameraId)).toEqual([camera.id])
    // In the scene, one step of its own history; nothing in the model edited in front.
    const behind = levelDocumentState(SCENE_DOCUMENT)
    expect(behind?.level?.actors.find(actor => actor.id === made.player)).toMatchObject({
      kind: 'sequencePlayer',
      sequence: made.path,
    })
    expect(behind?.history.past).toHaveLength(1)
    expect(useLevelStore.getState().document).toBe(MODEL)
    expect(useLevelStore.getState().level?.actors).toEqual([own])
  })

  // The model's id was written as the scene the sequence animates.
  it('links a sequence to the scene behind a model in front, never the model', async () => {
    const scene = useLevelStore.getState().level
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path } = (await ok('levelSequence.create', {
      template: 'custom',
      scene: null,
      open: false,
    })) as { path: string }
    parkLevelDocument(MODEL, 'Models/Car.glb', emptyLevel('Car'))
    showLevelDocument(MODEL)
    // `as`: the summary `levelSequence.link` answers, as `get` does.
    const linked = (await ok('levelSequence.link', { path, scene: 'Scenes/Main.scene.json' })) as {
      sequence: Sequence
    }
    expect(linked.sequence.levelId).toBe(scene?.id)
  })

  // A copy of the scene file keeps the scene's id: the player went into the copy opened meanwhile.
  it('places no player in another scene opened while the sequence was made, a copy too', async () => {
    const disk = memoryFileSystem()
    const scene = useLevelStore.getState().level
    useProjectStore.setState({
      fs: {
        ...disk,
        write: async (path, data) => {
          if (path.endsWith('.seq.json') && scene) openLevel('Scenes/Copy.scene.json', scene)
          await disk.write(path, data)
        },
      },
    })
    // `as`: `levelSequence.create` answers the path it wrote, and why it placed no player.
    const made = (await ok('levelSequence.create', { template: 'intro', open: false })) as {
      player?: string
      playerNotPlaced?: string
    }
    expect(made.player).toBeUndefined()
    expect(made.playerNotPlaced).toMatch(/another scene/)
    expect(useLevelStore.getState().level).toBe(scene)
  })

  // A copy of the project keeps its scenes' paths and ids: the same scene, it seemed.
  it('places no player in another project’s scene at the same path, opened while it was made', async () => {
    const disk = memoryFileSystem()
    const scene = useLevelStore.getState().level
    openInStore({
      ...disk,
      write: async (path, data) => {
        await disk.write(path, data)
        if (!path.endsWith('.seq.json') || !scene) return
        openInStore(memoryFileSystem(), 'copy')
        openLevel('Scenes/Main.scene.json', scene)
      },
    })

    await runAction('levelSequence.create', { template: 'intro', open: false })

    expect(useLevelStore.getState().level).toBe(scene)
  })

  // The same path was taken for the same scene: the player went into the scene written over it.
  it('places no player in another scene its file holds when opened again meanwhile', async () => {
    const disk = memoryFileSystem()
    const other = emptyLevel('Other')
    useProjectStore.setState({
      fs: {
        ...disk,
        write: async (path, data) => {
          if (path.endsWith('.seq.json')) openLevel('Scenes/Main.scene.json', other)
          await disk.write(path, data)
        },
      },
    })
    // `as`: `levelSequence.create` answers the path it wrote, and why it placed no player.
    const made = (await ok('levelSequence.create', { template: 'intro', open: false })) as {
      player?: string
      playerNotPlaced?: string
    }
    expect(made.player).toBeUndefined()
    expect(made.playerNotPlaced).toMatch(/another scene/)
    expect(useLevelStore.getState().level).toBe(other)
  })

  // Its file read again was taken for another scene: no player, and a log saying so.
  it('places its player in the scene opened again from its own file while it was made', async () => {
    const disk = memoryFileSystem()
    const scene = useLevelStore.getState().level
    useProjectStore.setState({
      fs: {
        ...disk,
        write: async (path, data) => {
          if (path.endsWith('.seq.json') && scene) openLevel('Scenes/Main.scene.json', scene)
          await disk.write(path, data)
        },
      },
    })
    // `as`: `levelSequence.create` answers the path it wrote, and the player it placed.
    const made = (await ok('levelSequence.create', { template: 'intro', open: false })) as {
      path: string
      player?: string
    }
    expect(made).not.toHaveProperty('playerNotPlaced')
    expect(actorOf(made.player ?? '')).toMatchObject({
      kind: 'sequencePlayer',
      sequence: made.path,
    })
  })

  // Read from the model in front: no scene, and none of its actors named.
  it('names the scene behind a model in front, and its actors, in what it answers', async () => {
    const crate = await added({ kind: 'mesh', name: 'Crate' })
    const scene = useLevelStore.getState().level
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path } = (await ok('levelSequence.create', { template: 'custom', open: false })) as {
      path: string
    }
    await ok('levelSequence.bind', { path, actorIds: [crate] })
    parkLevelDocument(MODEL, 'Models/Car.glb', emptyLevel('Car'))
    showLevelDocument(MODEL)
    // `as`: the summary `levelSequence.get` answers.
    const read = (await ok('levelSequence.get', { path })) as {
      workingScene: { id: string; open: boolean; name?: string } | null
      bindings: { actor: string | null }[]
    }
    expect(read.workingScene).toMatchObject({ id: scene?.id, open: true, name: scene?.name })
    expect(read.bindings.map(binding => binding.actor)).toEqual(['Crate'])
  })

  // The answer just lacked `player`: neither the person nor the agent learnt the intro would not play.
  it.each([
    ['no scene is open', () => closeLevel()],
    [
      'no scene is open, a model edited alone',
      () => {
        closeLevel()
        parkLevelDocument(MODEL, 'Models/Car.glb', emptyLevel('Car'))
        showLevelDocument(MODEL)
      },
    ],
  ])('says why an intro got no player when %s, and how to place one', async (_, before) => {
    before()
    // `as`: `levelSequence.create` answers the path it wrote, its sequence, and why it placed no
    // player.
    const made = (await ok('levelSequence.create', { template: 'intro', open: false })) as {
      path: string
      sequence: Sequence
      player?: string
      playerNotPlaced?: string
    }
    expect(made.player).toBeUndefined()
    // Built from no scene: a model's actors are none of the scene's.
    expect(made.sequence.levelId).toBeNull()
    expect(made.playerNotPlaced).toMatch(/no scene was open/)
    expect(made.playerNotPlaced).toContain('level.addActor')
    // Placed nowhere: neither in the model edited, nor in the scene behind it.
    for (const key of [MODEL, SCENE_DOCUMENT])
      expect(levelDocumentState(key)?.level?.actors.map(actor => actor.kind) ?? []).not.toContain(
        'sequencePlayer',
      )
    const said = useLogStore.getState().entries[0]
    expect(said).toMatchObject({ level: 'warn', reveal: made.path })
    expect(said?.text).toContain(made.path)
    closeLevelDocuments()
  })

  // A copy of its file holds its id: its tab shows the open scene, yet the player was said closed.
  it('places the player in the open scene for a copy of its file, the scene its tab shows', async () => {
    const open = useLevelStore.getState().level
    await useProjectStore.getState().fs?.write('Scenes/Copy.scene.json', JSON.stringify(open))
    // `as`: `levelSequence.create` answers the path it wrote, and the player it placed.
    const made = (await ok('levelSequence.create', {
      template: 'intro',
      scene: 'Scenes/Copy.scene.json',
      open: false,
    })) as { path: string; sequence: Sequence; player?: string; playerScene?: string }

    expect(made).not.toHaveProperty('playerNotPlaced')
    // The file named was not the one that took it: the answer says which did.
    expect(made.playerScene).toBe('Scenes/Main.scene.json')
    expect(made.sequence.levelId).toBe(open?.id)
    expect(actorOf(made.player ?? '')).toMatchObject({
      kind: 'sequencePlayer',
      sequence: made.path,
    })
  })

  // Its player went into the scene open, which the sequence was told not to work with.
  it.each([
    ['works with no scene', null, /works with no scene/],
    ['works with a scene not open', 'Scenes/Other.scene.json', /not the one open/],
  ])('places no player for an intro that %s, and says why', async (_, scene, why) => {
    const other = emptyLevel('Other')
    await useProjectStore.getState().fs?.write('Scenes/Other.scene.json', JSON.stringify(other))
    const open = useLevelStore.getState().level
    // `as`: `levelSequence.create` answers the path it wrote, its sequence, and why it placed no
    // player.
    const made = (await ok('levelSequence.create', { template: 'intro', scene, open: false })) as {
      path: string
      sequence: Sequence
      player?: string
      playerNotPlaced?: string
    }
    expect(made.player).toBeUndefined()
    expect(made.sequence.levelId).toBe(scene ? other.id : null)
    expect(made.playerNotPlaced).toMatch(why)
    expect(useLevelStore.getState().level).toBe(open)
    expect(useLogStore.getState().entries[0]).toMatchObject({ level: 'warn', reveal: made.path })
  })

  it('plays a cutscene as the player walks into a trigger, the controls locked, Escape skipping it', async () => {
    const door = await added({ kind: 'trigger', name: 'Door', position: [0, 1, 4] })
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path } = (await ok('levelSequence.create', { template: 'custom', open: false })) as {
      path: string
    }
    const player = await added({
      kind: 'sequencePlayer',
      name: 'Cutscene',
      patch: {
        sequence: path,
        when: 'trigger',
        trigger: door,
        lockControls: true,
        hideHud: true,
        skipKey: 'Escape',
        atEnd: 'openScene',
        endScene: { scene: 'Scenes/Town.scene.json', start: 'Gate' },
      },
    })
    expect(actorOf(player)).toMatchObject({
      kind: 'sequencePlayer',
      when: 'trigger',
      trigger: door,
      skipKey: 'Escape',
      endScene: { scene: 'Scenes/Town.scene.json', start: 'Gate' },
    })
    // An override set, then taken off by null, the other kept.
    await ok('level.updateActor', { id: player, patch: { bindings: { b1: door, b2: door } } })
    await ok('level.updateActor', { id: player, patch: { bindings: { b1: null } } })
    expect(actorOf(player)).toMatchObject({ bindings: { b2: door } })
    // What no player takes is refused with its reason.
    const refused = await runAction('level.updateActor', { id: player, patch: { when: 'often' } })
    expect(refused.ok).toBe(false)
  })

  // Dropped unseen, they answered success: an agent of version 1 believed its sequence looped.
  it('refuses the playback a sequence no longer holds, naming the actor that does', async () => {
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path } = (await ok('levelSequence.create', { template: 'custom', open: false })) as {
      path: string
    }
    for (const field of ['loop', 'playRate', 'pauseAtEnd', 'playOnStart']) {
      const refused = await runAction('levelSequence.settings', { path, [field]: 1 })
      expect(refused.ok ? 'taken' : refused.error, field).toMatch(/sequencePlayer/)
    }
    expect((await runAction('levelSequence.settings', { path, fps: 30 })).ok).toBe(true)
    // The scene it works with is levelSequence.link's: said, never dropped unseen.
    const claimed = await runAction('levelSequence.settings', { path, claimOpenScene: true })
    expect(claimed.ok ? 'taken' : claimed.error).toMatch(/levelSequence\.link/)
  })

  it('describes the player’s every field to an agent', async () => {
    const schema = JSON.stringify(await ok('level.actorSchema', { kind: 'sequencePlayer' }))
    for (const field of ['sequence', 'when', 'trigger', 'skipKey', 'atEnd', 'bindings'])
      expect(schema, field).toContain(`"${field}"`)
  })

  it('makes a binding the player’s avatar, and gives it back', async () => {
    const crate = await added({ kind: 'mesh', name: 'Crate' })
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path } = (await ok('levelSequence.create', { template: 'custom', open: false })) as {
      path: string
    }
    // `as`: the summary `levelSequence.bind` answers, read for the binding it made.
    const bound = (await ok('levelSequence.bind', { path, actorIds: [crate] })) as {
      bindings: { id: string; player: boolean }[]
    }
    const binding = bound.bindings[0]?.id ?? ''
    // `as`: the summary `levelSequence.playerBinding` answers, as `get` does.
    const marked = (await ok('levelSequence.playerBinding', { path, bindingIds: [binding] })) as {
      sequence: Sequence
      bindings: { player: boolean }[]
    }
    expect(marked.bindings[0]?.player).toBe(true)
    expect(marked.sequence.bindings[0]?.player).toBe(true)
    // `as`: as above.
    const back = (await ok('levelSequence.playerBinding', {
      path,
      bindingIds: [binding],
      player: false,
    })) as { sequence: Sequence }
    expect(back.sequence.bindings[0]?.player).toBeUndefined()
    const unknown = await runAction('levelSequence.playerBinding', { path, bindingIds: ['none'] })
    expect(unknown.ok).toBe(false)
  })

  it('aims a camera at another binding, the Player’s too, a field at a time, one step each', async () => {
    const cam = await added({ kind: 'camera', name: 'Cam' })
    const enemy = await added({ kind: 'mesh', name: 'Enemy' })
    const hero = await added({ kind: 'mesh', name: 'Hero' })
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path } = (await ok('levelSequence.create', { template: 'custom', open: false })) as {
      path: string
    }
    // `as`: the summary `levelSequence.bind` answers, read for the bindings it made.
    const bound = (await ok('levelSequence.bind', { path, actorIds: [cam, enemy, hero] })) as {
      bindings: { id: string; actorId: string }[]
    }
    const binding = (actor: string) => bound.bindings.find(one => one.actorId === actor)?.id ?? ''
    await ok('levelSequence.playerBinding', { path, bindingIds: [binding(hero)] })
    const aim = (input: object) => runAction('levelSequence.aim', { path, ...input })
    /** The camera's binding as the sequence holds it now. */
    const camera = async () =>
      // `as`: the summary `levelSequence.get` answers, its sequence read.
      ((await ok('levelSequence.get', { path })) as { sequence: Sequence }).sequence.bindings.find(
        one => one.actorId === cam,
      )

    expect(await aim({ bindingId: binding(cam) })).toMatchObject({ ok: false })
    expect(await aim({ bindingId: binding(cam), lookAt: { speed: 2 } })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/bindingId/),
    })
    expect(
      await aim({ bindingId: binding(enemy), lookAt: { bindingId: binding(cam) } }),
    ).toMatchObject({ ok: false, error: expect.stringMatching(/no camera/) })
    await ok('levelSequence.aim', {
      path,
      bindingId: binding(cam),
      lookAt: { bindingId: binding(enemy), offset: [0, 1.6, 0] },
    })
    // A field given alone keeps the others.
    await ok('levelSequence.aim', { path, bindingId: binding(cam), lookAt: { speed: 2 } })
    await ok('levelSequence.aim', {
      path,
      bindingId: binding(cam),
      follow: { bindingId: binding(hero), offset: [0, 2, 6] },
    })
    expect(await camera()).toMatchObject({
      lookAt: { bindingId: binding(enemy), offset: [0, 1.6, 0], speed: 2 },
      follow: { bindingId: binding(hero), offset: [0, 2, 6] },
    })
    // `as`: as above, its bindings as an agent reads them.
    const read = (await ok('levelSequence.get', { path })) as {
      bindings: { id: string; follow?: unknown }[]
    }
    expect(read.bindings.find(one => one.id === binding(cam))?.follow).toEqual({
      bindingId: binding(hero),
      offset: [0, 2, 6],
    })

    await ok('levelSequence.undo', { path })
    expect(await camera()).not.toHaveProperty('follow')
    expect((await camera())?.lookAt?.speed).toBe(2)
    await ok('levelSequence.aim', { path, bindingId: binding(cam), lookAt: null })
    expect(await camera()).not.toHaveProperty('lookAt')
  })

  // It answered the camera as its keys pose it: an agent checking a shot saw none of its aim.
  it('evaluates a camera that aims where its aim puts it as it plays', async () => {
    const cam = await added({ kind: 'camera', name: 'Cam', position: [10, 0, 0] })
    const hero = await added({ kind: 'mesh', name: 'Hero', position: [0, 0, -4] })
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path } = (await ok('levelSequence.create', { template: 'custom', open: false })) as {
      path: string
    }
    // `as`: the summary `levelSequence.bind` answers, read for the bindings it made.
    const bound = (await ok('levelSequence.bind', { path, actorIds: [cam, hero] })) as {
      bindings: { id: string; actorId: string }[]
    }
    const binding = (actor: string) => bound.bindings.find(one => one.actorId === actor)?.id ?? ''
    await ok('levelSequence.aim', {
      path,
      bindingId: binding(cam),
      lookAt: { bindingId: binding(hero), offset: [0, 1, 0] },
      follow: { bindingId: binding(hero), offset: [4, 1, 4] },
    })

    // `as`: the frame `levelSequence.evaluate` answers, its bindings read.
    const frame = (await ok('levelSequence.evaluate', { path, time: 0 })) as {
      bindings: { actorId: string; aimed?: { position: number[]; rotation: number[] } }[]
    }
    // 4 m aside of the hero, 4 m behind and 1 m up, looking level at its chest: turned 45°.
    const aimed = frame.bindings.find(one => one.actorId === cam)?.aimed
    expect(aimed?.position).toEqual([4, 1, 0])
    expect(aimed?.rotation[0]).toBeCloseTo(0)
    expect(aimed?.rotation[1]).toBeCloseTo(45)
    expect(aimed?.rotation[2]).toBeCloseTo(0)
    expect(frame.bindings.find(one => one.actorId === hero)).not.toHaveProperty('aimed')
  })

  it('focuses a camera on another binding, and stops focusing on it', async () => {
    const cam = await added({ kind: 'camera', name: 'Cam' })
    const enemy = await added({ kind: 'mesh', name: 'Enemy' })
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path } = (await ok('levelSequence.create', { template: 'custom', open: false })) as {
      path: string
    }
    // `as`: the summary `levelSequence.bind` answers, read for the bindings it made.
    const bound = (await ok('levelSequence.bind', { path, actorIds: [cam, enemy] })) as {
      bindings: { id: string; actorId: string }[]
    }
    const binding = (actor: string) => bound.bindings.find(one => one.actorId === actor)?.id ?? ''
    /** The camera's binding as `get` answers it. */
    const camera = async () =>
      // `as`: as above, the sequence it holds.
      ((await ok('levelSequence.get', { path })) as { sequence: Sequence }).sequence.bindings.find(
        one => one.actorId === cam,
      )

    await ok('levelSequence.aim', {
      path,
      bindingId: binding(cam),
      focusOn: { bindingId: binding(enemy), offset: [0, 1.6, 0] },
    })
    expect((await camera())?.focusOn).toEqual({ bindingId: binding(enemy), offset: [0, 1.6, 0] })
    await ok('levelSequence.aim', { path, bindingId: binding(cam), focusOn: null })
    expect(await camera()).not.toHaveProperty('focusOn')
  })

  // Its spawn put back in the scene stood there for good: a second, idle hero in play and export.
  it('keeps a spawnable made the player’s carried, the scene untouched, in one step', async () => {
    const hero = await added({ kind: 'mesh', name: 'Hero' })
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path } = (await ok('levelSequence.create', { template: 'custom', open: false })) as {
      path: string
    }
    // `as`: the summary `levelSequence.bind` answers, read for the binding it made.
    const bound = (await ok('levelSequence.bind', { path, actorIds: [hero] })) as {
      bindings: { id: string }[]
    }
    const binding = bound.bindings[0]?.id ?? ''
    await ok('levelSequence.spawnable', { path, bindingIds: [binding] })
    const scene = useLevelStore.getState().level
    // `as`: the summary `levelSequence.playerBinding` answers, as `get` does.
    const marked = (await ok('levelSequence.playerBinding', { path, bindingIds: [binding] })) as {
      sequence: Sequence
    }
    // Carried, it took a fresh id (`renameActors`): its binding follows it.
    const carried = marked.sequence.bindings[0]
    expect(carried).toMatchObject({ player: true, spawn: { name: 'Hero' } })
    expect(carried?.spawn?.id).toBe(carried?.actorId)
    expect(useLevelStore.getState().level).toBe(scene)
    await ok('levelSequence.undo', { path })
    // `as`: as above.
    const back = (await ok('levelSequence.get', { path })) as { sequence: Sequence }
    expect(back.sequence.bindings[0]).toMatchObject({ spawn: { name: 'Hero' } })
    expect(back.sequence.bindings[0]?.player).toBeUndefined()
  })
})
