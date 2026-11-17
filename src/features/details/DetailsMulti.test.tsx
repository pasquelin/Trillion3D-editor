// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import '@/testing/engine-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { pastable } from '@/components/PropertyClipboard'
import { registerActions, runAction } from '@/core/actions/registry'
import { CHARACTER_ACTIONS } from '@/features/character/actions'
import { ENGINE_ACTIONS } from '@/features/engine/actions'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel, lightActor, meshActor } from '@/model/factory'
import type { Actor, JsonValue } from '@/model/level'
import type { PropertyField } from '@shared/domain/propertySpec'
import { openLevel, selectActors, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { DETAILS_ACTIONS } from './actions'
import { Details } from './Details'
import { searchDetails, setFavourite } from './detailsSearch'
import { DetailsTargetsContext, useEngineWrite, type EngineWrite } from './detailsTargets'

/** The Details search and multi-selection editing, on the editor's actors. French texts. */

const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate', physics: 'dynamic', mass: 3 }
const other: Actor = { ...meshActor('box', 'Other'), id: 'other', mass: 3 }
const lamp: Actor = { ...lightActor('spot', 'Lamp'), id: 'lamp' }

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))

const actor = (id: string) => useLevelStore.getState().level?.actors.find(one => one.id === id)

function type(input: HTMLInputElement, text: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const found = (handle: string) => document.querySelector(`[data-sc="field:${handle}"]`)

function field(handle: string): HTMLInputElement {
  const one = found(handle)
  if (!(one instanceof HTMLInputElement)) throw new Error(`no field ${handle}`)
  return one
}

beforeAll(async () => {
  registerActions([...LEVEL_ACTIONS, ...ENGINE_ACTIONS, ...DETAILS_ACTIONS, ...CHARACTER_ACTIONS])
  await serveEngineSchema()
})

beforeEach(() => {
  searchDetails({ text: '', favourites: false })
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate, other, lamp] })
})

describe('the Details search', () => {
  it('keeps only the lines whose name holds the words, and drops the rest', async () => {
    selectActors(['crate'])
    render(<Details />)
    act(() => searchDetails({ text: 'masse', favourites: false }))
    await settle()

    expect(found('physics.mass')).not.toBeNull()
    expect(found('transform.position.x')).toBeNull()
    expect(found('material.color')).toBeNull()
  })

  it('marks the lines it keeps, which is what keeps their section on screen', async () => {
    selectActors(['crate'])
    const { container } = render(<Details />)
    act(() => searchDetails({ text: 'couleur', favourites: false }))
    await settle()

    const shown = [...container.querySelectorAll('section')].filter(section =>
      section.querySelector('[data-property-shown]'),
    )
    expect(shown.length).toBeGreaterThan(0)
    expect(shown.every(section => section.textContent?.includes('Couleur'))).toBe(true)
  })

  /** Whether the section `scId` is unfolded. */
  const unfolded = (scId: string) =>
    document.querySelector(`[data-sc="section:${scId}"]`)?.getAttribute('aria-expanded') === 'true'

  it('keeps every line of a section whose title answers, its folded groups opened', async () => {
    // Only the section's title says « Nuages »: none of its rows does.
    render(<Details />)
    act(() => searchDetails({ text: 'nuages', favourites: false }))
    await settle()

    expect(found('world.sky.clouds.on')).not.toBeNull()
    expect(found('world.gravity')).toBeNull()
    const groups = [...document.querySelectorAll('[data-sc^="section:world.sky.clouds."]')]
    expect(groups.length).toBeGreaterThan(0)
    expect(groups.every(group => group.getAttribute('aria-expanded') === 'true')).toBe(true)
    expect(
      document.querySelectorAll('[data-sc^="field:world.sky.clouds."]').length,
    ).toBeGreaterThan(1)
  })

  it('opens a section that starts folded, so its lines can answer', async () => {
    render(<Details />)
    act(() => searchDetails({ text: 'brouillard', favourites: false }))
    await settle()

    expect(unfolded('world.sky.heightFog')).toBe(true)
    // The switch stands in the title row folded or not: rows past it say the section opened.
    expect(
      document.querySelectorAll('[data-sc^="field:world.sky.heightFog."]').length,
    ).toBeGreaterThan(1)
  })

  it('keeps a part that is off by its title, though it draws no row', async () => {
    await act(() => runAction('level.updateSettings', { sky: { clouds: false } }, 'ui'))
    render(<Details />)
    act(() => searchDetails({ text: 'nuages', favourites: false }))
    await settle()

    const clouds = document
      .querySelector('[data-sc="section:world.sky.clouds"]')
      ?.closest('section')
    expect(clouds?.querySelector('[data-property-shown]')).not.toBeNull()
    expect(found('world.sky.clouds.on')).not.toBeNull()
    expect(document.querySelectorAll('[data-sc^="field:world.sky.clouds."]').length).toBe(1)
  })

  it('keeps a vector’s axes when its own name answers', async () => {
    selectActors(['crate'])
    render(<Details />)
    act(() => searchDetails({ text: 'position', favourites: false }))
    await settle()

    expect(found('transform.position.x')).not.toBeNull()
  })

  it('is typed by its action, which agents run', async () => {
    selectActors(['crate'])
    const { container } = render(<Details />)
    const box = container.querySelector<HTMLInputElement>('[data-sc="field:details.search"]')
    if (!box) throw new Error('no search box')
    type(box, 'masse')
    await settle()

    expect(found('physics.mass')).not.toBeNull()
    expect(found('material.color')).toBeNull()
  })
})

