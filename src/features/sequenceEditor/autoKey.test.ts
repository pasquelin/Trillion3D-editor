import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { loadEngineSchema } from '@/engine/engineSchema'
import { i18n } from '@/i18n/i18n'
import { addActors, replaceActor, setTransforms } from '@/model/edits'
import { at, createActor, emptyLevel, rigCamera } from '@/model/factory'
import type { ActorOf, Vec3 } from '@/model/level'
import { emptySequence, trackKey, type SequenceBinding, type SequenceTrack } from '@/model/sequence'
import { keyRef } from '@/engines/timeline/sequenceBandRows'
import { addCut, bindActors } from '@/model/sequenceEdits'
import {
  closeLevelDocuments,
  editLevel,
  modelDocumentKey,
  openLevel,
  parkLevelDocument,
  showLevelDocument,
  undoLevel,
  useLevelStore,
} from '@/stores/level'
import { clearLog, useLogStore } from '@/stores/editor'
import {
  patchSequenceEditorView,
  sequenceEditorViewOf,
  useSequenceEditor,
} from '@/stores/sequenceEditor'
import { holdAutoKey, moveSpawn } from './autoKey'
import { pointInParent } from './sequenceLibrary/pose'
import { sequenceDocuments } from './sequenceDocuments'
import schemaText from '../../../public/engine/schema.json?raw'

// What a drag of a stand-in asks, heard: keying is `levelSequence.addKey`'s own test's.
const acted = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act: acted,
}))

const PATH = 'Sequences/Intro.seq.json'

// The engine's schema, as the editor fetches it: what says which settings of an actor are keyable.
beforeAll(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(schemaText)),
  )
})
const box = createActor('mesh', { name: 'Box' })
// `as`: `createActor` answers the union; this one is asked for a light.
const lamp = createActor('light', { name: 'Lamp' }) as ActorOf<'light'>

/**
 * A scene with the box and the lamp, a sequence binding them — working with that scene, or with
 * `linked` —, previewed with Auto Key on or off, the head at 1 s.
 */
function previewed(autoKey: boolean, linked?: string | null) {
  const level = addActors(emptyLevel('Main'), [box, lamp])
  openLevel('Scenes/Main.scene.json', level)
  let serial = 0
  const sequence = emptySequence('cinematic', linked === undefined ? level.id : linked)
  const bound = bindActors(sequence, [box, lamp], () => `id${++serial}`)
  sequenceDocuments.hold(PATH, bound)
  useSequenceEditor.setState({ previewing: PATH })
  patchSequenceEditorView(PATH, { autoKey, playhead: SECOND })
  return holdAutoKey()
}

const moveTo = (x: number, gesture: string) => {
  const [, y, z] = box.transform.position
  editLevel(gesture, level =>
    setTransforms(level, new Map([[box.id, { ...box.transform, position: [x, y, z] }]])),
  )
}

const keysOf = () =>
  sequenceDocuments
    .held(PATH)
    .value.bindings[0]?.tracks[0]?.channels.map(channel => channel.keys.map(key => key.value))

let release = () => {}
afterEach(() => {
  release()
  closeLevelDocuments()
  patchSequenceEditorView(PATH, { selected: [] })
})

