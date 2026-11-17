// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import type { Object3D } from 'trillion3d'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { BindingRow } from '@/engines/timeline/sequenceBandRows'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { closeLevelDocuments, openLevel } from '@/stores/level'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { act, cleanup, render, screen, waitFor } from '@/testing/library-fixtures'
import { sequenceDocuments } from '../../../sequenceDocuments'
import { SequenceHeadersBinding } from './SequenceHeadersBinding'

/** The build of a material file told, as its wearers are dressed: what the editor hears. */
const builds = vi.hoisted(() => ({ heard: [] as ((path: string) => void)[] }))
vi.mock('@/runtime/materialFiles', async importOriginal => ({
  ...(await importOriginal<typeof import('@/runtime/materialFiles')>()),
  onMaterialBuilt: (listener: (path: string) => void) => {
    builds.heard.push(listener)
    return () => undefined
  },
}))

/** What the view shows of the mesh: the material it wears, by its engine kind. */
const shown = vi.hoisted(() => ({ material: { kind: 'meshBasic' } }))
vi.mock('@/engine/viewportRegistry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/viewportRegistry')>()),
  // `as`: a mesh as the keyable fields read it, its material alone.
  currentViewport: () => ({ objectOf: () => ({ isMesh: true, ...shown }) as unknown as Object3D }),
}))

/** The « + Track » list the header offers, by each row's key. */
const offered = vi.hoisted(() => ({ keys: [] as string[] }))
vi.mock('./SequenceHeadersPicker', () => ({
  SequenceHeadersPicker: ({ items }: { items: readonly { key: string }[] }) => {
    offered.keys = items.map(item => item.key)
    return null
  },
}))

const PATH = 'Sequences/Intro.seq.json'
const FILE = 'Materials/Steel.mtlx'
// `as`: `createActor` answers the union; this one is asked for a mesh.
const plate = { ...(createActor('mesh', { name: 'Plate' }) as ActorOf<'mesh'>), id: 'plate' }
const worn = { ...plate, materialFile: FILE }
const binding = { id: 'b', actorId: plate.id, name: plate.name, tracks: [] }
const row: BindingRow = {
  kind: 'binding',
  id: 'b',
  height: 24,
  binding,
  name: plate.name,
  missing: false,
  expanded: false,
  tracks: [],
  keys: [],
}

beforeAll(serveEngineSchema)

afterEach(() => {
  cleanup()
  sequenceDocuments.forget(PATH)
  closeLevelDocuments()
})

describe('« + Track » on a mesh wearing a material file', () => {
  // The file read late puts another kind of material on the mesh: what it keys is listed again.
  it('lists the settings of the material that landed, not the one it wore before', async () => {
    const level = { ...emptyLevel('Main'), actors: [worn] }
    openLevel('Scenes/Main.scene.json', level)
    sequenceDocuments.hold(PATH, { ...emptySequence('custom', level.id), bindings: [binding] })
    render(<SequenceHeadersBinding path={PATH} row={row} />)
    await waitFor(() => expect(offered.keys).toContain('material.color'))
    expect(offered.keys).not.toContain('material.roughness')

    shown.material = { kind: 'meshStandard' }
    act(() => builds.heard.forEach(heard => heard(FILE)))

    await waitFor(() => expect(offered.keys).toContain('material.roughness'))
  })
})

describe('« Convert to Spawnable » on an actor of the scene', () => {
  // It goes with what hangs below it (`levelSequence.spawnable`), which refuses a scene's own.
  it('is greyed while an actor hung below it is a scene’s own, saying so', () => {
    const door = { ...createActor('trigger', { name: 'Door' }), id: 'door', parentId: plate.id }
    const level = { ...emptyLevel('Main'), actors: [plate, door] }
    openLevel('Scenes/Main.scene.json', level)
    sequenceDocuments.hold(PATH, { ...emptySequence('custom', level.id), bindings: [binding] })

    render(<SequenceHeadersBinding path={PATH} row={row} />)

    const convert = screen.getByRole('button', { name: i18n.t('sequenceEditor.spawnable') })
    expect(convert.getAttribute('aria-disabled')).toBe('true')
    expect(convert.getAttribute('data-tooltip-content')).toContain(
      i18n.t('sequenceEditor.needs.sceneOnlyBelow'),
    )
  })
})