describe('several actors in the Details', () => {
  it('reads « Valeurs multiples » where they disagree, and writes all in one step', async () => {
    selectActors(['other', 'crate'])
    const { container } = render(<Details />)
    await settle()

    const physics = container.querySelector<HTMLSelectElement>('[data-sc="field:physics.physics"]')
    expect(physics?.selectedOptions[0]?.textContent).toBe('Valeurs multiples')
    const steps = useLevelStore.getState().history.past.length

    act(() => {
      if (!physics) return
      physics.value = 'dynamic'
      physics.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await settle()

    expect(actor('crate')?.kind === 'mesh' && actor('crate')).toMatchObject({ physics: 'dynamic' })
    expect(actor('other')).toMatchObject({ physics: 'dynamic' })
    expect(useLevelStore.getState().history.past.length).toBe(steps + 1)
    undoLevel()
    expect(actor('other')).toMatchObject({ physics: 'none' })
  })

  it('lands a typed value on all, even the anchor’s own', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.id === 'other' && one.kind === 'mesh'
            ? { ...one, size: { ...one.size, width: 4 } }
            : one,
        ),
      },
    }))
    selectActors(['other', 'crate'])
    render(<Details />)
    await settle()

    const width = field('geometry.width')
    expect(width.value).toBe('')
    expect(width.placeholder).toBe('Valeurs multiples')
    type(width, '1')
    await settle()

    const sizes = ['crate', 'other'].map(id => {
      const one = actor(id)
      return one?.kind === 'mesh' ? one.size.width : null
    })
    expect(sizes).toEqual([1, 1])
  })

  it('names the axes the actors disagree on, and drops the one-actor name', async () => {
    const [, y, z] = crate.transform.position
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.id === 'other'
            ? { ...one, transform: { ...one.transform, position: [4, y, z] } }
            : one,
        ),
      },
    }))
    selectActors(['other', 'crate'])
    render(<Details />)
    await settle()

    expect(field('transform.position.x').placeholder).not.toBe('')
    expect(field('transform.position.y').placeholder).toBe('')
    expect(found('transform.name')).toBeNull()
  })

  it('shows only what actors of different kinds share', async () => {
    selectActors(['lamp', 'crate'])
    const { container } = render(<Details />)
    await settle()

    const text = container.textContent ?? ''
    expect(text).toContain('2 acteurs de genres différents')
    expect(text).toContain('Transformation')
    expect(text).not.toContain('Géométrie')
    expect(text).not.toContain('Lumière')
  })
})

