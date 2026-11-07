import { beforeEach, describe, expect, it } from 'vitest'
import { followOpenDocuments } from '@/features/shell/Document/documentFollow'
import { newInstance } from '@/model/materialAsset'
import { followerOf } from '@/project/storedPaths'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { materialDocuments } from './materialDocuments'

beforeEach(() => {
  materialDocuments.useEntries.setState({ entries: {} })
})

describe('a material held by the editor when files move', () => {
  it('goes with its file, edits and all, and the paths it stores follow', async () => {
    const fs = memoryFileSystem({ 'Looks/Rock.mtlx': '', 'Looks/Red.mtlx': '' })
    useProjectStore.setState({ fs, roles: {} })
    materialDocuments.hold('Materials/Red.mtlx', newInstance('Materials/Rock.mtlx'))
    materialDocuments.change('Materials/Red.mtlx', {
      ...newInstance('Materials/Rock.mtlx'),
      overrides: { Roughness: 0.2 },
    })
    const changes = [{ from: 'Materials', to: 'Looks' }]
    const follow = await followerOf(fs, changes)

    followOpenDocuments(changes, follow, ['Looks/Red.mtlx'])

    expect(materialDocuments.entryOf('Materials/Red.mtlx')).toBeNull()
    const moved = materialDocuments.held('Looks/Red.mtlx')
    expect(moved.value).toMatchObject({ parent: 'Looks/Rock.mtlx', overrides: { Roughness: 0.2 } })
    // Its unsaved edit is still unsaved, and one ⌘Z away.
    expect(materialDocuments.isDirty(moved)).toBe(true)
  })
})
