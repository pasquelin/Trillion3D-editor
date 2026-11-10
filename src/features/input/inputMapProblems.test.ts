import { describe, expect, it } from 'vitest'
import type { InputMap, InputMapModule } from '@shared/domain/inputMap'
import type { PlayerMode } from '@/model/level'
import { createInputActions } from '@/runtime/inputActions'
import { INPUT_MAP_VERSION, playedInputMaps, type ControlMaps } from '@/runtime/inputMap'
import { inputMapProblems as problemsFor } from './inputMapProblems'

/** A scene on foot that names no control map of its own. */
const ON_FOOT: { controls: string | null; mode: PlayerMode } = {
  controls: null,
  mode: 'firstPerson',
}

const map = (id: string, extra: Partial<InputMap> = {}): InputMap => ({
  version: INPUT_MAP_VERSION,
  id,
  priority: 0,
  defaultActive: true,
  actions: [{ id: 'move', kind: 'axis2', bindings: [] }],
  ...extra,
})

/** The maps of files every one of which was read. */
const read = (maps: readonly InputMapModule[]): ControlMaps => ({
  listed: maps.map(one => one.path),
  maps,
})

const inputMapProblems = (modules: readonly InputMapModule[]) => problemsFor(read(modules), ON_FOOT)

const file = (one: InputMap): InputMapModule => ({
  path: `Controls/${one.id}.input.json`,
  map: one,
})

describe('the control maps a game starts on', () => {
  it('say which of two active maps declaring one action wins: the later, at equal priority', () => {
    const maps = [file(map('character-2')), file(map('character'))]

    expect(inputMapProblems(maps)).toEqual([
      {
        kind: 'overwrite',
        action: 'move',
        loser: { id: 'character-2', priority: 0, path: 'Controls/character-2.input.json' },
        winner: { id: 'character', priority: 0, path: 'Controls/character.input.json' },
      },
    ])
  })

  it('let the higher priority win wherever it stands in the project', () => {
    const [problem] = inputMapProblems([file(map('boss', { priority: 5 })), file(map('character'))])

    expect(problem).toMatchObject({ loser: { id: 'character' }, winner: { id: 'boss' } })
  })

  it('leave out a map a script has to push, which overwrites nothing when the game starts', () => {
    expect(
      inputMapProblems([file(map('character')), file(map('menu', { defaultActive: false }))]),
    ).toEqual([])
  })

  it('count the built-in contexts the game adds, which come after the project’s', () => {
    const [problem] = inputMapProblems([file(map('player'))])

    expect(problem).toMatchObject({
      kind: 'overwrite',
      loser: { id: 'player', path: 'Controls/player.input.json' },
      winner: { id: 'character', path: null },
    })
  })

  it('name a context id two files carry once, on the later file, and not as an overwrite', () => {
    const maps = [
      file(map('character')),
      { path: 'Controls/copy.input.json', map: map('character') },
    ]

    expect(inputMapProblems(maps)).toEqual([
      { kind: 'duplicateId', id: 'character', path: 'Controls/copy.input.json' },
    ])
  })

  it('are what the game itself says when it starts', () => {
    const maps = [file(map('character-2')), file(map('character'))]
    const said: string[] = []
    createInputActions(
      playedInputMaps(read(maps), ON_FOOT, () => {}).map(one => one.map),
      text => void said.push(text),
    )

    expect(said).toEqual(['action move of context character-2 is overwritten by context character'])
    expect(inputMapProblems(maps)).toHaveLength(1)
  })

  it("count no overwrite of the context the scene's player map stands for, as the game does", () => {
    const maps = [file(map('hero', { defaultActive: false })), file(map('character'))]
    const player: typeof ON_FOOT = { controls: 'Controls/hero.input.json', mode: 'thirdPerson' }
    const said: string[] = []
    createInputActions(
      playedInputMaps(read(maps), player, () => {}).map(one => one.map),
      text => void said.push(text),
    )

    expect(problemsFor(read(maps), player)).toEqual([])
    expect(said).toEqual([])
  })

  it('say a player map the project does not hold, which Play replaces by the built-in keys', () => {
    expect(
      problemsFor(read([file(map('character'))]), {
        controls: 'Controls/gone.input.json',
        mode: 'topDown',
      }),
    ).toEqual([{ kind: 'missingControls', path: 'Controls/gone.input.json' }])
  })

  it('say only the duplicate when the player map lost its context id to an earlier file', () => {
    const maps = [
      { path: 'Controls/a.input.json', map: map('hero') },
      { path: 'Controls/b.input.json', map: map('hero') },
    ]
    const problems = problemsFor(read(maps), {
      controls: 'Controls/b.input.json',
      mode: 'firstPerson',
    })
    expect(problems).toContainEqual({
      kind: 'duplicateId',
      id: 'hero',
      path: 'Controls/b.input.json',
    })
    expect(problems.map(problem => problem.kind)).not.toContain('missingControls')
  })
})