describe('Copy and Paste on a property', () => {
  it('copies one row and pastes it into another of the same shape, as one step', async () => {
    selectActors(['crate'])
    render(<Details />)
    await settle()

    fireEvent.contextMenu(field('physics.mass'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copier' }))
    fireEvent.contextMenu(field('geometry.width'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Coller' }))
    await settle()

    const one = actor('crate')
    expect(one?.kind === 'mesh' ? one.size.width : null).toBe(3)
  })

  it('refuses what the row cannot take', () => {
    const mass = { name: 'mass', value: 1 }
    const kind: PropertyField = {
      name: 'physics',
      value: 'none',
      spec: { control: 'choice', options: ['none', 'dynamic'], labelPrefix: '' },
    }

    const copied = (value: unknown, name = 'other') => ({ name, value })
    expect(pastable(mass, copied('#ff0000'))).toBe(false)
    expect(pastable(mass, copied(2))).toBe(true)
    expect(pastable(kind, copied('teleport'))).toBe(false)
    expect(pastable(kind, copied('dynamic'))).toBe(true)
    // A structure only goes back into the property it came from.
    const collision = { name: 'collision', value: { profile: 'BlockAll' } }
    expect(pastable(collision, copied({ profile: 'Avatar' }))).toBe(false)
    expect(pastable(collision, copied({ profile: 'Avatar' }, 'collision'))).toBe(true)
    // An engine field's closed list is its schema's own.
    const mobility = { name: 'mobility', value: 'static', choices: ['static', 'movable'] }
    expect(pastable(mobility, copied('flying'))).toBe(false)
  })
})

describe('the resets of the hand-made rows', () => {
  it('give the tags back empty, on every selected actor', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one => ({ ...one, tags: ['porte'] })),
      },
    }))
    selectActors(['other', 'crate'])
    render(<Details />)
    await settle()

    const row = found('actor.tags')?.closest('label')
    const reset = row?.querySelector<HTMLButtonElement>('button[aria-label]')
    if (!reset) throw new Error('no reset on the tags')
    fireEvent.click(reset)
    await settle()

    expect([actor('crate')?.tags, actor('other')?.tags]).toEqual([[], []])
  })
})

