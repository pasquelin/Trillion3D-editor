import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { LEVEL_ACTIONS } from './actions'

/** A scene's own game mode, as level.updateSettings writes it and gives it back to its project. */

const settings = () => {
  const level = useLevelStore.getState().level
  if (!level) throw new Error('No scene is open')
  return level.settings
}

beforeAll(() => registerActions(LEVEL_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  const level = emptyLevel('Town')
  openLevel('Scenes/Town.scene.json', {
    ...level,
    settings: { ...level.settings, player: { start: 'Door', avatar: 'Car' } },
  })
})

describe('level.updateSettings and the game mode', () => {
  it('merges the player and its character field by field: the fields not given stay', async () => {
    await runAction('level.updateSettings', { player: { character: { walkSpeed: 3 } } }, 'mcp')
    const result = await runAction(
      'level.updateSettings',
      { player: { character: { jumpSpeed: 5 } } },
      'mcp',
    )
    expect(result.ok).toBe(true)
    expect(settings().player).toEqual({
      start: 'Door',
      avatar: 'Car',
      character: { walkSpeed: 3, jumpSpeed: 5 },
    })
  })

  it('reads an agent’s moves by their old names as the character’s fields', async () => {
    await runAction('level.updateSettings', { player: { walkSpeed: 3, jumps: 2 } }, 'mcp')
    expect(settings().player.character).toEqual({ walkSpeed: 3, jumpMaxCount: 2 })
  })

  it('gives the fields inherit names back to the project, in one undo step', async () => {
    await runAction(
      'level.updateSettings',
      { player: { character: { walkSpeed: 3 }, mode: 'topDown' }, gui: [], controls: null },
      'mcp',
    )
    await runAction(
      'level.updateSettings',
      { inherit: ['character', 'gui', 'controls'], killZ: -10 },
      'mcp',
    )
    const now = settings()
    expect(now.player).toEqual({ start: 'Door', avatar: 'Car', mode: 'topDown' })
    expect(now.gui).toBeUndefined()
    expect(now.controls).toBeUndefined()
    expect(now.killZ).toBe(-10)
    undoLevel()
    expect(settings().player.character).toEqual({ walkSpeed: 3 })
    expect(settings().controls).toBeNull()
  })

  it('takes a field given null away, and refuses a value its schema does not take', async () => {
    await runAction(
      'level.updateSettings',
      { player: { start: null, character: { walkSpeed: 3 } } },
      'mcp',
    )
    await runAction('level.updateSettings', { player: { character: { walkSpeed: null } } }, 'mcp')
    expect(settings().player).toEqual({ avatar: 'Car' })
    const refused = await runAction('level.updateSettings', { player: { turnSpeed: -1 } }, 'mcp')
    expect(refused.ok).toBe(false)
    expect(settings().player.turnSpeed).toBeUndefined()
  })

  it('refuses a field the game mode does not hold', async () => {
    const result = await runAction('level.updateSettings', { inherit: ['gravity'] }, 'mcp')
    expect(result.ok).toBe(false)
  })
})

describe('level.updateSettings and the names the engine gave up', () => {
  // Written as given since the settings' own reading of them went: a field the forms never find.
  it('writes an agent’s engine setting of an earlier name under the one it took', async () => {
    const result = await runAction(
      'level.updateSettings',
      { engine: { values: { bloomScreenPercentage: 50, bloomIntensity: 0.6 } } },
      'mcp',
    )
    expect(result.ok).toBe(true)
    expect(settings().engine?.values).toEqual({ bloomResolutionShare: 50, bloomIntensity: 0.6 })
  })
})
