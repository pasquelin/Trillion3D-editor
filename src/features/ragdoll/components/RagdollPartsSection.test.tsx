// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  lineOf,
  render,
  tipOf,
  waitFor,
  within,
} from '@/testing/library-fixtures'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { engineSchema, type FieldSchema } from '@/engine/engineSchema'
import { Details } from '@/features/details/Details'
import { searchDetails } from '@/features/details/detailsSearch'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { RagdollAssetDetails } from '@/features/physics/components/RagdollAssetDetails'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import { ragdollAssetFile } from '@/model/ragdollAsset'
import { openLevel, selectActors } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { asideOf, field, resetOf, section, settle, unfold } from '@/testing/details-fixtures'
import { serveSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import {
  probedSchema,
  ragdollModel,
  ragdollOf,
  ragdollPart as part,
  setRagdoll,
} from '@/testing/ragdoll-fixtures'
import { RAGDOLL_ACTIONS } from '../actions'

/**
 * A model's ragdoll in Details, part by part and as it gets up: each part of the ragdoll its asset
 * names a section of the controls the engine lists for a part, each side the engine gets up from a
 * clip field; and a ragdoll asset's own tuning in its tab.
 */

/** A control of a part that no word and no list of the editor's names. */
const PROBE: FieldSchema = { type: 'number', default: 0.5, minimum: 0, maximum: 1 }

/** The ragdoll asset both characters are made of: pelvis, spine, head and a thigh, bones 0 to 3. */
const ASSET = 'Models/Hero.physics.json'
const FILE = ragdollAssetFile('Models/Hero/manifest.json', [
  part(0, -1, 'pelvis'),
  part(1, 0, 'spine'),
  part(2, 1, 'head'),
  part(3, 0, 'thigh'),
])
const BONES = [0, 1, 2, 3]

/** A skinned model whose ragdoll is on, made of the asset, or of another. */
const model = (id: string, asset = ASSET) => ragdollModel(id, { ragdollAsset: asset })

/** How many of the parts' values are mounted. */
const partRows = () => document.querySelectorAll('[data-sc^="field:ragdoll.parts."]').length

/** A field's own reset: the first met going up from its field, in its own line. */
function lineResetOf(handle: string): HTMLElement {
  const name = i18n.t('inspector.reset')
  for (let at = field(handle)?.parentElement; at; at = at.parentElement) {
    const [reset] = within(at).queryAllByRole('button', { name })
    if (reset) return reset
  }
  throw new Error(`${handle} is drawn`)
}

/** The project, holding the asset `files` name besides the characters' own. */
function openProject(files: Record<string, string> = {}): void {
  const fs = memoryFileSystem({ [ASSET]: JSON.stringify(FILE), ...files })
  act(() => useProjectStore.setState({ project: parsedProject(), fs }))
}

beforeAll(async () => {
  registerActions([...LEVEL_ACTIONS, ...RAGDOLL_ACTIONS])
  await serveSchema(probedSchema('partControl', 'sway', PROBE))
})

afterAll(() => vi.unstubAllGlobals())

// Each case takes down what it drew, as the suites importing `setup-fixtures` do: a Details left
// standing read the next case's level, redrew outside `act` and answered its queries first.
afterEach(cleanup)

beforeEach(() => {
  openProject()
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [model('guard'), model('hero')],
  })
  searchDetails({ text: '', favourites: false })
})