describe('« Valeurs multiples » on the hand-made rows', () => {
  it('names no image where the selected meshes wear different ones', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.id === 'crate' && one.kind === 'mesh'
            ? { ...one, material: { ...one.material, map: 'Images/brick.png' } }
            : one,
        ),
      },
    }))
    selectActors(['other', 'crate'])
    const { container } = render(<Details />)
    await settle()

    const map = container.querySelector('[data-sc="field:material.map"]')
    expect(map?.textContent).toBe('Valeurs multiples')
  })

  it('names a body’s collision presets in the reader’s words, the stored name unchanged', async () => {
    selectActors(['crate'])
    render(<Details />)
    await settle()
    const preset = found('details.collision.preset')
    const words = [...(preset?.querySelectorAll('option') ?? [])].map(one => one.textContent)

    expect(words).toContain('Mur invisible')
    expect(words).not.toContain('InvisibleWall')
    expect(words[0]).toBe('Par défaut (Objet physique)')

    if (preset) fireEvent.change(preset, { target: { value: 'InvisibleWall' } })
    await settle()

    expect(actor('crate')?.engine?.physics?.collision).toEqual({ profile: 'InvisibleWall' })
  })

  it('asks what a body is and what it answers only while it collides at all', async () => {
    selectActors(['crate'])
    const { container } = render(<Details />)
    await settle()
    expect(container.textContent).toContain('Type d’objet')
    expect(container.textContent).toContain('Réponses')

    const enabled = found('details.collision.enabled')
    if (enabled) fireEvent.change(enabled, { target: { value: 'noCollision' } })
    await settle()

    expect(container.textContent).not.toContain('Type d’objet')
    expect(container.textContent).not.toContain('Réponses')
  })

  it('ticks no collision answer the bodies give differently', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.kind !== 'mesh'
            ? one
            : {
                ...one,
                physics: 'dynamic',
                engine:
                  one.id === 'crate'
                    ? { physics: { collision: { responses: { camera: 'ignore' } } } }
                    : undefined,
              },
        ),
      },
    }))
    selectActors(['other', 'crate'])
    const { container } = render(<Details />)
    await settle()

    const answers = [
      ...container.querySelectorAll<HTMLInputElement>(
        '[data-sc^="field:details.collision.camera."]',
      ),
    ]
    expect(answers.length).toBe(3)
    expect(answers.some(radio => radio.checked)).toBe(false)
  })

  /** The crate made a static body holding `shape`, as an older file left it or an agent gave it. */
  const crateHolding = (shape: JsonValue) =>
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.id === 'crate' && one.kind === 'mesh'
            ? { ...one, physics: 'static', engine: { physics: { shape } } }
            : one,
        ),
      },
    }))

  // An older file's body may hold one: it is kept, named by nothing, until another shape is picked.
  it('offers no height field, the terrain’s, and names none a body holds', async () => {
    crateHolding({ type: 'heightField', sampleCount: 3, quad: 1, heights: Array(9).fill(0) })
    selectActors(['crate'])
    render(<Details />)
    await settle()
    const shape = found('details.collision.shape')
    const options = [...(shape?.querySelectorAll('option') ?? [])]

    expect(options.map(one => one.value)).not.toContain('heightField')
    expect(shape).toHaveProperty('value', '')
    expect(options[0]?.textContent).toBe('—')

    if (shape) fireEvent.change(shape, { target: { value: 'box' } })
    await settle()

    expect(actor('crate')?.engine?.physics?.shape).toMatchObject({ type: 'box' })
  })

  // A compound is its parts, which no row lists: an agent gives them (`engine.setActorFields`).
  it('names a compound an agent gave, and leaves giving one to an agent', async () => {
    crateHolding({ type: 'compound', parts: [{ type: 'box', halfExtents: [1, 1, 1] }] })
    selectActors(['crate'])
    render(<Details />)
    await settle()
    const shape = found('details.collision.shape')
    const compound = shape?.querySelector('option[value="compound"]')

    expect(shape).toHaveProperty('value', 'compound')
    expect(compound?.textContent).toBe(i18n.t('details.collision.shapes.compound'))
    expect(compound?.hasAttribute('disabled')).toBe(true)
  })
})

describe('several models given one animation', () => {
  it('is one step of model.setAnimation, on every model named', async () => {
    const hero = (id: string): Actor => ({
      ...createActor('model', { name: id }),
      id,
    })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [hero('a'), hero('b')] })
    const steps = useLevelStore.getState().history.past.length

    const result = await runAction('model.setAnimation', { ids: ['a', 'b'], loop: false })

    expect(result.ok).toBe(true)
    expect(useLevelStore.getState().history.past.length).toBe(steps + 1)
    const loops = ['a', 'b'].map(id => {
      const one = actor(id)
      return one?.kind === 'model' ? one.animation?.loop : null
    })
    expect(loops).toEqual([false, false])
  })
})

