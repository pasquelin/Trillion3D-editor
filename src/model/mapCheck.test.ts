import { describe, expect, it } from 'vitest'
import { ofKind } from '@/testing/actor-fixtures'
import { at, createComponent, emptyLevel, meshActor } from './factory'
import type { Actor, ActorOf, Level } from './level'
import {
  isProjectPath,
  mapCheck,
  wornMaterials,
  type GuiClick,
  type MapCheckFacts,
  type PlayedThen,
} from './mapCheck'
import type { StartSequence } from './gameMode'
import type { EventThen } from './sequence'
import { grassType, grassVariety } from '@/features/foliage/foliageDefaults'
import { reliefLayer } from '@/shared/domain/world'

const HERO = 'Models/Hero/native/full/manifest.json'

const facts = (files: string[], materials: Record<string, string[]> = {}): MapCheckFacts => ({
  files: new Set(files),
  materials: new Map(Object.entries(materials)),
})

const scene = (...actors: Actor[]): Level => ({ ...emptyLevel('Main'), actors })

describe('Map Check', () => {
  it('says nothing of a scene whose actors cite files that are there', () => {
    const crate = { ...meshActor('box', 'Crate'), materialFile: 'Materials/Wood.mtlx' }
    const hero = ofKind('model', { name: 'Hero', source: HERO })
    expect(mapCheck(scene(crate, hero), facts(['Materials/Wood.mtlx', HERO]))).toEqual([])
  })

  it('names an actor citing a file the project no longer holds, and where it cites it', () => {
    const crate = meshActor('box', 'Crate')
    crate.material.map = 'Images/wood.png'
    const spinner = { ...meshActor('box', 'Spinner'), id: 'spin' }
    spinner.components = [createComponent('script', { source: 'Scripts/Spin.ts' })]
    expect(mapCheck(scene(crate, spinner), facts([]))).toEqual([
      expect.objectContaining({
        kind: 'missingFile',
        severity: 'error',
        actorName: 'Crate',
        path: 'Images/wood.png',
        field: 'material.map',
      }),
      expect.objectContaining({ kind: 'missingFile', path: 'Scripts/Spin.ts' }),
    ])
  })

  it('never takes a name, a tag, a colour or a library clip for a path', () => {
    const crate = { ...meshActor('box', 'Props/Crate.001'), tags: ['Level/Two.b'] }
    const hero = ofKind('model', {
      source: HERO,
      animation: { mode: 'asset', clip: 'bundled:Walk.glb' },
    })
    expect(mapCheck(scene(crate, hero), facts([HERO]))).toEqual([])
    expect(isProjectPath('#ff0000')).toBe(false)
    expect(isProjectPath('https://example.com/a.png')).toBe(false)
    expect(isProjectPath('/Images/a b.png')).toBe(true)
  })

  it('says a model draws nothing when it has no source, or one that is no compiled model', () => {
    const empty = ofKind('model', { name: 'Empty' })
    const glb = ofKind('model', { name: 'Raw', source: 'Models/Hero.glb' })
    expect(mapCheck(scene(empty, glb), facts(['Models/Hero.glb']))).toEqual([
      expect.objectContaining({ kind: 'modelSource', reason: 'notManifest', severity: 'error' }),
      expect.objectContaining({ kind: 'modelSource', reason: 'empty', severity: 'warning' }),
    ])
  })

  it('warns of a sound or an effect left with nothing to play', () => {
    const issues = mapCheck(scene(ofKind('ambientSound'), ofKind('particleEffect')), facts([]))
    expect(issues.map(issue => issue.kind === 'nothingToPlay' && issue.what)).toEqual([
      'sound',
      'effect',
    ])
  })

  it('warns of two Player Starts whose capsules cross, never of two set apart', () => {
    const one = ofKind('playerStart', { id: 'a', name: 'A', transform: at([0, 0, 0]) })
    const twin = ofKind('playerStart', { id: 'b', name: 'B', transform: at([0.3, 0, 0]) })
    const far = ofKind('playerStart', { id: 'c', name: 'C', transform: at([5, 0, 0]) })
    expect(mapCheck(scene(one, twin, far), facts([]))).toEqual([
      expect.objectContaining({ kind: 'startsOverlap', actorId: 'a', otherId: 'b' }),
    ])
  })

  it('reads the capsule of the avatar the scene spawns, never its game mode’s', () => {
    const one = ofKind('playerStart', { id: 'a', transform: at([0, 0, 0]) })
    const twin = ofKind('playerStart', { id: 'b', transform: at([1.5, 0, 0]) })
    const wide = scene(one, twin)
    wide.settings.player.character = { capsuleRadius: 1 }
    expect(mapCheck(wide, facts([]))).toHaveLength(0)
    const avatar = { ...facts([]), capsule: { radius: 1, height: 1.76 } }
    expect(mapCheck(wide, avatar)).toHaveLength(1)
  })

  it('says a constraint holds nothing: no body, a body gone, a body the simulation leaves still', () => {
    const floor: ActorOf<'mesh'> = { ...meshActor('box', 'Floor'), id: 'floor', physics: 'none' }
    const none = ofKind('constraint', { id: 'k1', name: 'Hinge' })
    const gone = ofKind('constraint', { id: 'k2', name: 'Door', actorA: 'nobody' })
    const still = ofKind('constraint', { id: 'k3', name: 'Gate', actorA: 'floor' })
    const reasons = mapCheck(scene(floor, none, gone, still), facts([])).map(issue =>
      issue.kind === 'constraintBody' ? [issue.reason, issue.severity] : null,
    )
    expect(reasons).toEqual([
      ['missing', 'error'],
      ['noPhysics', 'error'],
      ['none', 'warning'],
    ])
  })

  // Its fix — a body given physics — is rows the project's off hides: the joint simulates nothing.
  it('says nothing of a constraint while the project switches the physics off', () => {
    const gone = ofKind('constraint', { id: 'k2', name: 'Door', actorA: 'nobody' })
    const kinds = (modules?: Record<string, boolean>) =>
      mapCheck(scene(gone), facts([]), undefined, modules).map(issue => issue.kind)

    expect(kinds(undefined)).toEqual(['constraintBody'])
    expect(kinds({ physics: false })).toEqual([])
    expect(kinds({ sky: false })).toEqual(['constraintBody'])
  })

  // Hung while the sky is off, the picture is read by nothing: its file gone is no fault yet.
  it('says nothing of a sky hung behind the scene while the project switches the sky off', () => {
    const level = scene()
    const hung = { ...level, settings: { ...level.settings, skybox: 'Skyboxes/Gone.gltf' } }
    const paths = (modules?: Record<string, boolean>) =>
      mapCheck(hung, facts([]), undefined, modules).flatMap(issue =>
        issue.kind === 'sceneFile' ? [issue.path] : [],
      )

    expect(paths(undefined)).toEqual(['Skyboxes/Gone.gltf'])
    expect(paths({ sky: false })).toEqual([])
  })

  // Its fix — a system picked, a file found — is rows the project's off hides: it plays nothing.
  it('says nothing of a particle effect while the project switches the particles off', () => {
    const idle = ofKind('particleEffect', { id: 'e1', name: 'Idle' })
    const system = 'Effects/Gone.particles.json'
    const gone = ofKind('particleEffect', { id: 'e2', name: 'Fire', system })
    const kinds = (modules?: Record<string, boolean>) =>
      mapCheck(scene(idle, gone), facts([]), undefined, modules).map(issue => issue.kind)

    expect(kinds(undefined)).toEqual(['missingFile', 'nothingToPlay'])
    expect(kinds({ particles: false })).toEqual([])
    expect(kinds({ physics: false })).toEqual(['missingFile', 'nothingToPlay'])
  })

  // Built nowhere while the terrain is off: its heightmap and its grass's models are read by none.
  it('says nothing of a landscape while the project switches the terrain off', () => {
    const hills = reliefLayer({ assetId: 'Terrain/Hills/height.exr' }, { id: 'hills' })
    const blades = grassVariety({ mesh: 'Models/Blades/native/full/manifest.json' })
    const level: Level = {
      ...scene(),
      world: { layers: [hills] },
      foliage: { types: [], volumes: [], grass: [grassType({ id: 'g', varieties: [blades] })] },
    }
    const places = (modules?: Record<string, boolean>) =>
      mapCheck(level, facts([]), undefined, modules).flatMap(issue =>
        issue.kind === 'sceneFile' ? [issue.place] : [],
      )

    expect(places(undefined)).toEqual(['world', 'foliage'])
    expect(places({ terrain: false })).toEqual([])
  })

  // Played nowhere while the animation is off: no sequence, no clip a model plays, is read.
  it('says nothing of what plays while the project switches the animation off', () => {
    const idle = ofKind('sequencePlayer', { id: 's1', name: 'Idle' })
    const clip = 'Animations/Gone.glb'
    const walker = ofKind('model', { id: 'm1', source: HERO, animation: { mode: 'asset', clip } })
    const opening = { startSequence: { sequence: 'Sequences/Gone.seq.json' } }
    const kinds = (modules?: Record<string, boolean>) =>
      mapCheck(scene(idle, walker), facts([HERO]), opening, modules).map(issue => issue.kind)

    expect(kinds(undefined)).toEqual(
      expect.arrayContaining(['missingFile', 'startSequence', 'nothingToPlay']),
    )
    expect(kinds({ animation: false })).toEqual([])
    expect(kinds({ physics: false })).toEqual(kinds(undefined))
  })

  it('says a Sequence Player plays nothing: no sequence, or one the project lacks', () => {
    const idle = ofKind('sequencePlayer', { id: 's1', name: 'Idle' })
    const gone = ofKind('sequencePlayer', { id: 's2', sequence: 'Sequences/Gone.seq.json' })
    // At the project's root: a file name alone, which reads as no path to the walk of an actor.
    const loose = ofKind('sequencePlayer', { id: 's3', sequence: 'Loose.seq.json' })
    const kept = ofKind('sequencePlayer', { id: 's4', sequence: 'Kept.seq.json' })
    const issues = mapCheck(scene(idle, gone, loose, kept), facts(['Kept.seq.json']))
    expect(issues).toEqual([
      expect.objectContaining({
        kind: 'missingFile',
        severity: 'error',
        actorId: 's2',
        path: 'Sequences/Gone.seq.json',
        field: 'sequence',
      }),
      expect.objectContaining({ kind: 'missingFile', actorId: 's3', path: 'Loose.seq.json' }),
      expect.objectContaining({ kind: 'nothingToPlay', severity: 'warning', what: 'sequence' }),
    ])
  })

  it('says a Sequence Player waiting on a trigger never plays: none chosen, or one gone', () => {
    const door = ofKind('trigger', { id: 'door', name: 'Door' })
    const sequence = 'Sequences/Intro.seq.json'
    const waiting = (id: string, trigger?: string) =>
      ofKind('sequencePlayer', { id, sequence, when: 'trigger', ...(trigger && { trigger }) })
    const level = scene(door, waiting('p1'), waiting('p2', 'nobody'), waiting('p3', 'door'))
    const reasons = mapCheck(level, facts([sequence])).map(issue =>
      issue.kind === 'playerTrigger' ? [issue.actorId, issue.reason, issue.severity] : null,
    )
    expect(reasons).toEqual([
      ['p2', 'missing', 'error'],
      ['p1', 'none', 'warning'],
    ])
    // Played as the scene starts, it waits on nothing: the trigger it names is no matter.
    const atStart = { ...waiting('p4', 'nobody'), when: undefined }
    expect(mapCheck(scene(atStart), facts([sequence]))).toEqual([])
  })

  it('says a Sequence Player waiting on an event never plays when it names none', () => {
    const sequence = 'Sequences/Intro.seq.json'
    const waiting = (id: string, event?: string) =>
      ofKind('sequencePlayer', { id, sequence, when: 'event', ...(event && { event }) })
    const level = scene(waiting('p1'), waiting('p2', '  '), waiting('p3', 'Alarm'))
    expect(mapCheck(level, facts([sequence]))).toEqual([
      expect.objectContaining({ kind: 'playerEvent', severity: 'warning', actorId: 'p1' }),
      expect.objectContaining({ kind: 'playerEvent', actorId: 'p2' }),
    ])
  })

  it('says a binding override naming an actor no longer in the scene: it plays on nothing', () => {
    const sequence = 'Sequences/Intro.seq.json'
    const statue = ofKind('mesh', { id: 'statue', name: 'Statue' })
    const overriding = ofKind('sequencePlayer', {
      id: 'p1',
      sequence,
      bindings: { b1: 'statue', b2: 'gone', b3: '' },
    })
    expect(mapCheck(scene(statue, overriding), facts([sequence]))).toEqual([
      expect.objectContaining({
        kind: 'playerBinding',
        severity: 'error',
        actorId: 'p1',
        bindingId: 'b2',
        missingId: 'gone',
      }),
    ])
  })

  it('finds a Sequence Player’s sequence as the game does: its spaces and leading slash aside', () => {
    const kept = 'Sequences/Intro.seq.json'
    const padded = ofKind('sequencePlayer', { id: 'p1', sequence: ` /${kept} ` })
    expect(mapCheck(scene(padded), facts([kept]))).toEqual([])
    // One climbing above the project names no file of it.
    const out = ofKind('sequencePlayer', { id: 'p2', sequence: '../Intro.seq.json' })
    expect(mapCheck(scene(out), facts([kept]))).toEqual([
      expect.objectContaining({ kind: 'missingFile', actorId: 'p2', path: '../Intro.seq.json' }),
    ])
  })

  // Map Check said nothing: the sequence ended, and nothing followed.
  it('says a Sequence Player whose end opens no scene, or plays no sequence, does nothing', () => {
    const sequence = 'Sequences/Intro.seq.json'
    const ending = (id: string, patch: Partial<ActorOf<'sequencePlayer'>>) =>
      ofKind('sequencePlayer', { id, sequence, ...patch })
    const level = scene(
      ending('p1', { atEnd: 'openScene' }),
      ending('p2', { atEnd: 'playSequence' }),
      ending('p3', { atEnd: 'openScene', endScene: { scene: 'Scenes/House.scene.json' } }),
      ending('p4', { atEnd: 'playSequence', endSequence: sequence }),
      // Nothing at its end: what it would go to is no matter.
      ending('p5', { atEnd: 'nothing' }),
    )
    expect(mapCheck(level, facts([sequence, 'Scenes/House.scene.json']))).toEqual([
      expect.objectContaining({
        kind: 'playerEnd',
        severity: 'warning',
        actorId: 'p1',
        what: 'scene',
      }),
      expect.objectContaining({ kind: 'playerEnd', actorId: 'p2', what: 'sequence' }),
    ])
  })

  // Map Check named a file the player never reads: its end does something else.
  it('checks only what a Sequence Player’s end goes to, as its end says', () => {
    const sequence = 'Sequences/Intro.seq.json'
    const gone = {
      endScene: { scene: 'Scenes/Gone.scene.json' },
      endSequence: 'Sequences/Gone.seq.json',
    }
    const level = scene(
      ofKind('sequencePlayer', { id: 'p1', sequence, ...gone }),
      ofKind('sequencePlayer', { id: 'p2', sequence, atEnd: 'nothing', ...gone }),
      ofKind('sequencePlayer', { id: 'p3', sequence, atEnd: 'openScene', ...gone }),
      ofKind('sequencePlayer', { id: 'p4', sequence, atEnd: 'playSequence', ...gone }),
    )
    expect(mapCheck(level, facts([sequence]))).toEqual([
      expect.objectContaining({
        kind: 'missingFile',
        actorId: 'p3',
        path: 'Scenes/Gone.scene.json',
        field: 'endScene.scene',
      }),
      expect.objectContaining({
        kind: 'missingFile',
        actorId: 'p4',
        path: 'Sequences/Gone.seq.json',
        field: 'endSequence',
      }),
    ])
  })

  it('names the sequence a Sequence Player plays next when the project lacks it, at its root too', () => {
    const sequence = 'Sequences/Intro.seq.json'
    const next = (id: string, endSequence: string) =>
      ofKind('sequencePlayer', { id, sequence, atEnd: 'playSequence', endSequence })
    const level = scene(
      next('p1', 'Sequences/Gone.seq.json'),
      next('p2', 'Loose.seq.json'),
      next('p3', ` /${sequence}`),
    )
    expect(mapCheck(level, facts([sequence]))).toEqual([
      expect.objectContaining({
        kind: 'missingFile',
        severity: 'error',
        actorId: 'p1',
        path: 'Sequences/Gone.seq.json',
        field: 'endSequence',
      }),
      expect.objectContaining({
        kind: 'missingFile',
        actorId: 'p2',
        path: 'Loose.seq.json',
        field: 'endSequence',
      }),
    ])
  })

  // The game plays a sequence named by its file name or by a player's name: Map Check said none.
  it('finds the sequence a Sequence Player plays next as the game does: by file name or player', () => {
    const sequence = 'Sequences/Intro.seq.json'
    const outro = 'Sequences/Outro.seq.json'
    const next = (id: string, endSequence: string) =>
      ofKind('sequencePlayer', { id, sequence, atEnd: 'playSequence', endSequence })
    const level = scene(
      next('p1', 'Outro'),
      next('p2', 'Credits'),
      { ...next('p3', 'Nobody'), name: 'Credits' },
      // Its own sequence gone, the game never finds it by its name.
      { ...next('p4', 'Lost'), name: 'Shadow', sequence: 'Sequences/Gone.seq.json' },
      next('p5', 'Shadow'),
    )
    expect(mapCheck(level, facts([sequence, outro]))).toEqual([
      expect.objectContaining({ kind: 'missingFile', actorId: 'p3', path: 'Nobody' }),
      expect.objectContaining({ kind: 'missingFile', actorId: 'p4', field: 'sequence' }),
      expect.objectContaining({ kind: 'missingFile', actorId: 'p4', path: 'Lost' }),
      expect.objectContaining({ kind: 'missingFile', actorId: 'p5', path: 'Shadow' }),
    ])
  })

  // The game lists no sequence of the trash: Map Check found one there, and said nothing.
  it('finds no sequence in the trash, as the game finds none there', () => {
    const intro = 'Sequences/Intro.seq.json'
    const trashed = '.trash/Outro.seq.json'
    const level = scene(
      ofKind('sequencePlayer', {
        id: 'p1',
        sequence: intro,
        atEnd: 'playSequence',
        endSequence: 'Outro',
      }),
      { ...ofKind('sequencePlayer', { id: 'p2', sequence: trashed }), name: 'Binned' },
      ofKind('sequencePlayer', {
        id: 'p3',
        sequence: intro,
        atEnd: 'playSequence',
        endSequence: 'Binned',
      }),
    )
    expect(mapCheck(level, facts([intro, trashed]))).toEqual([
      expect.objectContaining({ kind: 'missingFile', actorId: 'p1', path: 'Outro' }),
      expect.objectContaining({ kind: 'missingFile', actorId: 'p2', path: trashed }),
      expect.objectContaining({ kind: 'missingFile', actorId: 'p3', path: 'Binned' }),
    ])
  })

  // The game lists Level Sequences alone: Map Check found a model or a script named, said nothing.
  it('finds no sequence in a file of another kind, as the game finds none there', () => {
    const intro = 'Sequences/Intro.seq.json'
    const model = 'Models/Ship.glb'
    const script = 'Scripts/intro.ts'
    const level = scene(
      { ...ofKind('sequencePlayer', { id: 'p1', sequence: model }), name: 'Ship' },
      ofKind('sequencePlayer', { id: 'p2', sequence: script }),
      ofKind('sequencePlayer', {
        id: 'p3',
        sequence: intro,
        atEnd: 'playSequence',
        endSequence: 'Ship',
      }),
    )
    expect(mapCheck(level, facts([intro, model, script]))).toEqual([
      expect.objectContaining({ kind: 'missingFile', actorId: 'p1', path: model }),
      expect.objectContaining({ kind: 'missingFile', actorId: 'p2', path: script }),
      expect.objectContaining({ kind: 'missingFile', actorId: 'p3', path: 'Ship' }),
    ])
  })

  it('says the game mode’s start sequence the project lacks, found as the game finds it', () => {
    const intro = 'Sequences/Intro.seq.json'
    const level = scene()
    const starting = (sequence: string) =>
      mapCheck(level, facts([intro]), { startSequence: { sequence } })
    // By its path, a leading slash and spaces aside, or by its file name.
    expect(starting(` /${intro} `)).toEqual([])
    expect(starting('Intro')).toEqual([])
    const lacking = (path: string) => [
      { severity: 'error', kind: 'startSequence', field: 'sequence', path },
    ]
    expect(starting('Sequences/Outro.seq.json')).toEqual(lacking('Sequences/Outro.seq.json'))
    expect(starting('Outro')).toEqual(lacking('Outro'))
    // None in the trash: the game lists none there.
    const trashed = '.trash/Intro.seq.json'
    expect(mapCheck(level, facts([trashed]), { startSequence: { sequence: trashed } })).toEqual(
      lacking(trashed),
    )
    // Among the project's sequences only: no scene's Sequence Player answers for it by its name.
    const opening = ofKind('sequencePlayer', { name: 'Opening', sequence: intro })
    expect(
      mapCheck(scene(opening), facts([intro]), { startSequence: { sequence: 'Opening' } }),
    ).toEqual(lacking('Opening'))
    // No game mode, or no start sequence: nothing to say.
    expect(mapCheck(level, facts([]), {})).toEqual([])
    expect(mapCheck(level, facts([]))).toEqual([])
  })

  it('checks what the start sequence’s end goes to as a Sequence Player’s, each said once', () => {
    const intro = 'Sequences/Intro.seq.json'
    const house = 'Scenes/House.scene.json'
    const opening = ofKind('sequencePlayer', { name: 'Opening', sequence: intro })
    const ending = (end: Omit<StartSequence, 'sequence'>) =>
      mapCheck(scene(opening), facts([intro, house]), {
        startSequence: { sequence: intro, ...end },
      })
    expect(ending({ atEnd: 'openScene', endScene: { scene: 'Scenes/Gone.scene.json' } })).toEqual([
      {
        severity: 'error',
        kind: 'startSequence',
        field: 'endScene',
        path: 'Scenes/Gone.scene.json',
      },
    ])
    expect(ending({ atEnd: 'openScene', endScene: { scene: house } })).toEqual([])
    // A scene by its name alone is the game's to find.
    expect(ending({ atEnd: 'openScene', endScene: { scene: 'Town' } })).toEqual([])
    expect(ending({ atEnd: 'playSequence', endSequence: 'Outro' })).toEqual([
      { severity: 'error', kind: 'startSequence', field: 'endSequence', path: 'Outro' },
    ])
    // Found as the game finds what an end plays: a file name, a Sequence Player's name.
    expect(ending({ atEnd: 'playSequence', endSequence: 'Intro' })).toEqual([])
    expect(ending({ atEnd: 'playSequence', endSequence: 'Opening' })).toEqual([])
    // An end naming nothing does nothing.
    expect(ending({ atEnd: 'openScene' })).toEqual([
      { severity: 'warning', kind: 'startSequence', field: 'endScene', path: null },
    ])
    expect(ending({ atEnd: 'playSequence', endSequence: ' ' })).toEqual([
      { severity: 'warning', kind: 'startSequence', field: 'endSequence', path: null },
    ])
    // Read only as its end says.
    expect(
      ending({ atEnd: 'nothing', endScene: { scene: 'Scenes/Gone.scene.json' }, endSequence: 'X' }),
    ).toEqual([])
  })

  it('names an image a worn material cites that the project no longer holds', () => {
    const crate = { ...meshActor('box', 'Crate'), materialFile: 'Materials/Wood.mtlx' }
    const known = facts(['Materials/Wood.mtlx'], { 'Materials/Wood.mtlx': ['Images/grain.png'] })
    expect(mapCheck(scene(crate), known)).toEqual([
      expect.objectContaining({
        kind: 'materialFile',
        material: 'Materials/Wood.mtlx',
        path: 'Images/grain.png',
      }),
    ])
    expect(wornMaterials(scene(crate))).toEqual(['Materials/Wood.mtlx'])
  })

  it('names what the scene itself cites and lacks, by the place it is set', () => {
    const level = scene()
    level.settings.gui = ['GUI/HUD.ui.json']
    expect(mapCheck(level, facts([]))).toEqual([
      expect.objectContaining({ kind: 'sceneFile', place: 'settings', path: 'GUI/HUD.ui.json' }),
    ])
  })

  it('puts every error before the warnings', () => {
    const quiet = ofKind('ambientSound')
    const broken = { ...meshActor('box', 'Crate'), materialFile: 'Materials/Gone.mtlx' }
    const issues = mapCheck(scene(quiet, broken), facts([]))
    expect(issues.map(issue => issue.severity)).toEqual(['error', 'warning'])
  })

  it('judges an actor again once it changes, or once the files are read again', () => {
    const crate = { ...meshActor('box', 'Crate'), materialFile: 'Materials/Wood.mtlx' }
    const known = facts(['Materials/Wood.mtlx'])
    expect(mapCheck(scene(crate), known)).toEqual([])

    const moved = { ...crate, materialFile: 'Materials/Gone.mtlx' }
    expect(mapCheck(scene(moved), known)).toEqual([
      expect.objectContaining({ kind: 'missingFile', path: 'Materials/Gone.mtlx' }),
    ])
    expect(wornMaterials(scene(moved))).toEqual(['Materials/Gone.mtlx'])
    expect(mapCheck(scene(crate), facts([]))).toEqual([
      expect.objectContaining({ kind: 'missingFile', path: 'Materials/Wood.mtlx' }),
    ])
  })
})

