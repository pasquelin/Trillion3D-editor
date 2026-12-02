// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import '@/testing/engine-fixtures'
import { act, fireEvent, render, screen, sliderOf } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { ENGINE_ACTIONS } from '@/features/engine/actions'
import fieldWords from '@/i18n/fr/engineFields.json'
import { i18n } from '@/i18n/i18n'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { patchedActor } from '@/model/edits'
import { createActor, emptyLevel, lightActor, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schema from '../../../public/engine/schema.json'
import { Details } from './Details'

/**
 * The options the Details panel gives a material, a light, a camera and a body, as the editor
 * draws them: only those the actor can use, each one an action. Texts are French.
 */

const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate', physics: 'dynamic' }
const panel: Actor = { ...lightActor('rectArea', 'Panel'), id: 'panel' }
const bulb: Actor = { ...lightActor('point', 'Bulb'), id: 'bulb' }
const eye: Actor = { ...createActor('camera'), id: 'eye' }
const zone: Actor = { ...createActor('trigger'), id: 'zone' }
const north: Actor = { ...createActor('playerStart', { name: 'North' }), id: 'north' }
const south: Actor = { ...createActor('playerStart', { name: 'South' }), id: 'south' }
const hinge = createActor('constraint')
const pin: Actor = hinge.kind === 'constraint' ? { ...hinge, id: 'pin', actorA: 'crate' } : hinge

/** The film camera as Details finds it: in, or on its way (`loaded` false), and who waits for it. */
const cine = vi.hoisted(() => ({ loaded: true, waiting: new Set<() => void>() }))
vi.mock('@/engine/loadEngine', async importOriginal => {
  const actual = await importOriginal<typeof import('@/engine/loadEngine')>()
  return {
    ...actual,
    cineLoaded: () => cine.loaded && actual.cineLoaded(),
    onCineLoaded: (heard: () => void) => {
      cine.waiting.add(heard)
      return () => void cine.waiting.delete(heard)
    },
  }
})

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))
const actor = (id: string) => useLevelStore.getState().level?.actors.find(one => one.id === id)

function control(handle: string): HTMLInputElement | HTMLSelectElement {
  const found = document.querySelector(`[data-sc="field:${handle}"]`)
  if (!(found instanceof HTMLInputElement) && !(found instanceof HTMLSelectElement))
    throw new Error(`no field ${handle}`)
  return found
}