describe("the Sequence editor's Auto Key", () => {
  it('keys the channel a move changed at the head, the scene keeping the actor at rest', () => {
    release = previewed(true)
    moveTo(3, 'move:box:1')
    expect(keysOf()?.slice(0, 3)).toEqual([[3], [], []])
    const held = useLevelStore.getState().level?.actors.find(actor => actor.id === box.id)
    expect(held?.transform).toEqual(box.transform)
    expect(undoLevel()).toBe(false)
  })

  // An old pick of a key gone, at the head, landed on the key the move made there.
  it('leaves the band its live picks, an old pick at the head not landing on the key made', () => {
    release = previewed(true)
    const held = sequenceDocuments.held(PATH).value
    sequenceDocuments.hold(PATH, addCut(held, { id: 'c', cameraId: box.id, start: 0 }))
    const trackId = held.bindings[0]?.tracks[0]?.id ?? ''
    patchSequenceEditorView(PATH, { selected: ['cut:c', keyRef(trackId, SECOND)] })

    moveTo(3, 'move:box:picks')

    expect(keysOf()?.[0]).toEqual([3])
    expect(sequenceEditorViewOf(PATH).selected).toEqual(['cut:c'])
  })

  it('makes one drag one undo step of the sequence', () => {
    release = previewed(true)
    moveTo(3, 'move:box:2')
    moveTo(4, 'move:box:2')
    expect(keysOf()?.[0]).toEqual([4])
    sequenceDocuments.undo(PATH)
    expect(keysOf()?.[0]).toEqual([])
  })

  // Its tab on its own stage, the scene's edit is the scene's: keyed, it would snap back in Details
  // and play on a stage that never holds the actor.
  it('keys nothing of the scene while its tab shows its own stage', () => {
    const cases: [number, string | null][] = [
      [3, null],
      [5, 'lvl-elsewhere'],
    ]
    for (const [at, linked] of cases) {
      release = previewed(true, linked)
      moveTo(at, `move:box:stage:${at}`)
      expect(keysOf()?.[0]).toEqual([])
      const held = useLevelStore.getState().level?.actors.find(actor => actor.id === box.id)
      expect(held?.transform.position[0]).toBe(at)
      release()
      release = () => {}
    }
  })

  // A model's tab in front edits the model, which its tab does not show.
  it('keys nothing of a model edited beside its scene', () => {
    release = previewed(true)
    const model = modelDocumentKey('Models/Box.glb')
    parkLevelDocument(model, 'Models/Box.glb', addActors(emptyLevel('Box'), [box]))
    showLevelDocument(model)

    moveTo(3, 'move:box:model')

    expect(keysOf()?.[0]).toEqual([])
    const held = useLevelStore.getState().level?.actors.find(actor => actor.id === box.id)
    expect(held?.transform.position[0]).toBe(3)
  })

  it('leaves the scene its edits while it is off', () => {
    release = previewed(false)
    moveTo(3, 'move:box:3')
    expect(keysOf()?.[0]).toEqual([])
    const held = useLevelStore.getState().level?.actors.find(actor => actor.id === box.id)
    expect(held?.transform.position[0]).toBe(3)
  })

  it('keys a light’s strength and colour as field tracks of its light, the light kept at rest', () => {
    release = previewed(true)
    editLevel('light:lamp:1', level =>
      replaceActor(level, { ...lamp, intensity: lamp.intensity * 2, color: '#ff0000' }),
    )
    const tracks = sequenceDocuments.held(PATH).value.bindings[1]?.tracks ?? []
    const keyed = (key: string) => tracks.find(track => trackKey(track) === key)?.channels
    expect(keyed('light.intensity')?.[0]?.keys.map(key => key.value)).toEqual([lamp.intensity * 2])
    // White to red: green and blue moved, red did not.
    expect(keyed('light.color')?.map(channel => channel.keys[0]?.value)).toEqual([undefined, 0, 0])
    const held = useLevelStore.getState().level?.actors.find(actor => actor.id === lamp.id)
    expect(held).toEqual(lamp)
  })

  it('keys where a camera rail’s mount stands, the rail kept at rest', () => {
    // `as`: `createActor` answers the union; this one is asked for a rail.
    const rail = createActor('cameraRail', { name: 'Rail' }) as ActorOf<'cameraRail'>
    const level = addActors(emptyLevel('Main'), [rail])
    openLevel('Scenes/Main.scene.json', level)
    let serial = 0
    const bound = bindActors(emptySequence('cinematic', level.id), [rail], () => `id${++serial}`)
    sequenceDocuments.hold(PATH, bound)
    useSequenceEditor.setState({ previewing: PATH })
    patchSequenceEditorView(PATH, { autoKey: true, playhead: SECOND })
    release = holdAutoKey()
    editLevel('rail:1', current => replaceActor(current, { ...rail, mountPosition: 0.5 }))
    const tracks = sequenceDocuments.held(PATH).value.bindings[0]?.tracks ?? []
    const mount = tracks.find(track => track.property === 'mountPosition')
    expect(mount?.channels[0]?.keys.map(key => [key.time, key.value])).toEqual([[SECOND, 0.5]])
    expect(useLevelStore.getState().level?.actors.find(one => one.id === rail.id)).toEqual(rail)
  })

  it('keys the arm of a camera crane, each setting its own track, the crane kept at rest', () => {
    // `as`: `createActor` answers the union; this one is asked for a crane.
    const crane = createActor('cameraCrane', { name: 'Crane' }) as ActorOf<'cameraCrane'>
    const level = addActors(emptyLevel('Main'), [crane])
    openLevel('Scenes/Main.scene.json', level)
    let serial = 0
    const bound = bindActors(emptySequence('cinematic', level.id), [crane], () => `id${++serial}`)
    sequenceDocuments.hold(PATH, bound)
    useSequenceEditor.setState({ previewing: PATH })
    patchSequenceEditorView(PATH, { autoKey: true, playhead: SECOND })
    release = holdAutoKey()
    const swung = { ...crane, armPitch: 30, armYaw: -45, lockMountPitch: true }
    editLevel('crane:1', current => replaceActor(current, swung))
    const tracks = sequenceDocuments.held(PATH).value.bindings[0]?.tracks ?? []
    const keysOf = (property: string) =>
      tracks
        .find(track => track.property === property)
        ?.channels[0]?.keys.map(key => [key.time, key.value])
    expect(keysOf('armPitch')).toEqual([[SECOND, 30]])
    expect(keysOf('armYaw')).toEqual([[SECOND, -45]])
    expect(keysOf('armLength')).toBeUndefined()
    // The lock no track keys stays the scene's.
    const kept = useLevelStore.getState().level?.actors.find(one => one.id === crane.id)
    expect(kept).toEqual({ ...crane, lockMountPitch: true })
  })

  // The reference's Current Focal Length, never the field of view it gives: the film camera's own
  // fields, one track each.
  it('keys a camera’s focal length and aperture as its film camera’s, the camera kept at rest', async () => {
    await loadEngineSchema()
    // `as`: `createActor` answers the union; this one is asked for a camera.
    const cam = createActor('camera', { name: 'Cam' }) as ActorOf<'camera'>
    const level = addActors(emptyLevel('Main'), [cam])
    openLevel('Scenes/Main.scene.json', level)
    let serial = 0
    const bound = bindActors(emptySequence('cinematic', level.id), [cam], () => `id${++serial}`)
    sequenceDocuments.hold(PATH, bound)
    useSequenceEditor.setState({ previewing: PATH })
    patchSequenceEditorView(PATH, { autoKey: true, playhead: SECOND })
    release = holdAutoKey()
    editLevel('lens:1', current =>
      replaceActor(current, { ...cam, cine: { focalLength: 85, aperture: 1.4 } }),
    )
    const tracks = sequenceDocuments.held(PATH).value.bindings[0]?.tracks ?? []
    const keyed = tracks.filter(track => track.channels.some(channel => channel.keys.length > 0))
    expect(keyed.map(trackKey).sort()).toEqual(['camera.aperture', 'camera.focalLength'])
    const keys = (key: string) =>
      tracks.find(track => trackKey(track) === key)?.channels[0]?.keys.map(one => one.value)
    expect(keys('camera.focalLength')).toEqual([85])
    expect(keys('camera.aperture')).toEqual([1.4])
    expect(useLevelStore.getState().level?.actors.find(one => one.id === cam.id)).toEqual(cam)
  })

  // A camera's own post-process, field by field as Details' « Post-traitement » writes it, and how
  // much of it the view takes: tracks of its look, and of its camera for the weight.
  it('keys a camera’s look and its weight, the camera kept at rest', async () => {
    await loadEngineSchema()
    // `as`: `createActor` answers the union; this one is asked for a camera.
    const cam = createActor('camera', { name: 'Cam' }) as ActorOf<'camera'>
    const level = addActors(emptyLevel('Main'), [cam])
    openLevel('Scenes/Main.scene.json', level)
    let serial = 0
    const bound = bindActors(emptySequence('cinematic', level.id), [cam], () => `id${++serial}`)
    sequenceDocuments.hold(PATH, bound)
    useSequenceEditor.setState({ previewing: PATH })
    patchSequenceEditorView(PATH, { autoKey: true, playhead: SECOND })
    release = holdAutoKey()
    editLevel('look:1', current =>
      replaceActor(current, {
        ...cam,
        postProcess: { colorSaturationMaster: 0.2, vignette: 0.9 },
        postProcessWeight: 0.5,
      }),
    )
    const tracks = sequenceDocuments.held(PATH).value.bindings[0]?.tracks ?? []
    const keys = (key: string) =>
      tracks.find(track => trackKey(track) === key)?.channels[0]?.keys.map(one => one.value)
    expect(keys('post.colorSaturationMaster')).toEqual([0.2])
    expect(keys('post.vignette')).toEqual([0.9])
    expect(keys('camera.postProcessBlendWeight')).toEqual([0.5])
    expect(useLevelStore.getState().level?.actors.find(one => one.id === cam.id)).toEqual(cam)
  })

  // Any engine setting Details writes by name, as the reference editor's Auto Key keys any
  // property: the scene keeps the very actor it had, no step of its own.
  it('keys any engine setting of a bound actor, the scene keeping the actor at rest', async () => {
    await loadEngineSchema()
    release = previewed(true)
    const engine = { light: { ...lamp.engine?.light, diffuseShare: 0.25, mobility: 'movable' } }
    editLevel('engine:lamp:1', level => replaceActor(level, { ...lamp, engine }))
    const tracks = sequenceDocuments.held(PATH).value.bindings[1]?.tracks ?? []
    const keyed = (key: string) => tracks.find(track => trackKey(track) === key)
    expect(keyed('light.diffuseShare')?.channels[0]?.keys.map(key => key.value)).toEqual([0.25])
    const mobility = keyed('light.mobility')
    expect(mobility?.property === 'field' && mobility.options).toEqual([
      'static',
      'stationary',
      'movable',
    ])
    expect(mobility?.channels[0]?.keys.map(key => key.value)).toEqual([2])
    const held = useLevelStore.getState().level?.actors.find(actor => actor.id === lamp.id)
    expect(held).toEqual(lamp)
    expect(undoLevel()).toBe(false)
  })

  // A light turned into a spot brings cone angles it had none of: what the edit changed is its
  // kind, no setting to key — the scene takes it.
  it('keys nothing of what a change of kind brings with it', async () => {
    await loadEngineSchema()
    release = previewed(true)
    editLevel('light:lamp:kind', level => replaceActor(level, { ...lamp, light: 'spot' }))
    const tracks = sequenceDocuments.held(PATH).value.bindings[1]?.tracks ?? []
    expect(tracks.map(trackKey)).toEqual(['transform'])
    const held = useLevelStore.getState().level?.actors.find(actor => actor.id === lamp.id)
    expect(held).toMatchObject({ light: 'spot' })
  })
})