describe('favourite properties', () => {
  it('draw alone under the star, marked from a row’s menu', async () => {
    setFavourite('physics.mass', false)
    selectActors(['crate'])
    render(<Details />)
    await settle()

    fireEvent.contextMenu(field('physics.mass'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ajouter aux favoris' }))
    await settle()
    act(() => searchDetails({ favourites: true }))
    await settle()

    expect(found('physics.mass')).not.toBeNull()
    expect(found('material.color')).toBeNull()
    expect(found('transform.position.x')).toBeNull()
    setFavourite('physics.mass', false)
  })
})

describe('a whole section copied', () => {
  it('pastes onto another actor’s section in one step', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.id === 'crate' && one.kind === 'mesh'
            ? { ...one, size: { ...one.size, width: 5, depth: 6 } }
            : one,
        ),
      },
    }))
    selectActors(['crate'])
    const { unmount } = render(<Details />)
    await settle()
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Géométrie' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copier la section' }))
    unmount()

    selectActors(['other'])
    render(<Details />)
    await settle()
    const steps = useLevelStore.getState().history.past.length
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Géométrie' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Coller la section' }))
    await settle()

    const one = actor('other')
    expect(one?.kind === 'mesh' ? [one.size.width, one.size.depth] : null).toEqual([5, 6])
    expect(useLevelStore.getState().history.past.length).toBe(steps + 1)
  })
})

/** Two bodies answering two different channels otherwise than their profile. */
const answersOf = (id: string): Record<string, string> =>
  id === 'crate' ? { camera: 'ignore' } : { avatar: 'overlap' }

/** The anchor already blocking avatars, the other body ignoring them, each with a channel of its own. */
const avatarAnswersOf = (id: string): Record<string, string> =>
  id === 'crate' ? { avatar: 'block', camera: 'ignore' } : { avatar: 'ignore', vehicle: 'overlap' }

describe('a multi-edit of a structured row', () => {
  const responses = (id: string) => {
    const one = actor(id)
    const collision = one?.engine?.physics?.collision
    return collision && typeof collision === 'object' && 'responses' in collision
      ? collision.responses
      : undefined
  }

  it('writes the channel touched into each body’s own answers, the others kept', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.kind !== 'mesh'
            ? one
            : {
                ...one,
                physics: 'dynamic',
                engine: {
                  physics: {
                    collision: {
                      responses: answersOf(one.id),
                    },
                  },
                },
              },
        ),
      },
    }))
    selectActors(['other', 'crate'])
    render(<Details />)
    await settle()

    const block = document.querySelector<HTMLInputElement>(
      '[data-sc="field:details.collision.visibility.overlap"]',
    )
    if (!block) throw new Error('no visibility row')
    fireEvent.click(block)
    await settle()

    expect(responses('crate')).toEqual({ camera: 'ignore', visibility: 'overlap' })
    expect(responses('other')).toEqual({ avatar: 'overlap', visibility: 'overlap' })
  })

  it('writes one damping half into each body, its other half kept', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.kind !== 'mesh'
            ? one
            : {
                ...one,
                physics: 'dynamic',
                engine: {
                  physics: { damping: { linear: one.id === 'crate' ? 0.5 : 0.9, angular: 0 } },
                },
              },
        ),
      },
    }))
    selectActors(['other', 'crate'])
    render(<Details />)
    await settle()

    const damping = document.querySelector<HTMLElement>(
      '[data-sc="section:details.physics.physics.damping"]',
    )
    if (!damping) throw new Error('no damping section')
    act(() => damping.click())
    const angular = document.querySelector<HTMLInputElement>(
      '[data-sc="field:details.physics.physics.damping.angular"]',
    )
    if (!angular) throw new Error('no damping row')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(angular, '2')
      angular.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()

    expect(actor('crate')?.engine?.physics?.damping).toEqual({ linear: 0.5, angular: 2 })
    expect(actor('other')?.engine?.physics?.damping).toEqual({ linear: 0.9, angular: 2 })
  })

  it('writes one light group into each actor, its other channels kept', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.kind !== 'mesh'
            ? one
            : {
                ...one,
                engine: {
                  object: {
                    lightGroups:
                      one.id === 'crate'
                        ? { channel0: true, channel1: true, channel2: false }
                        : { channel0: true, channel1: false, channel2: false },
                  },
                },
              },
        ),
      },
    }))
    selectActors(['other', 'crate'])
    render(<Details />)
    await settle()

    const third = document.querySelector<HTMLInputElement>(
      '[data-sc="field:details.lightGroups.channel2"]',
    )
    if (!third) throw new Error('no light groups')
    fireEvent.click(third)
    await settle()

    expect(actor('crate')?.engine?.object?.lightGroups).toEqual({
      channel0: true,
      channel1: true,
      channel2: true,
    })
    expect(actor('other')?.engine?.object?.lightGroups).toEqual({
      channel0: true,
      channel1: false,
      channel2: true,
    })
  })

  it('writes the answer picked on every body, the anchor giving it already', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.kind !== 'mesh'
            ? one
            : {
                ...one,
                physics: 'dynamic',
                engine: {
                  physics: {
                    collision: { responses: avatarAnswersOf(one.id) },
                  },
                },
              },
        ),
      },
    }))
    selectActors(['other', 'crate'])
    render(<Details />)
    await settle()

    const block = document.querySelector<HTMLInputElement>(
      '[data-sc="field:details.collision.avatar.block"]',
    )
    if (!block) throw new Error('no avatar row')
    fireEvent.click(block)
    await settle()

    expect(responses('crate')).toEqual({ avatar: 'block', camera: 'ignore' })
    expect(responses('other')).toEqual({ avatar: 'block', vehicle: 'overlap' })
  })
})

