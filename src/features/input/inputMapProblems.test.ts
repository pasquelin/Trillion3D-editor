import { describe, expect, it } from 'vitest'
import type { InputMap, InputMapModule } from '@shared/domain/inputMap'
import { createInputActions } from '@/runtime/inputActions'
import { INPUT_MAP_VERSION, withDefaultInputMaps } from '@/runtime/inputMap'
import { inputMapProblems } from './inputMapProblems'

const map = (id: string, extra: Partial<InputMap> = {}): InputMap => ({
  version: INPUT_MAP_VERSION,
  id,
  priority: 0,
  defaultActive: true,
  actions: [{ id: 'move', kind: 'axis2', bindings: [] }],
  ...extra,
})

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
    createInputActions(withDefaultInputMaps(maps.map(one => one.map)), text => void said.push(text))

    expect(said).toEqual(['action move of context character-2 is overwritten by context character'])
    expect(inputMapProblems(maps)).toHaveLength(1)
  })
})
