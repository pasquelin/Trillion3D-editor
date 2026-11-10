// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { PROJECT_ACTIONS } from '@/features/project/actions'
import { useDialogStore } from '@/features/shell/dialogStore'
import { emptyLevel } from '@/model/factory'
import type { LevelSettings } from '@/model/level'
import type { Project } from '@/model/project'
import { openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { GameModePanel } from './GameModePanel'

/** What `project.update` handed the project, call by call: how it merges is its own test's. */
const { handed, cleared } = vi.hoisted(() => ({ handed: new Array<unknown>(), cleared: vi.fn() }))

vi.mock('@/project/projects', async importOriginal => ({
  ...(await importOriginal<typeof import('@/project/projects')>()),
  updateProject: async (patch: Partial<Project>) => {
    handed.push(patch)
    return useProjectStore.getState().project
  },
}))

const MAIN = 'Scenes/Main.scene.json'
const HOUSE = 'Scenes/House.scene.json'
const HUD = 'GUI/HUD.ui.json'

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 60)))

const field = (id: string) => document.querySelector(`[data-sc="field:gameMode.${id}"]`)

const control = (id: string) => {
  const found = field(id)
  if (!(found instanceof HTMLInputElement || found instanceof HTMLSelectElement))
    throw new Error(`no field ${id}`)
  return found
}

/** A file row: a select whose choices are the project's files, named by their stem. */
const slot = (id: string) => {
  const found = field(id)
  if (!(found instanceof HTMLSelectElement)) throw new Error(`no file row ${id}`)
  return found
}

/** The choice a file row shows. */
const shownIn = (id: string) => {
  const select = slot(id)
  return select.options[select.selectedIndex]?.text ?? ''
}

function pick(id: string, name: string) {
  const select = slot(id)
  const option = [...select.options].find(one => one.text === name)
  if (!option) throw new Error(`no ${name} in ${id}`)
  fireEvent.change(select, { target: { value: option.value } })
}

/**
 * The row's own reset: the nearest one up from its control, a select's sitting a step further.
 */
function resetOf(id: string) {
  let row: Element | null = field(id)
  for (let up = 0; row && up < 4; up++, row = row.parentElement) {
    const button = row.querySelector('button[aria-label="Revenir à la valeur par défaut"]')
    if (button instanceof HTMLButtonElement) return button
  }
  throw new Error(`no reset on ${id}`)
}

const inert = (button: HTMLButtonElement) => button.getAttribute('aria-disabled') === 'true'
const ownSettings = () => useLevelStore.getState().level?.settings

/** The panel over a project playing `game` and a scene holding `settings` of its own. */
async function show(
  game: Project['game'],
  settings: Partial<LevelSettings> = {},
  editor: Project['editor'] = undefined,
) {
  // `as`: the panel reads the project's start scenes and game mode alone.
  const project = { startLevel: MAIN, game, editor } as Project
  useProjectStore.setState({
    project,
    fs: memoryFileSystem({
      [MAIN]: '{}',
      [HOUSE]: '{}',
      [HUD]: '{}',
      'Controls/hero.input.json': '{}',
    }),
  })
  const level = emptyLevel('Main')
  openLevel(MAIN, { ...level, settings: { ...level.settings, ...settings } })
  const view = render(<GameModePanel />)
  // The project's files are listed once they settle.
  await settle()
  handed.length = 0
  return view
}

beforeAll(() =>
  registerActions([
    ...LEVEL_ACTIONS,
    ...PROJECT_ACTIONS,
    defineAction({
      name: 'play.clearSave',
      title: 'actions.play.clearSave',
      description: 'Stands for the play actions: the panel only has to ask.',
      input: z.object({}),
      risk: 'destructive',
      run: () => cleared(),
    }),
  ]),
)

afterEach(() => useProjectStore.setState({ project: null }))

describe('the game mode panel', () => {
  it('asks for a project before anything', () => {
    useProjectStore.setState({ project: null })
    const { container } = render(<GameModePanel />)
    expect(container.textContent).toContain('Aucun projet ouvert')
  })

  it('names its two parts, the open scene by its name', async () => {
    const { container } = await show(undefined)
    expect(container.textContent).toContain('Projet (toutes les scènes)')
    expect(container.textContent).toContain('Cette scène : Main')
  })
})