// A following camera plays its keyed place from where its target stands, as an attachment: the
// world place it was moved to was keyed as is, and played back that far again from the target.
describe('Auto Key on a camera that follows another binding', () => {
  const BEHIND: Vec3 = [4, 1, 4]
  const cam = { ...createActor('camera', { name: 'Cam' }), id: 'cam' }
  const hero = { ...createActor('mesh', { name: 'Hero' }), id: 'hero' }
  const atRest = at([10, 0, 0])
  const resting = { ...cam, transform: atRest }
  const standing = { ...hero, transform: at([0, 0, -4]) }

  /** The camera following the hero, 4 m aside, 1 m up and 4 m behind, previewed at 1 s. */
  function following() {
    const level = addActors(emptyLevel('Main'), [resting, standing])
    openLevel('Scenes/Main.scene.json', level)
    const bound = bindActors(emptySequence('cinematic', level.id), [resting, standing], () => 'b')
    const bindings = bound.bindings.map((binding, at) =>
      at === 0
        ? { ...binding, id: 'camera', follow: { bindingId: 'hero', offset: BEHIND } }
        : { ...binding, id: 'hero' },
    )
    sequenceDocuments.hold(PATH, { ...bound, bindings })
    useSequenceEditor.setState({ previewing: PATH })
    patchSequenceEditorView(PATH, { autoKey: true, playhead: SECOND })
    return holdAutoKey()
  }

  it('keys the place it was moved to from where the target stands, the scene keeping it at rest', () => {
    release = following()
    // Seen at [4, 1, 0] — the hero's place plus the offset —, it is moved 2 m along x.
    editLevel('move:cam:aim', level =>
      setTransforms(level, new Map([[cam.id, { ...atRest, position: [6, 1, 0] }]])),
    )

    const camera = sequenceDocuments.held(PATH).value.bindings.find(one => one.id === 'camera')
    const values = camera?.tracks[0]?.channels.map(channel => channel.keys.map(key => key.value))
    expect(values?.slice(0, 3)).toEqual([[2], [], []])
    const held = useLevelStore.getState().level?.actors.find(actor => actor.id === cam.id)
    expect(held?.transform).toEqual(atRest)
  })
})

