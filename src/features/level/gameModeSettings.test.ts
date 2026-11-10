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
    settings: { ...level.settings, player: { start: 'Door', pawn: 'Car' } },
  })
})

describe('level.updateSettings and the game mode', () => {
  it('merges the player: the fields not given stay', async () => {
    const result = await runAction('level.updateSettings', { player: { walkSpeed: 3 } }, 'mcp')
    expect(result.ok).toBe(true)
    expect(settings().player).toEqual({ start: 'Door', pawn: 'Car', walkSpeed: 3 })
  })

  it('gives the fields inherit names back to the project, in one undo step', async () => {
    await runAction(
      'level.updateSettings',
      { player: { walkSpeed: 3, mode: 'topDown' }, gui: [], controls: null },
      'mcp',
    )
    await runAction(
      'level.updateSettings',
      { inherit: ['walkSpeed', 'gui', 'controls'], killZ: -10 },
      'mcp',
    )
    const now = settings()
    expect(now.player).toEqual({ start: 'Door', pawn: 'Car', mode: 'topDown' })
    expect(now.gui).toBeUndefined()
    expect(now.controls).toBeUndefined()
    expect(now.killZ).toBe(-10)
    undoLevel()
    expect(settings().player.walkSpeed).toBe(3)
    expect(settings().controls).toBeNull()
  })

  it('takes a player field given null away, and refuses a value its schema does not take', async () => {
    await runAction('level.updateSettings', { player: { start: null, walkSpeed: 3 } }, 'mcp')
    expect(settings().player).toEqual({ pawn: 'Car', walkSpeed: 3 })
    const refused = await runAction('level.updateSettings', { player: { jumps: 9 } }, 'mcp')
    expect(refused.ok).toBe(false)
    expect(settings().player.jumps).toBeUndefined()
  })

  it('refuses a field the game mode does not hold', async () => {
    const result = await runAction('level.updateSettings', { inherit: ['gravity'] }, 'mcp')
    expect(result.ok).toBe(false)
  })
})
