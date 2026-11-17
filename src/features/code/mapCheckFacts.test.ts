import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import type { UiClick, UiElement } from '@shared/domain/ui'
import { newUiDocument, newUiElement, uiPayload } from '@shared/domain/uiDocument'
import { patchedActor } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import type { GameMode } from '@/model/gameMode'
import type { Actor } from '@/model/level'
import { mapCheck, playedSequences, stagedSequences } from '@/model/mapCheck'
import { newInstance, newMaterial } from '@/model/materialAsset'
import { materialText } from '@/model/materialMtlx'
import { avatarFileOf, avatarText } from '@/model/avatar'
import { emptySequence, type EventThen, type Sequence, type SequenceEvent } from '@/model/sequence'
import { putEvent, putSub } from '@/model/sequenceEdits'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { mapCheckFacts } from './mapCheckFacts'

const ROCK = 'Materials/Rock.mtlx'

describe('what Map Check reads off the disk', () => {
  it('lists every file, and what each worn material cites as the rewriter reads it', async () => {
    const rock = newMaterial({
      color: '#808080',
      roughness: 0.5,
      metalness: 0,
      map: 'Images/rock.png',
    })
    const fs = memoryFileSystem({
      [ROCK]: materialText(rock, ROCK),
      'Materials/Red.mtlx': materialText(newInstance('Materials/Gone.mtlx'), 'Materials/Red.mtlx'),
      'Images/other.png': 'png',
    })

    const facts = await mapCheckFacts(
      fs,
      [ROCK, 'Materials/Red.mtlx', 'Materials/Away.mtlx'],
      undefined,
      [],
      [],
    )

    expect([...facts.files].sort()).toEqual(['Images/other.png', 'Materials/Red.mtlx', ROCK])
    expect(facts.materials.get(ROCK)).toEqual(['Images/rock.png'])
    expect(facts.materials.get('Materials/Red.mtlx')).toEqual(['Materials/Gone.mtlx'])
    // Not in the project: Map Check says the material itself is missing, never what it cites.
    expect(facts.materials.has('Materials/Away.mtlx')).toBe(false)
  })

  it('reads the capsule of the avatar the scene spawns, the engine’s where it sets none', async () => {
    const root = createActor('group', { name: 'Hero' })
    const capsule = {
      ...createActor('bodyCapsule'),
      parentId: root.id,
      character: { capsuleRadius: 0.5 },
    }
    const fs = memoryFileSystem({
      'Avatars/Hero.avatar.json': avatarText(avatarFileOf('Hero', [root, capsule])),
    })
    const facts = await mapCheckFacts(fs, [], 'Avatars/Hero.avatar.json', [], [])
    expect(facts.capsule).toEqual({ height: 1.76, radius: 0.5 })
    expect((await mapCheckFacts(fs, [], undefined, [], [])).capsule).toBeUndefined()
  })

  it('reads what the events do then as the game plays each sequence the scene plays, and each it nests', async () => {
    const INTRO = 'Sequences/Intro.seq.json'
    const SHOT = 'Sequences/Shot.seq.json'
    const then: EventThen = { kind: 'playSequence', sequence: 'Outro' }
    const told = putEvent(emptySequence('cinematic', null), { id: 'e1', at: 0, name: 'Hello' })
    const nesting = (sequence: Sequence, path: string) =>
      putSub(sequence, { id: 's1', path, start: 0, duration: 1_000_000, offset: 0 })
    const intro = nesting(putEvent(told, { id: 'e2', at: 0, name: 'Roll', then }), SHOT)
    const fs = memoryFileSystem({
      [INTRO]: JSON.stringify(intro),
      // Nests the intro back: each sequence is read once.
      [SHOT]: JSON.stringify(nesting(told, INTRO)),
      // Played by no player of the scene: never read.
      'Sequences/Other.seq.json': JSON.stringify(intro),
      // In the trash, never played; or no sequence the game can read: its events never fire.
      '.trash/Old.seq.json': JSON.stringify(intro),
      'Sequences/Broken.seq.json': '{}',
    })
    const played = [INTRO, '.trash/Old.seq.json', 'Sequences/Broken.seq.json']
    const facts = await mapCheckFacts(fs, [], undefined, played, played)
    // The intro's event, told by the shot too as it plays the intro back, within its section.
    const roll = { sequence: INTRO, eventId: 'e2', event: 'Roll', then }
    expect(facts.sequences).toEqual(
      new Map([
        [INTRO, [roll]],
        [SHOT, [roll]],
      ]),
    )
  })

  it('finds a file name two sequences share as the game does: a player’s own sequence first', async () => {
    const OWN = 'B/Intro.seq.json'
    const roll: SequenceEvent = {
      id: 'e1',
      at: 0,
      name: 'Roll',
      then: { kind: 'playSequence', sequence: 'Intro' },
    }
    const fs = memoryFileSystem({
      // Listed first, yet no player plays it: the game finds the player's for `Intro`.
      'A/Intro.seq.json': JSON.stringify(emptySequence('cinematic', null)),
      [OWN]: JSON.stringify(putEvent(emptySequence('cinematic', null), roll)),
    })
    const facts = await mapCheckFacts(fs, [], undefined, [OWN, 'Intro'], [OWN])
    expect([...(facts.sequences?.keys() ?? [])]).toEqual([OWN])
  })
})

