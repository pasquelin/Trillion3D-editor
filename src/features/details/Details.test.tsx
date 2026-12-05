// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  sliderOf,
  typeOnSlider,
} from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { inEditGesture, newEditGesture } from '@/core/gesture'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { emptyLevel, lightActor, meshActor } from '@/model/factory'
import { replaceActor } from '@/model/edits'
import type { Actor, Component } from '@/model/level'
import { editLevel, openLevel, selectActors, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { i18n } from '@/i18n/i18n'
import fieldWords from '@/i18n/fr/engineFields.json'
import { loadEngineSchema } from '@/engine/engineSchema'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ComponentsSection } from './ComponentsSection'
import { Details } from './Details'

/**
 * Ported from AI Desktop Studio's inspector suites (`Inspector.test.tsx`,
 * `ComponentsSection.test.tsx`, `commands.test.ts` › « an axis held still »), on the editor's
 * actors and actions. The expected texts are French: they come from the i18n bundle.
 */

const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate', physics: 'dynamic' }
const other: Actor = { ...meshActor('box', 'Other'), id: 'other' }
const lamp: Actor = { ...lightActor('spot', 'Lamp'), id: 'lamp' }

/** The actions the panel runs settle on the next tick: let them, inside `act`. */
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))

const actor = (id: string) => useLevelStore.getState().level?.actors.find(one => one.id === id)

/** Types into a field the way React hears it: the native setter, then an `input` event. */
function type(input: HTMLInputElement, text: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function field(handle: string): HTMLInputElement {
  const found = document.querySelector(`[data-sc="field:${handle}"]`)
  if (!(found instanceof HTMLInputElement)) throw new Error(`no field ${handle}`)
  return found
}

/** The reset of the row `input` stands in: the nearest one up from it, within its row. */
function resetOf(input: HTMLElement): Element {
  let row: HTMLElement | null = input
  for (let up = 0; row && up < 4; up++, row = row.parentElement) {
    const button = row.querySelector('button[aria-label="Revenir à la valeur par défaut"]')
    if (button) return button
  }
  throw new Error('no reset beside this field')
}

beforeAll(async () => {
  registerActions(LEVEL_ACTIONS)
  // The Collision and engine sections draw from the generated schema, as the page fetches it.
  await serveEngineSchema()
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [crate, other, lamp],
  })
})

describe('the Details panel, on the selection', () => {
  it('reads the anchor out in the studio’s order', async () => {
    selectActors(['crate'])
    const { container } = render(<Details />)
    await settle()

    const text = container.textContent ?? ''
    const order = ['Transformation', 'Ombres', 'Composants', 'Physique', 'Géométrie', 'Matière']
    const at = order.map(title => text.indexOf(title))
    expect(at.every(index => index >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('carries the display unit in the position’s name', () => {
    selectActors(['crate'])
    render(<Details />)

    expect(screen.getByRole('button', { name: 'Position (m)' })).toBeInTheDocument()
  })

  /** The author's rule: a tooltip explains the field, it never repeats its name. */
  it('explains every row, and never by its own label', async () => {
    // A material's rows the editor words none of read the engine field's words, fetched when drawn.
    i18n.addResourceBundle('fr', 'translation', fieldWords, true, true)
    for (const id of ['crate', 'lamp']) {
      selectActors([id])
      const { container } = render(<Details />)
      await settle()
      for (const unfold of screen
        .queryAllByRole('button')
        .filter(
          one =>
            one.getAttribute('aria-expanded') === 'false' && !one.hasAttribute('aria-haspopup'),
        ))
        fireEvent.click(unfold)

      const rows = [...container.querySelectorAll<HTMLElement>('label, div')].filter(row =>
        String(row.className).includes('min-h-(--sc-control) min-w-0 items-center gap-2'),
      )
      expect(rows.length).toBeGreaterThan(10)
      for (const row of rows) {
        const name = row.querySelector('span.truncate')?.textContent?.trim() ?? ''
        // The explanation sits on the name (a vector's name is its fold button), or on a line
        // that has no name column; the other buttons' tooltips say what they do, not the field.
        const label = row.firstElementChild
        const tips = [row, ...row.querySelectorAll('[data-tooltip-content]')]
          .filter(one => one === label || !one.closest('button'))
          .map(one => one.getAttribute('data-tooltip-content') ?? '')
          .filter(tip => tip !== '' && tip.toLowerCase() !== name.replace(/^● /, '').toLowerCase())
        expect(tips, `${id} › ${name}`).not.toEqual([])
      }
      expect(container.querySelectorAll('[title]')).toHaveLength(0)
      cleanup()
    }
  })
})

describe('a typed transform', () => {
  /** The studio's rule: absolute, on every selected actor, and only on the axis touched. */
  it('lands on every selected actor, on the axis touched only', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.id === 'other'
            ? { ...one, transform: { ...one.transform, position: [4, 0, 7] } }
            : one,
        ),
      },
    }))
    selectActors(['other', 'crate'])
    render(<Details />)

    type(field('transform.position.y'), '2')
    await settle()

    expect(actor('crate')?.transform.position).toEqual([0, 2, 0])
    expect(actor('other')?.transform.position).toEqual([4, 2, 7])
  })
})