describe('what the events of a played sequence do then, by Map Check', () => {
  const INTRO = 'Sequences/Intro.seq.json'
  const SHOT = 'Sequences/Shot.seq.json'
  const OUTRO = 'Sequences/Outro.seq.json'
  const HOUSE = 'Scenes/House.scene.json'
  const read = (sequences: Record<string, PlayedThen[]>): MapCheckFacts => ({
    ...facts([INTRO, SHOT, OUTRO, HOUSE]),
    sequences: new Map(Object.entries(sequences)),
  })
  /** The event `event` of `sequence`, its id its name, doing `then` as a play tells it. */
  const told = (sequence: string, event: string, then: EventThen): PlayedThen => ({
    sequence,
    eventId: event,
    event,
    then,
  })

  it('says an event opening a scene, or playing a sequence, the project lacks, nested ones too', () => {
    const level = scene(ofKind('sequencePlayer', { id: 'p1', name: 'Intro', sequence: INTRO }))
    const issues = mapCheck(
      level,
      read({
        [INTRO]: [
          told(INTRO, 'Leave', { kind: 'openScene', travel: { scene: 'Scenes/Gone.scene.json' } }),
          told(INTRO, 'Home', { kind: 'openScene', travel: { scene: HOUSE } }),
          // Found as the game finds it: a file name, a Sequence Player's name.
          told(INTRO, 'Roll', { kind: 'playSequence', sequence: 'Outro' }),
          told(INTRO, 'Again', { kind: 'playSequence', sequence: 'Intro' }),
          // A scene by its name alone is the game's to find.
          told(INTRO, 'Town', { kind: 'openScene', travel: { scene: 'Town' } }),
          // One of a sequence it nests, as it plays it.
          told(SHOT, 'Cut', { kind: 'playSequence', sequence: 'Credits' }),
        ],
      }),
    )
    expect(issues).toEqual([
      {
        severity: 'error',
        kind: 'eventThen',
        actorId: 'p1',
        actorName: 'Intro',
        sequence: INTRO,
        eventId: 'Leave',
        event: 'Leave',
        what: 'scene',
        path: 'Scenes/Gone.scene.json',
        led: false,
      },
      // Nested in what the player plays: played by it too.
      expect.objectContaining({ sequence: SHOT, path: 'Credits', led: false }),
    ])
  })

  // Said under the player alone, as though it played the sequence its end only leads to.
  it('tells what a player plays, or nests, from what its end or an event only leads to', () => {
    const level = scene(
      ofKind('sequencePlayer', {
        id: 'p1',
        name: 'Intro',
        sequence: INTRO,
        atEnd: 'playSequence',
        endSequence: 'Shot',
      }),
    )
    const issues = mapCheck(
      level,
      read({
        [INTRO]: [
          told(INTRO, 'Own', { kind: 'openScene' }),
          told(INTRO, 'Roll', { kind: 'playSequence', sequence: 'Outro' }),
        ],
        [SHOT]: [told(SHOT, 'End', { kind: 'openScene' })],
        [OUTRO]: [told(OUTRO, 'Next', { kind: 'openScene' })],
      }),
    )
    expect(issues.map(issue => issue.kind === 'eventThen' && [issue.event, issue.led])).toEqual([
      ['Own', false],
      ['End', true],
      ['Next', true],
    ])
  })

  it('follows the game mode’s start sequence: its events, those it nests and plays next', () => {
    const gone = 'Scenes/Gone.scene.json'
    const issues = mapCheck(
      scene(),
      read({
        [INTRO]: [
          told(INTRO, 'Leave', { kind: 'openScene', travel: { scene: gone } }),
          told(SHOT, 'Cut', { kind: 'playSequence', sequence: 'Credits' }),
        ],
        [OUTRO]: [told(OUTRO, 'Bye', { kind: 'openScene' })],
      }),
      { startSequence: { sequence: 'Intro', atEnd: 'playSequence', endSequence: 'Outro' } },
    )
    expect(issues).toEqual([
      {
        severity: 'error',
        kind: 'startSequenceThen',
        sequence: INTRO,
        eventId: 'Leave',
        event: 'Leave',
        what: 'scene',
        path: gone,
        led: false,
      },
      expect.objectContaining({ sequence: SHOT, path: 'Credits', led: false }),
      expect.objectContaining({
        severity: 'warning',
        kind: 'startSequenceThen',
        sequence: OUTRO,
        path: null,
        led: true,
      }),
    ])
  })

  it('says an event the start sequence and a Sequence Player both play once, by the player', () => {
    const player = ofKind('sequencePlayer', { id: 'p1', name: 'Opening', sequence: INTRO })
    const leave = told(INTRO, 'Leave', {
      kind: 'openScene',
      travel: { scene: 'Scenes/Gone.scene.json' },
    })
    const issues = mapCheck(scene(player), read({ [INTRO]: [leave] }), {
      startSequence: { sequence: INTRO },
    })
    expect(issues).toEqual([
      expect.objectContaining({ kind: 'eventThen', actorId: 'p1', eventId: 'Leave' }),
    ])
  })

  it('warns of an event left to open a scene or to play a sequence it names none of', () => {
    const level = scene(
      ofKind('sequencePlayer', { id: 'p1', sequence: INTRO }),
      // Plays nothing: none of its events is read.
      ofKind('sequencePlayer', { id: 'p2' }),
    )
    const issues = mapCheck(
      level,
      read({
        [INTRO]: [
          told(INTRO, 'Leave', { kind: 'openScene' }),
          told(INTRO, 'Roll', { kind: 'playSequence', sequence: ' ' }),
        ],
      }),
    )
    expect(issues.filter(issue => issue.kind === 'eventThen')).toEqual([
      expect.objectContaining({ severity: 'warning', actorId: 'p1', what: 'scene', path: null }),
      expect.objectContaining({ severity: 'warning', actorId: 'p1', what: 'sequence', path: null }),
    ])
  })
})

