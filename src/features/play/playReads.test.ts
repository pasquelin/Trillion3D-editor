import { beforeEach, describe, expect, it } from 'vitest'
import { animationGraphPreset } from '@shared/domain/animationPresets'
import { inputMapPreset } from '@shared/domain/inputPresets'
import { animationGraphDocuments } from '@/features/animation/animationGraphDocuments'
import { dataTableDocuments } from '@/features/dataTable/dataTableDocuments'
import { inputMapDocuments } from '@/features/input/inputMapDocuments'
import { particleDocuments } from '@/features/particles/particleDocuments'
import type { ParticleSystem } from '@/model/particleSystem'
import { dataTableTemplate } from '@/model/dataTableTemplates'
import { particleTemplate } from '@/model/particleTemplates'
import { graphReader } from '@/runtime/animator'
import { readSystems } from '@/runtime/particles/effects'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { editorAssets } from '@/vfs/projectUrls'
import { projectDataFiles, projectDocuments } from './projectDocuments'

const MAP = 'Controls/character.input.json'
const GRAPH = 'Animations/character.anim.json'
const FIRE = 'Effects/Fire.particles.json'
const ITEMS = 'Data/Items.table.json'
const CONFIG = 'Data/config.json'

const EDITED: ParticleSystem['parameters'][number] = { name: 'edited', type: 'float', value: 1 }

const saved = {
  map: inputMapPreset('character'),
  graph: animationGraphPreset('character'),
  fire: particleTemplate('fire'),
  items: dataTableTemplate('items'),
}

beforeEach(() => {
  useProjectStore.setState({
    fs: memoryFileSystem({
      [MAP]: JSON.stringify(saved.map),
      [GRAPH]: JSON.stringify(saved.graph),
      [FIRE]: JSON.stringify(saved.fire),
      [ITEMS]: JSON.stringify(saved.items),
      [CONFIG]: '{ "speed": 3 }',
      'Data/sub/deep.json': '[1]',
      'Elsewhere/loose.json': '{}',
    }),
  })
  inputMapDocuments.useEntries.setState({ entries: {} })
  animationGraphDocuments.useEntries.setState({ entries: {} })
  particleDocuments.useEntries.setState({ entries: {} })
  dataTableDocuments.useEntries.setState({ entries: {} })
})

/** Play reads what the viewport shows: a document's unsaved edits, before its file. */
describe('what play mode reads', () => {
  it('plays a control map as it is held, unsaved edits included', async () => {
    await inputMapDocuments.ensure(MAP)
    inputMapDocuments.change(MAP, { ...saved.map, id: 'edited' })

    expect(await projectDocuments('inputMap').read(MAP)).toMatchObject({ id: 'edited' })
  })

  it('plays an animation graph as it is held', async () => {
    await animationGraphDocuments.ensure(GRAPH)
    animationGraphDocuments.change(GRAPH, { ...saved.graph, id: 'edited' })

    expect(await graphReader(editorAssets)(GRAPH)).toMatchObject({ id: 'edited' })
  })

  it('plays a particle system as it is held', async () => {
    await particleDocuments.ensure(FIRE)
    particleDocuments.change(FIRE, { ...saved.fire, parameters: [EDITED] })

    expect(await readSystems(editorAssets)(FIRE)).toMatchObject({ parameters: [EDITED] })
  })

  it('plays a data table as it is held, unsaved edits included', async () => {
    await dataTableDocuments.ensure(ITEMS)
    dataTableDocuments.change(ITEMS, { ...saved.items, rows: [] })

    expect(await projectDocuments('dataTable').list()).toEqual([ITEMS])
    expect(await projectDocuments('dataTable').read(ITEMS)).toMatchObject({ rows: [] })
  })

  it('reads the plain JSON files of the data role, and no other', async () => {
    const files = projectDataFiles()

    expect([...(await files.list())].sort()).toEqual([CONFIG, 'Data/sub/deep.json'])
    expect(await files.read(CONFIG)).toEqual({ speed: 3 })
  })

  it('reads the file of a document nobody holds', async () => {
    expect(await readSystems(editorAssets)(FIRE)).toEqual(saved.fire)
  })
})