describe('an axis held still', () => {
  it('is held from its padlock, and keeps its value against every move', async () => {
    selectActors(['crate'])
    render(<Details />)

    fireEvent.click(screen.getByRole('button', { name: 'Position (m)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Figer l’axe Y' }))
    await settle()

    expect(useLevelStore.getState().lockedAxes).toEqual([
      { actorId: 'crate', channel: 'position', axis: 'y' },
    ])
    // Greyed and saying why, rather than `disabled`: a disabled field shows no tooltip.
    expect(field('transform.position.y').getAttribute('aria-disabled')).toBe('true')
    expect(field('transform.position.y').readOnly).toBe(true)

    await runAction('level.setTransform', { id: 'crate', position: [1, 9, 3] })
    expect(actor('crate')?.transform.position).toEqual([1, 0.5, 3])
  })

  it('lets go from the same padlock', async () => {
    selectActors(['crate'])
    render(<Details />)

    fireEvent.click(screen.getByRole('button', { name: 'Position (m)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Figer l’axe Y' }))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Libérer l’axe Y' }))
    await settle()

    expect(useLevelStore.getState().lockedAxes).toEqual([])
  })
})

describe('what the selected actor does while the game runs', () => {
  it('says so when the actor has no component yet', () => {
    selectActors(['crate'])
    const { container } = render(<Details />)

    expect(container.textContent).toContain('Aucun composant.')
  })

  it('keeps an oscillator’s period above zero, where the game would fall back to 2 s', async () => {
    await runAction('level.addComponent', { id: 'crate', type: 'oscillator' })
    selectActors(['crate'])
    render(<Details />)
    const id = actor('crate')?.components[0]?.id

    type(field(`components.${id}.period`), '0')
    await settle()

    expect(actor('crate')?.components[0]?.props.period).toBe(0.05)
  })

  it('shows a rotator and an oscillator only the fields the game reads', async () => {
    await runAction('level.addComponent', {
      id: 'crate',
      type: 'rotator',
      props: { speed: [0, 45, 0], period: 3, offset: [0, 1, 0] },
    })
    await runAction('level.addComponent', {
      id: 'crate',
      type: 'oscillator',
      props: { speed: [0, 45, 0] },
    })
    selectActors(['crate'])
    render(<Details />)
    const [turn, swing] = actor('crate')?.components ?? []

    const shown = (id: string | undefined, name: string) =>
      document.querySelector(`[data-sc^="field:components.${id}.${name}"]`) !== null

    expect(shown(turn?.id, 'speed')).toBe(true)
    expect(shown(turn?.id, 'period')).toBe(false)
    expect(shown(turn?.id, 'offset')).toBe(false)
    expect(shown(swing?.id, 'offset')).toBe(true)
    expect(shown(swing?.id, 'period')).toBe(true)
    expect(shown(swing?.id, 'speed')).toBe(false)
  })

  it('greys a component’s fields while it is off, and takes no change there', async () => {
    await runAction('level.addComponent', { id: 'crate', type: 'oscillator' })
    const id = actor('crate')?.components[0]?.id ?? ''
    await runAction('level.updateComponent', { id: 'crate', componentId: id, enabled: false })
    selectActors(['crate'])
    render(<Details />)

    const period = field(`components.${id}.period`)
    expect(period.getAttribute('aria-disabled')).toBe('true')
    expect(period.getAttribute('data-tooltip-content')).toMatch(/^Activez d’abord « Actif »/)
    type(period, '7')
    await settle()
    expect(actor('crate')?.components[0]?.props.period).toBe(2)
    expect(field(`components.${id}.enabled`).getAttribute('aria-disabled')).toBeNull()
  })

  it('greys the settings of a script component that runs no file', async () => {
    await runAction('level.addComponent', { id: 'crate', type: 'script', props: { speed: 3 } })
    const id = actor('crate')?.components[0]?.id ?? ''
    selectActors(['crate'])
    render(<Details />)
    await settle()

    expect(field(`components.${id}.props.speed`).getAttribute('aria-disabled')).toBe('true')
  })

  it('puts a moved vector back to what the component declares', async () => {
    await runAction('level.addComponent', {
      id: 'crate',
      type: 'rotator',
      props: { speed: [0, 45, 0] },
    })
    const held = actor('crate')
    if (!held) throw new Error('no crate')
    render(<ComponentsSection actor={held} />)

    const [moved] = screen
      .getAllByRole('button', { name: 'Revenir à la valeur par défaut' })
      .filter(button => !button.hasAttribute('aria-disabled'))
    if (!moved) throw new Error('nothing to reset')
    fireEvent.click(moved)
    await settle()

    expect(actor('crate')?.components[0]?.props.speed).toEqual([0, 90, 0])
  })

  it('draws a streaming source from the engine’s schema, a reset giving the engine default back', async () => {
    await runAction('level.addComponent', {
      id: 'crate',
      type: 'streamingSource',
      props: { priority: 64 },
    })
    selectActors(['crate'])
    const { container } = render(<Details />)
    await settle()
    const id = actor('crate')?.components[0]?.id
    expect(container.textContent).toContain('Source de chargement')
    expect(document.querySelector(`[data-sc^="field:components.${id}.targetGrids"]`)).not.toBeNull()

    const priority = () => sliderOf(`components.${id}.priority`)
    expect(priority().getAttribute('aria-valuenow')).toBe('64')
    typeOnSlider(priority(), '200')
    await settle()
    expect(actor('crate')?.components[0]?.props.priority).toBe(200)

    fireEvent.click(resetOf(priority()))
    await settle()
    expect(actor('crate')?.components[0]?.props).not.toHaveProperty('priority')
    const shown = priority()
    expect(shown.getAttribute('aria-valuenow')).toBe('128')
    expect(resetOf(shown).getAttribute('aria-disabled')).toBe('true')
  })

  it('refuses a streaming source setting the engine takes none of, as it is written', async () => {
    const add = (props: Record<string, unknown>) =>
      runAction('level.addComponent', { id: 'crate', type: 'streamingSource', props })
    expect(JSON.stringify(await add({ priorty: 3 }))).toMatch(
      /priorty is no streamingSource setting/,
    )
    expect(JSON.stringify(await add({ priority: 900 }))).toMatch(/priority must be at most 255/)
    expect(actor('crate')?.components).toEqual([])
  })

  it('checks the settings of a streaming source an actor patch gives whole', async () => {
    const components = [
      { id: 'c1', type: 'streamingSource', enabled: true, props: { priority: 900 } },
    ]
    const update = await runAction('level.updateActor', { id: 'crate', patch: { components } })
    expect(JSON.stringify(update)).toMatch(/priority must be at most 255/)
    const add = await runAction('level.addActor', { kind: 'group', patch: { components } })
    expect(JSON.stringify(add)).toMatch(/priority must be at most 255/)
    expect(actor('crate')?.components).toEqual([])
  })

  it('stores a streaming source an actor patch gives as one is stored, a null taken out', async () => {
    const source = { id: 'c1', type: 'streamingSource', enabled: true }
    const props = { priority: 9, targetGrids: null }
    await runAction('level.updateActor', {
      id: 'crate',
      patch: { components: [{ ...source, props }] },
    })
    expect(actor('crate')?.components[0]?.props).toEqual({ priority: 9 })
  })

  it('does not check again a component a patch gives back as the actor holds it', async () => {
    // Held from before: a bound the engine has since narrowed.
    const stale: Component = {
      id: 'c1',
      type: 'streamingSource',
      enabled: true,
      props: { priority: 900 },
    }
    const crate = actor('crate')
    if (!crate) throw new Error('the crate is in the scene')
    editLevel('stale', level => replaceActor(level, { ...crate, components: [stale] }))
    const patch = { components: [stale, { id: 'c2', type: 'rotator', enabled: true, props: {} }] }
    expect((await runAction('level.updateActor', { id: 'crate', patch })).ok).toBe(true)
    const props = { ...stale.props, targetState: 'loaded' }
    const update = { id: 'crate', componentId: 'c1', props }
    expect((await runAction('level.updateComponent', update)).ok).toBe(true)
  })

  it('adds a streaming source at once once the schema is in', async () => {
    await loadEngineSchema()
    const added = runAction('level.addComponent', { id: 'crate', type: 'streamingSource' })
    expect(actor('crate')?.components).toHaveLength(1)
    expect((await added).ok).toBe(true)
  })

  it('keeps two edits of a streaming source in two gestures as two undo steps', async () => {
    await runAction('level.addComponent', { id: 'crate', type: 'streamingSource' })
    const componentId = actor('crate')?.components[0]?.id ?? ''
    for (const priority of [10, 20])
      await inEditGesture(newEditGesture(), () =>
        runAction('level.updateComponent', { id: 'crate', componentId, props: { priority } }),
      )
    undoLevel()
    expect(actor('crate')?.components[0]?.props.priority).toBe(10)
  })

  it('keeps a script setting set to null, a value of its own', async () => {
    await runAction('level.addComponent', { id: 'crate', type: 'script', props: { target: null } })
    const componentId = actor('crate')?.components[0]?.id ?? ''
    await runAction('level.updateComponent', { id: 'crate', componentId, props: { speed: null } })
    expect(actor('crate')?.components[0]?.props).toMatchObject({ target: null, speed: null })
  })

  it('adds a component from the head of the section, and detaches it again', async () => {
    selectActors(['crate'])
    const { container } = render(<Details />)

    fireEvent.click(screen.getByRole('button', { name: 'Ajouter un composant' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rotation continue' }))
    await settle()

    expect(actor('crate')?.components.map(one => one.type)).toEqual(['rotator'])
    expect(container.textContent).toContain('Vitesse')

    fireEvent.click(screen.getByRole('button', { name: 'Détacher' }))
    await settle()
    expect(actor('crate')?.components).toEqual([])
  })
})