describe('what the buttons of the interfaces a scene shows do when clicked, by Map Check', () => {
  const INTRO = 'Sequences/Intro.seq.json'
  const OUTRO = 'Sequences/Outro.seq.json'
  const HOUSE = 'Scenes/House.scene.json'
  const HUD = 'GUI/HUD.ui.json'
  const gone = 'Scenes/Gone.scene.json'
  /** The button `name` of the HUD, doing `click` itself when clicked. */
  const button = (name: string, click: GuiClick['click']): GuiClick => ({
    gui: HUD,
    elementId: name.toLowerCase(),
    elementName: name,
    click,
  })
  const read = (clicks: GuiClick[], sequences: Record<string, PlayedThen[]> = {}) => ({
    ...facts([INTRO, OUTRO, HOUSE, HUD]),
    clicks,
    sequences: new Map(Object.entries(sequences)),
  })

  it('warns of a click naming nothing, and says one naming what the project lacks', () => {
    const issues = mapCheck(
      scene(),
      read([
        button('Door', { kind: 'openScene' }),
        button('Away', { kind: 'openScene', travel: { scene: gone } }),
        button('Home', { kind: 'openScene', travel: { scene: HOUSE } }),
        button('Play', { kind: 'playSequence' }),
        button('Film', { kind: 'playSequence', sequence: 'Missing' }),
        button('Intro', { kind: 'playSequence', sequence: 'Intro', atEnd: 'openScene' }),
        button('Roll', {
          kind: 'playSequence',
          sequence: INTRO,
          atEnd: 'playSequence',
          endSequence: 'Credits',
        }),
      ]),
    )
    const said = (issue: (typeof issues)[number]) =>
      issue.kind === 'guiClick' && [issue.severity, issue.elementName, issue.field, issue.path]
    expect(issues.map(said)).toEqual([
      ['error', 'Away', 'scene', gone],
      ['error', 'Film', 'sequence', 'Missing'],
      ['error', 'Roll', 'endSequence', 'Credits'],
      ['warning', 'Door', 'scene', null],
      ['warning', 'Play', 'sequence', null],
      ['warning', 'Intro', 'endScene', null],
    ])
    expect(issues[0]).toMatchObject({ gui: HUD, elementId: 'away' })
  })

  // A played game ignores a click playing a sequence while the animation is off, and the panel no
  // longer offers it: nothing is said of it; a door's click is said as ever.
  it('says nothing of a click playing a sequence while the animation is off', () => {
    const clicks = [
      button('Away', { kind: 'openScene', travel: { scene: gone } }),
      button('Film', { kind: 'playSequence', sequence: 'Missing' }),
    ]
    const named = (modules?: Record<string, boolean>) =>
      mapCheck(scene(), read(clicks), undefined, modules).flatMap(issue =>
        issue.kind === 'guiClick' ? [issue.elementName] : [],
      )

    expect(named(undefined)).toEqual(['Away', 'Film'])
    expect(named({ animation: false })).toEqual(['Away'])
  })

  it('follows the sequence a click plays: its events, and those of what its end plays', () => {
    const issues = mapCheck(
      scene(),
      read(
        [
          button('Roll', {
            kind: 'playSequence',
            sequence: 'Intro',
            atEnd: 'playSequence',
            endSequence: 'Outro',
          }),
        ],
        {
          [INTRO]: [{ sequence: INTRO, eventId: 'own', event: 'Own', then: { kind: 'openScene' } }],
          [OUTRO]: [
            {
              sequence: OUTRO,
              eventId: 'lost',
              event: 'Lost',
              then: { kind: 'openScene', travel: { scene: gone } },
            },
          ],
        },
      ),
    )
    expect(issues).toEqual([
      {
        severity: 'error',
        kind: 'guiClickThen',
        gui: HUD,
        elementId: 'roll',
        elementName: 'Roll',
        sequence: OUTRO,
        eventId: 'lost',
        event: 'Lost',
        what: 'scene',
        path: gone,
        led: true,
      },
      expect.objectContaining({ kind: 'guiClickThen', sequence: INTRO, path: null, led: false }),
    ])
  })

  it('says an event a player and a click both play by the player', () => {
    const player = ofKind('sequencePlayer', { id: 'p1', name: 'Opening', sequence: INTRO })
    const issues = mapCheck(
      scene(player),
      read([button('Again', { kind: 'playSequence', sequence: INTRO })], {
        [INTRO]: [{ sequence: INTRO, eventId: 'own', event: 'Own', then: { kind: 'openScene' } }],
      }),
    )
    expect(issues).toEqual([
      expect.objectContaining({ kind: 'eventThen', actorId: 'p1', eventId: 'own', led: false }),
    ])
  })
})