describe("a model's body parts in Details", () => {
  it('draws a section per part its asset names, folded, reads a value back and takes that part back alone', async () => {
    await setRagdoll({ id: 'hero', parts: { 3: { strength: 0.5 }, 1: { blend: 0.25 } } })
    selectActors(['hero'])
    render(<Details />)
    await settle()
    // Folded, nothing below is mounted, the parts not even read; the count reads the values held.
    expect(section('ragdoll.parts')).not.toBeNull()
    expect(section('ragdoll.parts.3')).toBeNull()
    expect(asideOf('ragdoll.parts')).toBe(i18n.t('ragdoll.actor.changed', { count: 2 }))

    unfold('ragdoll.parts')
    await waitFor(() => expect(section('ragdoll.parts.3')).not.toBeNull())
    for (const bone of BONES) expect(section(`ragdoll.parts.${bone}`)).not.toBeNull()
    expect(partRows()).toBe(0)
    unfold('ragdoll.parts.3')
    const slider = field('ragdoll.parts.3.strength')
    expect(slider?.getAttribute('aria-valuenow')).toBe('0.5')

    fireEvent.click(resetOf('ragdoll.parts.3'))
    // The other part keeps what it set.
    await waitFor(() => expect(ragdollOf('hero')).toEqual({ parts: { 1: { blend: 0.25 } } }))
  })

  it('says « Multiple Values » on a part’s value the characters edited together disagree on, and resets them all', async () => {
    await setRagdoll({ id: 'hero', parts: { 3: { strength: 0.5 } } })
    selectActors(['guard', 'hero'])
    render(<Details />)
    await settle()
    unfold('ragdoll.parts')
    await waitFor(() => expect(section('ragdoll.parts.3')).not.toBeNull())
    unfold('ragdoll.parts.3')
    const row = lineOf(field('ragdoll.parts.3.strength'))
    const tipped = row ? [...row.querySelectorAll('[data-tooltip-content]')].map(tipOf) : []
    expect(tipped).toContain(i18n.t('details.multipleValues'))

    fireEvent.click(resetOf('ragdoll.parts'))
    await waitFor(() => expect(ragdollOf('hero')).toEqual({}))
    expect(ragdollOf('guard')).toEqual({})
  })

  // A part is named by its bone: two bodies have no part in common to set together.
  it('draws no part for characters of two bodies edited together', async () => {
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      actors: [{ ...model('guard'), source: 'Models/Guard/manifest.json' }, model('hero')],
    })
    selectActors(['guard', 'hero'])
    render(<Details />)
    await settle()
    expect(section('ragdoll.parts')).toBeNull()
    expect(section('ragdoll.getUpClips')).not.toBeNull()
  })

  it('finds a part’s control the editor names nowhere, on every part, under a search', async () => {
    selectActors(['hero'])
    render(<Details />)
    await settle()
    act(() => searchDetails({ text: 'sway' }))
    await waitFor(() => expect(field('ragdoll.parts.3.sway')).not.toBeNull())
    for (const bone of BONES) expect(field(`ragdoll.parts.${bone}.sway`)).not.toBeNull()
    expect(field('ragdoll.parts.3.strength')).toBeNull()
  })

  // A key no part bore any more — its bone renamed since — was counted on the parts and drawn
  // nowhere: only taking every part back took it away.
  it('draws a key no part bears by its key, its bone said gone, and takes it back alone', async () => {
    await setRagdoll({ id: 'hero', parts: { thigh_r: { strength: 0.5 }, 3: { blend: 0.25 } } })
    selectActors(['hero'])
    render(<Details />)
    await settle()
    unfold('ragdoll.parts')
    await waitFor(() => expect(section('ragdoll.parts.thigh_r')).not.toBeNull())
    expect(section('ragdoll.parts.thigh_r')?.textContent).toBe(
      i18n.t('ragdoll.actor.partGone', { key: 'thigh_r' }),
    )

    // A section's ↺ is drawn while it is open, as its rows are.
    unfold('ragdoll.parts.thigh_r')
    fireEvent.click(resetOf('ragdoll.parts.thigh_r'))
    await waitFor(() => expect(ragdollOf('hero')).toEqual({ parts: { 3: { blend: 0.25 } } }))
  })

  // The root part was offered a pose, which the engine refuses it: no joint holds it.
  it('draws the root part without a pose, every other part with its own', async () => {
    selectActors(['hero'])
    render(<Details />)
    await settle()
    unfold('ragdoll.parts')
    await waitFor(() => expect(section('ragdoll.parts.0')).not.toBeNull())
    unfold('ragdoll.parts.0')
    unfold('ragdoll.parts.3')
    expect(field('ragdoll.parts.0.strength')).not.toBeNull()
    expect(section('ragdoll.parts.0.pose')).toBeNull()
    expect(section('ragdoll.parts.3.pose')).not.toBeNull()
  })

  // A second part with no parent, in an asset written by hand, was offered a pose acting on none.
  it('draws no pose for any part no joint holds', async () => {
    const roots = 'Models/Roots.physics.json'
    const file = ragdollAssetFile('Models/Hero/manifest.json', [
      part(0, -1, 'pelvis'),
      part(1, 0, 'spine'),
      part(4, -1, 'hand'),
    ])
    openProject({ [roots]: JSON.stringify(file) })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [model('hero', roots)] })
    selectActors(['hero'])
    render(<Details />)
    await settle()
    unfold('ragdoll.parts')
    await waitFor(() => expect(section('ragdoll.parts.4')).not.toBeNull())
    for (const key of ['0', '1', '4']) unfold(`ragdoll.parts.${key}`)
    expect(field('ragdoll.parts.4.strength')).not.toBeNull()
    expect(section('ragdoll.parts.0.pose')).toBeNull()
    expect(section('ragdoll.parts.4.pose')).toBeNull()
    expect(section('ragdoll.parts.1.pose')).not.toBeNull()
  })

  // A pose of the root written before its body was known was counted on the parts and drawn
  // nowhere: only taking the whole part back took it away.
  it('draws a pose the root part holds, and takes it back alone', async () => {
    const ragdoll = { parts: { 0: { strength: 0.5, pose: { twist: 0.2 } } } }
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      actors: [{ ...model('hero'), ragdoll }],
    })
    selectActors(['hero'])
    render(<Details />)
    await settle()
    unfold('ragdoll.parts')
    await waitFor(() => expect(section('ragdoll.parts.0')).not.toBeNull())
    unfold('ragdoll.parts.0')
    unfold('ragdoll.parts.0.pose')

    fireEvent.click(lineResetOf('ragdoll.parts.0.pose.twist'))
    await waitFor(() => expect(ragdollOf('hero')).toEqual({ parts: { 0: { strength: 0.5 } } }))
  })

  // An asset gone or broken read as a model still loading, which a compile would cure.
  it('says the asset it is made of cannot be read, not to wait for its model', async () => {
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      actors: [model('hero', 'Models/Gone.physics.json')],
    })
    selectActors(['hero'])
    render(<Details />)
    await settle()
    unfold('ragdoll.parts')
    const parts = section('ragdoll.parts')?.closest('section')
    await waitFor(() => expect(parts?.textContent).toContain(i18n.t('physics.document.loadFailed')))
    expect(parts?.textContent).not.toContain(i18n.t('ragdoll.actor.partsWaiting'))
  })
})

