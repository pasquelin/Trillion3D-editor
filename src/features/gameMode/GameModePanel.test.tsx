// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mdiHistory } from '@mdi/js'
import { KIND_ICON } from '@/features/content/kindStyle'
import { fieldColumnsOf } from '@/testing/fieldColumns-fixtures'
import { z } from 'zod'
import { defineAction, registerActions, runAction } from '@/core/actions/registry'
import { NEEDS_SEQUENCE } from '@/features/details/SequencePlayerSection'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { PROJECT_ACTIONS } from '@/features/project/actions'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { useDialogStore } from '@/features/shell/dialogStore'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import { patchedGameMode, type GameModePatch } from '@/model/gameMode'
import { OnFootMode, PlayerMode, type LevelSettings } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import type { Project } from '@/model/project'
import { openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { requireTemplate } from '@/templates/templates'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { GameModePanel, LAST_OPENED_GLYPH } from './GameModePanel'
import { PLAYER_MODE_GLYPHS } from '@/model/playerModeGlyphs'

/**
 * What `project.update` handed the project, call by call, its game mode laid over the project as
 * the file takes it, so the panel draws what it wrote: how the rest merges is its own test's.
 */
const { handed, cleared } = vi.hoisted(() => ({ handed: new Array<unknown>(), cleared: vi.fn() }))

vi.mock('@/project/projects', async importOriginal => ({
  ...(await importOriginal<typeof import('@/project/projects')>()),
  updateProject: async (patch: { game?: GameModePatch }) => {
    handed.push(patch)
    const { project } = useProjectStore.getState()
    if (project && patch.game)
      useProjectStore.setState({
        project: { ...project, game: patchedGameMode(project.game, patch.game) },
      })
    return useProjectStore.getState().project
  },
}))

const MAIN = 'Scenes/Main.scene.json'
const HOUSE = 'Scenes/House.scene.json'
const HUD = 'GUI/HUD.ui.json'
const AVATAR = 'Avatars/Player_Module.avatar.json'
const INTRO = 'Sequences/Intro.seq.json'

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 60)))

const field = (id: string) => document.querySelector(`[data-sc="field:gameMode.${id}"]`)

const control = (id: string) => {
  const found = field(id)
  if (!(found instanceof HTMLInputElement || found instanceof HTMLSelectElement))
    throw new Error(`no field ${id}`)
  return found
}

/** A file row: the asset field, whose list holds the project's files, named by their stem. */
const slot = (id: string) => {
  const found = field(id)
  if (!(found instanceof HTMLButtonElement)) throw new Error(`no file row ${id}`)
  return found
}

/** What a file row shows. */
const shownIn = (id: string) => slot(id).textContent ?? ''

