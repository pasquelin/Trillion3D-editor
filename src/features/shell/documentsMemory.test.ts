// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readStoredJson } from '@/helpers/storage'
import type { Project } from '@/model/project'
import { storedRecentDocuments, storeRecentDocuments } from '@/project/recentDocuments'
import { useProjectStore } from '@/stores/project'
import {
  documentsCentre,
  LEVEL_AND_MATERIAL,
  MATERIAL,
  SCENE,
} from '@/testing/documentsCentre-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import {
  closePanel,
  documentId,
  openDocument,
  openDocumentIds,
  useFrontDocument,
} from './documents'
import { followProjectChange, reopenDocuments } from './documentsMemory'

const MATERIAL_TAB = documentId('material', MATERIAL)
const FILES = { [MATERIAL]: '', 'GUI/Hud.ui.json': '' }

// `as`: only its id counts here, and a whole project document would say nothing more.
const project = (id: string) => ({ id }) as Project

describe('a project left', () => {
  let stop = () => {}

  beforeEach(async () => {
    localStorage.clear()
    useProjectStore.setState({ project: project('first') })
    await reopenDocuments('first')
    documentsCentre(LEVEL_AND_MATERIAL)
    stop = followProjectChange()
  })

  afterEach(() => {
    stop()
    useProjectStore.setState({ project: null })
  })

  it('takes its file tabs with it and keeps them for its next visit, the level’s tab staying', () => {
    useProjectStore.setState({ project: project('second') })

    expect(openDocumentIds()).toEqual(['level'])
    expect(readStoredJson('trillion3d.openDocuments.first')).toEqual([MATERIAL_TAB])
  })

  it('keeps what it remembers when it is left before its tabs came back', async () => {
    useProjectStore.setState({ project: project('third') })
    localStorage.setItem('trillion3d.openDocuments.third', JSON.stringify([MATERIAL_TAB]))

    useProjectStore.setState({ project: project('second') })

    expect(readStoredJson('trillion3d.openDocuments.third')).toEqual([MATERIAL_TAB])
  })

  it('gives back the tab that was in front, not the last one reopened', async () => {
    localStorage.setItem(
      'trillion3d.openDocuments.fourth',
      JSON.stringify([MATERIAL_TAB, documentId('gui', 'GUI/Hud.ui.json')]),
    )
    localStorage.setItem('trillion3d.openDocuments.fourth.front', 'level')
    useProjectStore.setState({ project: project('fourth'), fs: memoryFileSystem(FILES) })

    await reopenDocuments('fourth')

    expect(openDocumentIds()).toEqual(['level', MATERIAL_TAB, documentId('gui', 'GUI/Hud.ui.json')])
    expect(useFrontDocument.getState().id).toBe('level')
  })

  it('gives back the very tab in front, beside another view of the same file', async () => {
    const code = documentId('code', MATERIAL)
    localStorage.setItem(
      'trillion3d.openDocuments.fifth',
      JSON.stringify([MATERIAL_TAB, code, documentId('gui', 'GUI/Hud.ui.json')]),
    )
    localStorage.setItem('trillion3d.openDocuments.fifth.front', code)
    useProjectStore.setState({ project: project('fifth'), fs: memoryFileSystem(FILES) })

    await reopenDocuments('fifth')

    expect(useFrontDocument.getState().id).toBe(code)
  })

  it('brings none of them forward on the way, so none is drawn for nothing', async () => {
    localStorage.setItem('trillion3d.openDocuments.sixth', JSON.stringify([MATERIAL_TAB]))
    useProjectStore.setState({ project: project('sixth'), fs: memoryFileSystem(FILES) })
    const front = useFrontDocument.getState().id
    const fronts: (string | null)[] = []
    const stopWatching = useFrontDocument.subscribe(state => fronts.push(state.id))

    await reopenDocuments('sixth')
    stopWatching()

    expect(openDocumentIds()).toContain(MATERIAL_TAB)
    expect(fronts.filter(id => id !== front)).toEqual([])
  })

  it('still gives it back when the scene’s own tab comes forward meanwhile', async () => {
    localStorage.setItem('trillion3d.openDocuments.eighth', JSON.stringify([MATERIAL_TAB]))
    localStorage.setItem('trillion3d.openDocuments.eighth.front', MATERIAL_TAB)
    useProjectStore.setState({ project: project('eighth'), fs: memoryFileSystem(FILES) })
    closePanel('level')

    const reopening = reopenDocuments('eighth')
    openDocument('level', SCENE)
    await reopening

    expect(useFrontDocument.getState().id).toBe(MATERIAL_TAB)
  })

  it('still gives it back when the first tab laid in an empty centre came forward by itself', async () => {
    const hud = documentId('gui', 'GUI/Hud.ui.json')
    localStorage.setItem('trillion3d.openDocuments.ninth', JSON.stringify([MATERIAL_TAB, hud]))
    localStorage.setItem('trillion3d.openDocuments.ninth.front', hud)
    useProjectStore.setState({ project: project('ninth'), fs: memoryFileSystem(FILES) })
    closePanel('level')

    await reopenDocuments('ninth')

    expect(useFrontDocument.getState().id).toBe(hud)
  })

  it('leaves a tab the person brought forward meanwhile', async () => {
    const hud = documentId('gui', 'GUI/Hud.ui.json')
    localStorage.setItem('trillion3d.openDocuments.seventh', JSON.stringify([MATERIAL_TAB]))
    localStorage.setItem('trillion3d.openDocuments.seventh.front', MATERIAL_TAB)
    useProjectStore.setState({ project: project('seventh'), fs: memoryFileSystem(FILES) })

    const reopening = reopenDocuments('seventh')
    openDocument('gui', 'GUI/Hud.ui.json')
    await reopening

    expect(useFrontDocument.getState().id).toBe(hud)
  })

  // Its file kept: the tab comes back with its module, never on a module switched off.
  it('leaves closed the tab of a module the project switched off meanwhile', async () => {
    const ragdoll = documentId('ragdollAsset', 'Models/Hero.physics.json')
    const files = memoryFileSystem({ ...FILES, 'Models/Hero.physics.json': '{}' })
    for (const id of ['tenth', 'eleventh'])
      localStorage.setItem(
        `trillion3d.openDocuments.${id}`,
        JSON.stringify([MATERIAL_TAB, ragdoll]),
      )
    useProjectStore.setState({
      project: projectOfModules({ physics: false }, { id: 'tenth' }),
      fs: files,
    })

    await reopenDocuments('tenth')
    expect(openDocumentIds()).toEqual(['level', MATERIAL_TAB])

    useProjectStore.setState({ project: { id: 'eleventh' } as Project, fs: files })
    await reopenDocuments('eleventh')
    expect(openDocumentIds()).toEqual(['level', MATERIAL_TAB, ragdoll])
  })

  it('takes off its recent documents, as it opens on no scene, those no longer in the project', async () => {
    storeRecentDocuments('twelfth', [
      { kind: 'material', path: 'Materials/Gone.mtlx' },
      { kind: 'material', path: MATERIAL },
    ])

    useProjectStore.setState({ project: project('twelfth'), fs: memoryFileSystem(FILES) })

    await vi.waitFor(() =>
      expect(storedRecentDocuments('twelfth')).toEqual([{ kind: 'material', path: MATERIAL }]),
    )
  })

  it('prunes none of them as its first scene opens: a move begun meanwhile carries its document', async () => {
    useProjectStore.setState({ project: project('thirteenth'), fs: memoryFileSystem(FILES) })
    // Being moved in the Content Browser: nowhere at its old path until the move is followed.
    const moving = [{ kind: 'material', path: 'Materials/Moving.mtlx' }]
    storeRecentDocuments('thirteenth', moving)

    await reopenDocuments('thirteenth')
    // Every look of a prune, had one started, has answered by then.
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(storedRecentDocuments('thirteenth')).toEqual(moving)
  })

  it('closes them when no project follows', () => {
    useProjectStore.setState({ project: null })

    expect(openDocumentIds()).toEqual(['level'])
  })

  it('leaves them when the same project is opened again', () => {
    useProjectStore.setState({ project: project('first') })

    expect(openDocumentIds()).toEqual(['level', MATERIAL_TAB])
  })
})
