import { describe, expect, it, vi } from 'vitest'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { fileRevision, onFileChange, useProjectStore, watchedFileSystem } from './project'

describe('the files another tab changes', () => {
  it('are counted and told here as this tab’s own are, for the open project alone', async () => {
    useProjectStore.setState({
      record: { id: 'one', name: 'One', storage: 'opfs', created: 0, opened: 0 },
    })
    const told: string[] = []
    const off = onFileChange(change => told.push(change.path))
    // The project opened here, nothing written yet: what the others write is heard all the same.
    watchedFileSystem(memoryFileSystem({}), { id: 'one', storage: 'opfs' })

    const tab = new BroadcastChannel('trillion3d.files')
    tab.postMessage({ project: 'two', path: 'Scenes/other.scene.json', kind: 'write' })
    tab.postMessage({ project: 'one', path: 'Scenes/Main.scene.json', kind: 'write' })
    await vi.waitFor(() => expect(fileRevision('Scenes/Main.scene.json')).toBe(1))

    expect(fileRevision('Scenes/other.scene.json')).toBe(0)
    expect(told).toEqual(['Scenes/Main.scene.json'])
    tab.close()
    off()
  })

  it('are listed again here, and one that climbs above the project is no file', async () => {
    useProjectStore.setState({
      record: { id: 'one', name: 'One', storage: 'opfs', created: 0, opened: 0 },
    })
    watchedFileSystem(memoryFileSystem({}), { id: 'one', storage: 'opfs' })
    const before = useProjectStore.getState().filesRevision
    const tab = new BroadcastChannel('trillion3d.files')
    // Heard unguarded, it would throw in the channel's listener: an error the run reports.
    tab.postMessage({ project: 'one', path: '../outside.json', kind: 'write' })
    for (const step of [1, 2, 3])
      tab.postMessage({ project: 'one', path: `Data/step${step}.json`, kind: 'write' })
    await vi.waitFor(() => expect(fileRevision('Data/step3.json')).toBe(1))
    await vi.waitFor(() => expect(useProjectStore.getState().filesRevision).toBeGreaterThan(before))

    tab.close()
  })

  it('move a file’s revision when it is removed, or a folder holding it is', async () => {
    const fs = watchedFileSystem(memoryFileSystem({ 'HLOD/a.hlod.json': '{}' }))
    const before = fileRevision('HLOD/a.hlod.json')

    await fs.remove('HLOD/a.hlod.json')
    expect(fileRevision('HLOD/a.hlod.json')).toBe(before + 1)
    await fs.remove('HLOD')
    expect(fileRevision('HLOD/b.hlod.json')).toBe(1)
  })
})