function section(handle: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-sc="section:${handle}"]`)
  if (!found) throw new Error(`no section ${handle}`)
  return found
}

function choose(handle: string, value: string) {
  fireEvent.change(control(handle), { target: { value } })
}

function type(input: HTMLInputElement | HTMLSelectElement, text: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** Unfolds every folded section, so its rows are drawn. */
function unfoldAll() {
  for (const fold of screen
    .queryAllByRole('button')
    .filter(
      one => one.getAttribute('aria-expanded') === 'false' && !one.hasAttribute('aria-haspopup'),
    ))
    fireEvent.click(fold)
}

beforeAll(() => {
  registerActions([...LEVEL_ACTIONS, ...ENGINE_ACTIONS])
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(schema)))
  // The engine's field words, which a page fetches on demand, laid over the French bundle.
  i18n.addResourceBundle('fr', 'translation', fieldWords, true, true)
})

beforeEach(() => {
  cine.loaded = true
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [crate, panel, bulb, eye, zone, north, south, pin],
  })
})

describe('a material in Details', () => {
  it('offers glass, varnish and cloth once its shading model is the physical one', async () => {
    selectActors(['crate'])
    const { container } = render(<Details />)
    await settle()
    expect(container.textContent).not.toContain('Verre, vernis et tissu')

    choose('material.kind', 'physical')
    await settle()

    const changed = actor('crate')
    expect(changed?.kind === 'mesh' && changed.material.kind).toBe('physical')
    expect(container.textContent).toContain('Verre, vernis et tissu')
    expect(container.textContent).toContain('Transparence')
  })

  it('lists the maps the kind reads, each a slot', async () => {
    selectActors(['crate'])
    const { container } = render(<Details />)
    await settle()

    for (const slot of ['Couleur de base', 'Normales', 'Carte de rugosité', 'Occlusion'])
      expect(container.textContent).toContain(slot)

    choose('material.kind', 'basic')
    await settle()
    expect(container.textContent).not.toContain('Normales')
  })

  it('keeps the slots in a section of their own, apart from the flat values', async () => {
    selectActors(['crate'])
    const { container } = render(<Details />)
    await settle()

    const textures = container
      .querySelector('[data-sc="section:material.textures"]')
      ?.closest('section')
    expect(textures?.textContent).toContain('Couleur de base')
    expect(textures?.textContent).toContain('Normales')
    expect(textures?.querySelector('[data-sc="field:material.color"]')).toBeNull()
    expect(container.querySelector('[data-sc="field:material.color"]')).not.toBeNull()
  })

  it('says where a texture goes by a mode, then shows only what that mode uses', async () => {
    selectActors(['crate'])
    render(<Details />)
    await settle()
    const shown = (name: string) =>
      document.querySelector(`[data-sc="field:material.placement.${name}"]`) !== null

    expect(control('material.placement.uvMode')).toHaveValue('stretch')
    expect(shown('tilesPerMetre')).toBe(false)
    for (const name of ['uvOffsetU', 'uvOffsetV', 'uvRotation']) expect(shown(name)).toBe(true)

    choose('material.placement.uvMode', 'repeat')
    await settle()
    expect(shown('tilesPerMetre')).toBe(true)
    type(control('material.placement.tilesPerMetre'), '2')
    await settle()
    const repeating = actor('crate')
    expect(repeating?.kind === 'mesh' && repeating.material).toMatchObject({
      uvMode: 'repeat',
      tilesPerMetre: 2,
    })

    choose('material.placement.uvMode', 'world')
    await settle()
    expect(shown('tilesPerMetre')).toBe(true)
    type(control('material.placement.uvRotation'), '45')
    await settle()
    const aligned = actor('crate')
    expect(aligned?.kind === 'mesh' && aligned.material).toMatchObject({
      uvMode: 'world',
      tilesPerMetre: 2,
      uvRotation: 45,
    })

    choose('material.placement.uvMode', 'stretch')
    await settle()
    expect(shown('tilesPerMetre')).toBe(false)
    // The density is kept for the way back.
    const stretched = actor('crate')
    expect(stretched?.kind === 'mesh' && stretched.material.tilesPerMetre).toBe(2)
  })

  it('reads an old scene’s tiling as repeating by the metre, with its number', async () => {
    const old = patchedActor(crate, { material: { tilesPerMetre: 3 } })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [old] })
    selectActors(['crate'])
    render(<Details />)
    await settle()

    expect(control('material.placement.uvMode')).toHaveValue('repeat')
    expect(control('material.placement.tilesPerMetre')).toHaveValue('3')
    const kept = actor('crate')
    expect(kept?.kind === 'mesh' && 'uvMode' in kept.material).toBe(false)
  })

  it('takes a slide of 0 back out of the document', async () => {
    selectActors(['crate'])
    render(<Details />)
    await settle()

    type(control('material.placement.uvOffsetU'), '0.5')
    await settle()
    const slid = actor('crate')
    expect(slid?.kind === 'mesh' && slid.material.uvOffsetU).toBe(0.5)

    type(control('material.placement.uvOffsetU'), '0')
    await settle()
    const back = actor('crate')
    expect(back?.kind === 'mesh' && back.material.uvOffsetU).toBeUndefined()
  })
})

describe('a light in Details', () => {
  it('gives a rectangle its width and height, and a bulb its source radius', async () => {
    selectActors(['panel'])
    const first = render(<Details />)
    await settle()
    unfoldAll()
    expect(first.container.textContent).toContain('Largeur')
    expect(first.container.textContent).not.toContain('Rayon de la source')
    first.unmount()

    selectActors(['bulb'])
    const second = render(<Details />)
    await settle()
    expect(second.container.textContent).toContain('Unité d’intensité')
    expect(second.container.textContent).not.toContain('Largeur')
  })

  it('greys a projected image’s scale and fade until an image is chosen, and takes none', async () => {
    selectActors(['bulb'])
    render(<Details />)
    await settle()
    unfoldAll()
    const scale = control('lightPattern.scale.x')

    expect(scale.getAttribute('aria-disabled')).toBe('true')
    expect(scale.getAttribute('data-tooltip-content')).toContain('Image projetée')
    type(scale, '3')
    const held = actor('bulb')
    expect(held?.kind === 'light' && held.lightPatternScale).toBeFalsy()
    expect(
      document
        .querySelector('[data-sc$="lightPatternFadeDistance"]')
        ?.closest('[aria-disabled="true"]'),
    ).not.toBeNull()
  })
})

describe('a camera in Details', () => {
  it('trades its field of view for a height once orthographic', async () => {
    selectActors(['eye'])
    const { container } = render(<Details />)
    await settle()
    expect(container.textContent).toContain('Angle de vue')

    choose('camera.projection', 'orthographic')
    await settle()

    expect(container.textContent).toContain('Hauteur vue (m)')
    expect(container.textContent).not.toContain('Angle de vue')
  })

  // Its lens is read through the film camera, fetched apart from the engine: Details showed the
  // camera's own field until the next render, which nothing asked.
  it('shows the field its lens gives once the film camera is in', async () => {
    const made = createActor('camera')
    const lensed: Actor =
      made.kind === 'camera' ? { ...made, id: 'lensed', fov: 90, cine: { focalLength: 35 } } : made
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [lensed] })
    cine.loaded = false
    selectActors(['lensed'])
    render(<Details />)
    await settle()
    const fov = () => sliderOf('camera.fov')
    expect(fov().getAttribute('aria-valuenow')).toBe('90')

    cine.loaded = true
    act(() => {
      for (const heard of cine.waiting) heard()
    })
    expect(fov().getAttribute('aria-valuenow')).not.toBe('90')
  })
})

describe('a body in Details', () => {
  it('sets one damping half, the engine filling the other its own way', async () => {
    selectActors(['crate'])
    render(<Details />)
    await settle()

    fireEvent.click(section('details.physics.physics.damping'))
    type(control('details.physics.physics.damping.angular'), '0.5')
    await settle()

    expect(actor('crate')?.engine?.physics?.damping).toEqual({ angular: 0.5 })
  })
})

describe('a trigger in Details', () => {
  it('trades its box for a radius once it is a sphere', async () => {
    selectActors(['zone'])
    const { container } = render(<Details />)
    await settle()

    choose('trigger.shape', 'sphere')
    await settle()

    const changed = actor('zone')
    expect(changed?.kind === 'trigger' && changed.shape).toBe('sphere')
    expect(container.textContent).toContain('Rayon')
    expect(container.textContent).not.toContain('Demi-taille')
  })
})

describe('a Player Start in Details', () => {
  it('makes the game begin here, labelled by its name when it has no label', async () => {
    selectActors(['south'])
    render(<Details />)
    await settle()

    fireEvent.click(control('playerStart.begins'))
    await settle()

    const changed = actor('south')
    expect(changed?.kind === 'playerStart' && changed.label).toBe('South')
    expect(useLevelStore.getState().level?.settings.player.start).toBe('South')
  })
})

describe('a Physics Constraint in Details', () => {
  it('holds a body to the world, and offers its motor once one drives it', async () => {
    selectActors(['pin'])
    const { container } = render(<Details />)
    await settle()
    expect(control('constraint.actorA').value).toBe('crate')
    expect(container.textContent).not.toContain('Vitesse (°/s)')

    choose('constraint.motor', 'velocity')
    await settle()

    const changed = actor('pin')
    expect(changed?.kind === 'constraint' && changed.motor).toBe('velocity')
    expect(container.textContent).toContain('Vitesse (°/s)')
  })

  it('frees the six-DOF axes one by one', async () => {
    selectActors(['pin'])
    const { container } = render(<Details />)
    await settle()

    choose('constraint.joint', 'sixDof')
    await settle()
    fireEvent.click(control('constraint.axes.turnY'))
    await settle()

    const changed = actor('pin')
    expect(changed?.kind === 'constraint' && changed.axes).toEqual({ turnY: 'free' })
    expect(container.textContent).toContain('Tourne autour de Y')
  })
})

describe('the mass of a dynamic body', () => {
  const massRow = () => control('physics.mass')
  const resetOf = () => {
    const row = massRow().closest('[data-sc]')?.parentElement
    const button = row?.querySelector<HTMLButtonElement>('button[aria-label]')
    if (!button) throw new Error('no reset on the mass')
    return button
  }

  it('reads as unset while no mass is named, and a reset unsets it', async () => {
    selectActors(['crate'])
    render(<Details />)
    await settle()
    expect(massRow().value).toBe('')
    expect(massRow().getAttribute('placeholder')).toBe('Aucune')
    expect(resetOf().getAttribute('aria-disabled')).toBe('true')

    act(() => massRow().focus())
    type(massRow(), '3')
    act(() => massRow().blur())
    await settle()
    expect(actor('crate')?.kind === 'mesh' && actor('crate')).toMatchObject({ mass: 3 })

    fireEvent.click(resetOf())
    await settle()
    const reset = actor('crate')
    expect(reset?.kind === 'mesh' && 'mass' in reset && reset.mass).toBeFalsy()
    expect(reset && 'mass' in reset ? reset.mass : undefined).toBeUndefined()
    expect(massRow().value).toBe('')
  })
})