// A camera on a turned rail hangs in the rail's frame: its transform track keys that frame, its
// follow the world's axes from where it follows.
describe('Auto Key on a camera that aims, hung on a turned rail', () => {
  // `as`: `createActor` answers the union; this one is asked for a rail.
  const made = createActor('cameraRail', { name: 'Rail' }) as ActorOf<'cameraRail'>
  const rail: ActorOf<'cameraRail'> = {
    ...made,
    id: 'rail',
    transform: { ...made.transform, rotation: [0, 45, 0] },
  }
  const cam = { ...rigCamera(rail), id: 'cam' }
  const hero = { ...createActor('mesh', { name: 'Hero' }), id: 'hero' }

  /** The camera on the rail aiming at the hero as `aim` says, previewed at 1 s with Auto Key on. */
  function aiming(aim: Pick<SequenceBinding, 'lookAt' | 'follow'>, standing: Vec3) {
    const placed = { ...hero, transform: at(standing) }
    const level = addActors(emptyLevel('Main'), [rail, cam, placed])
    openLevel('Scenes/Main.scene.json', level)
    const bound = bindActors(emptySequence('cinematic', level.id), [cam, placed], () => 'b')
    const bindings = bound.bindings.map((binding, at) =>
      at === 0 ? { ...binding, id: 'camera', ...aim } : { ...binding, id: 'hero' },
    )
    sequenceDocuments.hold(PATH, { ...bound, bindings })
    useSequenceEditor.setState({ previewing: PATH })
    patchSequenceEditorView(PATH, { autoKey: true, playhead: SECOND })
    return holdAutoKey()
  }

  /** The camera's transform keys, channel by channel. */
  const camKeys = () =>
    sequenceDocuments
      .held(PATH)
      .value.bindings.find(one => one.id === 'camera')
      ?.tracks.find(track => track.property === 'transform')
      ?.channels.map(channel => channel.keys.map(key => key.value))

  // Seen in a review: each gizmo step keyed the turn it was left at, the aimed one, in the rail's frame.
  it('keys the place it was dragged to, not the turn its look at gives it', () => {
    // Straight ahead in the world: it looks along −Z, turned back 45° in the rail's frame.
    release = aiming({ lookAt: { bindingId: 'hero', offset: [0, 0, 0] } }, [0, 1.6, -10])
    editLevel('move:cam:rail', level =>
      setTransforms(
        level,
        new Map([[cam.id, { ...cam.transform, position: [2, 1.6, 0], rotation: [0, -45, 0] }]]),
      ),
    )

    expect(camKeys()?.slice(0, 6)).toEqual([[2], [], [], [], [], []])
  })

  // Seen in a review: the place keyed played back elsewhere than where it was dropped.
  it('keys a following camera from where it follows, on the world’s axes', () => {
    release = aiming({ follow: { bindingId: 'hero', offset: [4, 1, 4] } }, [0, 0, -4])
    // Seen at [4, 1, 0] in the world, it is moved 2 m along the world's x.
    const dropped = pointInParent(rail.transform, [6, 1, 0])
    editLevel('move:cam:rail', level =>
      setTransforms(level, new Map([[cam.id, { ...cam.transform, position: dropped }]])),
    )

    expect(camKeys()?.slice(0, 3)).toEqual([[2], [], []])
  })
})

