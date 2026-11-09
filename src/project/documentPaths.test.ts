import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ProjectChanged, projectFs, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { availableDocumentPath, claimedPath, making } from './documentPaths'

// Each test in a project of its own: the names one holds are no other's.
let tests = 0
beforeEach(() => {
  tests += 1
  openInStore(
    memoryFileSystem({
      'Effects/fire.particles.json': '{}',
      'Effects/Fire-2.particles.json': '{}',
    }),
    `test-${tests}`,
  )
})

describe('where a new document goes', () => {
  /** Time for a message of another tab to arrive. */
  const heard = () => new Promise(resolve => setTimeout(resolve, 20))
  /** Another project opened here. */
  const openOther = () => openInStore(memoryFileSystem({}), 'other')
  /** The project `one` open here, its files told to its other tabs. */
  const openOne = () =>
    openInStore(watchedFileSystem(memoryFileSystem({}), { id: 'one', storage: 'opfs' }), 'one')
  /** The project `one` open here, and another tab's end of the channel the tabs talk on. */
  const otherTab = () => {
    openOne()
    return new BroadcastChannel('trillion3d.files')
  }

  it('makes nothing in another project than the one its name was picked in', async () => {
    const path = await availableDocumentPath('smoke', 'Effects', '.particles.json')
    openOther()
    const make = vi.fn(async () => 'made')

    await expect(making(path, make)).rejects.toThrow(ProjectChanged)
    expect(make).not.toHaveBeenCalled()
  })

  it.each([
    { what: 'takes back what it made once another project opened meanwhile', keep: false },
    { what: 'keeps a copy saved under a new name, another project opened meanwhile', keep: true },
  ])('$what', async ({ keep }) => {
    const files = projectFs()
    const path = await availableDocumentPath('smoke', 'Effects', '.particles.json')
    const made = making(
      path,
      async () => {
        await files.write(path, '{}')
        openOther()
      },
      { keep },
    )

    await (keep
      ? expect(made).resolves.toBeUndefined()
      : expect(made).rejects.toThrow(ProjectChanged))
    expect(Boolean(await files.stat(path))).toBe(keep)
  })

  it('picks no name for a project no longer open, nor holds one in the project now open', async () => {
    const files = projectFs()
    openOther()

    await expect(claimedPath('Rain', 'Effects', '.particles.json', { files })).rejects.toThrow(
      ProjectChanged,
    )
    await expect(
      availableDocumentPath('Rain', 'Effects', '.particles.json', { files }),
    ).rejects.toThrow(ProjectChanged)
    expect(await claimedPath('Rain', 'Effects', '.particles.json')).toBe(
      'Effects/Rain.particles.json',
    )
  })

  // The same project opened again holds other files: what was picked for the first is not made.
  it('makes nothing for files no longer open once their name was picked', async () => {
    const files = projectFs()
    const path = await claimedPath('Rain', 'Effects', '.particles.json', { files })
    openInStore(memoryFileSystem({}), `test-${tests}`)
    const make = vi.fn(async () => undefined)

    await expect(making(path, make)).rejects.toThrow(ProjectChanged)
    expect(make).not.toHaveBeenCalled()
  })

  it('holds no name in a project opened while the folder was walked', async () => {
    const walked = projectFs()
    const list = walked.list.bind(walked)
    vi.spyOn(walked, 'list').mockImplementation(async dir => {
      openOther()
      return list(dir)
    })

    await expect(availableDocumentPath('smoke', 'Effects', '.particles.json')).rejects.toThrow(
      ProjectChanged,
    )
    expect(await availableDocumentPath('smoke', 'Effects', '.particles.json')).toBe(
      'Effects/smoke.particles.json',
    )
  })

  it('takes its name when the folder has none of it', async () => {
    expect(await availableDocumentPath('smoke', 'Effects', '.particles.json')).toBe(
      'Effects/smoke.particles.json',
    )
  })

  // Case aside: two files a case-blind disk cannot tell apart are one.
  it('walks past the names the folder holds, whatever their case', async () => {
    expect(await availableDocumentPath('Fire', 'Effects', '.particles.json')).toBe(
      'Effects/Fire-3.particles.json',
    )
  })

  it('walks past the paths it is given instead of the folder’s', async () => {
    const taken = ['Controls/character.input.json']
    expect(await availableDocumentPath('character', 'Controls', '.input.json', { taken })).toBe(
      'Controls/character-2.input.json',
    )
  })

  it('never gives one name twice while its document is made, and frees it once made or not', async () => {
    const fs = projectFs()
    const [one, other] = await Promise.all([
      availableDocumentPath('smoke', 'Effects', '.particles.json'),
      availableDocumentPath('smoke', 'Effects', '.particles.json'),
    ])
    expect([one, other]).toEqual(['Effects/smoke.particles.json', 'Effects/smoke-2.particles.json'])
    await expect(claimedPath('smoke', 'Effects', '.particles.json')).rejects.toThrow('being made')

    // Made, the file holds the name; failed, it is free for the next try.
    await making(one, () => fs.write(one, '{}'))
    await expect(claimedPath('smoke', 'Effects', '.particles.json')).rejects.toThrow('exists')
    await expect(
      making(other, () => Promise.reject(new Error('The disk is full'))),
    ).rejects.toThrow()
    expect(await claimedPath('smoke-2', 'Effects', '.particles.json')).toBe(other)
  })

  it('holds a name however long its document takes, and frees one the disk refused', async () => {
    const fs = projectFs()
    const path = await claimedPath('Boss', 'Scenes', '.scene.json')
    let answer = () => {}
    const asked = making(path, () => new Promise<void>(resolve => (answer = resolve)))
    // Past the time a claim lasts on its own, the question still open: still held.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
    await expect(claimedPath('Boss', 'Scenes', '.scene.json')).rejects.toThrow('being made')
    answer()
    await asked
    vi.restoreAllMocks()

    vi.spyOn(fs, 'stat').mockRejectedValueOnce(new Error('The folder is gone'))
    await expect(claimedPath('Menu', 'Scenes', '.scene.json')).rejects.toThrow('gone')
    expect(await claimedPath('Menu', 'Scenes', '.scene.json')).toBe('Scenes/Menu.scene.json')
  })

  it('holds a name another tab of the project is making', async () => {
    const tab = otherTab()
    const claim = { project: 'one', tab: 'B', claim: 'Effects/smoke.particles.json' }
    tab.postMessage({ ...claim, hold: 'making' })
    await heard()
    await expect(claimedPath('smoke', 'Effects', '.particles.json')).rejects.toThrow('being made')

    tab.postMessage({ ...claim, hold: null })
    await heard()
    expect(await availableDocumentPath('smoke', 'Effects', '.particles.json')).toBe(
      'Effects/smoke.particles.json',
    )
    tab.close()
  })

  it('keeps its own name when another tab lets go of the same one', async () => {
    const tab = otherTab()
    const path = await availableDocumentPath('fog', 'Effects', '.particles.json')
    tab.postMessage({ project: 'one', tab: 'B', claim: path, hold: null })
    await heard()

    expect(await availableDocumentPath('fog', 'Effects', '.particles.json')).toBe(
      'Effects/fog-2.particles.json',
    )
    tab.close()
  })

  it('keeps another tab’s name under way once this tab lets go of the same one', async () => {
    const tab = otherTab()
    const path = await claimedPath('Rain', 'Effects', '.particles.json')
    tab.postMessage({ project: 'one', tab: 'B', claim: path, hold: 'making' })
    await heard()
    await making(path, () => Promise.reject(new Error('Called off'))).catch(() => undefined)

    await expect(claimedPath('Rain', 'Effects', '.particles.json')).rejects.toThrow('being made')
    tab.close()
  })

  it('learns, joining a project, the names its other tabs are making', async () => {
    const tab = new BroadcastChannel('trillion3d.files')
    tab.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
      const asked = typeof data === 'object' && data !== null && 'ask' in data
      if (asked)
        tab.postMessage({
          project: 'one',
          tab: 'B',
          claim: 'Scenes/Boss.scene.json',
          hold: 'making',
        })
    })
    openOne()
    await heard()
    await heard()

    await expect(claimedPath('Boss', 'Scenes', '.scene.json')).rejects.toThrow('being made')
    tab.close()
  })

  it('tells a tab joining the project the names it holds', async () => {
    const tab = otherTab()
    const path = await claimedPath('Rain', 'Effects', '.particles.json')
    const told: unknown[] = []
    tab.addEventListener('message', ({ data }: MessageEvent<unknown>) => told.push(data))
    tab.postMessage({ project: 'one', ask: 'holds' })
    await heard()
    await heard()

    expect(told).toContainEqual(
      expect.objectContaining({ project: 'one', claim: path.toLowerCase(), hold: 'pick' }),
    )
    tab.close()
  })

  it('keeps the names other tabs make when the same project is opened again here', async () => {
    const tab = otherTab()
    tab.postMessage({ project: 'one', tab: 'B', claim: 'Scenes/Boss.scene.json', hold: 'making' })
    await heard()
    openOne()

    await expect(claimedPath('Boss', 'Scenes', '.scene.json')).rejects.toThrow('being made')
    tab.close()
  })

  it('keeps a name two other tabs make once one of them is done', async () => {
    const tab = otherTab()
    const path = 'Effects/storm.particles.json'
    tab.postMessage({ project: 'one', tab: 'B', claim: path, hold: 'making' })
    tab.postMessage({ project: 'one', tab: 'C', claim: path, hold: 'making' })
    tab.postMessage({ project: 'one', tab: 'B', claim: path, hold: null })
    await heard()

    await expect(claimedPath('storm', 'Effects', '.particles.json')).rejects.toThrow('being made')
    tab.close()
  })
})
