import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '@/model/project'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { sceneComing } from './sceneComing'

const open = vi.hoisted(() => ({ ids: [] as string[] }))
vi.mock('./documents', async importOriginal => ({
  ...(await importOriginal<typeof import('./documents')>()),
  openDocumentIds: () => open.ids,
}))

// Only the name is read here: the question is whether a project is open, not what it holds.
const PROJECT = { name: 'Test' } as Project

afterEach(() => {
  open.ids = []
  useProjectStore.setState({ project: null, known: false, opening: false })
  useLevelStore.setState({ path: null })
})

describe('a scene on its way to the empty centre', () => {
  it('is one read whose tab is not open yet', () => {
    useProjectStore.setState({ project: PROJECT, known: true })
    useLevelStore.setState({ path: 'Scenes/Main.scene.json' })
    expect(sceneComing()).toBe(true)
  })

  // Floated out of the centre, its tab leaves the centre empty: the start screen, not a wait.
  it('is not one whose tab is open, wherever it stands', () => {
    useProjectStore.setState({ project: PROJECT, known: true })
    useLevelStore.setState({ path: 'Scenes/Main.scene.json' })
    open.ids = ['level']
    expect(sceneComing()).toBe(false)
  })

  it('is every scene while the project opens', () => {
    useProjectStore.setState({ project: PROJECT, known: true, opening: true })
    expect(sceneComing()).toBe(true)
  })

  it('is none once a project settles with no scene', () => {
    useProjectStore.setState({ project: PROJECT, known: true })
    expect(sceneComing()).toBe(false)
  })
})