/** Picks a file, or « none », from a file row's list. */
function pick(id: string, name: string) {
  fireEvent.click(slot(id))
  fireEvent.click(screen.getByRole('menuitemradio', { name }))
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
  modules: Project['modules'] = undefined,
) {
  // `as`: the panel reads the project's start scenes, game mode and modules alone.
  const project = { startLevel: MAIN, game, editor, modules } as Project
  useProjectStore.setState({
    project,
    fs: memoryFileSystem({
      [MAIN]: '{}',
      [HOUSE]: '{}',
      [HUD]: '{}',
      [INTRO]: '{}',
      'Controls/hero.input.json': '{}',
      [AVATAR]: '{}',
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

beforeAll(async () => {
  // The character's rows are drawn from the engine's schema.
  await serveEngineSchema()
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
  ])
})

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

/** What a row lays out around its control: its glyph and its tools' room (`FieldColumns`). */
const columnsOf = (id: string) => fieldColumnsOf(field(id))

/** Whether a row has tools: a file field's ← 🔍 ↗; a list has none. */
const hasTools = (control: Element | null) => !(control instanceof HTMLSelectElement)

/** The glyph the « Player » row shows for each mode, the scene's taking the machines. */
async function playerGlyphs() {
  const glyphs = new Map<PlayerMode, string | null>()
  for (const mode of OnFootMode.options) {
    const view = await show({ player: { mode } })
    glyphs.set(mode, columnsOf('project.mode')?.glyph ?? null)
    view.unmount()
  }
  const machines: PlayerMode[] = ['vehicle', 'aircraft']
  for (const mode of machines) {
    const view = await show(undefined, { player: { mode } })
    glyphs.set(mode, columnsOf('scene.mode')?.glyph ?? null)
    view.unmount()
  }
  return glyphs
}

const OFF = { physics: false }
const FRONT_FILM = 'Sequences/Film.seq.json'

/** Every chooser row the panel draws on a scene's tab, part by part. */
const EVERY_ROW = [
  'project.startLevel',
  'project.editorStartLevel',
  'project.mode',
  'project.avatarFile',
  'project.gui',
  'project.controls',
  'startSequence.sequence',
  'scene.mode',
  'scene.avatarFile',
  'scene.gui',
  'scene.controls',
]

/**
 * Each state a row of the panel can be in, with the chooser rows of each part it draws, read one
 * under the other — and those that say what they would hold rather than what they hold (quiet).
 */
const STATES: {
  state: string
  shown: Parameters<typeof show>
  rows: string[]
  quiet: string[]
  /** What the state needs in front: a Level Sequence's tab, whose stage is no scene. */
  film?: boolean
}[] = [
  {
    state: 'empty',
    shown: [undefined],
    rows: EVERY_ROW,
    quiet: [
      'project.avatarFile',
      'project.gui',
      'project.controls',
      'startSequence.sequence',
      'scene.avatarFile',
      'scene.gui',
      'scene.controls',
    ],
  },
  {
    state: 'holding a file in each',
    shown: [
      {
        player: { avatar: AVATAR },
        gui: [HUD],
        controls: 'Controls/hero.input.json',
        startSequence: { sequence: INTRO },
      },
      {},
      { startLevel: HOUSE },
    ],
    rows: EVERY_ROW,
    quiet: [],
  },
  {
    state: 'several interfaces',
    shown: [{ gui: [HUD, HUD] }],
    rows: ['project.mode', 'project.avatarFile', 'project.gui', 'project.controls'],
    quiet: ['project.avatarFile', 'project.gui', 'project.controls'],
  },
  {
    state: '« none » driven',
    shown: [undefined, { player: { mode: 'vehicle' } }],
    rows: ['scene.mode', 'scene.avatar', 'scene.gui', 'scene.controls'],
    quiet: ['scene.avatar', 'scene.gui', 'scene.controls'],
  },
  {
    state: 'a mode not offered',
    shown: [undefined, { player: { mode: 'aircraft' } }, undefined, OFF],
    rows: ['scene.mode', 'scene.gui', 'scene.controls'],
    quiet: ['scene.mode', 'scene.gui', 'scene.controls'],
  },
  {
    state: 'holding files gone',
    shown: [
      {
        player: { avatar: 'Avatars/Gone.avatar.json' },
        gui: ['GUI/Gone.ui.json'],
        controls: 'Controls/gone.input.json',
        startSequence: { sequence: 'Sequences/Gone.seq.json' },
      },
      {},
      { startLevel: 'Scenes/Gone.scene.json' },
    ],
    rows: EVERY_ROW,
    quiet: [
      'project.editorStartLevel',
      'project.avatarFile',
      'project.gui',
      'project.controls',
      'startSequence.sequence',
      'scene.avatarFile',
      'scene.gui',
      'scene.controls',
    ],
  },
  {
    state: 'waiting on a scene tab',
    shown: [{ gui: [HUD] }],
    rows: ['scene.mode', 'scene.avatarFile', 'scene.gui', 'scene.controls'],
    quiet: ['scene.avatarFile', 'scene.controls'],
    film: true,
  },
]

describe('the rows of a part, read one under the other', () => {
  // No row shows an empty box where the rows above and below show a glyph, whatever it holds;
  // a row that has tools keeps their room, and a list, which has none, keeps none: it runs to the
  // end of the control zone, where the tools end. The rows named say too whether they hold what
  // they draw; every other the panel lays out so is held to the rule all the same.
  it.each(STATES)(
    'each draw a glyph, and a tools’ room where it has tools: $state',
    async state => {
      if (state.film) {
        sequenceDocuments.hold(FRONT_FILM, emptySequence('custom', null))
        useFrontDocument.setState({ id: documentId('levelSequence', FRONT_FILM) })
      }
      try {
        await show(...state.shown)
        for (const id of state.rows)
          expect(columnsOf(id), id).toEqual({
            glyph: expect.any(String),
            quiet: state.quiet.includes(id),
            tools: hasTools(field(id)),
          })
        const drawn = [...document.querySelectorAll('[data-field-columns]')]
        expect(drawn.length).toBeGreaterThanOrEqual(state.rows.length)
        for (const columns of drawn) {
          const control = columns.querySelector('select, [role="combobox"]')
          expect(fieldColumnsOf(control), control?.getAttribute('data-sc') ?? '').toEqual({
            glyph: expect.any(String),
            quiet: expect.any(Boolean),
            tools: hasTools(control),
          })
        }
      } finally {
        sequenceDocuments.forget(FRONT_FILM)
        useFrontDocument.setState({ id: null })
      }
    },
  )

  it('show the « Player » row’s glyph for each mode, none a file kind’s', async () => {
    const glyphs = await playerGlyphs()
    expect(new Set(glyphs.values()).size).toBe(5)
    for (const [mode, glyph] of glyphs) {
      expect(glyph, mode).toBe(PLAYER_MODE_GLYPHS[mode])
      expect(Object.values(KIND_ICON)).not.toContain(glyph)
    }
  })

  // A new project's templates draw the same modes: one glyph a mode, wherever it is drawn.
  it('wear the glyph the template of each mode wears', () => {
    const templateOf: Record<PlayerMode, string> = {
      firstPerson: 'firstPerson',
      thirdPerson: 'thirdPerson',
      topDown: 'topDown',
      vehicle: 'car',
      aircraft: 'plane',
    }
    for (const mode of PlayerMode.options)
      expect(requireTemplate(templateOf[mode]).icon, mode).toBe(PLAYER_MODE_GLYPHS[mode])
  })

  // A scene not offered its mode still plays it: the row keeps that mode's glyph.
  it('keep the glyph of a mode the project no longer offers', async () => {
    await show(undefined, { player: { mode: 'vehicle' } }, undefined, OFF)
    expect(columnsOf('scene.mode')?.glyph).toBe(PLAYER_MODE_GLYPHS.vehicle)
  })

  // The machine row on « none » draws the machine quiet: the second glyph says none is held.
  it('draw the actor a machine drives as its mode, quiet while none is chosen', async () => {
    await show(undefined, { player: { mode: 'vehicle' } })
    // A list: no tools, so no room for them.
    expect(field('scene.avatar')).toBeInstanceOf(HTMLSelectElement)
    expect(columnsOf('scene.avatar')).toEqual({
      glyph: PLAYER_MODE_GLYPHS.vehicle,
      quiet: true,
      tools: false,
    })
  })

  // « The scene last opened » wears a glyph of its own, neither the history's nor a file kind's.
  it('give « the scene last opened » a glyph of its own', async () => {
    await show(undefined)
    const glyph = columnsOf('project.editorStartLevel')?.glyph
    expect(glyph).toBe(LAST_OPENED_GLYPH)
    expect([mdiHistory, ...Object.values(KIND_ICON)]).not.toContain(glyph)
  })
})

describe('the project’s part', () => {
  it('shows the defaults a project that says nothing plays, with nothing to put back', async () => {
    await show(undefined)
    expect(control('project.mode').value).toBe('firstPerson')
    // The engine's own, read from its schema.
    expect(control('project.character.walkSpeed').value).toBe('6')
    expect(shownIn('project.gui')).toBe('Aucune')
    expect(shownIn('project.controls')).toBe('Par défaut')
    expect(inert(resetOf('project.character.walkSpeed'))).toBe(true)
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

  // A game the animation is switched off for plays no sequence: the one held stays in the file.
  it('offers no start sequence while the animation is off, the one held kept', async () => {
    const still = { animation: false }
    const view = await show({ startSequence: { sequence: INTRO } }, {}, undefined, still)
    expect(field('startSequence.sequence')).toBeNull()
    expect(useProjectStore.getState().project?.game?.startSequence?.sequence).toBe(INTRO)
    view.unmount()
    await show({ startSequence: { sequence: INTRO } })
    expect(field('startSequence.sequence')).not.toBeNull()
  })

  it('writes the sequence the game begins with, none at first', async () => {
    await show(undefined)
    expect(shownIn('startSequence.sequence')).toBe('Aucune')
    pick('startSequence.sequence', 'Intro')
    await settle()
    expect(handed).toEqual([{ game: { startSequence: { sequence: INTRO } } }])
  })

  it('shows a start sequence named by its file name, as the game finds it', async () => {
    const view = await show({ startSequence: { sequence: 'Intro' } })
    expect(shownIn('startSequence.sequence')).toBe('Intro')
    view.unmount()
    await show({ startSequence: { sequence: ` /${INTRO} ` } })
    expect(shownIn('startSequence.sequence')).toBe('Intro')
  })

  // Each step of the drag rewrote .project.json.
  it('writes the start sequence’s play rate dragged once, as it ends', async () => {
    await show({ startSequence: { sequence: INTRO } })
    const rate = control('startSequence.playback.playRate')
    fireEvent.pointerDown(rate, { pointerId: 1, button: 0, clientX: 100 })
    fireEvent.pointerMove(rate, { pointerId: 1, clientX: 110 })
    fireEvent.pointerMove(rate, { pointerId: 1, clientX: 140 })
    expect(handed).toEqual([])
    expect(control('startSequence.playback.playRate').value).not.toBe('1')
    fireEvent.pointerUp(rate, { pointerId: 1, button: 0, clientX: 140 })
    await settle()
    expect(handed).toEqual([{ game: { startSequence: { playRate: expect.any(Number) } } }])
  })

  it('shows the start sequence the project holds, and takes it off with « none »', async () => {
    await show({ startSequence: { sequence: INTRO, hideHud: true } })
    expect(shownIn('startSequence.sequence')).toBe('Intro')
    pick('startSequence.sequence', 'Aucune')
    await settle()
    expect(handed).toEqual([{ game: { startSequence: null } }])
  })

  it('puts a value it holds back to the default, and the last scene back as the editor’s', async () => {
    await show({ player: { character: { walkSpeed: 8 } }, gui: [HUD] }, {}, { startLevel: HOUSE })
    fireEvent.click(resetOf('project.character.walkSpeed'))
    fireEvent.click(resetOf('project.gui'))
    pick('project.editorStartLevel', 'Dernière ouverte')
    await settle()
    expect(handed).toEqual([
      { game: { player: { character: { walkSpeed: null } } } },
      { game: { gui: null } },
      { editor: { startLevel: null } },
    ])
  })

  it('writes a turn of the body dragged once, as it ends, the value shown live meanwhile', async () => {
    await show(undefined)
    const turn = control('project.turnSpeed')
    fireEvent.pointerDown(turn, { pointerId: 1, button: 0, clientX: 100 })
    fireEvent.pointerMove(turn, { pointerId: 1, clientX: 110 })
    fireEvent.pointerMove(turn, { pointerId: 1, clientX: 140 })
    expect(handed).toEqual([])
    expect(control('project.turnSpeed').value).not.toBe('0')
    fireEvent.pointerUp(turn, { pointerId: 1, button: 0, clientX: 140 })
    await settle()
    expect(handed).toHaveLength(1)
    expect(handed[0]).toEqual({ game: { player: { turnSpeed: expect.any(Number) } } })
  })

  it('shows an angle in degrees, the engine keeping its radians', async () => {
    await show({ player: { character: { minPitch: -Math.PI / 3 } } })
    const shown = Number(control('project.character.minPitch').value.replace(',', '.'))
    expect(shown).toBeCloseTo(-60)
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

describe('the start sequence’s settings', () => {
  /** Drawn, refusing a change: the row's control sits in what wears it. */
  const greyed = (id: string) => Boolean(field(id)?.closest('[aria-disabled="true"]'))
  const tipOf = (id: string) => field(id)?.getAttribute('data-tooltip-content') ?? ''
  const heldStart = () => useProjectStore.getState().project?.game?.startSequence
  const choose = async (id: string, value: string) => {
    fireEvent.change(control(id), { target: { value } })
    await settle()
  }

  it('wait on a start sequence, saying why, and take no change meanwhile', async () => {
    await show(undefined)
    for (const id of ['playback.loop', 'whilePlaying.hideHud', 'skipKey', 'then'])
      expect(greyed(`startSequence.${id}`)).toBe(true)
    expect(tipOf('startSequence.playback.loop')).toContain(i18n.t(NEEDS_SEQUENCE))
    fireEvent.click(field('startSequence.playback.loop') ?? document.body)
    await settle()
    expect(handed).toEqual([])
  })

  it('merge a setting into the start sequence held, its sequence and the others kept', async () => {
    await show({ startSequence: { sequence: INTRO, hideHud: true } })
    expect(greyed('startSequence.playback.loop')).toBe(false)
    fireEvent.click(field('startSequence.playback.loop') ?? document.body)
    await settle()
    expect(handed).toEqual([{ game: { startSequence: { loop: true } } }])
    expect(heldStart()).toEqual({ sequence: INTRO, hideHud: true, loop: true })
  })

  // A scene's starts are its own: the one chosen in the scene before is not carried over.
  it('take the player to a scene at its end, a start chosen in another scene let go', async () => {
    await show({ startSequence: { sequence: INTRO, endScene: { scene: MAIN, start: 'Door' } } })
    await choose('startSequence.then', 'openScene')
    pick('startSequence.endScene', 'House')
    await settle()
    expect(handed).toEqual([
      { game: { startSequence: { atEnd: 'openScene' } } },
      { game: { startSequence: { endScene: { scene: HOUSE, start: null } } } },
    ])
    expect(heldStart()).toEqual({
      sequence: INTRO,
      atEnd: 'openScene',
      endScene: { scene: HOUSE },
    })
  })

  // A capture writing back the settings as they stood when it was armed would loop again.
  it('keep a setting changed while the skip key is being captured', async () => {
    await show({ startSequence: { sequence: INTRO, loop: true } })
    fireEvent.click(screen.getByRole('button', { name: i18n.t('game.inputMap.capture') }))
    fireEvent.click(field('startSequence.playback.loop') ?? document.body)
    await settle()
    fireEvent.keyDown(window, { code: 'Space' })
    await settle()
    expect(heldStart()).toEqual({ sequence: INTRO, loop: false, skipKey: 'Space' })
  })

  it('take a setting off once it is cleared: the skip key, the scene at its end', async () => {
    await show({
      startSequence: {
        sequence: INTRO,
        skipKey: 'Space',
        atEnd: 'openScene',
        endScene: { scene: HOUSE },
      },
    })
    await choose('startSequence.skipKey', '')
    pick('startSequence.endScene', i18n.t('details.sequencePlayer.noScene'))
    await settle()
    expect(handed).toEqual([
      { game: { startSequence: { skipKey: null } } },
      { game: { startSequence: { endScene: null } } },
    ])
    expect(heldStart()).toEqual({ sequence: INTRO, atEnd: 'openScene' })
  })
})

describe('the scene’s part', () => {
  // A Level Sequence's stage in front shows no scene: what the scene plays waits, saying why.
  it('waits while a Level Sequence’s tab in front shows a stage of its own', async () => {
    const film = 'Sequences/Film.seq.json'
    sequenceDocuments.hold(film, emptySequence('custom', null))
    useFrontDocument.setState({ id: documentId('levelSequence', film) })
    await show(undefined)

    const reason = i18n.t('sequenceEditor.needs.sceneTab')
    expect(field('scene.mode')?.closest(`[aria-label="${reason}"]`)).not.toBeNull()
    expect(field('project.mode')?.closest(`[aria-label="${reason}"]`)).toBeNull()
    sequenceDocuments.forget(film)
    useFrontDocument.setState({ id: null })
  })

  it('shows the project’s value where the scene holds none, with nothing to give back', async () => {
    await show({ player: { character: { walkSpeed: 8 }, mode: 'thirdPerson' } }, { player: {} })
    expect(control('scene.character.walkSpeed').value).toBe('8')
    expect(control('scene.mode').value).toBe('thirdPerson')
    expect(inert(resetOf('scene.character.walkSpeed'))).toBe(true)
  })

  it('makes a change the scene’s own, and gives it back to the project with its reset', async () => {
    await show({ player: { character: { walkSpeed: 8 } } }, { player: {} })
    await act(async () => {
      await runAction('level.updateSettings', { player: { character: { walkSpeed: 3 } } }, 'ui')
    })
    expect(control('scene.character.walkSpeed').value).toBe('3')
    fireEvent.click(resetOf('scene.character.walkSpeed'))
    await settle()
    expect(ownSettings()?.player.character).toBeUndefined()
    expect(control('scene.character.walkSpeed').value).toBe('8')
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
    expect(field('scene.avatar')).not.toBeNull()
    expect(field('scene.character.walkSpeed')).toBeNull()
    await act(async () => {
      await runAction('level.updateSettings', { player: { mode: 'aircraft' } }, 'ui')
    })
    expect(field('scene.avatar')).not.toBeNull()
    expect(field('scene.character.jumpMaxCount')).toBeNull()
  })

  it('leaves the arm’s lag and collision, and the body’s size, to the avatar’s parts', async () => {
    await show(undefined, { player: { mode: 'thirdPerson' } })
    expect(screen.queryAllByText('Caméra suiveuse')).toHaveLength(0)
    expect(screen.queryAllByText('Hauteur capsule (m)')).toHaveLength(0)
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

describe('the game mode of a project that switched the physics off', () => {
  // A machine is a body the physics drives: a scene that plays one keeps it, with nothing to set.
  it('offers no vehicle nor aeroplane, and sets up no machine a scene still plays', async () => {
    await show(undefined, { player: { mode: 'vehicle' } }, undefined, OFF)
    // `as`: the mode's choices have no picture, so the row is a native list.
    const modes = [...(control('scene.mode') as HTMLSelectElement).options].map(one => one.value)
    expect(modes).toEqual(expect.arrayContaining(['firstPerson', 'thirdPerson', 'topDown']))
    expect(modes).not.toContain('vehicle')
    expect(modes).not.toContain('aircraft')
    expect(field('scene.avatar')).toBeNull()
    expect(screen.queryAllByText('Caméra de poursuite')).toHaveLength(0)
  })

  // Without the physics the engine's resting body stands where it was put: its moves read nothing.
  it('draws the look and the eyes, none of the body’s moves nor its weight', async () => {
    await show(undefined, {}, undefined, OFF)
    const group = (id: string) =>
      document.querySelector(`[data-sc="section:gameMode.project.${id}"]`)
    expect(field('project.character.lookSpeed')).not.toBeNull()
    // The body's group is drawn folded: its eyes show once it is opened.
    fireEvent.click(group('body') ?? document.body)
    expect(field('project.character.eyeHeight')).not.toBeNull()
    expect(field('project.character.walkSpeed')).toBeNull()
    // A folded group draws no field: its head tells whether it is there.
    for (const id of ['walking', 'jumping', 'crouching', 'swimming', 'simulation', 'weight'])
      expect(group(id), id).toBeNull()
  })

  it('refuses an agent a vehicle played, and the gravity', async () => {
    await show(undefined, {}, undefined, OFF)
    for (const settings of [{ player: { mode: 'vehicle' } }, { gravity: 3 }]) {
      const result = await runAction('level.updateSettings', settings, 'mcp')
      expect(result.ok ? '' : result.error).toMatch(/physics module is switched off/)
    }
    expect(ownSettings()?.player.mode).toBeUndefined()
  })
})
