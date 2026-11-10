// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { newUiDocument } from '@shared/domain/uiDocument'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { emptyLevel } from '@/model/factory'
import type { Project } from '@/model/project'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { GUI_ACTIONS } from './actions'

const HUD = 'GUI/HUD.ui.json'
const MENU = 'GUI/Menu.ui.json'

const shown = () => useLevelStore.getState().level?.settings.gui

beforeAll(() => registerActions([...GUI_ACTIONS, ...LEVEL_ACTIONS]))

beforeEach(() => {
  const file = JSON.stringify(newUiDocument(() => 'root'))
  useProjectStore.setState({
    // `as`: the actions read the project's game mode alone.
    project: { game: { gui: [HUD] } } as Project,
    fs: memoryFileSystem({ [HUD]: file, [MENU]: file }),
  })
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
})

describe('an interface shown by the open scene', () => {
  it('starts from the project’s while the scene shows none of its own', async () => {
    const listed = await runAction('gui.list', {}, 'mcp')
    expect(listed.ok && listed.data).toMatchObject({
      interfaces: expect.arrayContaining([
        expect.objectContaining({ path: HUD, shownInLevel: true }),
      ]),
    })
    expect((await runAction('gui.showInLevel', { path: MENU }, 'mcp')).ok).toBe(true)
    expect(shown()).toEqual([HUD, MENU])
  })

  it('takes the project’s away as the scene’s own list, the project left as it was', async () => {
    expect((await runAction('gui.showInLevel', { path: HUD, shown: false }, 'mcp')).ok).toBe(true)
    expect(shown()).toEqual([])
    expect(useProjectStore.getState().project?.game?.gui).toEqual([HUD])
  })

  it('follows the project again when the list comes back to the project’s', async () => {
    await runAction('gui.showInLevel', { path: HUD, shown: false }, 'mcp')
    expect((await runAction('gui.showInLevel', { path: HUD }, 'mcp')).ok).toBe(true)
    expect(shown()).toBeUndefined()
    const listed = await runAction('gui.list', {}, 'mcp')
    expect(listed.ok && listed.data).toMatchObject({
      interfaces: expect.arrayContaining([
        expect.objectContaining({ path: HUD, shownInLevel: true }),
      ]),
    })
  })
})
