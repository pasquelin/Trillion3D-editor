import { zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { encoder, readText, type FileSystem } from '@/vfs/types'
import { importFiles, importIncoming } from './importFiles'

const askZipImport = vi.hoisted(() => vi.fn())
vi.mock('@/features/shell/dialogStore', async original => ({
  ...(await original<typeof import('@/features/shell/dialogStore')>()),
  askZipImport,
}))
const runQuietly = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async original => ({
  ...(await original<typeof import('@/core/actions/registry')>()),
  runQuietly,
}))

let fs: FileSystem

beforeEach(() => {
  fs = memoryFileSystem({ 'Images/brick.png': 'old' })
  useProjectStore.setState({ fs })
})

const file = (name: string, body: string | Uint8Array = name) =>
  new File([typeof body === 'string' ? body : body.slice().buffer], name)

describe('importing files of the disk', () => {
  it('lands each file in the folder of its kind', async () => {
    const paths = await importFiles([
      file('stone.jpg'),
      file('robot.glb'),
      file('jump.wav'),
      file('Spin.ts'),
      file('Arena.scene.json'),
      file('items.json'),
      file('notes.md'),
    ])

    expect(paths).toEqual([
      'Images/stone.jpg',
      'Models/robot.glb',
      'Audio/jump.wav',
      'Scripts/Spin.ts',
      'Scenes/Arena.scene.json',
      'Data/items.json',
      'notes.md',
    ])
  })

  it('lands everything in the folder named, whatever its kind', async () => {
    expect(await importFiles([file('stone.jpg'), file('Spin.ts')], 'Mine')).toEqual([
      'Mine/stone.jpg',
      'Mine/Spin.ts',
    ])
  })

  it('never replaces a file: a taken name gets a number', async () => {
    const [path] = await importFiles([file('brick.png', 'new')])

    expect(path).toBe('Images/brick 2.png')
    expect(await readText(fs, 'Images/brick.png')).toBe('old')
    expect(await readText(fs, 'Images/brick 2.png')).toBe('new')
  })

  it('keeps a dropped folder together, with its models when it holds one', async () => {
    const paths = await importIncoming([
      { file: file('scene.gltf'), path: 'Robot/scene.gltf' },
      { file: file('skin.png'), path: 'Robot/textures/skin.png' },
    ])

    expect(paths).toEqual(['Models/Robot/scene.gltf', 'Models/Robot/textures/skin.png'])
  })

  it('unpacks a zip that is not a project as a folder named after it', async () => {
    const bytes = zipSync({ 'a.png': encoder.encode('a'), 'b.png': encoder.encode('b') })

    const paths = await importFiles([file('walls.zip', bytes)])

    expect(paths.sort()).toEqual(['Images/walls/a.png', 'Images/walls/b.png'])
  })
})

describe('a dropped project zip', () => {
  const project = zipSync({
    '.project.json': encoder.encode('{}'),
    'Models/a.glb': encoder.encode('a'),
  })
  const drop = () => importIncoming([{ file: file('Lamps.zip', project), path: 'Lamps.zip' }])

  beforeEach(() => {
    askZipImport.mockReset()
    runQuietly.mockReset().mockResolvedValue({ ok: true, data: { added: 1, renamed: [] } })
  })

  it('asks where it goes while a project is open, and goes there', async () => {
    askZipImport.mockResolvedValue('open')
    await drop()

    expect(askZipImport).toHaveBeenCalledWith('Lamps.zip')
    expect(runQuietly).toHaveBeenCalledWith('project.importZip', { bytes: project, into: 'open' })
  })

  it('brings nothing in when the question is let be', async () => {
    askZipImport.mockResolvedValue(null)

    expect(await drop()).toEqual([])
    expect(runQuietly).not.toHaveBeenCalled()
  })

  it('opens as a new project, unasked, with none open', async () => {
    useProjectStore.setState({ fs: null })
    runQuietly.mockResolvedValue({ ok: true, data: { name: 'Lamps' } })
    await drop()

    expect(askZipImport).not.toHaveBeenCalled()
    expect(runQuietly).toHaveBeenCalledWith('project.importZip', { bytes: project, into: 'new' })
  })
})