describe('the project’s part', () => {
  it('shows the defaults a project that says nothing plays, with nothing to put back', async () => {
    await show(undefined)
    expect(control('project.mode').value).toBe('firstPerson')
    expect(control('project.walkSpeed').value).toBe('6')
    expect(shownIn('project.gui')).toBe('Aucune')
    expect(shownIn('project.controls')).toBe('Par défaut')
    expect(inert(resetOf('project.walkSpeed'))).toBe(true)
  })

  it('offers the three modes on foot only: a machine drives an actor of one scene', async () => {
    await show(undefined)
    // `as`: the mode's choices have no picture, so the row is a native list.
    const modes = [...(control('project.mode') as HTMLSelectElement).options].map(one => one.value)
    expect(modes).toEqual(['firstPerson', 'thirdPerson', 'topDown'])
  })

  it('writes each row into the project through project.update', async () => {
    await show(undefined)
    fireEvent.change(control('project.mode'), { target: { value: 'thirdPerson' } })
    pick('project.gui', 'HUD')
    pick('project.controls', 'hero')
    pick('project.editorStartLevel', 'House')
    pick('project.startLevel', 'House')
    await settle()
    expect(handed).toEqual([
      { game: { player: { mode: 'thirdPerson' } } },
      { game: { gui: [HUD] } },
      { game: { controls: 'Controls/hero.input.json' } },
      { editor: { startLevel: HOUSE } },
      { startLevel: HOUSE },
    ])
  })

  it('puts a value it holds back to the default, and the last scene back as the editor’s', async () => {
    await show({ player: { walkSpeed: 8 }, gui: [HUD] }, {}, { startLevel: HOUSE })
    fireEvent.click(resetOf('project.walkSpeed'))
    fireEvent.click(resetOf('project.gui'))
    pick('project.editorStartLevel', 'Dernière ouverte')
    await settle()
    expect(handed).toEqual([
      { game: { player: { walkSpeed: null } } },
      { game: { gui: null } },
      { editor: { startLevel: null } },
    ])
  })

  it('writes a drag once, as it ends, the value shown live meanwhile', async () => {
    await show(undefined)
    const walk = control('project.walkSpeed')
    fireEvent.pointerDown(walk, { pointerId: 1, button: 0, clientX: 100 })
    fireEvent.pointerMove(walk, { pointerId: 1, clientX: 110 })
    fireEvent.pointerMove(walk, { pointerId: 1, clientX: 140 })
    expect(handed).toEqual([])
    expect(control('project.walkSpeed').value).not.toBe('6')
    fireEvent.pointerUp(walk, { pointerId: 1, button: 0, clientX: 140 })
    await settle()
    expect(handed).toHaveLength(1)
    expect(handed[0]).toEqual({ game: { player: { walkSpeed: expect.any(Number) } } })
  })

  it('clears the game’s save through play.clearSave, once the person has said so', async () => {
    await show(undefined)
    const answer = async (yes: boolean) => {
      fireEvent.click(screen.getByRole('button', { name: 'Effacer' }))
      const asked = useDialogStore.getState().stack.at(-1)
      if (asked?.kind !== 'confirm') throw new Error('nothing asked')
      expect(asked.danger).toBe(true)
      act(() => asked.resolve(yes))
      useDialogStore.setState({ stack: [] })
      await settle()
    }
    await answer(false)
    expect(cleared).not.toHaveBeenCalled()
    await answer(true)
    expect(cleared).toHaveBeenCalledTimes(1)
  })
})

describe('the scene’s part', () => {
  it('shows the project’s value where the scene holds none, with nothing to give back', async () => {
    await show({ player: { walkSpeed: 8, mode: 'thirdPerson' } }, { player: {} })
    expect(control('scene.walkSpeed').value).toBe('8')
    expect(control('scene.mode').value).toBe('thirdPerson')
    expect(inert(resetOf('scene.walkSpeed'))).toBe(true)
  })

  it('makes a change the scene’s own, and gives it back to the project with its reset', async () => {
    await show({ player: { walkSpeed: 8 } }, { player: {} })
    await act(async () => {
      await runAction('level.updateSettings', { player: { walkSpeed: 3 } }, 'ui')
    })
    expect(control('scene.walkSpeed').value).toBe('3')
    fireEvent.click(resetOf('scene.walkSpeed'))
    await settle()
    expect(ownSettings()?.player.walkSpeed).toBeUndefined()
    expect(control('scene.walkSpeed').value).toBe('8')
  })

  it('takes the mode chosen as the scene’s own, one undo step', async () => {
    await show({ player: { mode: 'firstPerson' } }, { player: {} })
    fireEvent.change(control('scene.mode'), { target: { value: 'topDown' } })
    await settle()
    expect(ownSettings()?.player.mode).toBe('topDown')
    act(() => undoLevel())
    expect(ownSettings()?.player.mode).toBeUndefined()
  })

  it('asks which actor is driven at the wheel or the stick, and no speed they would not read', async () => {
    await show(undefined, { player: { mode: 'vehicle' } })
    expect(field('scene.pawn')).not.toBeNull()
    expect(field('scene.walkSpeed')).toBeNull()
    await act(async () => {
      await runAction('level.updateSettings', { player: { mode: 'aircraft' } }, 'ui')
    })
    expect(field('scene.pawn')).not.toBeNull()
    expect(field('scene.jumps')).toBeNull()
  })

  it('names a file gone as such, rather than another choice', async () => {
    await show(undefined, { gui: ['GUI/Gone.ui.json'] })
    expect(shownIn('scene.gui')).toBe('Gone (introuvable)')
  })

  it('writes « none » as the scene’s own empty list, over the project’s interface', async () => {
    await show({ gui: [HUD] })
    expect(shownIn('scene.gui')).toBe('HUD')
    pick('scene.gui', 'Aucune')
    await settle()
    expect(ownSettings()?.gui).toEqual([])
    expect(inert(resetOf('scene.gui'))).toBe(false)
    fireEvent.click(resetOf('scene.gui'))
    await settle()
    expect(ownSettings()?.gui).toBeUndefined()
    expect(shownIn('scene.gui')).toBe('HUD')
  })
})