describe('a value pasted over several actors', () => {
  const PASTED = { collision: { responses: { avatar: 'block' } } }

  /** The anchor `crate`, edited with `other`: the writer a section's Paste is handed. */
  function Paster({ onWrite }: { onWrite: (write: EngineWrite) => void }) {
    const anchor = actor('crate')
    if (!anchor) throw new Error('no crate')
    onWrite(useEngineWrite(anchor, 'physics'))
    return null
  }

  it('lands whole on every one, where the anchor held it already', async () => {
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        actors: state.level.actors.map(one =>
          one.kind !== 'mesh'
            ? one
            : {
                ...one,
                physics: 'dynamic',
                engine: {
                  physics: {
                    collision: {
                      responses: one.id === 'crate' ? { avatar: 'block' } : { avatar: 'ignore' },
                    },
                  },
                },
              },
        ),
      },
    }))
    const actors = ['other', 'crate'].flatMap(id => actor(id) ?? [])
    const held: { write?: EngineWrite } = {}
    render(
      <DetailsTargetsContext value={{ ids: ['other', 'crate'], actors, sameKind: true }}>
        <Paster onWrite={write => (held.write = write)} />
      </DetailsTargetsContext>,
    )
    act(() => held.write?.set(PASTED))
    await settle()

    expect(actor('crate')?.engine?.physics?.collision).toEqual(PASTED.collision)
    expect(actor('other')?.engine?.physics?.collision).toEqual(PASTED.collision)
  })
})

describe('the engine rows’ menu', () => {
  it('copies an engine field into another and marks it a favourite', async () => {
    setFavourite('details.physics.physics.friction', false)
    selectActors(['crate'])
    render(<Details />)
    await settle()
    const gravity = await screen.findAllByRole('spinbutton')
    const scale = gravity.find(
      one => one.dataset.sc === 'field:details.physics.physics.gravityScale',
    )
    const friction = found('details.physics.physics.friction')
    if (!scale || !friction) throw new Error('no engine rows')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(scale, '2')
      scale.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()

    fireEvent.contextMenu(scale)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copier' }))
    fireEvent.contextMenu(friction)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Coller' }))
    await settle()
    expect(actor('crate')?.engine?.physics?.friction).toBe(2)

    // A row set at last is drawn by another field: read it again.
    fireEvent.contextMenu(found('details.physics.physics.friction') ?? document.body)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ajouter aux favoris' }))
    await settle()
    act(() => searchDetails({ text: '', favourites: true }))
    await settle()
    expect(found('details.physics.physics.friction')).not.toBeNull()
    expect(found('details.physics.physics.gravityScale')).toBeNull()
    setFavourite('details.physics.physics.friction', false)
  })
})