describe('what Map Check says the events of the sequences a scene plays do then', () => {
  const INTRO = 'Sequences/Intro.seq.json'
  const SHOT = 'Sequences/Shot.seq.json'
  const GONE = 'Scenes/Gone.scene.json'
  /** An event taking the player to a scene the project lacks. */
  const leave = (id: string, at: number, name = 'Leave'): SequenceEvent => ({
    id,
    at,
    name,
    then: { kind: 'openScene', travel: { scene: GONE } },
  })
  const holding = (...events: SequenceEvent[]) =>
    events.reduce((made, event) => putEvent(made, event), emptySequence('cinematic', null))
  /** `sequence` playing the one at `path` in its first second. */
  const nesting = (sequence: Sequence, path: string, id = 's1') =>
    putSub(sequence, { id, path, start: 0, duration: SECOND, offset: 0 })
  const playing = (name: string, patch: Record<string, unknown>): Actor =>
    patchedActor(createActor('sequencePlayer', { name }), patch)

  /**
   * What a scene of `actors`, in a game mode `game`, says of its events' `then`, its sequences read
   * off a project of `files`.
   */
  async function said(actors: Actor[], files: Record<string, Sequence>, game?: GameMode) {
    const written = Object.entries(files).map(([path, sequence]) => [
      path,
      JSON.stringify(sequence),
    ])
    const fs = memoryFileSystem(Object.fromEntries(written))
    const level = { ...emptyLevel('Main'), actors }
    const start = game?.startSequence
    const facts = await mapCheckFacts(
      fs,
      [],
      undefined,
      playedSequences(level, start),
      stagedSequences(level),
      start?.sequence,
    )
    return mapCheck(level, facts, game).filter(
      issue => issue.kind === 'eventThen' || issue.kind === 'startSequenceThen',
    )
  }

  it('says a nested event only within its section, and only as deep as the game nests', async () => {
    // Nine sequences, each nesting the next: the game plays eight of them deep.
    const deep = Array.from({ length: 9 }, (_, index) => `Sequences/Deep${index + 1}.seq.json`)
    const files: Record<string, Sequence> = {
      [INTRO]: nesting(emptySequence('cinematic', null), SHOT),
      // Its section is its first second: an event past it never fires.
      [SHOT]: holding(leave('in', SECOND / 2, 'In'), leave('out', 2 * SECOND, 'Out')),
    }
    deep.forEach((path, index) => {
      const next = deep[index + 1]
      files[path] = next
        ? nesting(index === 7 ? holding(leave('eighth', 0, 'Eighth')) : holding(), next)
        : holding(leave('ninth', 0, 'Ninth'))
    })
    const issues = await said(
      [playing('Opening', { sequence: INTRO }), playing('Deep', { sequence: deep[0] })],
      files,
    )
    expect(issues).toEqual([
      expect.objectContaining({ sequence: SHOT, eventId: 'in', event: 'In' }),
      expect.objectContaining({ sequence: deep[7], eventId: 'eighth', event: 'Eighth' }),
    ])
  })

  it('follows what an event and a player’s end play next', async () => {
    const OUTRO = 'Sequences/Outro.seq.json'
    const CREDITS = 'Sequences/Credits.seq.json'
    const roll: SequenceEvent = {
      id: 'roll',
      at: 0,
      name: 'Roll',
      then: { kind: 'playSequence', sequence: 'Outro' },
    }
    const bye: SequenceEvent = {
      id: 'bye',
      at: 0,
      name: 'Bye',
      then: { kind: 'playSequence', sequence: 'Nowhere' },
    }
    const issues = await said(
      [playing('Opening', { sequence: INTRO, atEnd: 'playSequence', endSequence: 'Credits' })],
      // Played by no player of the scene: as the intro's event and its end say.
      { [INTRO]: holding(roll), [OUTRO]: holding(leave('lost', 0)), [CREDITS]: holding(bye) },
    )
    expect(issues).toEqual([
      expect.objectContaining({ sequence: CREDITS, eventId: 'bye', path: 'Nowhere' }),
      expect.objectContaining({ sequence: OUTRO, eventId: 'lost', path: GONE }),
    ])
  })

  it('says the events of a sequence a player plays by that player, though another nests it', async () => {
    const own = playing('Shot', { sequence: SHOT })
    const issues = await said([playing('Opening', { sequence: INTRO }), own], {
      [INTRO]: nesting(emptySequence('cinematic', null), SHOT),
      [SHOT]: holding(leave('leave', 0)),
    })
    expect(issues).toEqual([
      expect.objectContaining({ actorId: own.id, actorName: 'Shot', sequence: SHOT }),
    ])
  })

  it('finds what an end names as the game does: a file name two share, a player’s own first', async () => {
    const OTHER = 'Sequences/Other.seq.json'
    const issues = await said(
      [
        playing('Ending', { sequence: OTHER, atEnd: 'playSequence', endSequence: 'Intro' }),
        playing('Opening', { sequence: 'B/Intro.seq.json' }),
      ],
      {
        // Listed first, yet the game plays the player's for `Intro`: its event never fires.
        'A/Intro.seq.json': holding(leave('lost', 0)),
        'B/Intro.seq.json': emptySequence('cinematic', null),
        [OTHER]: emptySequence('cinematic', null),
      },
    )
    expect(issues).toEqual([])
  })

  it('reads the game mode’s start sequence, found among the project’s, and what its end plays', async () => {
    const OUTRO = 'Sequences/Outro.seq.json'
    const issues = await said(
      [],
      { [INTRO]: holding(leave('leave', 0)), [OUTRO]: holding(leave('lost', 0, 'Lost')) },
      { startSequence: { sequence: 'Intro', atEnd: 'playSequence', endSequence: 'Outro' } },
    )
    expect(issues).toEqual([
      {
        severity: 'error',
        kind: 'startSequenceThen',
        sequence: INTRO,
        eventId: 'leave',
        event: 'Leave',
        what: 'scene',
        path: GONE,
        led: false,
      },
      expect.objectContaining({ kind: 'startSequenceThen', sequence: OUTRO, eventId: 'lost' }),
    ])
  })

  it('says each event once, by the sequence holding it and its id, however many plays reach it', async () => {
    const OTHER = 'Sequences/Other.seq.json'
    const opening = playing('Opening', { sequence: INTRO })
    const issues = await said(
      [opening, playing('Again', { sequence: INTRO }), playing('Other', { sequence: OTHER })],
      {
        // The shot twice in the intro, and once in another sequence.
        [INTRO]: nesting(nesting(emptySequence('cinematic', null), SHOT), SHOT, 's2'),
        [OTHER]: nesting(emptySequence('cinematic', null), SHOT),
        [SHOT]: holding(leave('leave', 0)),
      },
    )
    expect(issues).toEqual([
      {
        severity: 'error',
        kind: 'eventThen',
        actorId: opening.id,
        actorName: 'Opening',
        sequence: SHOT,
        eventId: 'leave',
        event: 'Leave',
        what: 'scene',
        path: GONE,
        led: false,
      },
    ])
  })
})

