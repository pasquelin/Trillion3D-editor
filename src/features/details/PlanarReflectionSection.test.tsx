// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, scElement, screen, waitFor } from '@/testing/library-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { createActor, emptyLevel, meshActor, newId } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { bindActors, spawnActors } from '@/model/sequenceEdits'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { parseLevel, type Actor, type ActorOf } from '@/model/level'
import { closeLevel, openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { planarReflectionFields, PlanarReflectionSections } from './PlanarReflectionSection'

function mirror(fields: Partial<ActorOf<'planarReflection'>> = {}): ActorOf<'planarReflection'> {
  const actor = createActor('planarReflection')
  if (actor.kind !== 'planarReflection') throw new Error('not a mirror')
  return { ...actor, ...fields, id: 'mirror' }
}

const box = (id: string, name: string): Actor => ({ ...meshActor('box', name), id })

const mirrors = () =>
  (useLevelStore.getState().level?.actors ?? []).filter(one => one.kind === 'planarReflection')

const open = (...actors: Actor[]) =>
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors })

beforeAll(() => registerActions(LEVEL_ACTIONS))

beforeEach(() => useProjectStore.setState({ fs: memoryFileSystem(), project: null }))

afterEach(() => {
  closeLevel()
})

describe('the rows of a Planar Reflection', () => {
  it('grey the full blur distance while there is no blur, and nothing else', () => {
    const waiting = (fields: Partial<ActorOf<'planarReflection'>>) =>
      planarReflectionFields(mirror(fields)).flatMap(row => (row.blocked ? [row.name] : []))
    expect(waiting({})).toEqual([])
    expect(waiting({ prefilterRoughness: 0 })).toEqual(['prefilterRoughnessDistance'])
  })
})

describe('what a mirror hides', () => {
  function Shown() {
    const actor = useLevelStore(state => state.level?.actors[0])
    return actor?.kind === 'planarReflection' ? <PlanarReflectionSections actor={actor} /> : null
  }

  it('is chosen in a list of the scene’s objects, and taken off by its cross', async () => {
    open(mirror(), box('water', 'Lac'), box('wall', 'Mur'))
    render(<Shown />)
    const list = scElement('planarReflection.hidden.add')
    const select = list?.matches('select') ? list : list?.querySelector('select')
    if (!select) throw new Error('no list of actors')
    fireEvent.change(select, { target: { value: 'water' } })
    await waitFor(() => expect(mirrors()[0]?.hiddenActors).toEqual(['water']))

    fireEvent.click(screen.getByRole('button', { name: /Montrer de nouveau Lac/ }))
    await waitFor(() => expect(mirrors()[0]?.hiddenActors).toBeUndefined())
  })

  it('names an actor of a kind the list does not offer', () => {
    const lamp: Actor = { ...createActor('light'), id: 'lamp', name: 'Lampe' }
    open(mirror({ hiddenActors: ['lamp'] }), lamp)
    render(<Shown />)
    expect(screen.getByRole('button', { name: /Montrer de nouveau Lampe/ })).toBeTruthy()
    const list = scElement('planarReflection.hidden.add')
    const offered = [...(list?.querySelectorAll('option') ?? [])].map(option => option.value)
    expect(offered).not.toContain('lamp')
  })

  it('names an actor a sequence carries, open or in its file', async () => {
    const carrying = (actor: Actor) =>
      spawnActors(bindActors(emptySequence('custom', null), [actor], newId), [actor])
    const file = JSON.stringify(carrying(box('crate', 'Caisse')))
    useProjectStore.setState({ fs: memoryFileSystem({ 'Closed.seq.json': file }) })
    sequenceDocuments.hold('Open.seq.json', carrying(box('door', 'Porte')))
    open(mirror({ hiddenActors: ['door', 'crate'] }))
    render(<Shown />)
    expect(screen.getByRole('button', { name: /Montrer de nouveau Porte/ })).toBeTruthy()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Montrer de nouveau Caisse/ })).toBeTruthy(),
    )
    sequenceDocuments.forget('Open.seq.json')
  })

  it('still shows an actor gone from the scene, for its cross to take it off', async () => {
    open(mirror({ hiddenActors: ['gone'] }))
    render(<Shown />)
    fireEvent.click(screen.getByRole('button', { name: /Acteur absent de la scène/ }))
    await waitFor(() => expect(mirrors()[0]?.hiddenActors).toBeUndefined())
  })
})

describe('a Planar Reflection in a scene, by the actions an agent runs', () => {
  it('is placed, edited, copied, undone and saved', async () => {
    open(box('water', 'Lac'))
    await runAction(
      'level.addActor',
      { kind: 'planarReflection', patch: { hiddenActors: ['water'] } },
      'mcp',
    )
    const [placed] = mirrors()
    expect(placed?.hiddenActors).toEqual(['water'])

    await runAction('level.updateActor', { id: placed?.id, patch: { screenPercentage: 80 } }, 'mcp')
    await runAction('level.duplicate', { ids: [placed?.id] }, 'mcp')
    expect(mirrors()).toHaveLength(2)
    expect(mirrors()[1]).toMatchObject({ hiddenActors: ['water'], screenPercentage: 80 })

    const { level } = useLevelStore.getState()
    const saved = parseLevel(JSON.parse(JSON.stringify(level)))
    expect(saved.ok && saved.level.actors).toEqual(level?.actors)

    await runAction('level.undo', {}, 'mcp')
    expect(mirrors()).toHaveLength(1)
    await runAction('level.undo', {}, 'mcp')
    expect(mirrors()[0]?.screenPercentage).toBeUndefined()
  })

  it('hides the copy of the water copied with it', async () => {
    open(box('water', 'Lac'), mirror({ hiddenActors: ['water'] }))
    await runAction('level.duplicate', { ids: ['water', 'mirror'] }, 'mcp')
    const actors = useLevelStore.getState().level?.actors ?? []
    const copy = actors.find(one => one.kind === 'mesh' && one.id !== 'water')
    expect(mirrors().map(one => one.hiddenActors)).toEqual([['water'], [copy?.id]])
  })

  it('is refused while the project switches the planar reflections off', async () => {
    useProjectStore.setState({ project: projectOfModules({ planarReflections: false }) })
    open()
    expect(await runAction('level.addActor', { kind: 'planarReflection' }, 'mcp')).toMatchObject({
      ok: false,
    })
    expect(mirrors()).toHaveLength(0)
  })
})