describe('the clips a model gets up by, in Details', () => {
  it('draws a clip field a side the engine lists, folded, counted, and takes one side back alone', async () => {
    const getUpClips = { faceUp: 'Animations/GetUp.glb', faceDown: 'Animations/Crawl.glb' }
    await setRagdoll({ id: 'hero', getUpClips })
    selectActors(['hero'])
    render(<Details />)
    await settle()
    const sides = Object.keys(engineSchema()?.ragdoll.getUpClips ?? {})
    expect(sides).toEqual(expect.arrayContaining(['faceUp', 'faceDown']))
    expect(field('ragdoll.getUpClips.faceUp')).toBeNull()
    expect(asideOf('ragdoll.getUpClips')).toBe(i18n.t('ragdoll.actor.changed', { count: 2 }))

    unfold('ragdoll.getUpClips')
    for (const side of sides) expect(field(`ragdoll.getUpClips.${side}`)).not.toBeNull()
    fireEvent.click(lineResetOf('ragdoll.getUpClips.faceUp'))
    await waitFor(() =>
      expect(ragdollOf('hero')).toEqual({ getUpClips: { faceDown: 'Animations/Crawl.glb' } }),
    )
  })

  it('says « Multiple Values » on a side the characters edited together disagree on', async () => {
    await setRagdoll({ id: 'hero', getUpClips: { faceUp: 'Animations/GetUp.glb' } })
    selectActors(['guard', 'hero'])
    render(<Details />)
    await settle()
    unfold('ragdoll.getUpClips')
    expect(field('ragdoll.getUpClips.faceUp')?.textContent).toContain(
      i18n.t('details.multipleValues'),
    )
  })
})

describe("a ragdoll asset's own tuning, in its tab", () => {
  it('draws the tuning its body changes, counted as a character’s', async () => {
    const tuned = 'Models/Tuned.physics.json'
    openProject({ [tuned]: JSON.stringify({ ...FILE, tuning: { body: { reaction: 0.5 } } }) })
    render(<RagdollAssetDetails path={tuned} />)
    await waitFor(() => expect(section('ragdoll.tuning')).not.toBeNull())
    expect(asideOf('ragdoll.tuning')).toBe(i18n.t('ragdoll.actor.changed', { count: 1 }))
  })
})