describe('a drag of the handles on an actor of the sequence’s own', () => {
  const ghost = { ...createActor('camera', { name: 'Ghost' }), id: 'ghost' }

  /** The sequence previewed carrying the ghost, Auto Key on or off, its tracks as given. */
  const carrying = (autoKey: boolean, tracks: SequenceTrack[] = []) => {
    sequenceDocuments.hold(PATH, {
      ...emptySequence('cinematic', null),
      bindings: [{ id: 'b', actorId: ghost.id, name: ghost.name, tracks, spawn: ghost }],
    })
    useSequenceEditor.setState({ previewing: PATH })
    patchSequenceEditorView(PATH, { autoKey })
  }

  afterEach(() => {
    useSequenceEditor.setState({ previewing: null })
    sequenceDocuments.forget(PATH)
    acted.mockReset()
    clearLog()
  })

  // Auto Key on, as for an actor of the scene: the drag keys what it moved, at the head.
  it('keys the channels it moved in the sequence previewed, nothing for a drag that moved none', () => {
    carrying(true)
    const at = box.transform
    const [x, y, z] = at.position

    expect(moveSpawn('ghost', at, { ...at, position: [x + 2, y, z] })).toBe(true)
    expect(moveSpawn('ghost', at, at)).toBe(false)

    expect(acted.mock.calls).toEqual([
      [
        'levelSequence.addKey',
        {
          path: PATH,
          actorIds: ['ghost'],
          property: 'transform',
          values: [x + 2, null, null, null, null, null, null, null, null],
          // Auto Key's: the band's pick stays — it took the cut picked, Details and Delete with it.
          keepPicks: true,
        },
        'ui',
      ],
    ])
  })

  // Its own following another it carries: seen where it follows, it keys from there.
  it('keys the place a following one was moved to from where its target stands', () => {
    const mark = { ...createActor('mesh', { name: 'Mark' }), id: 'mark' }
    const placed = { ...mark, transform: at([0, 0, -4]) }
    sequenceDocuments.hold(PATH, {
      ...emptySequence('cinematic', null),
      bindings: [
        {
          id: 'b',
          actorId: ghost.id,
          name: ghost.name,
          tracks: [],
          spawn: ghost,
          follow: { bindingId: 'm', offset: [4, 1, 4] },
        },
        { id: 'm', actorId: mark.id, name: mark.name, tracks: [], spawn: placed },
      ],
    })
    useSequenceEditor.setState({ previewing: PATH })
    patchSequenceEditorView(PATH, { autoKey: true, playhead: SECOND })
    const seen = at([4, 1, 0])

    moveSpawn('ghost', seen, { ...seen, position: [6, 1, 0] })

    expect(acted).toHaveBeenCalledWith(
      'levelSequence.addKey',
      expect.objectContaining({ values: [2, null, null, null, null, null, null, null, null] }),
      'ui',
    )
  })

  // Seen in a review: under a turned rail of its own, the place keyed played back elsewhere.
  it('keys a following one hung on a turned rail from where its target stands, on the world’s axes', () => {
    // `as`: `createActor` answers the union; this one is asked for a rail.
    const made = createActor('cameraRail', { name: 'Rail' }) as ActorOf<'cameraRail'>
    const rail: ActorOf<'cameraRail'> = {
      ...made,
      id: 'rail',
      transform: { ...made.transform, rotation: [0, 45, 0] },
    }
    const mark = { ...createActor('mesh', { name: 'Mark' }), id: 'mark', transform: at([0, 0, -4]) }
    const hung = { ...ghost, parentId: rail.id }
    sequenceDocuments.hold(PATH, {
      ...emptySequence('cinematic', null),
      bindings: [
        { id: 'r', actorId: rail.id, name: rail.name, tracks: [], spawn: rail },
        {
          id: 'b',
          actorId: ghost.id,
          name: ghost.name,
          tracks: [],
          spawn: hung,
          follow: { bindingId: 'm', offset: [4, 1, 4] },
        },
        { id: 'm', actorId: mark.id, name: mark.name, tracks: [], spawn: mark },
      ],
    })
    useSequenceEditor.setState({ previewing: PATH })
    patchSequenceEditorView(PATH, { autoKey: true, playhead: SECOND })
    // Seen at [4, 1, 0] in the world, it is moved 2 m along the world's x.
    const seen = { ...ghost.transform, position: pointInParent(rail.transform, [4, 1, 0]) }
    const moved = { ...seen, position: pointInParent(rail.transform, [6, 1, 0]) }

    moveSpawn('ghost', seen, moved)

    expect(acted).toHaveBeenCalledWith(
      'levelSequence.addKey',
      expect.objectContaining({ values: [2, null, null, null, null, null, null, null, null] }),
      'ui',
    )
  })

  // Auto Key off, as the reference editor moves a spawnable's own transform: where it stands at
  // rest in the sequence, the channels the drag moved, one step of the sequence.
  it('moves its place at rest in the sequence while Auto Key is off', () => {
    carrying(false)
    const at = ghost.transform
    const [x, y, z] = at.position

    expect(
      moveSpawn('ghost', { ...at, position: [x + 5, y, z] }, { ...at, position: [x + 7, y, z] }),
    ).toBe(true)

    expect(acted.mock.calls).toEqual([
      [
        'levelSequence.updateSpawn',
        {
          path: PATH,
          actorId: 'ghost',
          patch: { transform: { ...at, position: [x + 7, y, z] } },
        },
        'ui',
      ],
    ])
  })

  // Its transform track's keys hold what they key: a drag moves the rest of its place at rest, and
  // says Auto Key or a key changes the keyed ones; one that moved only those takes no step, and
  // says it wrote nothing, so the stand-in goes back where the sequence holds it.
  it('moves only what its track does not key while Auto Key is off, saying so', () => {
    const keyedX: SequenceTrack = {
      id: 't',
      property: 'transform',
      channels: Array.from({ length: 9 }, (_, at) => ({
        keys:
          at === 0
            ? [
                {
                  time: 0,
                  value: 4,
                  interpolation: 'cubic',
                  tangentMode: 'auto',
                  arrive: 0,
                  leave: 0,
                },
              ]
            : [],
      })),
    }
    carrying(false, [keyedX])
    const at = ghost.transform
    const [x, y, z] = at.position
    const said = () => useLogStore.getState().entries.map(entry => entry.text)
    const keyedSaid = i18n.t('sequenceEditor.keyedDrag', { name: 'Ghost' })

    expect(moveSpawn('ghost', at, { ...at, position: [x + 1, y + 2, z] })).toBe(true)

    expect(acted.mock.calls).toEqual([
      [
        'levelSequence.updateSpawn',
        { path: PATH, actorId: 'ghost', patch: { transform: { ...at, position: [x, y + 2, z] } } },
        'ui',
      ],
    ])
    expect(said()).toEqual([keyedSaid])
    acted.mockReset()

    expect(moveSpawn('ghost', at, { ...at, position: [x + 3, y, z] })).toBe(false)

    expect(acted).not.toHaveBeenCalled()
    expect(said()).toEqual([keyedSaid, keyedSaid])
  })
})