describe('what Map Check reads of the interfaces a scene shows', () => {
  const HUD = 'GUI/HUD.ui.json'
  const INTRO = 'Sequences/Intro.seq.json'
  const OUTRO = 'Sequences/Outro.seq.json'
  let serial = 0
  const id = () => `u${++serial}`
  /** An interface holding `buttons`, written as the GUI editor writes one. */
  const hud = (...buttons: UiElement[]) => {
    const document = newUiDocument(id)
    return JSON.stringify(uiPayload({ ...document, root: { ...document.root, children: buttons } }))
  }
  const button = (name: string, onClick?: UiClick): UiElement => ({
    ...newUiElement('button', id),
    id: name.toLowerCase(),
    name,
    ...(onClick && { onClick }),
  })
  const leave: SequenceEvent = {
    id: 'leave',
    at: 0,
    name: 'Leave',
    then: { kind: 'openScene', travel: { scene: 'Scenes/Gone.scene.json' } },
  }

  it('reads the buttons that do something when clicked, and the sequences they play', async () => {
    const roll: UiClick = {
      kind: 'playSequence',
      sequence: 'Intro',
      atEnd: 'playSequence',
      endSequence: 'Outro',
    }
    const fs = memoryFileSystem({
      [HUD]: hud(button('Plain'), button('Roll', roll), button('Door', { kind: 'openScene' })),
      // Shown by no scene: never read.
      'GUI/Menu.ui.json': hud(button('Quit', { kind: 'openScene' })),
      [INTRO]: JSON.stringify(emptySequence('cinematic', null)),
      [OUTRO]: JSON.stringify(putEvent(emptySequence('cinematic', null), leave)),
    })

    const facts = await mapCheckFacts(fs, [], undefined, [], [], undefined, [
      HUD,
      'GUI/Gone.ui.json',
    ])

    expect(facts.clicks).toEqual([
      { gui: HUD, elementId: 'roll', elementName: 'Roll', click: roll },
      { gui: HUD, elementId: 'door', elementName: 'Door', click: { kind: 'openScene' } },
    ])
    expect([...(facts.sequences?.keys() ?? [])].sort()).toEqual([INTRO, OUTRO])
    expect(mapCheck(emptyLevel('Main'), facts)).toEqual([
      expect.objectContaining({
        kind: 'guiClickThen',
        elementName: 'Roll',
        sequence: OUTRO,
        led: true,
      }),
      expect.objectContaining({
        kind: 'guiClick',
        elementName: 'Door',
        field: 'scene',
        path: null,
      }),
    ])
  })

  it('reads none of an interface that does not read', async () => {
    const fs = memoryFileSystem({ [HUD]: '{ "root": 3 }' })
    const facts = await mapCheckFacts(fs, [], undefined, [], [], undefined, [HUD])
    expect(facts.clicks).toEqual([])
  })
})
